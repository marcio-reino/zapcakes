import { describe, it, expect } from 'vitest'
import { isValidGtin, parsePdvFields, duplicateFieldMessage } from './product-pdv.service.js'

describe('isValidGtin', () => {
  it('aceita EAN-13 e EAN-8 com dígito certo', () => {
    expect(isValidGtin('7890000000017')).toBe(true)
    expect(isValidGtin('2000001008508')).toBe(true)
    expect(isValidGtin('40224442')).toBe(true)
  })
  it('recusa dígito errado e tamanhos fora do padrão', () => {
    expect(isValidGtin('7890000000018')).toBe(false)
    expect(isValidGtin('2900000000090')).toBe(false)
    expect(isValidGtin('12345')).toBe(false)
  })
})

describe('parsePdvFields', () => {
  it('não mexe em campos que não vieram', () => {
    expect(parsePdvFields({ name: 'Bolo' })).toEqual({ data: {} })
  })

  it('normaliza os campos do PDV', () => {
    const { data } = parsePdvFields({
      pdvVisible: false, barcode: ' 7890000000017 ', soldBy: 'KG', scaleCode: '00012', costPrice: '4,50', stock: '10.5',
    })
    expect(data).toEqual({ pdvVisible: false, barcode: '7890000000017', soldBy: 'KG', scaleCode: '12', costPrice: 4.5, stock: 10.5 })
  })

  it('vazio limpa o campo', () => {
    expect(parsePdvFields({ barcode: '', scaleCode: '', costPrice: '', ncm: '' }).data)
      .toEqual({ barcode: null, scaleCode: null, costPrice: null, ncm: null })
  })

  it('aceita código interno não numérico ou de outro tamanho', () => {
    expect(parsePdvFields({ barcode: 'PAO-01' }).data.barcode).toBe('PAO-01')
    expect(parsePdvFields({ barcode: '12345' }).data.barcode).toBe('12345')
  })

  it('recusa GTIN com dígito errado e valores inválidos', () => {
    expect(parsePdvFields({ barcode: '7890000000018' }).error).toMatch(/último dígito/)
    expect(parsePdvFields({ soldBy: 'LITRO' }).error).toBe('Forma de venda inválida')
    expect(parsePdvFields({ scaleCode: '1234567' }).error).toBe('Código da balança inválido')
    expect(parsePdvFields({ costPrice: '-1' }).error).toBe('Preço de custo inválido')
    expect(parsePdvFields({ minStock: '-2' }).error).toBe('Estoque mínimo inválido')
    expect(parsePdvFields({ minStock: '5' }).data).toEqual({ minStock: 5 })
  })

  it('valida e limpa os dados fiscais', () => {
    expect(parsePdvFields({ ncm: '1905.90.90', cest: '17.062.00', cfop: '5102', fiscalOrigin: '0', taxSituation: '102', commercialUnit: 'kg' }).data)
      .toEqual({ ncm: '19059090', cest: '1706200', cfop: '5102', fiscalOrigin: 0, taxSituation: '102', commercialUnit: 'KG' })
    expect(parsePdvFields({ ncm: '1905' }).error).toBe('NCM inválido')
    expect(parsePdvFields({ fiscalOrigin: 9 }).error).toBe('Origem da mercadoria inválida')
  })
})

describe('duplicateFieldMessage', () => {
  it('traduz o erro de índice único', () => {
    expect(duplicateFieldMessage({ code: 'P2002', meta: { target: 'products_user_id_barcode_key' } })).toMatch(/código de barras/)
    expect(duplicateFieldMessage({ code: 'P2002', meta: { target: ['user_id', 'scale_code'] } })).toMatch(/balança/)
    expect(duplicateFieldMessage({ code: 'P2025' })).toBeNull()
  })
})
