import prisma from '../config/database.js'
import { DRAWER_METHODS } from '../services/pdv-sale.service.js'
import { pdvLog, brl, METHOD_LABELS } from '../services/pdv-log.service.js'
import { requireAccessPassword } from '../services/access-password.service.js'

// Contas a receber do PDV: a parte das vendas paga "a prazo". Lista com busca (cliente por nome, CPF ou celular)
// e por dia, e quitação (uma ou várias de uma vez) no caixa aberto deste aparelho, em dinheiro, Pix, débito ou
// crédito. A quitação vira um RECEBIMENTO na movimentação do caixa e entra na conferência do fechamento.

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode })
const round2 = (v) => Math.round(Number(v) * 100) / 100
const digits = (v) => String(v || '').replace(/\D/g, '')

// Dia (AAAA-MM-DD) no fuso de Brasília → intervalo em UTC
function dayRange(ymd) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(ymd || ''))) return null
  const start = new Date(`${ymd}T00:00:00-03:00`)
  if (Number.isNaN(start.getTime())) return null
  return { gte: start, lt: new Date(start.getTime() + 24 * 60 * 60 * 1000) }
}

function present(r) {
  return {
    id: r.id,
    amount: Number(r.amount),
    status: r.status,
    saleNumber: r.saleNumber,
    createdAt: r.createdAt,
    paidAt: r.paidAt,
    paidMethod: r.paidMethod,
    paidOperatorName: r.paidOperatorName,
    cancelledAt: r.cancelledAt,
    cancelReason: r.cancelReason,
    customer: { id: r.customer.id, name: r.customer.name, phone: r.customer.phone, document: r.customer.document },
  }
}

export class PdvReceivableController {
  // GET /pdv/receivables?status=OPEN|PAID|CANCELLED|ALL&q=&date=AAAA-MM-DD&customerId=
  // date: dia da venda (a receber) ou dia do recebimento (recebidas)
  async list(request) {
    const userId = request.user.id
    const status = ['OPEN', 'PAID', 'CANCELLED', 'ALL'].includes(request.query?.status) ? request.query.status : 'OPEN'
    const where = { userId }
    if (status !== 'ALL') where.status = status
    // Vendas a prazo de um cliente (tela de Clientes do painel)
    const customerId = Number(request.query?.customerId)
    if (Number.isInteger(customerId) && customerId > 0) where.customerId = customerId
    const range = dayRange(request.query?.date)
    if (range) where[status === 'PAID' ? 'paidAt' : 'createdAt'] = range
    const q = String(request.query?.q || '').trim().slice(0, 100)
    if (q) {
      const d = digits(q)
      const or = [{ customer: { name: { contains: q } } }]
      if (d.length >= 3) or.push({ customer: { phone: { contains: d } } }, { customer: { document: { contains: d } } })
      if (/^\d+$/.test(q)) or.push({ saleNumber: Number(q) })
      where.OR = or
    }
    const rows = await prisma.receivable.findMany({
      where,
      include: { customer: { select: { id: true, name: true, phone: true, document: true } } },
      orderBy: status === 'PAID' ? { paidAt: 'desc' } : { createdAt: 'asc' },
      take: 500,
    })
    return rows.map(present)
  }

  // GET /pdv/receivables/summary → total em aberto
  async summary(request) {
    const agg = await prisma.receivable.aggregate({ where: { userId: request.user.id, status: 'OPEN' }, _sum: { amount: true }, _count: true })
    return { open: { count: agg._count, amount: round2(agg._sum.amount || 0) } }
  }

  // POST /pdv/receivables/:id/cancel { reason, password } — cancela a cobrança a prazo (a venda continua).
  // Só com a senha de acesso do dono da conta.
  async cancel(request, reply) {
    const userId = request.user.id
    const reason = String(request.body?.reason || '').trim().slice(0, 255)
    if (!reason) return reply.status(400).send({ error: 'Informe o motivo do cancelamento' })
    const row = await prisma.receivable.findFirst({ where: { id: Number(request.params.id) || 0, userId }, include: { customer: { select: { name: true } } } })
    if (!row) return reply.status(404).send({ error: 'Conta não encontrada' })
    if (row.status !== 'OPEN') return reply.status(409).send({ error: row.status === 'PAID' ? 'Esta conta já foi quitada' : 'Esta conta já foi cancelada' })
    if (!(await requireAccessPassword(request, reply))) return reply
    const upd = await prisma.receivable.updateMany({ where: { id: row.id, status: 'OPEN' }, data: { status: 'CANCELLED', cancelledAt: new Date(), cancelReason: reason } })
    if (!upd.count) return reply.status(409).send({ error: 'Esta conta não está mais em aberto' })
    await pdvLog(request, {
      category: 'FINANCEIRO', action: 'CONTA_A_RECEBER_CANCELADA', amount: Number(row.amount),
      description: `Cobrança a prazo cancelada: ${row.customer.name} · venda nº ${row.saleNumber} · ${brl(row.amount)} · motivo: ${reason}`,
    })
    return { id: row.id, status: 'CANCELLED' }
  }

  // POST /pdv/receivables/pay { ids: [..], method, sessionId }
  // Quita as contas no caixa aberto: um RECEBIMENTO na movimentação, com a forma de pagamento escolhida
  async pay(request, reply) {
    const userId = request.user.id
    try {
      const ids = [...new Set((Array.isArray(request.body?.ids) ? request.body.ids : []).map(Number).filter((n) => Number.isInteger(n) && n > 0))]
      if (!ids.length) throw httpError(400, 'Escolha as contas para quitar')
      if (ids.length > 200) throw httpError(400, 'Contas demais de uma vez')
      const method = String(request.body?.method || '')
      if (!DRAWER_METHODS.includes(method)) throw httpError(400, 'Escolha dinheiro, Pix, débito ou crédito')
      const session = await prisma.cashSession.findFirst({
        where: { id: Number(request.body?.sessionId) || 0, userId },
        include: { register: true },
      })
      if (!session || session.status !== 'OPEN') throw httpError(409, 'Abra o caixa para receber: o valor entra na movimentação do caixa do dia')

      const result = await prisma.$transaction(async (tx) => {
        // Trava a sessão (fechamento ao mesmo tempo) e confere as contas dentro da gravação
        await tx.$queryRaw`SELECT id FROM cash_sessions WHERE id = ${session.id} FOR UPDATE`
        const current = await tx.cashSession.findUnique({ where: { id: session.id }, select: { status: true } })
        if (current?.status !== 'OPEN') throw httpError(409, 'O caixa foi fechado. Abra o caixa para receber.')
        const rows = await tx.receivable.findMany({ where: { id: { in: ids }, userId }, include: { customer: { select: { id: true, name: true } } } })
        if (rows.length !== ids.length) throw httpError(404, 'Conta não encontrada')
        const notOpen = rows.find((r) => r.status !== 'OPEN')
        if (notOpen) throw httpError(409, `A conta da venda nº ${notOpen.saleNumber} (${notOpen.customer.name}) não está mais em aberto`)
        const total = round2(rows.reduce((s, r) => s + Number(r.amount), 0))
        const names = [...new Set(rows.map((r) => r.customer.name))]
        const sales = rows.map((r) => r.saleNumber).sort((a, b) => a - b)
        const reason = `A prazo: ${names.join(', ')} · ${sales.length === 1 ? 'venda' : 'vendas'} nº ${sales.join(', ')}`.slice(0, 255)
        const movement = await tx.cashMovement.create({ data: { sessionId: session.id, type: 'RECEBIMENTO', method, amount: total, reason } })
        const now = new Date()
        const upd = await tx.receivable.updateMany({
          where: { id: { in: ids }, userId, status: 'OPEN' },
          data: { status: 'PAID', paidAt: now, paidMethod: method, paidSessionId: session.id, paidMovementId: movement.id, paidOperatorName: session.operatorName },
        })
        if (upd.count !== ids.length) throw httpError(409, 'Uma das contas foi quitada em outro caixa. Atualize a lista.')
        return { total, names, sales, movement }
      })

      await pdvLog(request, {
        category: 'FINANCEIRO', action: 'RECEBIMENTO', amount: result.total, session,
        description: `Recebimento de conta a prazo: ${result.names.join(', ')} · ${result.sales.length === 1 ? 'venda' : 'vendas'} nº ${result.sales.join(', ')} · ${brl(result.total)} em ${METHOD_LABELS[method]}`,
      })
      return { paid: ids.length, total: result.total, method, movementId: result.movement.id }
    } catch (err) {
      if (err.statusCode) return reply.status(err.statusCode).send({ error: err.message })
      throw err
    }
  }
}
