import { describe, it, expect } from 'vitest'
import { parseReceiptSettings, presentReceiptSettings, RECEIPT_LINE_MAX } from './pdv-settings.service.js'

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
    expect(presentReceiptSettings(null, 'Doces da Tereza')).toEqual({ companyName: 'Doces da Tereza', receiptHeader: '', receiptFooter: ['', '', ''] })
  })
})
