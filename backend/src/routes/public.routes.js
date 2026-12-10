import prisma from '../config/database.js'
import { orderSummary, orderSummaryInclude } from '../services/order-summary.service.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Rotas públicas, sem login
export async function publicRoutes(app) {
  // Pedido pelo código público (UUID do QR Code da ficha impressa no PDV). Do cliente sai só o nome (sem telefone).
  // Os valores só saem se a confeitaria ligou "Mostrar os valores" nas configurações do PDV.
  app.get('/orders/:publicId', async (request, reply) => {
    const { publicId } = request.params
    if (!UUID.test(publicId || '')) return reply.status(404).send({ error: 'Pedido não encontrado' })
    const order = await prisma.order.findUnique({ where: { publicId }, include: orderSummaryInclude })
    if (!order) return reply.status(404).send({ error: 'Pedido não encontrado' })
    const [settings, user] = await Promise.all([
      prisma.pdvSettings.findUnique({ where: { userId: order.userId }, select: { orderShowPrices: true } }),
      prisma.user.findUnique({ where: { id: order.userId }, select: { name: true, account: { select: { companyName: true, logoUrl: true } } } }),
    ])
    reply.header('Cache-Control', 'no-store')
    reply.header('X-Robots-Tag', 'noindex')
    return {
      company: { name: user?.account?.companyName || user?.name || '', logoUrl: user?.account?.logoUrl || null },
      order: orderSummary(order, { prices: !!settings?.orderShowPrices, phone: false }),
    }
  })
}
