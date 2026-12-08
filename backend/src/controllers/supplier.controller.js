import prisma from '../config/database.js'
import { parseSupplier } from '../services/supplier.service.js'
import { pdvLog } from '../services/pdv-log.service.js'

const round2 = (v) => Math.round(Number(v) * 100) / 100

const DUPLICATE = 'Já existe um fornecedor com este CNPJ/CPF'

// Cadastro de fornecedores do PDV. Também são criados sozinhos ao lançar uma nota de entrada.
export class SupplierController {
  // Todos os fornecedores com o resumo de compras (a busca por nome/CNPJ é feita na tela)
  async list(request) {
    const userId = request.user.id
    const [suppliers, invoices, openInstallments] = await Promise.all([
      prisma.supplier.findMany({
        where: { userId },
        include: { _count: { select: { invoices: true, items: true } } },
        orderBy: { name: 'asc' },
      }),
      prisma.purchaseInvoice.groupBy({
        by: ['supplierId'],
        where: { userId, supplierId: { not: null } },
        _max: { entryDate: true },
        _sum: { totalInvoice: true },
      }),
      prisma.payableInstallment.findMany({
        where: { userId, status: 'OPEN', invoice: { supplierId: { not: null } } },
        select: { amount: true, invoice: { select: { supplierId: true } } },
      }),
    ])

    const bySupplier = new Map(invoices.map((g) => [g.supplierId, g]))
    const openBySupplier = new Map()
    for (const p of openInstallments) {
      const id = p.invoice.supplierId
      openBySupplier.set(id, (openBySupplier.get(id) || 0) + Number(p.amount))
    }

    return suppliers.map(({ _count, ...s }) => ({
      ...s,
      invoiceCount: _count.invoices,
      linkedItems: _count.items,
      lastPurchaseAt: bySupplier.get(s.id)?._max.entryDate || null,
      totalPurchased: round2(bySupplier.get(s.id)?._sum.totalInvoice || 0),
      openAmount: round2(openBySupplier.get(s.id) || 0),
    }))
  }

  async create(request, reply) {
    const parsed = parseSupplier(request.body)
    if (parsed.error) return reply.status(400).send({ error: parsed.error })
    try {
      const supplier = await prisma.supplier.create({ data: { userId: request.user.id, ...parsed.data } })
      await pdvLog(request, { category: 'CADASTRO', action: 'FORNECEDOR_NOVO', description: `Fornecedor cadastrado: ${supplier.tradeName || supplier.name}` })
      return reply.status(201).send(supplier)
    } catch (err) {
      if (err.code === 'P2002') return reply.status(409).send({ error: DUPLICATE })
      throw err
    }
  }

  async update(request, reply) {
    const userId = request.user.id
    const id = Number(request.params.id)
    const current = await prisma.supplier.findFirst({ where: { id, userId }, select: { id: true } })
    if (!current) return reply.status(404).send({ error: 'Fornecedor não encontrado' })
    const parsed = parseSupplier(request.body)
    if (parsed.error) return reply.status(400).send({ error: parsed.error })
    try {
      const saved = await prisma.supplier.update({ where: { id }, data: parsed.data })
      await pdvLog(request, { category: 'CADASTRO', action: 'FORNECEDOR_EDITADO', description: `Fornecedor editado: ${saved.tradeName || saved.name}` })
      return saved
    } catch (err) {
      if (err.code === 'P2002') return reply.status(409).send({ error: DUPLICATE })
      throw err
    }
  }
}
