import { describe, it, expect } from 'vitest'
import { buildSale, summarizeSession, parseCounted, parseCustomerDocument } from './pdv-sale.service.js'

const products = new Map([
  [1, { id: 1, name: 'Refrigerante lata', soldBy: 'UNIT', barcode: '7890000000017', ncm: '22021000', cfop: '5405', taxSituation: '500', fiscalOrigin: 0 }],
  [2, { id: 2, name: 'Pão francês', soldBy: 'KG', scaleCode: '1' }],
])

describe('buildSale', () => {
  it('calcula itens, desconto, troco e códigos fiscais', () => {
    const { data, error } = buildSale({
      items: [{ productId: 1, quantity: 2, unitPrice: 6 }, { productId: 2, quantity: 0.512, unitPrice: 16.9, total: 8.65 }],
      discount: 0.65,
      payments: [{ method: 'PIX', amount: 10 }, { method: 'CASH', amount: 20 }],
      customerDocument: '529.982.247-25',
    }, products)
    expect(error).toBeUndefined()
    expect(data.items[0]).toMatchObject({ name: 'Refrigerante lata', total: 12, ncm: '22021000', cfop: '5405', commercialUnit: 'UN' })
    expect(data.items[1]).toMatchObject({ soldBy: 'KG', quantity: 0.512, total: 8.65, commercialUnit: 'KG' })
    expect(data).toMatchObject({ subtotal: 20.65, discount: 0.65, total: 20, paid: 30, change: 10, customerDocument: '52998224725' })
    expect(data.payments.map((p) => p.fiscalCode)).toEqual(['17', '01'])
  })

  it('recalcula o total do item quando o enviado não bate', () => {
    const { data } = buildSale({ items: [{ productId: 1, quantity: 1, unitPrice: 6, total: 60 }], payments: [{ method: 'CASH', amount: 6 }] }, products)
    expect(data.items[0].total).toBe(6)
  })

  it('recusa venda inválida', () => {
    const pay = [{ method: 'CASH', amount: 100 }]
    expect(buildSale({ items: [], payments: pay }, products).error).toMatch(/itens/)
    expect(buildSale({ items: [{ productId: 9, quantity: 1, unitPrice: 1 }], payments: pay }, products).error).toMatch(/não encontrado/)
    expect(buildSale({ items: [{ productId: 1, quantity: 1.5, unitPrice: 6 }], payments: pay }, products).error).toMatch(/Quantidade/)
    expect(buildSale({ items: [{ productId: 1, quantity: 1, unitPrice: 6 }], payments: [{ method: 'CASH', amount: 5 }] }, products).error).toMatch(/não cobre/)
    expect(buildSale({ items: [{ productId: 1, quantity: 1, unitPrice: 6 }], payments: [{ method: 'DEBIT', amount: 10 }] }, products).error).toMatch(/só dinheiro/)
    expect(buildSale({ items: [{ productId: 1, quantity: 1, unitPrice: 6 }], payments: [{ method: 'BOLETO', amount: 6 }] }, products).error).toMatch(/Forma/)
    expect(buildSale({ items: [{ productId: 1, quantity: 1, unitPrice: 6 }], discount: 7, payments: pay }, products).error).toMatch(/Desconto/)
    expect(buildSale({ items: [{ productId: 1, quantity: 1, unitPrice: 6 }], payments: pay, customerDocument: '111.111.111-11' }, products).error).toMatch(/CPF/)
  })
})

describe('parseCustomerDocument', () => {
  it('aceita CPF e CNPJ válidos e vazio', () => {
    expect(parseCustomerDocument('529.982.247-25').value).toBe('52998224725')
    expect(parseCustomerDocument('11.222.333/0001-81').value).toBe('11222333000181')
    expect(parseCustomerDocument('').value).toBeNull()
  })
  it('recusa documento inválido', () => {
    expect(parseCustomerDocument('52998224724').error).toBeTruthy()
    expect(parseCustomerDocument('11222333000180').error).toBeTruthy()
    expect(parseCustomerDocument('123').error).toBeTruthy()
  })
})

describe('summarizeSession', () => {
  it('calcula o esperado: dinheiro sem troco, com sangria e suprimento; ignora canceladas', () => {
    const sales = [
      { status: 'COMPLETED', total: 20, discount: 0.65, change: 10, payments: [{ method: 'PIX', amount: 10 }, { method: 'CASH', amount: 20 }] },
      { status: 'COMPLETED', total: 15, discount: 0, change: 0, payments: [{ method: 'DEBIT', amount: 15 }] },
      { status: 'CANCELLED', total: 99, discount: 0, change: 0, payments: [{ method: 'CASH', amount: 99 }] },
    ]
    const movements = [{ type: 'SANGRIA', amount: 50 }, { type: 'SUPRIMENTO', amount: 20 }]
    const s = summarizeSession({ openingAmount: 150 }, sales, movements)
    expect(s).toMatchObject({ salesCount: 2, cancelledCount: 1, totalSold: 35, discounts: 0.65, averageTicket: 17.5, sangrias: 50, suprimentos: 20 })
    expect(s.byMethod).toEqual({ CASH: 10, PIX: 10, DEBIT: 15, CREDIT: 0, TERM: 0 })
    expect(s.expected).toEqual({ CASH: 130, PIX: 10, DEBIT: 15, CREDIT: 0 })
  })

  it('a prazo não entra na conferência; recebimento de conta a prazo entra na forma em que foi pago', () => {
    const sales = [
      { status: 'COMPLETED', total: 100, discount: 0, change: 0, payments: [{ method: 'CASH', amount: 40 }, { method: 'TERM', amount: 60 }] },
    ]
    const movements = [{ type: 'RECEBIMENTO', method: 'PIX', amount: 25 }, { type: 'RECEBIMENTO', method: 'CASH', amount: 10 }]
    const s = summarizeSession({ openingAmount: 0 }, sales, movements)
    expect(s.byMethod.TERM).toBe(60)
    expect(s.received).toEqual({ CASH: 10, PIX: 25, DEBIT: 0, CREDIT: 0 })
    expect(s.receivedTotal).toBe(35)
    expect(s.expected).toEqual({ CASH: 50, PIX: 25, DEBIT: 0, CREDIT: 0 })
  })
})

describe('venda a prazo', () => {
  const products = new Map([[1, { id: 1, name: 'Bolo', soldBy: 'UNIT' }]])
  const items = [{ productId: 1, quantity: 1, unitPrice: 100, total: 100 }]
  it('aceita parte a prazo e o resto em dinheiro, com o código fiscal 05', () => {
    const r = buildSale({ items, payments: [{ method: 'TERM', amount: 70 }, { method: 'CASH', amount: 30 }] }, products)
    expect(r.error).toBeUndefined()
    expect(r.data.payments.find((p) => p.method === 'TERM').fiscalCode).toBe('05')
  })
  it('recusa dois pagamentos a prazo e a prazo acima do total', () => {
    expect(buildSale({ items, payments: [{ method: 'TERM', amount: 50 }, { method: 'TERM', amount: 50 }] }, products).error).toBeTruthy()
    expect(buildSale({ items, payments: [{ method: 'TERM', amount: 120 }] }, products).error).toBeTruthy()
  })
  it('na conferência do fechamento não se conta a prazo', () => {
    expect(parseCounted({ CASH: 1, PIX: 0, DEBIT: 0, CREDIT: 0 }).value).toEqual({ CASH: 1, PIX: 0, DEBIT: 0, CREDIT: 0 })
  })
})

describe('parseCounted', () => {
  it('exige todas as formas', () => {
    expect(parseCounted({ CASH: 130, PIX: 10, DEBIT: 15, CREDIT: 0 }).value).toEqual({ CASH: 130, PIX: 10, DEBIT: 15, CREDIT: 0 })
    expect(parseCounted({ CASH: 130 }).error).toBeTruthy()
  })
})
