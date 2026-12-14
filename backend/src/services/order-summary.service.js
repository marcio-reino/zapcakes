import { randomUUID } from 'node:crypto'
import prisma from '../config/database.js'

// Resumo do pedido da confeitaria, usado no PDV e na página pública do pedido (link do QR Code da ficha impressa).
// Com prices: false, nenhum valor sai. Com phone: false, o telefone do cliente não sai (página pública do QR Code).

export const orderSummaryInclude = {
  items: {
    include: {
      product: { select: { name: true } },
      attachments: { select: { id: true, imageUrl: true, description: true } },
      additionals: { select: { id: true, description: true, quantity: true, price: true } },
    },
  },
  sale: { select: { number: true } }, // pedido feito numa venda do PDV ("Pedido para a confeitaria")
}

const num = (v) => (v === null || v === undefined ? null : Number(v))

// Com internal: false (página pública), não sai o id interno e o endereço só sai quando o pedido é para entrega.
export function orderSummary(o, { prices = false, phone = true, internal = true } = {}) {
  const out = {
    ...(internal ? { id: o.id } : {}),
    // Feito no PDV: número da venda (só no PDV; a página pública não mostra)
    ...(internal && o.sale ? { saleNumber: o.sale.number } : {}),
    publicId: o.publicId,
    number: o.orderNumber,
    status: o.status,
    createdAt: o.createdAt,
    customerName: o.customerName,
    ...(phone ? { customerPhone: o.customerPhone } : {}),
    deliveryType: o.deliveryType,
    deliveryAddress: internal || o.deliveryType === 'ENTREGA' ? o.deliveryAddress : null,
    estimatedDeliveryDate: o.estimatedDeliveryDate,
    notes: o.notes,
    items: o.items.map((i) => {
      const item = {
        id: i.id,
        name: i.product?.name || 'Produto',
        quantity: i.quantity,
        additionals: i.additionals.map((a) => ({ id: a.id, description: a.description, quantity: a.quantity, ...(prices ? { price: num(a.price) } : {}) })),
        attachments: i.attachments.map((a) => ({ id: a.id, imageUrl: a.imageUrl, description: a.description })),
      }
      if (prices) {
        const addons = i.additionals.reduce((t, a) => t + Number(a.price) * (a.quantity || 1), 0)
        item.price = num(i.price)
        item.total = Math.round((Number(i.price) + addons) * i.quantity * 100) / 100
      }
      return item
    }),
  }
  if (prices) {
    out.deliveryFee = num(o.deliveryFee)
    out.total = num(o.total)
    out.reservation = num(o.depositAmount ?? o.reservation)
  }
  return out
}

// Pedidos antigos não têm o código público (UUID): cria na hora, para o QR Code da ficha
export async function ensurePublicIds(orders) {
  for (const o of orders) {
    if (o.publicId) continue
    o.publicId = randomUUID()
    await prisma.order.update({ where: { id: o.id }, data: { publicId: o.publicId } })
  }
  return orders
}
