import { randomUUID } from 'node:crypto'
import prisma from '../config/database.js'
import { buildSale, summarizeSession, parseCounted } from '../services/pdv-sale.service.js'
import { parsePdvOrder, orderDataFromSale } from '../services/pdv-order.service.js'
import { pdvLog, brl, paymentsText } from '../services/pdv-log.service.js'
import { orderSummary, orderSummaryInclude, ensurePublicIds } from '../services/order-summary.service.js'
import { OrderController } from './order.controller.js'
import { termForAll } from './pdv-customer.controller.js'
import { requireAccessPassword } from '../services/access-password.service.js'

const round2 = (v) => Math.round(Number(v) * 100) / 100
const MAX_CASH = 1000000 // teto de troco inicial, sangria e suprimento
const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode })
const fail = (reply, err) => {
  if (err.statusCode) return reply.status(err.statusCode).send({ error: err.message })
  throw err
}

// Situações que o PDV pode dar a um pedido da confeitaria (as mesmas do painel de Pedidos)
const PDV_ORDER_STATUS = { PENDING: 'Pendente', RESERVATION: 'Reserva', CONFIRMED: 'Confirmado', PREPARING: 'Preparando', READY: 'Pronto', DELIVERED: 'Entregue', CANCELLED: 'Cancelado' }
const PDV_STATUS_CHOICES = ['CONFIRMED', 'PREPARING', 'READY', 'DELIVERED', 'CANCELLED']

const saleInclude = {
  items: true, payments: true,
  order: { select: { id: true, orderNumber: true, customerName: true, status: true } },
  receivable: { select: { status: true, customer: { select: { id: true, name: true } } } }, // parte a prazo
}

function presentSession(s) {
  return {
    id: s.id,
    status: s.status,
    register: s.register ? { id: s.register.id, name: s.register.name } : null,
    operatorName: s.operatorName,
    openingAmount: Number(s.openingAmount),
    openedAt: s.openedAt,
    closedAt: s.closedAt,
    expected: s.expected,
    counted: s.counted,
    difference: s.difference === null ? null : Number(s.difference),
    closingNotes: s.closingNotes,
  }
}

function presentSale(s) {
  return {
    id: s.id, clientId: s.clientId, number: s.number, status: s.status, soldAt: s.soldAt,
    subtotal: Number(s.subtotal), discount: Number(s.discount), total: Number(s.total), paid: Number(s.paid), change: Number(s.change),
    customerDocument: s.customerDocument, cancelledAt: s.cancelledAt, cancelReason: s.cancelReason, fiscalStatus: s.fiscalStatus,
    items: (s.items || []).map((i) => ({ id: i.id, productId: i.productId, name: i.name, soldBy: i.soldBy, quantity: Number(i.quantity), unitPrice: Number(i.unitPrice), total: Number(i.total) })),
    payments: (s.payments || []).map((p) => ({ method: p.method, amount: Number(p.amount) })),
    order: s.order ? { id: s.order.id, number: s.order.orderNumber, customerName: s.order.customerName, status: s.order.status } : null,
    termCustomer: s.receivable ? { id: s.receivable.customer.id, name: s.receivable.customer.name, status: s.receivable.status } : null,
  }
}

async function loadSession(userId, id) {
  return prisma.cashSession.findFirst({ where: { id: Number(id), userId }, include: { register: true } })
}

async function sessionSummary(session) {
  const [sales, movements] = await Promise.all([
    prisma.sale.findMany({ where: { sessionId: session.id }, select: { status: true, total: true, discount: true, change: true, payments: { select: { method: true, amount: true } } } }),
    prisma.cashMovement.findMany({ where: { sessionId: session.id }, orderBy: { createdAt: 'asc' } }),
  ])
  return {
    summary: summarizeSession(session, sales, movements),
    movements: movements.map((m) => ({ id: m.id, type: m.type, method: m.method, amount: Number(m.amount), reason: m.reason, createdAt: m.createdAt })),
  }
}

// Caixa padrão da padaria ("Caixa 01"), criado no primeiro uso
async function defaultRegister(userId) {
  const existing = await prisma.pdvRegister.findFirst({ where: { userId, active: true }, orderBy: { id: 'asc' } })
  return existing || prisma.pdvRegister.create({ data: { userId, name: 'Caixa 01' } })
}

export class PdvCashController {
  // Caixa aberto deste aparelho: o do caixa informado (?registerId=); sem ele, o aberto mais recente
  async current(request) {
    const registerId = Number(request.query?.registerId) || null
    const session = await prisma.cashSession.findFirst({
      where: { userId: request.user.id, status: 'OPEN', ...(registerId ? { registerId } : {}) },
      include: { register: true },
      orderBy: { openedAt: 'desc' },
    })
    if (!session) return { session: null }
    return { session: presentSession(session), ...(await sessionSummary(session)) }
  }

  async open(request, reply) {
    const userId = request.user.id
    const openingAmount = round2(request.body?.openingAmount)
    if (!(openingAmount >= 0) || openingAmount > MAX_CASH) return reply.status(400).send({ error: 'Troco inicial inválido' })
    // Caixa escolhido na abertura (cada caixa pode estar aberto em um aparelho ao mesmo tempo)
    let register
    if (request.body?.registerId) {
      register = await prisma.pdvRegister.findFirst({ where: { id: Number(request.body.registerId), userId, active: true } })
      if (!register) return reply.status(400).send({ error: 'Caixa não encontrado ou desativado' })
    } else {
      // Sem caixa escolhido: o primeiro ativo; se todos foram desativados, não cria outro por conta própria
      const anyRegister = await prisma.pdvRegister.count({ where: { userId } })
      const activeOne = await prisma.pdvRegister.findFirst({ where: { userId, active: true }, orderBy: { id: 'asc' } })
      if (anyRegister && !activeOne) return reply.status(409).send({ error: 'Nenhum caixa ativo. Ative um caixa em Caixas.' })
      register = activeOne || await defaultRegister(userId)
    }
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true } })
    // Operador escolhido na abertura (cadastro de operadores); sem escolha, o dono da conta
    let operatorId = null
    let operatorName = String(request.body?.operatorName || user?.name || 'Operador').trim().slice(0, 100)
    if (request.body?.operatorId) {
      const op = await prisma.pdvOperator.findFirst({ where: { id: Number(request.body.operatorId), userId, active: true } })
      if (!op) return reply.status(400).send({ error: 'Operador não encontrado ou desativado' })
      operatorId = op.id
      operatorName = op.name
    }
    // Trava o caixa enquanto confere e abre: dois aparelhos abrindo o mesmo caixa ao mesmo tempo não criam duas sessões
    const session = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM pdv_registers WHERE id = ${register.id} FOR UPDATE`
      const already = await tx.cashSession.findFirst({ where: { userId, registerId: register.id, status: 'OPEN' }, select: { id: true, operatorName: true } })
      if (already) throw httpError(409, `O ${register.name} já está aberto (${already.operatorName}). Escolha outro caixa ou feche este.`)
      return tx.cashSession.create({
        data: { userId, registerId: register.id, operatorId, operatorName, openingAmount },
        include: { register: true },
      })
    }).catch((err) => fail(reply, err))
    if (reply.sent) return reply
    await pdvLog(request, { category: 'CAIXA', action: 'ABERTURA', description: `Caixa aberto por ${operatorName} · troco inicial ${brl(openingAmount)}`, amount: openingAmount, session })
    return reply.status(201).send({ session: presentSession(session), ...(await sessionSummary(session)) })
  }

  async summary(request, reply) {
    const session = await loadSession(request.user.id, request.params.id)
    if (!session) return reply.status(404).send({ error: 'Caixa não encontrado' })
    return { session: presentSession(session), ...(await sessionSummary(session)) }
  }

  async addMovement(request, reply) {
    const session = await loadSession(request.user.id, request.params.id)
    if (!session) return reply.status(404).send({ error: 'Caixa não encontrado' })
    if (session.status !== 'OPEN') return reply.status(409).send({ error: 'O caixa está fechado' })
    const type = request.body?.type
    if (!['SANGRIA', 'SUPRIMENTO'].includes(type)) return reply.status(400).send({ error: 'Tipo de movimentação inválido' })
    const amount = round2(request.body?.amount)
    if (!(amount > 0) || amount > MAX_CASH) return reply.status(400).send({ error: 'Valor inválido' })
    const reason = request.body?.reason ? String(request.body.reason).trim().slice(0, 255) : null
    // Trava a sessão enquanto confere e grava: sangrias ao mesmo tempo não passam do dinheiro da gaveta
    const movement = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM cash_sessions WHERE id = ${session.id} FOR UPDATE`
      const current = await tx.cashSession.findUnique({ where: { id: session.id }, select: { status: true } })
      if (current?.status !== 'OPEN') throw httpError(409, 'O caixa está fechado')
      if (type === 'SANGRIA') {
        const { summary } = await sessionSummary(session)
        if (amount > summary.expected.CASH) throw httpError(400, 'A sangria é maior que o dinheiro esperado na gaveta')
      }
      return tx.cashMovement.create({ data: { sessionId: session.id, type, amount, reason } })
    }).catch((err) => fail(reply, err))
    if (reply.sent) return reply
    await pdvLog(request, { category: 'CAIXA', action: type, description: `${type === 'SANGRIA' ? 'Sangria' : 'Suprimento'} de ${brl(amount)}${reason ? ` · ${reason}` : ''}`, amount, session })
    return reply.status(201).send({ id: movement.id, type, amount, reason, createdAt: movement.createdAt })
  }

  async close(request, reply) {
    const session = await loadSession(request.user.id, request.params.id)
    if (!session) return reply.status(404).send({ error: 'Caixa não encontrado' })
    if (session.status !== 'OPEN') return reply.status(409).send({ error: 'Este caixa já foi fechado' })
    const counted = parseCounted(request.body?.counted)
    if (counted.error) return reply.status(400).send({ error: counted.error })
    const { summary } = await sessionSummary(session)
    const totalExpected = Object.values(summary.expected).reduce((s, v) => s + v, 0)
    const totalCounted = Object.values(counted.value).reduce((s, v) => s + v, 0)
    // Fecha só se ainda estiver aberto (dois cliques ou dois aparelhos ao mesmo tempo)
    const result = await prisma.cashSession.updateMany({
      where: { id: session.id, status: 'OPEN' },
      data: {
        status: 'CLOSED', closedAt: new Date(), expected: summary.expected, counted: counted.value,
        difference: round2(totalCounted - totalExpected),
        closingNotes: request.body?.notes ? String(request.body.notes).slice(0, 2000) : null,
      },
    })
    if (!result.count) return reply.status(409).send({ error: 'Este caixa já foi fechado' })
    const closed = await loadSession(request.user.id, session.id)
    const diff = round2(totalCounted - totalExpected)
    await pdvLog(request, {
      category: 'CAIXA', action: 'FECHAMENTO', session,
      description: `Caixa fechado · esperado ${brl(totalExpected)} · contado ${brl(totalCounted)} · ${diff === 0 ? 'sem diferença' : `${diff > 0 ? 'sobra' : 'falta'} de ${brl(Math.abs(diff))}`}`,
      amount: totalCounted,
    })
    return { session: presentSession(closed), summary }
  }

  async sales(request, reply) {
    const session = await loadSession(request.user.id, request.params.id)
    if (!session) return reply.status(404).send({ error: 'Caixa não encontrado' })
    const sales = await prisma.sale.findMany({ where: { sessionId: session.id }, include: saleInclude, orderBy: { number: 'desc' } })
    return sales.map(presentSale)
  }

  // Pedidos da confeitaria dos últimos 60 dias, para o botão "Pedidos da confeitaria" do PDV (o mesmo em todos os caixas):
  // os do site, WhatsApp e painel e também os feitos no próprio PDV ("Pedido para a confeitaria", marcados com a venda).
  async orders(request) {
    const userId = request.user.id
    const since = new Date(Date.now() - 60 * 24 * 60 * 60 * 1000)
    const orders = await prisma.order.findMany({
      where: { userId, createdAt: { gte: since } },
      include: orderSummaryInclude,
      orderBy: { createdAt: 'desc' },
      take: 300,
    })
    // Código público (UUID) para o QR Code da ficha. No PDV os valores vêm sempre; "Mostrar os valores"
    // (configurações do PDV) vale só para a ficha impressa e a página aberta pelo QR Code.
    await ensurePublicIds(orders)
    return orders.map((o) => orderSummary(o, { prices: true }))
  }

  // Muda a situação do pedido da confeitaria pelo PDV, com as mesmas regras do painel de Pedidos
  // (aviso ao cliente pelo WhatsApp ao confirmar, ao ficar pronto se pedido, e ao cancelar se pedido) e registro no Log do PDV.
  async orderStatus(request, reply) {
    const userId = request.user.id
    const status = String(request.body?.status || '')
    const notify = request.body?.notify === true
    if (!PDV_STATUS_CHOICES.includes(status)) return reply.status(400).send({ error: 'Situação inválida' })
    const order = await prisma.order.findFirst({ where: { id: Number(request.params.id), userId }, include: { sale: { select: { number: true } } } })
    if (!order) return reply.status(404).send({ error: 'Pedido não encontrado' })
    // Pedido feito no PDV foi pago no caixa: cancelar é pela venda (que cancela o pedido junto e acerta o caixa)
    if (status === 'CANCELLED' && order.sale) {
      return reply.status(400).send({ error: `Pedido feito no PDV: cancele a venda nº ${order.sale.number} na movimentação do caixa` })
    }
    if (order.status === 'CANCELLED') return reply.status(400).send({ error: 'Pedido cancelado não muda mais de situação' })
    if (order.status === status) return reply.status(400).send({ error: `O pedido já está ${PDV_ORDER_STATUS[status].toLowerCase()}` })

    const orders = new OrderController()
    request.body = status === 'CANCELLED' ? { notify } : { status, notifyCustomer: notify }
    if (status === 'CANCELLED') await orders.cancelOrder(request, reply)
    else await orders.updateStatus(request, reply)
    if (reply.sent) return reply

    const avisou = status === 'CONFIRMED' || notify ? ' · cliente avisado pelo WhatsApp' : ''
    await pdvLog(request, {
      category: 'VENDA',
      action: 'PEDIDO_SITUACAO',
      description: `Pedido #${String(order.orderNumber).padStart(5, '0')} de ${order.customerName}: ${PDV_ORDER_STATUS[order.status] || order.status} → ${PDV_ORDER_STATUS[status]}${avisou}`,
    })
    const fresh = await prisma.order.findUnique({ where: { id: order.id }, include: orderSummaryInclude })
    return orderSummary(fresh, { prices: true })
  }

  // Último pedido da confeitaria (para a bolinha vermelha de pedido novo no PDV): consulta leve, chamada de tempos em tempos
  async latestOrder(request) {
    const last = await prisma.order.findFirst({
      where: { userId: request.user.id },
      orderBy: { id: 'desc' },
      select: { id: true },
    })
    return { lastId: last?.id || 0 }
  }

  // Grava a venda. Reenviar a mesma venda (mesmo clientId) devolve a já gravada, sem duplicar.
  async createSale(request, reply) {
    const userId = request.user.id
    const body = request.body || {}
    const clientId = String(body.clientId || '').trim()
    if (!/^[0-9a-zA-Z-]{8,36}$/.test(clientId)) return reply.status(400).send({ error: 'Identificador da venda inválido' })

    const existing = await prisma.sale.findUnique({ where: { userId_clientId: { userId, clientId } }, include: saleInclude })
    if (existing) return reply.status(200).send({ ...presentSale(existing), duplicate: true })

    const session = body.sessionId
      ? await prisma.cashSession.findFirst({ where: { id: Number(body.sessionId), userId }, include: { register: true } })
      : await prisma.cashSession.findFirst({ where: { userId, status: 'OPEN' }, orderBy: { openedAt: 'desc' }, include: { register: true } })
    if (!session) return reply.status(409).send({ error: 'Abra o caixa antes de vender' })
    if (session.status !== 'OPEN') return reply.status(409).send({ error: 'O caixa desta venda já foi fechado' })

    const ids = [...new Set((body.items || []).map((i) => Number(i.productId)).filter(Number.isInteger))]
    const products = await prisma.product.findMany({
      where: { userId, id: { in: ids } },
      select: { id: true, name: true, soldBy: true, barcode: true, stock: true, ncm: true, cest: true, cfop: true, taxSituation: true, fiscalOrigin: true, commercialUnit: true },
    })
    const built = buildSale(body, new Map(products.map((p) => [p.id, p])))
    if (built.error) return reply.status(400).send({ error: built.error })
    const sale = built.data

    // "Pedido para a confeitaria": cliente cadastrado (pelo telefone) e dados da retirada
    const orderInput = parsePdvOrder(body.order)
    if (orderInput.error) return reply.status(400).send({ error: orderInput.error })
    let orderCustomer = null
    if (orderInput.value) {
      orderCustomer = await prisma.customer.findFirst({ where: { id: orderInput.value.customerId, userId }, select: { id: true, name: true, phone: true } })
      if (!orderCustomer) return reply.status(400).send({ error: 'Cliente do pedido não encontrado' })
    }

    // A prazo: o cliente (cadastrado) fica devendo essa parte, que vira conta a receber
    const termPayment = sale.payments.find((p) => p.method === 'TERM')
    let termCustomer = null
    if (termPayment) {
      const found = await prisma.customer.findFirst({ where: { id: Number(body.termCustomerId) || 0, userId, active: true }, select: { id: true, name: true, termAllowed: true } })
      if (!found) return reply.status(400).send({ error: 'Informe o cliente da venda a prazo' })
      // Venda a prazo só para os clientes habilitados (Configurações do PDV → Clientes), quando não é para todos
      if (!found.termAllowed && !(await termForAll(userId))) return reply.status(400).send({ error: `${found.name} não está habilitado para venda a prazo` })
      termCustomer = { id: found.id, name: found.name }
    }

    // Hora da venda: a do PDV (vendas feitas sem internet chegam depois), desde que fique entre a abertura
    // deste caixa e agora (não dá para lançar venda com data antiga nem no futuro)
    const sentAt = body.soldAt ? new Date(body.soldAt) : null
    const okTime = sentAt && !Number.isNaN(sentAt.getTime())
      && sentAt.getTime() >= new Date(session.openedAt).getTime() - 60 * 1000
      && sentAt.getTime() <= Date.now() + 5 * 60 * 1000
    const soldAt = okTime ? sentAt : new Date()

    const controlled = new Set(products.filter((p) => p.stock !== null).map((p) => p.id))

    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const created = await prisma.$transaction(async (tx) => {
          const last = await tx.sale.findFirst({ where: { userId }, orderBy: { number: 'desc' }, select: { number: true } })
          const number = (last?.number || 0) + 1

          // Pedido da confeitaria criado na mesma gravação: ou ficam os dois, ou nenhum
          let orderId = null
          if (orderCustomer) {
            const lastOrder = await tx.order.findFirst({ where: { userId }, orderBy: { orderNumber: 'desc' }, select: { orderNumber: true } })
            const { items: orderItems, ...orderData } = orderDataFromSale(sale, orderInput.value, orderCustomer, number)
            const order = await tx.order.create({
              data: {
                userId, publicId: randomUUID(), orderNumber: (lastOrder?.orderNumber || 0) + 1,
                ...orderData,
                items: { create: orderItems },
              },
              select: { id: true },
            })
            orderId = order.id
          }

          const row = await tx.sale.create({
            data: {
              userId, sessionId: session.id, clientId, number, soldAt,
              subtotal: sale.subtotal, discount: sale.discount, total: sale.total, paid: sale.paid, change: sale.change,
              customerDocument: sale.customerDocument,
              orderId,
              items: { create: sale.items },
              payments: { create: sale.payments },
            },
            include: saleInclude,
          })
          // Baixa de estoque dos produtos que controlam estoque
          for (const it of sale.items) {
            if (controlled.has(it.productId)) {
              await tx.product.update({ where: { id: it.productId }, data: { stock: { decrement: it.quantity } } })
            }
          }
          // Conta a receber da parte a prazo, na mesma gravação da venda
          if (termPayment) {
            await tx.receivable.create({ data: { userId, customerId: termCustomer.id, saleId: row.id, saleNumber: number, amount: termPayment.amount } })
            return { ...row, receivable: { status: 'OPEN', customer: termCustomer } }
          }
          return row
        })
        const itemsCount = sale.items.length
        await pdvLog(request, {
          category: 'VENDA', action: 'VENDA', amount: Number(created.total), at: soldAt,
          session: { id: session.id, operatorName: session.operatorName, register: session.register },
          description: `Venda nº ${created.number} · ${itemsCount} ${itemsCount === 1 ? 'item' : 'itens'} · ${brl(created.total)} · ${paymentsText(sale.payments)}`
            + (Number(created.change) > 0 ? ` · troco ${brl(created.change)}` : '')
            + (Number(created.discount) > 0 ? ` · desconto ${brl(created.discount)}` : '')
            + (created.order ? ` · pedido #${String(created.order.orderNumber).padStart(5, '0')} para ${created.order.customerName}` : '')
            + (termPayment ? ` · a prazo para ${termCustomer.name}` : ''),
        })
        if (termPayment) {
          await pdvLog(request, {
            category: 'FINANCEIRO', action: 'CONTA_A_RECEBER', amount: termPayment.amount, at: soldAt,
            session: { id: session.id, operatorName: session.operatorName, register: session.register },
            description: `Conta a receber: ${termCustomer.name} · venda nº ${created.number} · ${brl(termPayment.amount)} a prazo`,
          })
        }
        return reply.status(201).send(presentSale(created))
      } catch (err) {
        if (err?.code === 'P2002') {
          const target = String(err.meta?.target || '')
          if (target.includes('client')) {
            const again = await prisma.sale.findUnique({ where: { userId_clientId: { userId, clientId } }, include: saleInclude })
            if (again) return reply.status(200).send({ ...presentSale(again), duplicate: true })
          }
          continue // número da venda disputado por outro caixa: tenta o próximo
        }
        throw err
      }
    }
    return reply.status(503).send({ error: 'Não foi possível numerar a venda. Tente de novo.' })
  }

  async cancelSale(request, reply) {
    const userId = request.user.id
    try {
      const reason = String(request.body?.reason || '').trim().slice(0, 255)
      if (!reason) throw httpError(400, 'Informe o motivo do cancelamento')
      const sale = await prisma.sale.findFirst({ where: { id: Number(request.params.id), userId }, include: { ...saleInclude, session: { select: { id: true, status: true, operatorName: true, register: { select: { name: true } } } } } })
      if (!sale) throw httpError(404, 'Venda não encontrada')
      if (sale.status !== 'COMPLETED') throw httpError(409, 'Esta venda já foi cancelada')
      if (sale.session.status !== 'OPEN') throw httpError(409, 'Só dá para cancelar vendas do caixa aberto')
      if (sale.fiscalStatus === 'AUTHORIZED') throw httpError(409, 'Venda com cupom fiscal: cancele o cupom primeiro')
      if (sale.receivable?.status === 'PAID') throw httpError(409, `A conta a prazo desta venda já foi quitada por ${sale.receivable.customer.name}: não dá para cancelar a venda`)
      // Venda com cobrança a prazo em aberto: cancelar só com a senha de acesso do dono da conta
      if (sale.receivable?.status === 'OPEN' && !(await requireAccessPassword(request, reply))) return reply

      const productIds = sale.items.map((i) => i.productId).filter(Boolean)
      const controlled = new Set((await prisma.product.findMany({ where: { id: { in: productIds }, stock: { not: null } }, select: { id: true } })).map((p) => p.id))

      const updated = await prisma.$transaction(async (tx) => {
        const r = await tx.sale.updateMany({ where: { id: sale.id, status: 'COMPLETED' }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason } })
        if (!r.count) throw httpError(409, 'Esta venda já foi cancelada')
        // Conta a prazo ainda em aberto: cancelada junto (se foi quitada no meio do caminho, desfaz tudo)
        if (sale.receivable) {
          const rc = await tx.receivable.updateMany({ where: { saleId: sale.id, status: 'OPEN' }, data: { status: 'CANCELLED', cancelledAt: new Date() } })
          if (!rc.count) throw httpError(409, 'A conta a prazo desta venda já foi quitada: não dá para cancelar a venda')
        }
        // Venda que gerou pedido na confeitaria: o pedido é cancelado junto (sem aviso por WhatsApp)
        if (sale.orderId) {
          await tx.order.updateMany({ where: { id: sale.orderId, userId, status: { not: 'CANCELLED' } }, data: { status: 'CANCELLED' } })
        }
        for (const it of sale.items) {
          if (it.productId && controlled.has(it.productId)) {
            await tx.product.update({ where: { id: it.productId }, data: { stock: { increment: it.quantity } } })
          }
        }
        return tx.sale.findUnique({ where: { id: sale.id }, include: saleInclude })
      })
      await pdvLog(request, {
        category: 'VENDA', action: 'CANCELAMENTO', amount: Number(sale.total), session: sale.session,
        description: `Venda nº ${sale.number} cancelada · ${brl(sale.total)} · motivo: ${reason}${sale.order ? ` · pedido #${String(sale.order.orderNumber).padStart(5, '0')} cancelado` : ''}${sale.receivable ? ` · conta a prazo de ${sale.receivable.customer.name} cancelada` : ''}`,
      })
      return presentSale(updated)
    } catch (err) {
      return fail(reply, err)
    }
  }
}
