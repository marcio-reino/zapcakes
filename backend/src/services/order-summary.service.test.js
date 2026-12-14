import { describe, it, expect, vi } from 'vitest'

vi.mock('../config/database.js', () => ({ default: {} }))
const { orderSummary } = await import('./order-summary.service.js')

const order = {
  id: 35, publicId: 'abc', orderNumber: 17, status: 'CONFIRMED', createdAt: new Date('2026-12-10T12:00:00Z'),
  customerName: 'Maria', customerPhone: '21999990000', deliveryType: 'RETIRADA', deliveryAddress: 'Rua X, 1',
  estimatedDeliveryDate: '10/12/2026', notes: null, total: 168, deliveryFee: null, reservation: 84, depositAmount: null,
  items: [{ id: 1, quantity: 1, price: 120, product: { name: 'Bolo' }, attachments: [], additionals: [{ id: 9, description: 'Topo', quantity: 1, price: 10 }] }],
}

describe('resumo do pedido da confeitaria', () => {
  it('no PDV traz id, telefone e valores', () => {
    const o = orderSummary(order, { prices: true })
    expect(o).toMatchObject({ id: 35, customerPhone: '21999990000', total: 168, reservation: 84 })
    expect(o.items[0].total).toBe(130)
  })
  it('na página pública não traz id, telefone, valores nem endereço de retirada', () => {
    const o = orderSummary(order, { prices: false, phone: false, internal: false })
    expect(o.id).toBeUndefined()
    expect(o.customerPhone).toBeUndefined()
    expect(o.total).toBeUndefined()
    expect(o.items[0].total).toBeUndefined()
    expect(o.deliveryAddress).toBeNull()
    expect(orderSummary({ ...order, deliveryType: 'ENTREGA' }, { internal: false }).deliveryAddress).toBe('Rua X, 1')
  })
  it('pedido feito no PDV traz o número da venda só no PDV', () => {
    const fromPdv = { ...order, sale: { number: 184 } }
    expect(orderSummary(fromPdv).saleNumber).toBe(184)
    expect(orderSummary(fromPdv, { internal: false }).saleNumber).toBeUndefined()
    expect(orderSummary(order).saleNumber).toBeUndefined()
  })
})
