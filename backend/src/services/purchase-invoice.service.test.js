import { describe, it, expect } from 'vitest'
import {
  accessKeyCheckDigit, parseAccessKey, parseNfeXml, normalizeGtin, suggestSaleTax, stockFromItem, dateOnly,
} from './purchase-invoice.service.js'

// Chave fictícia: RJ, 11/2026, CNPJ 11222333000181, NF-e, série 1, número 1234
const BASE = '33' + '2611' + '11222333000181' + '55' + '001' + '000001234' + '1' + '12345678'
const KEY = BASE + accessKeyCheckDigit(BASE)

const XML = `<?xml version="1.0" encoding="UTF-8"?>
<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe" versao="4.00">
  <NFe><infNFe Id="NFe${KEY}" versao="4.00">
    <ide><cUF>33</cUF><mod>55</mod><serie>1</serie><nNF>1234</nNF><dhEmi>2026-11-24T10:00:00-03:00</dhEmi></ide>
    <emit><CNPJ>11222333000181</CNPJ><xNome>DISTRIBUIDORA EXEMPLO LTDA</xNome><xFant>EXEMPLO</xFant>
      <enderEmit><UF>RJ</UF></enderEmit><IE>12345678</IE></emit>
    <dest><CNPJ>99888777000166</CNPJ></dest>
    <det nItem="1"><prod><cProd>0001</cProd><cEAN>7891000100103</cEAN><xProd>REFRIGERANTE LATA 350ML</xProd>
      <NCM>22021000</NCM><CEST>0300700</CEST><CFOP>5405</CFOP><uCom>FD</uCom><qCom>2.0000</qCom><vUnCom>36.0000</vUnCom>
      <vProd>72.00</vProd><cEANTrib>7891000100110</cEANTrib><uTrib>UN</uTrib><qTrib>24.0000</qTrib></prod>
      <imposto><ICMS><ICMS60><orig>0</orig><CST>60</CST></ICMS60></ICMS></imposto></det>
    <det nItem="2"><prod><cProd>A-77</cProd><cEAN>SEM GTIN</cEAN><xProd>FARINHA DE TRIGO 5KG</xProd>
      <NCM>11010010</NCM><CFOP>5102</CFOP><uCom>UN</uCom><qCom>3</qCom><vUnCom>21.5</vUnCom><vProd>64.50</vProd>
      <cEANTrib>SEM GTIN</cEANTrib></prod>
      <imposto><ICMS><ICMSSN102><orig>0</orig><CSOSN>102</CSOSN></ICMSSN102></ICMS></imposto></det>
    <total><ICMSTot><vProd>136.50</vProd><vNF>140.00</vNF></ICMSTot></total>
    <cobr><dup><nDup>001</nDup><dVenc>2026-12-24</dVenc><vDup>70.00</vDup></dup>
      <dup><nDup>002</nDup><dVenc>2027-01-23</dVenc><vDup>70.00</vDup></dup></cobr>
  </infNFe></NFe>
  <protNFe><infProt><chNFe>${KEY}</chNFe></infProt></protNFe>
</nfeProc>`

describe('parseAccessKey', () => {
  it('lê os dados da chave', () => {
    expect(parseAccessKey(KEY.replace(/(\d{4})/g, '$1 '))).toEqual({
      key: KEY, uf: 'RJ', year: 2026, month: 11, document: '11222333000181',
      model: '55', modelName: 'NF-e', series: '1', number: '1234', emissionType: '1',
    })
  })
  it('recusa tamanho errado e dígito verificador errado', () => {
    expect(parseAccessKey('123').error).toMatch(/44/)
    const wrong = KEY.slice(0, 43) + ((Number(KEY[43]) + 1) % 10)
    expect(parseAccessKey(wrong).error).toMatch(/inválida/)
  })
})

describe('parseNfeXml', () => {
  const { data } = parseNfeXml(XML)

  it('lê cabeçalho, fornecedor e totais', () => {
    expect(data.accessKey).toBe(KEY)
    expect(data).toMatchObject({ model: '55', series: '1', number: '1234', issuedAt: '2026-11-24T10:00:00-03:00', recipientDocument: '99888777000166', totalProducts: 136.5, totalInvoice: 140 })
    expect(data.supplier).toEqual({ document: '11222333000181', name: 'DISTRIBUIDORA EXEMPLO LTDA', tradeName: 'EXEMPLO', stateReg: '12345678', uf: 'RJ' })
  })

  it('lê os itens com código do fornecedor, GTIN da unidade e da embalagem e impostos', () => {
    expect(data.items[0]).toMatchObject({
      itemNumber: 1, supplierCode: '0001', description: 'REFRIGERANTE LATA 350ML', gtin: '7891000100103', packGtin: '7891000100110',
      ncm: '22021000', cest: '0300700', cfop: '5405', unit: 'FD', quantity: 2, unitPrice: 36, total: 72,
      taxUnit: 'UN', taxQuantity: 24, origin: 0, taxSituation: '60',
    })
    expect(data.items[1]).toMatchObject({ supplierCode: 'A-77', gtin: null, packGtin: null, taxSituation: '102', quantity: 3 })
  })

  it('lê as duplicatas (vencimentos)', () => {
    expect(data.installments).toEqual([
      { number: '001', dueDate: '2026-12-24', amount: 70 },
      { number: '002', dueDate: '2027-01-23', amount: 70 },
    ])
  })

  it('aceita a NF-e sem o envelope nfeProc e com um item só', () => {
    const single = XML.replace(/<det nItem="2">[\s\S]*?<\/det>/, '').replace(/<\/?nfeProc[^>]*>/g, '').replace(/<protNFe>[\s\S]*<\/protNFe>/, '')
    const r = parseNfeXml(single)
    expect(r.data.items).toHaveLength(1)
    expect(r.data.accessKey).toBe(KEY)
  })

  it('recusa arquivo que não é NF-e', () => {
    expect(parseNfeXml('<pedido><id>1</id></pedido>').error).toMatch(/não é o XML/)
    expect(parseNfeXml('').error).toBeTruthy()
  })
})

describe('auxiliares', () => {
  it('normaliza GTIN', () => {
    expect(normalizeGtin('SEM GTIN')).toBeNull()
    expect(normalizeGtin(' 7891000100103 ')).toBe('7891000100103')
  })
  it('sugere CFOP/CSOSN de venda conforme a substituição tributária da compra', () => {
    expect(suggestSaleTax('60')).toEqual({ cfop: '5405', taxSituation: '500' })
    expect(suggestSaleTax('500')).toEqual({ cfop: '5405', taxSituation: '500' })
    expect(suggestSaleTax('102')).toEqual({ cfop: '5102', taxSituation: '102' })
    expect(suggestSaleTax(null)).toEqual({ cfop: '5102', taxSituation: '102' })
  })
  it('converte a quantidade da nota para o estoque', () => {
    expect(stockFromItem({ quantity: 2, unitPrice: 36, total: 72 }, 12)).toEqual({ quantity: 24, unitCost: 3 })
    expect(stockFromItem({ quantity: 3, unitPrice: 21.5, total: 64.5 })).toEqual({ quantity: 3, unitCost: 21.5 })
  })
  it('data sem fuso', () => {
    expect(dateOnly('2026-12-24').toISOString()).toBe('2026-12-24T12:00:00.000Z')
    expect(dateOnly('2026-11-24T21:36:42-03:00').toISOString().slice(0, 10)).toBe('2026-11-24')
    expect(dateOnly('24/12/2026')).toBeNull()
  })
})
