import { XMLParser } from 'fast-xml-parser'

// ---------------------------------------------------------------------------
// Chave de acesso (44 dígitos): UF(2) AAMM(4) CNPJ(14) modelo(2) série(3) número(9) tpEmis(1) código(8) DV(1)
// ---------------------------------------------------------------------------

const UF_CODES = {
  11: 'RO', 12: 'AC', 13: 'AM', 14: 'RR', 15: 'PA', 16: 'AP', 17: 'TO', 21: 'MA', 22: 'PI', 23: 'CE', 24: 'RN',
  25: 'PB', 26: 'PE', 27: 'AL', 28: 'SE', 29: 'BA', 31: 'MG', 32: 'ES', 33: 'RJ', 35: 'SP', 41: 'PR', 42: 'SC',
  43: 'RS', 50: 'MS', 51: 'MT', 52: 'GO', 53: 'DF',
}

export function accessKeyCheckDigit(first43) {
  let weight = 2
  let sum = 0
  for (let i = first43.length - 1; i >= 0; i--) {
    sum += Number(first43[i]) * weight
    weight = weight === 9 ? 2 : weight + 1
  }
  const rest = sum % 11
  return rest < 2 ? 0 : 11 - rest
}

export function parseAccessKey(raw) {
  const key = String(raw || '').replace(/\D/g, '')
  if (key.length !== 44) return { error: 'A chave de acesso tem 44 números' }
  if (accessKeyCheckDigit(key.slice(0, 43)) !== Number(key[43])) return { error: 'Chave de acesso inválida: confira os números' }
  const uf = UF_CODES[Number(key.slice(0, 2))]
  if (!uf) return { error: 'Chave de acesso inválida: estado desconhecido' }
  const model = key.slice(20, 22)
  return {
    key,
    uf,
    year: 2000 + Number(key.slice(2, 4)),
    month: Number(key.slice(4, 6)),
    document: key.slice(6, 20),
    model,
    modelName: model === '65' ? 'NFC-e' : model === '55' ? 'NF-e' : `Modelo ${model}`,
    series: String(Number(key.slice(22, 25))),
    number: String(Number(key.slice(25, 34))),
    emissionType: key[34],
  }
}

// ---------------------------------------------------------------------------
// XML da NF-e / NFC-e (com ou sem o envelope nfeProc)
// ---------------------------------------------------------------------------

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseTagValue: false, // mantém "0001", "05" etc. como texto
  removeNSPrefix: true,
  isArray: (name) => ['det', 'dup', 'detPag'].includes(name),
})

const num = (v) => {
  const n = Number(String(v ?? '').replace(',', '.'))
  return Number.isFinite(n) ? n : 0
}
const str = (v) => (v === undefined || v === null ? null : String(v).trim() || null)

// "SEM GTIN" e vazios viram null
export function normalizeGtin(v) {
  const s = str(v)
  if (!s || /sem\s*gtin/i.test(s)) return null
  return s.replace(/\s/g, '')
}

// ICMS vem num grupo com nome variável (ICMS00, ICMS60, ICMSSN102...): pega origem e CST/CSOSN
function readIcms(imposto) {
  const icms = imposto?.ICMS
  if (!icms || typeof icms !== 'object') return { origin: null, taxSituation: null }
  const group = Object.values(icms).find((g) => g && typeof g === 'object') || {}
  return {
    origin: str(group.orig) !== null ? Number(group.orig) : null,
    taxSituation: str(group.CSOSN) || str(group.CST),
  }
}

export function parseNfeXml(xmlText) {
  let doc
  try {
    doc = parser.parse(String(xmlText || ''))
  } catch {
    return { error: 'Arquivo XML inválido' }
  }
  const nfe = doc?.nfeProc?.NFe || doc?.NFe
  const inf = nfe?.infNFe
  if (!inf) return { error: 'Este arquivo não é o XML de uma nota fiscal (NF-e)' }

  const accessKey = String(inf['@_Id'] || '').replace(/\D/g, '') || str(doc?.nfeProc?.protNFe?.infProt?.chNFe)
  const ide = inf.ide || {}
  const emit = inf.emit || {}
  const tot = inf.total?.ICMSTot || {}

  const items = (inf.det || []).map((det) => {
    const p = det.prod || {}
    const icms = readIcms(det.imposto)
    return {
      itemNumber: Number(det['@_nItem']) || 0,
      supplierCode: str(p.cProd),
      description: str(p.xProd) || 'Item sem descrição',
      gtin: normalizeGtin(p.cEAN),
      packGtin: normalizeGtin(p.cEANTrib),
      ncm: str(p.NCM),
      cest: str(p.CEST),
      cfop: str(p.CFOP),
      unit: (str(p.uCom) || 'UN').toUpperCase().slice(0, 6),
      quantity: num(p.qCom),
      unitPrice: num(p.vUnCom),
      total: num(p.vProd),
      taxUnit: str(p.uTrib)?.toUpperCase().slice(0, 6) || null,
      taxQuantity: num(p.qTrib),
      origin: icms.origin,
      taxSituation: icms.taxSituation,
    }
  })

  const installments = (inf.cobr?.dup || []).map((d) => ({
    number: str(d.nDup),
    dueDate: str(d.dVenc),
    amount: num(d.vDup),
  })).filter((d) => d.dueDate && d.amount > 0)

  const issued = str(ide.dhEmi) || str(ide.dEmi)
  return {
    data: {
      accessKey: accessKey && accessKey.length === 44 ? accessKey : null,
      model: str(ide.mod),
      series: str(ide.serie),
      number: str(ide.nNF),
      issuedAt: issued,
      supplier: {
        document: (str(emit.CNPJ) || str(emit.CPF) || '').replace(/\D/g, ''),
        name: str(emit.xNome) || 'Fornecedor',
        tradeName: str(emit.xFant),
        stateReg: str(emit.IE),
        uf: str(emit.enderEmit?.UF),
      },
      recipientDocument: (str(inf.dest?.CNPJ) || str(inf.dest?.CPF) || '').replace(/\D/g, '') || null,
      totalProducts: num(tot.vProd),
      totalInvoice: num(tot.vNF),
      items,
      installments,
    },
  }
}

// ---------------------------------------------------------------------------
// Sugestões para o cadastro do produto de revenda
// ---------------------------------------------------------------------------

// CST/CSOSN da compra com substituição tributária: a venda sai com CSOSN 500 e CFOP 5405.
// Sugestão para o Simples Nacional (regime da maioria das padarias); o regime real é configurado na emissão.
const ST_SITUATIONS = new Set(['10', '30', '60', '70', '201', '202', '203', '500'])
export function suggestSaleTax(purchaseTaxSituation) {
  const st = ST_SITUATIONS.has(String(purchaseTaxSituation || '').trim())
  return st ? { cfop: '5405', taxSituation: '500' } : { cfop: '5102', taxSituation: '102' }
}

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d

// Quantidade que entra no estoque e custo de cada unidade de estoque
export function stockFromItem(item, conversionFactor = 1) {
  const factor = Number(conversionFactor) > 0 ? Number(conversionFactor) : 1
  const quantity = round(num(item.quantity) * factor, 4)
  const total = num(item.total) || num(item.quantity) * num(item.unitPrice)
  return { quantity, unitCost: quantity > 0 ? round(total / quantity, 4) : 0 }
}

// Data "AAAA-MM-DD" (ou ISO) vira Date ao meio-dia UTC, para não trocar de dia no fuso de Brasília
export function dateOnly(value) {
  const m = String(value || '').match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!m) return null
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12))
  return Number.isNaN(d.getTime()) ? null : d
}
