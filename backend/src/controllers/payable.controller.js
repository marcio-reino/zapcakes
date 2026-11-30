import prisma from '../config/database.js'
import { spTodayYmd, summarize, ymdOf, dateFromYmd, classifyDue, describeDue } from '../services/payable.service.js'

const isYmd = (v) => /^\d{4}-\d{2}-\d{2}$/.test(String(v || '')) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`))

const include = {
  invoice: {
    select: {
      id: true, number: true, series: true, supplierName: true, entryDate: true, totalInvoice: true,
      supplier: { select: { name: true, tradeName: true } },
      _count: { select: { installments: true } },
    },
  },
}

function present(p, today) {
  const dueDate = ymdOf(p.dueDate)
  return {
    id: p.id,
    number: p.number,
    dueDate,
    amount: Number(p.amount),
    status: p.status,
    paidAt: p.paidAt,
    due: p.status === 'OPEN' ? classifyDue(dueDate, today) : null,
    dueText: p.status === 'OPEN' ? describeDue(dueDate, today) : null,
    invoice: {
      id: p.invoice.id,
      number: p.invoice.number,
      series: p.invoice.series,
      supplier: p.invoice.supplier?.tradeName || p.invoice.supplier?.name || p.invoice.supplierName || 'Fornecedor',
      installments: p.invoice._count.installments,
      totalInvoice: Number(p.invoice.totalInvoice),
    },
  }
}

async function ownInstallment(userId, id) {
  return prisma.payableInstallment.findFirst({ where: { id: Number(id), userId } })
}

export class PayableController {
  // Resumo para o aviso no topo do PDV
  async summary(request) {
    const open = await prisma.payableInstallment.findMany({
      where: { userId: request.user.id, status: 'OPEN' },
      select: { id: true, dueDate: true, amount: true },
      orderBy: { dueDate: 'asc' },
    })
    return summarize(open, spTodayYmd())
  }

  // Lista: abertas (todas, por vencimento) ou pagas (as mais recentes)
  async list(request) {
    const status = request.query?.status === 'PAID' ? 'PAID' : 'OPEN'
    const today = spTodayYmd()
    const list = await prisma.payableInstallment.findMany({
      where: { userId: request.user.id, status },
      include,
      orderBy: status === 'OPEN' ? [{ dueDate: 'asc' }, { id: 'asc' }] : [{ paidAt: 'desc' }],
      take: status === 'OPEN' ? 500 : 100,
    })
    return list.map((p) => present(p, today))
  }

  async pay(request, reply) {
    const p = await ownInstallment(request.user.id, request.params.id)
    if (!p) return reply.status(404).send({ error: 'Conta não encontrada' })
    if (p.status !== 'OPEN') return reply.status(409).send({ error: 'Esta conta não está em aberto' })
    const paidYmd = request.body?.paidAt || spTodayYmd()
    if (!isYmd(paidYmd)) return reply.status(400).send({ error: 'Data de pagamento inválida' })
    if (paidYmd > spTodayYmd()) return reply.status(400).send({ error: 'A data de pagamento não pode ser no futuro' })
    const updated = await prisma.payableInstallment.update({
      where: { id: p.id },
      data: { status: 'PAID', paidAt: new Date(`${paidYmd}T12:00:00.000Z`) },
      include,
    })
    return present(updated, spTodayYmd())
  }

  async reopen(request, reply) {
    const p = await ownInstallment(request.user.id, request.params.id)
    if (!p) return reply.status(404).send({ error: 'Conta não encontrada' })
    if (p.status !== 'PAID') return reply.status(409).send({ error: 'Esta conta não está paga' })
    const updated = await prisma.payableInstallment.update({ where: { id: p.id }, data: { status: 'OPEN', paidAt: null }, include })
    return present(updated, spTodayYmd())
  }

  // Ajuste de vencimento ou valor (ex.: fornecedor prorrogou o boleto)
  async update(request, reply) {
    const p = await ownInstallment(request.user.id, request.params.id)
    if (!p) return reply.status(404).send({ error: 'Conta não encontrada' })
    if (p.status !== 'OPEN') return reply.status(409).send({ error: 'Só dá para alterar conta em aberto' })
    const data = {}
    if (request.body?.dueDate !== undefined) {
      if (!isYmd(request.body.dueDate)) return reply.status(400).send({ error: 'Vencimento inválido' })
      data.dueDate = dateFromYmd(request.body.dueDate)
    }
    if (request.body?.amount !== undefined) {
      const amount = Math.round(Number(request.body.amount) * 100) / 100
      if (!(amount > 0)) return reply.status(400).send({ error: 'Valor inválido' })
      data.amount = amount
    }
    const updated = await prisma.payableInstallment.update({ where: { id: p.id }, data, include })
    return present(updated, spTodayYmd())
  }
}
