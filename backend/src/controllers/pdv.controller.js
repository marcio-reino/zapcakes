import prisma from '../config/database.js'
import { pdvLog } from '../services/pdv-log.service.js'

export class PdvController {
  // Catálogo do PDV: produtos ativos com "Mostrar no PDV" ligado + categorias para o cadastro rápido
  async catalog(request) {
    const userId = request.user.id
    const [products, categories] = await Promise.all([
      prisma.product.findMany({
        where: { userId, active: true, pdvVisible: true },
        select: {
          id: true, name: true, price: true, imageUrl: true, categoryId: true,
          barcode: true, soldBy: true, scaleCode: true, stock: true, pdvSort: true, ncm: true,
          category: { select: { id: true, name: true } },
        },
        // Ordem escolhida no PDV (botão Ordenar) primeiro; os sem posição depois, por nome
        orderBy: [{ pdvSort: { sort: 'asc', nulls: 'last' } }, { name: 'asc' }],
      }),
      prisma.category.findMany({
        where: { userId, active: true },
        select: { id: true, name: true },
        orderBy: { name: 'asc' },
      }),
    ])
    return {
      products: products.map((p) => ({ ...p, price: Number(p.price), stock: p.stock === null ? null : Number(p.stock) })),
      categories,
    }
  }

  // Nova ordem dos produtos de uma categoria (botão Ordenar): { productIds: [primeiro, segundo, ...] }
  async saveOrder(request, reply) {
    const userId = request.user.id
    const ids = Array.isArray(request.body?.productIds) ? request.body.productIds.map(Number) : []
    if (!ids.length || ids.length > 500 || ids.some((id) => !Number.isInteger(id)) || new Set(ids).size !== ids.length) {
      return reply.status(400).send({ error: 'Lista de produtos inválida' })
    }
    const owned = await prisma.product.count({ where: { userId, id: { in: ids } } })
    if (owned !== ids.length) return reply.status(400).send({ error: 'Produto não encontrado' })
    await prisma.$transaction(ids.map((id, idx) => prisma.product.update({ where: { id }, data: { pdvSort: idx + 1 } })))
    await pdvLog(request, { category: 'CADASTRO', action: 'ORDEM_PRODUTOS', description: `Ordem dos produtos alterada (${ids.length} produtos)` })
    return { ok: true }
  }

  // Quantas vezes cada produto saiu nas vendas do PDV (para "Mais vendidos primeiro")
  async salesRank(request) {
    const userId = request.user.id
    const since = new Date(Date.now() - 90 * 86400000)
    const rows = await prisma.saleItem.groupBy({
      by: ['productId'],
      where: { productId: { not: null }, sale: { userId, status: 'COMPLETED', soldAt: { gte: since } } },
      _count: { _all: true },
      _sum: { quantity: true },
    })
    return rows.map((r) => ({ productId: r.productId, times: r._count._all, quantity: Number(r._sum.quantity || 0) }))
  }

  // Cadastro geral de produtos (tela "Produtos" do PDV): todos, inclusive os fora do PDV e inativos,
  // com os dados de venda, estoque, fiscais e os fornecedores ligados a cada um
  async products(request) {
    const userId = request.user.id
    const products = await prisma.product.findMany({
      where: { userId },
      select: {
        id: true, name: true, price: true, costPrice: true, imageUrl: true, active: true, pdvVisible: true,
        soldBy: true, barcode: true, scaleCode: true, stock: true, minStock: true,
        ncm: true, cest: true, cfop: true, fiscalOrigin: true, taxSituation: true, commercialUnit: true,
        categoryId: true, updatedAt: true,
        category: { select: { id: true, name: true } },
        supplierItems: { select: { supplier: { select: { id: true, name: true, tradeName: true } } } },
      },
      orderBy: { name: 'asc' },
    })
    const dec = (v) => (v === null || v === undefined ? null : Number(v))
    return products.map(({ supplierItems, ...p }) => ({
      ...p,
      price: Number(p.price),
      costPrice: dec(p.costPrice),
      stock: dec(p.stock),
      minStock: dec(p.minStock),
      suppliers: [...new Map(supplierItems.map((i) => [i.supplier.id, i.supplier.tradeName || i.supplier.name])).values()],
    }))
  }
}
