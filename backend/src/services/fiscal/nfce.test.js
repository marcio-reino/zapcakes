import { describe, it, expect } from 'vitest'
import { buildNfceDocument, getFiscalProvider } from './nfce.js'

describe('buildNfceDocument', () => {
  const sale = {
    soldAt: '2026-11-30T15:00:00.000Z', total: 20, discount: 0.65, change: 10, customerDocument: '52998224725',
    items: [
      { productId: 1, name: 'Refrigerante lata', soldBy: 'UNIT', quantity: 2, unitPrice: 6, total: 12, barcode: '7890000000017', ncm: '22021000', cfop: '5405', taxSituation: '500', fiscalOrigin: 0, commercialUnit: 'UN' },
      { productId: 2, name: 'Pão francês', soldBy: 'KG', quantity: 0.512, unitPrice: 16.9, total: 8.65, barcode: null },
    ],
    payments: [{ fiscalCode: '17', amount: 10 }, { fiscalCode: '01', amount: 20 }],
  }

  it('monta itens, cliente e pagamentos no formato da NFC-e', () => {
    const d = buildNfceDocument(sale)
    expect(d.customer).toEqual({ cpf: '52998224725' })
    expect(d.items[0]).toMatchObject({ gtin: '7890000000017', ncm: '22021000', cfop: '5405', unit: 'UN', taxSituation: '500', origin: 0 })
    expect(d.items[1]).toMatchObject({ gtin: 'SEM GTIN', unit: 'KG', quantity: 0.512 })
    expect(d.payments).toEqual([{ tPag: '17', amount: 10 }, { tPag: '01', amount: 20 }])
  })

  it('lista o que falta para emitir', () => {
    const d = buildNfceDocument(sale)
    expect(d.ready).toBe(false)
    expect(d.missing).toEqual([
      'Item 2 (Pão francês): sem NCM', 'Item 2 (Pão francês): sem CFOP',
      'Item 2 (Pão francês): sem CST/CSOSN', 'Item 2 (Pão francês): sem origem',
    ])
  })

  it('ainda sem provedor configurado', () => {
    expect(getFiscalProvider()).toBeNull()
  })
})
