// Regras da venda e do caixa do PDV

// Formas que entram na gaveta/conferência do caixa (e as aceitas na quitação de conta a prazo)
export const DRAWER_METHODS = ['CASH', 'PIX', 'DEBIT', 'CREDIT']
// Formas aceitas na venda: as do caixa e "a prazo" (TERM: o cliente paga depois, vira conta a receber)
export const PAYMENT_METHODS = [...DRAWER_METHODS, 'TERM']

// Código da forma de pagamento na NFC-e (tPag); a prazo = 05 (crédito loja)
export const PAYMENT_FISCAL_CODES = { CASH: '01', CREDIT: '03', DEBIT: '04', PIX: '17', TERM: '05' }

const round2 = (v) => Math.round(Number(v) * 100) / 100
const round3 = (v) => Math.round(Number(v) * 1000) / 1000
const num = (v) => {
  const n = Number(v)
  return Number.isFinite(n) ? n : NaN
}

// ---------------------------------------------------------------------------
// CPF / CNPJ (CPF na nota)
// ---------------------------------------------------------------------------
function cpfValid(d) {
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false
  const calc = (len) => {
    let sum = 0
    for (let i = 0; i < len; i++) sum += Number(d[i]) * (len + 1 - i)
    const r = (sum * 10) % 11
    return r === 10 ? 0 : r
  }
  return calc(9) === Number(d[9]) && calc(10) === Number(d[10])
}

function cnpjValid(d) {
  if (d.length !== 14 || /^(\d)\1{13}$/.test(d)) return false
  const calc = (len) => {
    const weights = len === 12 ? [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2] : [6, 5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2]
    const sum = weights.reduce((s, w, i) => s + Number(d[i]) * w, 0)
    const r = sum % 11
    return r < 2 ? 0 : 11 - r
  }
  return calc(12) === Number(d[12]) && calc(13) === Number(d[13])
}

// Devolve os números do documento, null se vazio, ou { error }
export function parseCustomerDocument(value) {
  const d = String(value ?? '').replace(/\D/g, '')
  if (!d) return { value: null }
  if (d.length === 11 ? cpfValid(d) : d.length === 14 ? cnpjValid(d) : false) return { value: d }
  return { error: 'CPF/CNPJ inválido' }
}

// ---------------------------------------------------------------------------
// Venda
// ---------------------------------------------------------------------------

// Tetos de segurança (o banco guarda até 99.999.999,99; valores absurdos davam erro 500)
export const MAX_QTY = 9999
export const MAX_PRICE = 99999.99

// Valida e calcula a venda. `products` = produtos da conta (Map id -> produto) para conferir os itens.
// O preço vem do PDV (é o que o cliente viu, inclusive etiqueta da balança e vendas sem internet).
export function buildSale(body = {}, products = new Map()) {
  const rawItems = Array.isArray(body.items) ? body.items : []
  if (!rawItems.length) return { error: 'A venda não tem itens' }
  if (rawItems.length > 500) return { error: 'Itens demais na venda' }

  const items = []
  for (const [idx, it] of rawItems.entries()) {
    const product = products.get(Number(it.productId))
    if (!product) return { error: `Produto do item ${idx + 1} não encontrado` }
    const soldBy = product.soldBy === 'KG' ? 'KG' : 'UNIT'
    const quantity = soldBy === 'KG' ? round3(num(it.quantity)) : num(it.quantity)
    if (!(quantity > 0) || quantity > MAX_QTY || (soldBy === 'UNIT' && !Number.isInteger(quantity))) return { error: `Quantidade inválida no item ${idx + 1}` }
    const unitPrice = round2(num(it.unitPrice))
    if (!(unitPrice >= 0) || unitPrice > MAX_PRICE) return { error: `Preço inválido no item ${idx + 1}` }
    // Total do item: o do PDV (etiqueta da balança) quando bate com qtd × preço, senão recalcula
    const calc = round2(quantity * unitPrice)
    const sent = round2(num(it.total))
    const total = Number.isFinite(sent) && Math.abs(sent - calc) <= 0.05 ? sent : calc
    items.push({
      productId: product.id,
      name: product.name,
      soldBy,
      quantity,
      unitPrice,
      total,
      barcode: product.barcode || null,
      ncm: product.ncm || null,
      cest: product.cest || null,
      cfop: product.cfop || null,
      taxSituation: product.taxSituation || null,
      fiscalOrigin: product.fiscalOrigin ?? null,
      commercialUnit: product.commercialUnit || (soldBy === 'KG' ? 'KG' : 'UN'),
    })
  }

  const subtotal = round2(items.reduce((s, i) => s + i.total, 0))
  const discount = round2(num(body.discount) || 0)
  if (discount < 0 || discount > subtotal) return { error: 'Desconto inválido' }
  const total = round2(subtotal - discount)

  const rawPayments = Array.isArray(body.payments) ? body.payments : []
  if (!rawPayments.length && total > 0) return { error: 'Informe o pagamento' }
  const payments = []
  for (const p of rawPayments) {
    if (!PAYMENT_METHODS.includes(p.method)) return { error: 'Forma de pagamento inválida' }
    const amount = round2(num(p.amount))
    if (!(amount > 0)) return { error: 'Valor de pagamento inválido' }
    payments.push({ method: p.method, amount, fiscalCode: PAYMENT_FISCAL_CODES[p.method] })
  }
  if (payments.filter((p) => p.method === 'TERM').length > 1) return { error: 'Só um pagamento a prazo por venda' }
  const paid = round2(payments.reduce((s, p) => s + p.amount, 0))
  const nonCash = round2(payments.filter((p) => p.method !== 'CASH').reduce((s, p) => s + p.amount, 0))
  const cash = round2(paid - nonCash)
  if (paid < total) return { error: 'O pagamento não cobre o total da venda' }
  if (nonCash > total) return { error: 'Pix, cartão e a prazo não podem passar do total (só dinheiro gera troco)' }
  const change = round2(paid - total)
  if (change > cash) return { error: 'Troco maior que o dinheiro recebido' }

  const doc = parseCustomerDocument(body.customerDocument)
  if (doc.error) return { error: doc.error }

  return { data: { items, subtotal, discount, total, payments, paid, change, customerDocument: doc.value } }
}

// ---------------------------------------------------------------------------
// Caixa
// ---------------------------------------------------------------------------

// Resumo da sessão: vendas por forma (dinheiro já sem o troco), sangrias, suprimentos, recebimentos de contas
// a prazo e esperado na conferência. A prazo não entra na conferência: o dinheiro só chega quando a conta é quitada.
export function summarizeSession(session, sales, movements) {
  const byMethod = { CASH: 0, PIX: 0, DEBIT: 0, CREDIT: 0, TERM: 0 }
  let salesCount = 0
  let totalSold = 0
  let discounts = 0
  let cancelledCount = 0
  for (const s of sales) {
    if (s.status === 'CANCELLED') { cancelledCount++; continue }
    salesCount++
    totalSold += Number(s.total)
    discounts += Number(s.discount)
    for (const p of s.payments) byMethod[p.method] = (byMethod[p.method] || 0) + Number(p.amount)
    byMethod.CASH -= Number(s.change) // o troco sai da gaveta
  }
  const sangrias = movements.filter((m) => m.type === 'SANGRIA').reduce((t, m) => t + Number(m.amount), 0)
  const suprimentos = movements.filter((m) => m.type === 'SUPRIMENTO').reduce((t, m) => t + Number(m.amount), 0)
  // Quitações de contas a prazo recebidas neste caixa, por forma
  const received = { CASH: 0, PIX: 0, DEBIT: 0, CREDIT: 0 }
  for (const m of movements) if (m.type === 'RECEBIMENTO' && received[m.method] !== undefined) received[m.method] += Number(m.amount)
  const opening = Number(session.openingAmount)
  for (const k of Object.keys(byMethod)) byMethod[k] = round2(byMethod[k])
  for (const k of Object.keys(received)) received[k] = round2(received[k])
  return {
    openingAmount: round2(opening),
    salesCount,
    cancelledCount,
    totalSold: round2(totalSold),
    discounts: round2(discounts),
    averageTicket: salesCount ? round2(totalSold / salesCount) : 0,
    byMethod,
    sangrias: round2(sangrias),
    suprimentos: round2(suprimentos),
    received,
    receivedTotal: round2(Object.values(received).reduce((t, v) => t + v, 0)),
    expected: {
      CASH: round2(opening + byMethod.CASH + suprimentos - sangrias + received.CASH),
      PIX: round2(byMethod.PIX + received.PIX),
      DEBIT: round2(byMethod.DEBIT + received.DEBIT),
      CREDIT: round2(byMethod.CREDIT + received.CREDIT),
    },
  }
}

// Valores contados no fechamento (todas as formas são obrigatórias)
export function parseCounted(counted = {}) {
  const out = {}
  for (const k of DRAWER_METHODS) {
    const v = num(counted[k])
    if (!Number.isFinite(v) || v < 0) return { error: 'Informe o valor contado de todas as formas de pagamento' }
    out[k] = round2(v)
  }
  return { value: out }
}
