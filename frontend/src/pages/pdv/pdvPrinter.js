// Cupom do PDV na impressora térmica.
// O cupom é montado aqui como linhas (texto, alinhamento, negrito, grande) e vira:
//  - ESC/POS (bytes da térmica, com acentos em PC860 e corte), mandado pelo app RawBT no tablet Android
//    (o RawBT entrega na impressora Wi-Fi/Bluetooth/USB configurada nele, sem janela de impressão); ou
//  - HTML de 80/58 mm para a impressão do navegador (qualquer impressora instalada no aparelho).
import { PAYMENT_METHODS } from './pdvUtils.js'

// ---------------------------------------------------------------------------
// Preferências deste aparelho e textos do cupom (da conta, guardados também no aparelho para funcionar sem internet)
// ---------------------------------------------------------------------------
const PREFS_KEY = 'pdv.printer'
const RECEIPT_KEY = 'pdv.receipt'
export const DEFAULT_PREFS = { auto: false, method: 'zapcakes', width: 48 }

export function readPrinterPrefs() {
  try { return { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(PREFS_KEY)) || {}) } } catch { return { ...DEFAULT_PREFS } }
}
export function savePrinterPrefs(prefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)) } catch { /* sem armazenamento */ }
}

const EMPTY_RECEIPT = { companyName: '', receiptHeader: '', receiptFooter: ['', '', ''] }
export function readReceiptSettings() {
  try { return { ...EMPTY_RECEIPT, ...(JSON.parse(localStorage.getItem(RECEIPT_KEY)) || {}) } } catch { return { ...EMPTY_RECEIPT } }
}
export function saveReceiptSettings(s) {
  try { localStorage.setItem(RECEIPT_KEY, JSON.stringify(s)) } catch { /* sem armazenamento */ }
}

// O RawBT só existe no Android. Tablet Android no modo "site para computador" se apresenta como Linux,
// então só descarta o que com certeza não é Android (Windows, Mac, iPhone/iPad, Chromebook).
export const isAndroid = () => !/Windows|Macintosh|Mac OS X|iPhone|iPad|iPod|CrOS/i.test(navigator.userAgent)

// ---------------------------------------------------------------------------
// Montagem das linhas
// ---------------------------------------------------------------------------
const money = (v) => Number(v || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const qtyText = (q, soldBy) => (soldBy === 'KG'
  ? `${Number(q).toLocaleString('pt-BR', { minimumFractionDigits: 3, maximumFractionDigits: 3 })} kg`
  : `${Number(q).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} un`)
const methodName = (id) => PAYMENT_METHODS.find((m) => m.id === id)?.label || id

// Quebra o texto em linhas de até `w` caracteres, sem cortar palavras quando dá
function wrap(text, w) {
  const out = []
  let line = ''
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    if (!line) line = word
    else if ((line + ' ' + word).length <= w) line += ' ' + word
    else { out.push(line); line = word }
    while (line.length > w) { out.push(line.slice(0, w)); line = line.slice(w) }
  }
  if (line) out.push(line)
  return out.length ? out : ['']
}
// "Esquerda ............ direita" na largura do papel
const pair = (left, right, w) => {
  const r = String(right)
  const l = String(left).slice(0, Math.max(0, w - r.length - 1))
  return l + ' '.repeat(Math.max(1, w - l.length - r.length)) + r
}

// sale: { number, soldAt, items: [{ name, qty, soldBy, price, total }], subtotal, discount, total,
//         payments: [{ method, amount }], change, customerDocument, order: { number, customerName }, registerName, operatorName, offline }
export function receiptLines(sale, settings, width = 48) {
  const w = width
  const L = []
  const push = (text, opt = {}) => L.push({ text, ...opt })
  const rule = () => push('-'.repeat(w))

  // Cabeçalho: nome da empresa (sempre) + linha configurada
  const company = (settings.companyName || 'ZapCakes').trim()
  const big = company.length <= Math.floor(w / 2)
  for (const t of wrap(company, big ? Math.floor(w / 2) : w)) push(t, { align: 'center', bold: true, big })
  if (settings.receiptHeader) for (const t of wrap(settings.receiptHeader, w)) push(t, { align: 'center' })
  rule()

  const when = new Date(sale.soldAt || Date.now())
  const date = when.toLocaleDateString('pt-BR')
  const time = when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  push(pair(sale.number ? `Venda nº ${sale.number}` : 'Venda (sem internet)', `${date} ${time}`, w), { bold: true })
  const who = [sale.registerName, sale.operatorName && `Operador: ${sale.operatorName}`].filter(Boolean).join(' · ')
  if (who) for (const t of wrap(who, w)) push(t)
  rule()

  // Itens: nome (pode quebrar) e embaixo quantidade x preço = total
  for (const it of sale.items || []) {
    for (const t of wrap(it.name, w)) push(t)
    const unit = it.soldBy === 'KG' ? `${money(it.price)}/kg` : money(it.price)
    push(pair(`  ${qtyText(it.qty, it.soldBy)} x ${unit}`, money(it.total), w))
  }
  rule()

  if (sale.discount > 0) {
    push(pair('Subtotal', `R$ ${money(sale.subtotal)}`, w))
    push(pair('Desconto', `-R$ ${money(sale.discount)}`, w))
  }
  push(pair('TOTAL', `R$ ${money(sale.total)}`, Math.floor(w / 2)), { bold: true, big: true })
  for (const p of sale.payments || []) push(pair(methodName(p.method), `R$ ${money(p.amount)}`, w))
  if (sale.change > 0) push(pair('Troco', `R$ ${money(sale.change)}`, w), { bold: true })
  if (sale.customerDocument) push(`CPF/CNPJ: ${sale.customerDocument}`)
  if (sale.order) for (const t of wrap(`Pedido #${String(sale.order.number).padStart(5, '0')} para ${sale.order.customerName}`, w)) push(t)

  const footer = (settings.receiptFooter || []).filter((t) => t && t.trim())
  if (footer.length) {
    rule()
    for (const f of footer) for (const t of wrap(f, w)) push(t, { align: 'center' })
  }
  push('')
  push('Não é documento fiscal', { align: 'center', small: true })
  return L
}

// ---------------------------------------------------------------------------
// ESC/POS
// ---------------------------------------------------------------------------
// Página de código PC860 (português): acentos e ç
const CP860 = {
  'Ç': 0x80, 'ü': 0x81, 'é': 0x82, 'â': 0x83, 'ã': 0x84, 'à': 0x85, 'Á': 0x86, 'ç': 0x87, 'ê': 0x88, 'Ê': 0x89, 'è': 0x8a,
  'Í': 0x8b, 'Ô': 0x8c, 'ì': 0x8d, 'Ã': 0x8e, 'Â': 0x8f, 'É': 0x90, 'À': 0x91, 'È': 0x92, 'ô': 0x93, 'õ': 0x94, 'ò': 0x95,
  'Ú': 0x96, 'ù': 0x97, 'Ì': 0x98, 'Õ': 0x99, 'Ü': 0x9a, 'Ù': 0x9d, 'Ó': 0x9f, 'á': 0xa0, 'í': 0xa1, 'ó': 0xa2, 'ú': 0xa3,
  'ñ': 0xa4, 'Ñ': 0xa5, 'ª': 0xa6, 'º': 0xa7, '°': 0xa7, 'Ò': 0xa9, '·': 0x2d, '–': 0x2d, '—': 0x2d,
}
function encode(text) {
  const out = []
  for (const ch of String(text)) {
    const c = ch.charCodeAt(0)
    if (c < 0x80) out.push(c)
    else if (CP860[ch] !== undefined) out.push(CP860[ch])
    else {
      const plain = ch.normalize('NFD').replace(/[̀-ͯ]/g, '')
      out.push(plain && plain.charCodeAt(0) < 0x80 ? plain.charCodeAt(0) : 0x3f) // "?" para o que a impressora não tem
    }
  }
  return out
}

export function toEscPos(lines) {
  const b = [0x1b, 0x40, 0x1b, 0x74, 3] // inicia + tabela PC860
  let align = -1
  for (const l of lines) {
    const a = l.align === 'center' ? 1 : l.align === 'right' ? 2 : 0
    if (a !== align) { b.push(0x1b, 0x61, a); align = a }
    b.push(0x1b, 0x45, l.bold ? 1 : 0) // negrito
    b.push(0x1d, 0x21, l.big ? 0x11 : 0x00) // letra dupla
    b.push(0x1b, 0x4d, l.small ? 1 : 0) // fonte menor
    b.push(...encode(l.text), 0x0a)
  }
  b.push(0x1b, 0x45, 0, 0x1d, 0x21, 0, 0x1b, 0x4d, 0)
  b.push(0x1b, 0x64, 5) // avança o papel
  b.push(0x1d, 0x56, 66, 0) // corta
  return new Uint8Array(b)
}

// ---------------------------------------------------------------------------
// HTML (impressão do navegador)
// ---------------------------------------------------------------------------
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]))
const rowsHtml = (lines) => lines.map((l) => `<div class="${[l.align === 'center' ? 'c' : '', l.bold ? 'b' : '', l.big ? 'g' : '', l.small ? 's' : ''].join(' ')}">${esc(l.text) || '&nbsp;'}</div>`).join('')

export function toHtml(lines, width = 48) {
  const mm = width <= 32 ? 58 : 80
  const rows = rowsHtml(lines)
  return `<!doctype html><html><head><meta charset="utf-8"><title>Cupom</title><style>
@page { size: ${mm}mm auto; margin: 0 }
html, body { margin: 0; padding: 0; background: #fff; color: #000 }
body { width: ${mm - 6}mm; padding: 2mm 3mm; font: 12px/1.35 'Courier New', monospace; white-space: pre }
.c { text-align: center } .b { font-weight: bold } .g { font-size: 18px; line-height: 1.3 } .s { font-size: 10px }
</style></head><body>${rows}</body></html>`
}

// ---------------------------------------------------------------------------
// Envio
// ---------------------------------------------------------------------------
function toBase64(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s)
}

function printViaZapCakesPrint(bytes) {
  // App ZapCakes Print (Android): recebe os bytes ESC/POS e manda direto à impressora de rede configurada nele
  window.location.href = `intent:base64,${toBase64(bytes)}#Intent;scheme=zapcakesprint;package=com.zapcakes.print;end;`
}

function printViaRawbt(bytes) {
  // App RawBT (Android): recebe os bytes ESC/POS e entrega na impressora configurada nele
  window.location.href = `intent:base64,${toBase64(bytes)}#Intent;scheme=rawbt;package=ru.a402d.rawbtprinter;end;`
}

// Impressão do navegador: o cupom entra na própria página só na hora de imprimir (o resto some no papel).
// Não usa quadro escondido (iframe): o Chrome do Android ignora o pedido de impressão vindo dele.
function printViaBrowser(lines, width) {
  const mm = width <= 32 ? 58 : 80
  document.getElementById('pdv-print-area')?.remove()
  document.getElementById('pdv-print-style')?.remove()
  const style = document.createElement('style')
  style.id = 'pdv-print-style'
  style.textContent = `
@media screen { #pdv-print-area { display: none !important } }
@media print {
  @page { size: ${mm}mm auto; margin: 0 }
  html, body { background: #fff !important; margin: 0 !important; padding: 0 !important; height: auto !important; overflow: visible !important }
  body > *:not(#pdv-print-area) { display: none !important }
  #pdv-print-area { display: block !important; width: ${mm - 6}mm; padding: 2mm 3mm; color: #000; background: #fff;
    font: 12px/1.35 'Courier New', monospace; white-space: pre }
  #pdv-print-area .c { text-align: center } #pdv-print-area .b { font-weight: bold }
  #pdv-print-area .g { font-size: 18px; line-height: 1.3 } #pdv-print-area .s { font-size: 10px }
}`
  const area = document.createElement('div')
  area.id = 'pdv-print-area'
  area.setAttribute('aria-hidden', 'true')
  area.innerHTML = rowsHtml(lines)
  document.head.appendChild(style)
  document.body.appendChild(area)
  window.print()
  // Some depois (no Android a janela de impressão continua aberta depois que print() volta)
  setTimeout(() => { area.remove(); style.remove() }, 120000)
}

// Imprime o cupom da venda. Devolve uma mensagem de erro (texto) ou null.
export function printSale(sale, { prefs = readPrinterPrefs(), settings = readReceiptSettings() } = {}) {
  const lines = receiptLines(sale, settings, prefs.width)
  if (prefs.method === 'zapcakes') {
    if (!isAndroid()) return 'O app ZapCakes Print só funciona no tablet ou celular Android. Neste aparelho, escolha "Impressão do navegador" nas Configurações.'
    printViaZapCakesPrint(toEscPos(lines))
    return null
  }
  if (prefs.method === 'rawbt') {
    if (!isAndroid()) return 'A impressão pelo RawBT só funciona no tablet ou celular Android. Neste aparelho, escolha "Impressão do navegador" nas Configurações.'
    // Link de "abrir no app" (intent): o Android entrega os bytes ao RawBT
    printViaRawbt(toEscPos(lines))
    return null
  }
  printViaBrowser(lines, prefs.width)
  return null
}

// Venda de exemplo para o "Imprimir teste" e a prévia das Configurações
export function sampleSale() {
  return {
    number: 123,
    soldAt: new Date().toISOString(),
    registerName: 'Caixa 01',
    operatorName: 'Operador',
    items: [
      { name: 'Bolo com cobertura 20 fatias', qty: 1, soldBy: 'UNIT', price: 120, total: 120 },
      { name: 'Cupcake de morango', qty: 3, soldBy: 'UNIT', price: 12, total: 36 },
      { name: 'Pão de forma', qty: 0.35, soldBy: 'KG', price: 9.9, total: 3.47 },
    ],
    subtotal: 159.47,
    discount: 0,
    total: 159.47,
    payments: [{ method: 'CASH', amount: 200 }],
    change: 40.53,
  }
}
