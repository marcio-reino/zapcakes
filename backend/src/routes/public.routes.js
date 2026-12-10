import prisma from '../config/database.js'
import { orderSummary, orderSummaryInclude } from '../services/order-summary.service.js'

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// O link do QR Code deixa de abrir 30 dias depois de o pedido ser entregue ou cancelado
const EXPIRE_MS = 30 * 24 * 60 * 60 * 1000

// Limite simples por IP (memória do processo): 60 consultas por minuto
const hits = new Map()
function tooMany(ip) {
  const now = Date.now()
  const h = hits.get(ip)
  if (!h || now - h.start > 60000) {
    hits.set(ip, { start: now, n: 1 })
    if (hits.size > 5000) for (const [k, v] of hits) if (now - v.start > 60000) hits.delete(k)
    return false
  }
  h.n += 1
  return h.n > 60
}

// Rotas públicas, sem login
export async function publicRoutes(app) {
  // Pedido pelo código público (UUID do QR Code da ficha impressa no PDV). Do cliente sai só o nome (sem telefone).
  // Os valores só saem se a confeitaria ligou "Mostrar os valores" nas configurações do PDV.
  app.get('/orders/:publicId', async (request, reply) => {
    const { publicId } = request.params
    reply.header('Cache-Control', 'no-store')
    reply.header('X-Robots-Tag', 'noindex')
    reply.header('Referrer-Policy', 'no-referrer')
    if (tooMany(request.ip)) return reply.status(429).send({ error: 'Muitas consultas seguidas. Espere um minuto.' })
    if (!UUID.test(publicId || '')) return reply.status(404).send({ error: 'Pedido não encontrado' })
    const order = await prisma.order.findUnique({ where: { publicId }, include: orderSummaryInclude })
    if (!order) return reply.status(404).send({ error: 'Pedido não encontrado' })
    if (['DELIVERED', 'CANCELLED'].includes(order.status) && Date.now() - new Date(order.updatedAt).getTime() > EXPIRE_MS) {
      return reply.status(410).send({ error: 'Este link expirou: o pedido foi finalizado há mais de 30 dias.' })
    }
    const [settings, user] = await Promise.all([
      prisma.pdvSettings.findUnique({ where: { userId: order.userId }, select: { orderShowPrices: true } }),
      prisma.user.findUnique({ where: { id: order.userId }, select: { name: true, account: { select: { companyName: true, logoUrl: true } } } }),
    ])
    return {
      company: { name: user?.account?.companyName || user?.name || '', logoUrl: user?.account?.logoUrl || null },
      order: orderSummary(order, { prices: !!settings?.orderShowPrices, phone: false, internal: false }),
    }
  })
}
