import { describe, it, expect } from 'vitest'
import { parseReceiptSettings, presentReceiptSettings, storeUrlOf, RECEIPT_LINE_MAX, QR_TEXT_MAX } from './pdv-settings.service.js'

describe('textos do cupom', () => {
  it('limpa, corta em 48 caracteres e guarda vazio como null', () => {
    const data = parseReceiptSettings({
      receiptHeader: '  Rua das Flores,  123 	 Centro ',
      receiptFooter: ['Obrigado pela preferência!', '', 'x'.repeat(80)],
    })
    expect(data.receiptHeader).toBe('Rua das Flores, 123 Centro')
    expect(data.receiptFooter1).toBe('Obrigado pela preferência!')
    expect(data.receiptFooter2).toBeNull()
    expect(data.receiptFooter3).toHaveLength(RECEIPT_LINE_MAX)
  })

  it('quebras de linha viram espaço', () => {
    expect(parseReceiptSettings({ receiptHeader: 'Linha\nDois' }).receiptHeader).toBe('Linha Dois')
  })

  it('sem configuração devolve tudo vazio com o nome da empresa', () => {
    expect(presentReceiptSettings(null, 'Doces da Tereza')).toEqual({
      companyName: 'Doces da Tereza', receiptHeader: '', receiptFooter: ['', '', ''], qrEnabled: false, qrText: '', storeUrl: null, storeActive: false,
      orderShowPrices: false, orderQrEnabled: true,
    })
  })
})

describe('pedidos da confeitaria', () => {
  it('valores desligados e QR Code ligado de fábrica; só true liga os valores', () => {
    expect(parseReceiptSettings({}).orderShowPrices).toBe(false)
    expect(parseReceiptSettings({}).orderQrEnabled).toBe(true)
    expect(parseReceiptSettings({ orderShowPrices: 'true', orderQrEnabled: false })).toMatchObject({ orderShowPrices: false, orderQrEnabled: false })
  })
})

describe('QR Code da loja no cupom', () => {
  it('liga só com true e limpa o texto ao lado', () => {
    expect(parseReceiptSettings({ qrEnabled: 'true' }).qrEnabled).toBe(false)
    const data = parseReceiptSettings({ qrEnabled: true, qrText: '  Peça\n pela  loja ' + 'x'.repeat(200) })
    expect(data.qrEnabled).toBe(true)
    expect(data.qrText.startsWith('Peça pela loja x')).toBe(true)
    expect(data.qrText).toHaveLength(QR_TEXT_MAX)
  })

  it('monta o link da loja só quando há endereço', () => {
    expect(storeUrlOf('https://app.zapcakes.com/', 'doces-da-tereza')).toBe('https://app.zapcakes.com/loja/doces-da-tereza')
    expect(storeUrlOf('https://app.zapcakes.com', null)).toBeNull()
    expect(storeUrlOf(undefined, 'doces')).toBeNull()
  })

  it('devolve o link e se a loja está ativa', () => {
    const out = presentReceiptSettings({ qrEnabled: true, qrText: 'Peça online' }, 'Doces', { url: 'https://x/loja/d', active: true })
    expect(out).toMatchObject({ qrEnabled: true, qrText: 'Peça online', storeUrl: 'https://x/loja/d', storeActive: true })
  })
})
