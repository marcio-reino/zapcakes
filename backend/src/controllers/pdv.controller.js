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
}
