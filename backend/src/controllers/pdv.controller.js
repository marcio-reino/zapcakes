import prisma from '../config/database.js'

export class PdvController {
  // Catálogo do PDV: produtos ativos com "Mostrar no PDV" ligado + categorias para o cadastro rápido
  async catalog(request) {
    const userId = request.user.id
    const [products, categories] = await Promise.all([
      prisma.product.findMany({
        where: { userId, active: true, pdvVisible: true },
        select: {
          id: true, name: true, price: true, imageUrl: true, categoryId: true,
          barcode: true, soldBy: true, scaleCode: true, stock: true,
          category: { select: { id: true, name: true } },
        },
        orderBy: { name: 'asc' },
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
