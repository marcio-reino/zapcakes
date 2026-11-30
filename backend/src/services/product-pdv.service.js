// Campos do produto usados pelo PDV e dados fiscais (para a futura emissão de NFC-e).
// Só valida e normaliza os campos que vieram no corpo da requisição: campo ausente = não altera.

const onlyDigits = (v) => String(v).replace(/\D/g, '')

// Dígito verificador GTIN (EAN-8, UPC-A/GTIN-12, EAN-13, GTIN-14)
export function isValidGtin(code) {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false
  const digits = code.split('').map(Number)
  const check = digits.pop()
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}

const blank = (v) => v === null || v === undefined || String(v).trim() === ''

function parseDecimal(value, field, { min = 0 } = {}) {
  if (blank(value)) return { value: null }
  const n = Number(String(value).replace(',', '.'))
  if (!Number.isFinite(n) || n < min) return { error: `${field} inválido` }
  return { value: n }
}

function parseDigits(value, field, lengths) {
  if (blank(value)) return { value: null }
  const d = onlyDigits(value)
  if (!lengths.includes(d.length)) return { error: `${field} inválido` }
  return { value: d }
}

export function parsePdvFields(body = {}) {
  const data = {}
  const has = (k) => Object.prototype.hasOwnProperty.call(body, k)

  if (has('pdvVisible')) data.pdvVisible = body.pdvVisible !== false && body.pdvVisible !== 'false'

  if (has('barcode')) {
    if (blank(body.barcode)) data.barcode = null
    else {
      const code = String(body.barcode).trim()
      if (!/^[0-9A-Za-z.\-]{1,50}$/.test(code)) return { error: 'Código de barras inválido' }
      // Códigos só com números no tamanho de um GTIN precisam ter o dígito verificador certo
      if (/^\d+$/.test(code) && [8, 12, 13, 14].includes(code.length) && !isValidGtin(code)) {
        return { error: 'Código de barras inválido: confira o último dígito' }
      }
      data.barcode = code
    }
  }

  if (has('soldBy')) {
    if (!['UNIT', 'KG'].includes(body.soldBy)) return { error: 'Forma de venda inválida' }
    data.soldBy = body.soldBy
  }

  if (has('scaleCode')) {
    if (blank(body.scaleCode)) data.scaleCode = null
    else {
      const d = onlyDigits(body.scaleCode)
      if (!d || d.length > 6 || Number(d) === 0) return { error: 'Código da balança inválido' }
      data.scaleCode = String(Number(d)) // "00012" e "12" são o mesmo código na etiqueta
    }
  }

  for (const [key, label] of [['costPrice', 'Preço de custo'], ['stock', 'Estoque'], ['minStock', 'Estoque mínimo']]) {
    if (!has(key)) continue
    const r = parseDecimal(body[key], label, { min: key === 'stock' ? -Infinity : 0 })
    if (r.error) return { error: r.error }
    data[key] = r.value
  }

  for (const [key, label, lengths] of [['ncm', 'NCM', [8]], ['cest', 'CEST', [7]], ['cfop', 'CFOP', [4]], ['taxSituation', 'CST/CSOSN', [2, 3]]]) {
    if (!has(key)) continue
    const r = parseDigits(body[key], label, lengths)
    if (r.error) return { error: r.error }
    data[key] = r.value
  }

  if (has('fiscalOrigin')) {
    if (blank(body.fiscalOrigin)) data.fiscalOrigin = null
    else {
      const n = Number(body.fiscalOrigin)
      if (!Number.isInteger(n) || n < 0 || n > 8) return { error: 'Origem da mercadoria inválida' }
      data.fiscalOrigin = n
    }
  }

  if (has('commercialUnit')) {
    if (blank(body.commercialUnit)) data.commercialUnit = null
    else {
      const u = String(body.commercialUnit).trim().toUpperCase()
      if (!/^[A-Z0-9]{1,6}$/.test(u)) return { error: 'Unidade comercial inválida' }
      data.commercialUnit = u
    }
  }

  return { data }
}

// Erro de código repetido (índice único userId+barcode / userId+scaleCode) vira mensagem amigável
export function duplicateFieldMessage(err) {
  if (err?.code !== 'P2002') return null
  const target = String(err.meta?.target || '')
  if (target.includes('barcode')) return 'Já existe um produto com este código de barras'
  if (target.includes('scale')) return 'Já existe um produto com este código da balança'
  return 'Registro duplicado'
}
