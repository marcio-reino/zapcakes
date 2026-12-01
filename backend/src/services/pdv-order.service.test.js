import { describe, it, expect } from 'vitest'
import { normalizePhone, isValidPhone, parsePdvOrder, orderDataFromSale } from './pdv-order.service.js'

describe('telefone', () => {
  it('normaliza e valida', () => {
    expect(normalizePhone('+55 (21) 99999-8888')).toBe('21999998888')
    expect(normalizePhone('(21) 3333-4444')).toBe('2133334444')
    expect(isValidPhone('21999998888')).toBe(true)
    expect(isValidPhone('2133334444')).toBe(true)
    expect(isValidPhone('99998888')).toBe(false)
  })
})

describe('parsePdvOrder', () => {
  it('sem pedido', () => expect(parsePdvOrder(undefined)).toEqual({ value: null }))
  it('valida cliente, data e hora', () => {
    expect(parsePdvOrder({}).error).toMatch(/cliente/)
    expect(parsePdvOrder({ customerId: 3, pickupDate: '05/12/2026' }).error).toMatch(/Data/)
    expect(parsePdvOrder({ customerId: 3, pickupTime: '25:00' }).error).toMatch(/Hora/)
    expect(parsePdvOrder({ customerId: '3', pickupDate: '2026-12-05', pickupTime: '15:30', notes: '  Escrever Parabéns  ' }).value)
      .toEqual({ customerId: 3, pickupDate: '2026-12-05', pickupTime: '15:30', notes: 'Escrever Parabéns' })
  })
})

describe('orderDataFromSale', () => {
  const sale = {
    total: 47.4,
    items: [
      { productId: 1, name: 'Bolo de chocolate', soldBy: 'UNIT', quantity: 2, unitPrice: 20, total: 40 },
      { productId: 2, name: 'Pão de queijo', soldBy: 'KG', quantity: 0.35, unitPrice: 24, total: 8.4 },
    ],
  }
  const customer = { id: 9, name: 'Ana', phone: '21999998888' }

  it('monta o pedido confirmado e pago, com itens e retirada', () => {
    const data = orderDataFromSale(sale, { pickupDate: '2026-12-05', pickupTime: '15:30', notes: 'Escrever Parabéns' }, customer, 12)
    expect(data).toMatchObject({
      customerId: 9, customerName: 'Ana', customerPhone: '21999998888', status: 'CONFIRMED', paymentConfirmed: true,
      total: 47.4, deliveryType: 'RETIRADA', estimatedDeliveryDate: '05/12/2026 às 15:30',
    })
    expect(data.items).toEqual([
      { productId: 1, quantity: 2, price: 20 },
      { productId: 2, quantity: 1, price: 8.4 },
    ])
    expect(data.notes).toBe('Escrever Parabéns\nPesados no PDV: Pão de queijo: 0,35 kg')
    expect(data.internalNotes).toMatch(/venda nº 12/)
  })

  it('sem data, sem observação e cliente sem telefone', () => {
    const data = orderDataFromSale({ total: 40, items: [sale.items[0]] }, { pickupDate: null, pickupTime: null, notes: null }, { id: 1, name: 'B', phone: null }, 1)
    expect(data).toMatchObject({ estimatedDeliveryDate: null, notes: null, customerPhone: '' })
  })
})
