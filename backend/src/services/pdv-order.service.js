// "Pedido para a confeitaria": a venda do PDV também vira um pedido em Pedidos (painel da confeitaria)
// e aparece em "Meus pedidos" no site para o cliente.

const round2 = (v) => Math.round(Number(v) * 100) / 100
const qtyBr = (v) => Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 3 })

// Telefone sem o 55 do Brasil, só números (mesmo critério do login do cliente no site)
export function normalizePhone(p) {
  const digits = String(p || '').replace(/\D/g, '')
  return digits.startsWith('55') && digits.length > 11 ? digits.slice(2) : digits
}

export function isValidPhone(p) {
  const d = normalizePhone(p)
  return d.length === 10 || d.length === 11
}

// Dados do pedido vindos do PDV → { customerId, pickupDate, pickupTime, notes } ou { error }
export function parsePdvOrder(raw) {
  if (!raw) return { value: null }
  const customerId = Number(raw.customerId)
  if (!Number.isInteger(customerId) || customerId <= 0) return { error: 'Informe o cliente do pedido' }
  const pickupDate = raw.pickupDate ? String(raw.pickupDate) : null
  if (pickupDate && !/^\d{4}-\d{2}-\d{2}$/.test(pickupDate)) return { error: 'Data de retirada inválida' }
  const pickupTime = raw.pickupTime ? String(raw.pickupTime) : null
  if (pickupTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(pickupTime)) return { error: 'Hora de retirada inválida' }
  const notes = String(raw.notes || '').trim().slice(0, 1000) || null
  return { value: { customerId, pickupDate, pickupTime, notes } }
}

// Venda montada (buildSale) + pedido + cliente → dados do Order (sem userId e orderNumber)
export function orderDataFromSale(sale, order, customer, saleNumber) {
  const weighed = []
  const items = sale.items.map((it) => {
    // Pedido guarda quantidade inteira: item por quilo vai como 1 com o valor da pesagem
    if (it.soldBy === 'KG') {
      weighed.push(`${it.name}: ${qtyBr(it.quantity)} kg`)
      return { productId: it.productId, quantity: 1, price: round2(it.total) }
    }
    return { productId: it.productId, quantity: Number(it.quantity), price: round2(it.unitPrice) }
  })

  let estimatedDeliveryDate = null
  if (order.pickupDate) {
    const [y, m, d] = order.pickupDate.split('-')
    estimatedDeliveryDate = `${d}/${m}/${y}${order.pickupTime ? ` às ${order.pickupTime}` : ''}`
  }

  const notes = [order.notes, weighed.length ? `Pesados no PDV: ${weighed.join('; ')}` : null].filter(Boolean).join('\n') || null
  return {
    customerId: customer.id,
    customerName: customer.name,
    customerPhone: customer.phone || '',
    status: 'CONFIRMED',
    paymentConfirmed: true,
    total: round2(sale.total),
    deliveryType: 'RETIRADA',
    estimatedDeliveryDate,
    notes,
    internalNotes: `Pedido feito no PDV · venda nº ${saleNumber} · pago no caixa`,
    items,
  }
}
