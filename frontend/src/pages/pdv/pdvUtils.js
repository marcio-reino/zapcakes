// Utilitários do PDV (formatação, formas de pagamento, etiqueta da balança)

export const PAYMENT_METHODS = [
  { id: 'CASH', label: 'Dinheiro', short: 'Dinheiro' },
  { id: 'PIX', label: 'Pix', short: 'Pix' },
  { id: 'DEBIT', label: 'Cartão de débito', short: 'Débito' },
  { id: 'CREDIT', label: 'Cartão de crédito', short: 'Crédito' },
]
// PAYMENT_METHODS: as formas do caixa (conferência do fechamento e quitação de conta a prazo).
// A prazo: o cliente paga depois (vira conta a receber); só aparece no pagamento da venda, pelo botão "Outros".
export const TERM_METHOD = { id: 'TERM', label: 'A prazo', short: 'A prazo' }
export const ALL_PAYMENT_METHODS = [...PAYMENT_METHODS, TERM_METHOD]
export const methodLabel = (id, field = 'label') => ALL_PAYMENT_METHODS.find((m) => m.id === id)?.[field] || id

export const brl = (v) => (Number(v) || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
export const kg = (v) => `${(Number(v) || 0).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg`
export const round2 = (v) => Math.round(v * 100) / 100

// Busca por nome sem diferenciar acento nem maiúscula: "pao" acha "Pão", "acucar" acha "Açúcar" e vice-versa.
// Cada palavra digitada precisa aparecer no nome, em qualquer ordem ("bolo choc" acha "Bolo de chocolate").
export const searchText = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
export function matchesName(name, query) {
  const words = searchText(query).split(/\s+/).filter(Boolean)
  if (!words.length) return false
  const target = searchText(name)
  return words.every((w) => target.includes(w))
}

// Cor da faixa lateral de cada categoria nos botões de produto (pela ordem da categoria)
const CATEGORY_PALETTE = [
  'border-l-amber-500', 'border-l-orange-500', 'border-l-pink-500', 'border-l-sky-500',
  'border-l-rose-500', 'border-l-violet-500', 'border-l-emerald-500', 'border-l-cyan-500',
]
export const categoryColor = (index) => (index >= 0 ? CATEGORY_PALETTE[index % CATEGORY_PALETTE.length] : '')

// Etiqueta de balança EAN-13: 2 + código do produto (6) + preço em centavos (5) + dígito verificador.
// Ex: 2 000001 00850 8 = produto de código 1 na balança, R$ 8,50.
export function parseScaleLabel(code, products) {
  if (!/^2\d{12}$/.test(code)) return null
  const productCode = Number(code.slice(1, 7))
  const product = products.find((p) => p.soldBy === 'KG' && p.scaleCode && Number(p.scaleCode) === productCode)
  if (!product || !product.price) return null
  const total = Number(code.slice(7, 12)) / 100
  return { product, total, weight: Math.round((total / product.price) * 1000) / 1000 }
}

// Dígito verificador GTIN (EAN-8, UPC-A, EAN-13, GTIN-14) — mesmo critério do backend
export function isValidGtin(code) {
  if (!/^\d+$/.test(code) || ![8, 12, 13, 14].includes(code.length)) return false
  const digits = code.split('').map(Number)
  const check = digits.pop()
  const sum = digits.reverse().reduce((s, d, i) => s + d * (i % 2 === 0 ? 3 : 1), 0)
  return (10 - (sum % 10)) % 10 === check
}
