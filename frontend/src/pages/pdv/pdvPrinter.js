// Cupom do PDV na impressora térmica.
// O cupom é montado aqui como linhas (texto, alinhamento, negrito, grande) e vira ESC/POS (bytes da térmica,
// com acentos em PC860 e corte), mandado pelo app ZapCakes Print no tablet Android, que entrega na impressora
// de rede configurada nele, sem janela de impressão.
import qrcode from 'qrcode-generator'
import { PAYMENT_METHODS } from './pdvUtils.js'

// ---------------------------------------------------------------------------
// Preferências deste aparelho e textos do cupom (da conta, guardados também no aparelho para funcionar sem internet)
// ---------------------------------------------------------------------------
const PREFS_KEY = 'pdv.printer'
const RECEIPT_KEY = 'pdv.receipt'
export const DEFAULT_PREFS = { auto: false, width: 48, quality: 'normal' }

// Qualidade da impressão: só muda o quanto a impressora aquece. O cupom tem o mesmo tamanho, as mesmas linhas e o mesmo QR.
// density: GS ( K fn 49 (250 = -6 ≈ 70%, 253 = -3 ≈ 85%; null = a da impressora); bold: se o negrito continua.
export const PRINT_QUALITY = {
  normal: { label: 'Normal', density: null, bold: true },
  eco: { label: 'Econômica', density: 253, bold: false },
  max: { label: 'Máxima economia', density: 250, bold: false },
}
const qualityOf = (q) => PRINT_QUALITY[q] || PRINT_QUALITY.normal

export function readPrinterPrefs() {
  let prefs
  try { prefs = { ...DEFAULT_PREFS, ...(JSON.parse(localStorage.getItem(PREFS_KEY)) || {}) } } catch { prefs = { ...DEFAULT_PREFS } }
  delete prefs.method // RawBT e impressão do navegador saíram: só o app ZapCakes Print
  if (prefs.eco !== undefined) { if (prefs.eco && prefs.quality === 'normal') prefs.quality = 'eco'; delete prefs.eco } // chave antiga do modo econômico
  if (!PRINT_QUALITY[prefs.quality]) prefs.quality = 'normal'
  return prefs
}
export function savePrinterPrefs(prefs) {
  try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)) } catch { /* sem armazenamento */ }
}

const EMPTY_RECEIPT = { companyName: '', receiptHeader: '', receiptFooter: ['', '', ''], qrEnabled: false, qrText: '', storeUrl: null }
export function readReceiptSettings() {
  try { return { ...EMPTY_RECEIPT, ...(JSON.parse(localStorage.getItem(RECEIPT_KEY)) || {}) } } catch { return { ...EMPTY_RECEIPT } }
}
export function saveReceiptSettings(s) {
  try { localStorage.setItem(RECEIPT_KEY, JSON.stringify(s)) } catch { /* sem armazenamento */ }
}

export const isWindows = () => /Windows/i.test(navigator.userAgent)

// O app só existe no Android. Tablet Android no modo "site para computador" se apresenta como Linux,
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

  // Rodapé: linhas configuradas e o QR Code da loja online com o texto ao lado
  const footer = (settings.receiptFooter || []).filter((t) => t && t.trim())
  const qr = settings.qrEnabled && settings.storeUrl ? { url: settings.storeUrl, text: (settings.qrText || '').trim() } : null
  if (footer.length || qr) rule()
  for (const f of footer) for (const t of wrap(f, w)) push(t, { align: 'center' })
  if (qr) {
    if (footer.length) push('')
    push('', { qr })
  }
  push('')
  push('Não é documento fiscal', { align: 'center', small: true })
  return L
}

// ---------------------------------------------------------------------------
// QR Code da loja com o texto ao lado: desenhado como imagem na largura do papel
// (a térmica não põe texto ao lado do QR dela, então sai tudo como imagem preto e branco)
// ---------------------------------------------------------------------------
// Pontos por linha da cabeça térmica de 203 dpi: 80 mm = 576, 58 mm = 384
export const paperDots = (width) => (width <= 32 ? 384 : 576)

const wrapPx = (ctx, text, maxW) => {
  const out = []
  let line = ''
  for (const word of String(text).split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word
    if (!line || ctx.measureText(next).width <= maxW) line = next
    else { out.push(line); line = word }
  }
  if (line) out.push(line)
  return out
}

// Devolve um canvas (branco e preto, já sem tons de cinza) com o QR à esquerda e o texto à direita
export function qrBlockCanvas({ url, text }, width = 48, quality = 'normal') {
  const W = paperDots(width)
  const code = qrcode(0, 'M')
  code.addData(url)
  code.make()
  const n = code.getModuleCount()
  const scale = Math.max(3, Math.floor((W >= 576 ? 168 : 136) / n))
  const size = n * scale

  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  const fontPx = W >= 576 ? 24 : 20
  const weight = qualityOf(quality).bold ? 'bold' : 'normal' // nos modos econômicos o texto ao lado do QR sai sem negrito
  const lineH = Math.round(fontPx * 1.25)
  const gap = 18
  const textX = size + gap
  ctx.font = `${weight} ${fontPx}px Arial, Helvetica, sans-serif`
  const maxLines = Math.max(1, Math.floor(size / lineH))
  let lines = text ? wrapPx(ctx, text, W - textX - 4) : []
  if (lines.length > maxLines) {
    lines = lines.slice(0, maxLines)
    let last = lines[maxLines - 1]
    while (last && ctx.measureText(`${last}…`).width > W - textX - 4) last = last.slice(0, -1)
    lines[maxLines - 1] = `${last.trimEnd()}…`
  }

  canvas.width = W
  canvas.height = size
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, W, size)
  ctx.fillStyle = '#000'
  const qrX = lines.length ? 0 : Math.floor((W - size) / 2) // sem texto, o QR fica centralizado
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) if (code.isDark(r, c)) ctx.fillRect(qrX + c * scale, r * scale, scale, scale)
  }
  if (lines.length) {
    ctx.font = `${weight} ${fontPx}px Arial, Helvetica, sans-serif`
    ctx.textBaseline = 'top'
    const top = Math.max(0, Math.round((size - lines.length * lineH) / 2))
    lines.forEach((t, i) => ctx.fillText(t, textX, top + i * lineH + Math.round((lineH - fontPx) / 2)))
  }

  // Preto ou branco: a térmica não tem cinza
  const img = ctx.getImageData(0, 0, W, size)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 < 150 ? 0 : 255
    d[i] = d[i + 1] = d[i + 2] = v
    d[i + 3] = 255
  }
  ctx.putImageData(img, 0, 0)
  return canvas
}

// Imagem do canvas em ESC/POS (GS v 0: 1 bit por ponto, 8 pontos por byte)
function rasterBytes(canvas) {
  const W = canvas.width
  const H = canvas.height
  const rowBytes = Math.ceil(W / 8)
  const d = canvas.getContext('2d').getImageData(0, 0, W, H).data
  const out = [0x1d, 0x76, 0x30, 0x00, rowBytes & 0xff, rowBytes >> 8, H & 0xff, H >> 8]
  for (let y = 0; y < H; y++) {
    for (let xb = 0; xb < rowBytes; xb++) {
      let byte = 0
      for (let bit = 0; bit < 8; bit++) {
        const x = xb * 8 + bit
        if (x < W && d[(y * W + x) * 4] < 128) byte |= 0x80 >> bit
      }
      out.push(byte)
    }
  }
  return out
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

export function toEscPos(lines, width = 48, quality = 'normal') {
  const q = qualityOf(quality)
  const b = [0x1b, 0x40, 0x1b, 0x74, 3] // inicia + tabela PC860
  if (q.density !== null) b.push(0x1d, 0x28, 0x4b, 2, 0, 0x31, q.density) // impressão mais clara (térmicas que aceitam GS ( K; as outras ignoram)
  let align = -1
  for (const l of lines) {
    if (l.qr) {
      if (align !== 0) { b.push(0x1b, 0x61, 0); align = 0 }
      try {
        for (const x of rasterBytes(qrBlockCanvas(l.qr, width, quality))) b.push(x)
        b.push(0x0a)
      } catch { /* sem canvas: o cupom sai sem o QR */ }
      continue
    }
    const a = l.align === 'center' ? 1 : l.align === 'right' ? 2 : 0
    if (a !== align) { b.push(0x1b, 0x61, a); align = a }
    b.push(0x1b, 0x45, l.bold && q.bold ? 1 : 0) // negrito (nos modos econômicos, nunca)
    b.push(0x1d, 0x21, l.big ? 0x11 : 0x00) // letra dupla
    b.push(0x1b, 0x4d, l.small ? 1 : 0) // fonte menor
    b.push(...encode(l.text), 0x0a)
  }
  b.push(0x1b, 0x45, 0, 0x1d, 0x21, 0, 0x1b, 0x4d, 0)
  if (q.density !== null) b.push(0x1d, 0x28, 0x4b, 2, 0, 0x31, 0) // densidade normal de novo
  b.push(0x1b, 0x64, 5) // avança o papel
  b.push(0x1d, 0x56, 66, 0) // corta
  return new Uint8Array(b)
}

// ---------------------------------------------------------------------------
// Envio
// ---------------------------------------------------------------------------
function toBase64(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s)
}

function printViaWindowsDriver(bytes) {
  // ZapCakes Print para Windows: o link zapcakesprint: abre o driver instalado, que manda à impressora
  // (na primeira vez o Chrome pergunta se pode abrir; marque "Sempre permitir")
  window.location.href = `zapcakesprint:base64,${toBase64(bytes)}`
}

function printViaZapCakesPrint(bytes) {
  // App ZapCakes Print (Android): recebe os bytes ESC/POS e manda direto à impressora de rede configurada nele
  window.location.href = `intent:base64,${toBase64(bytes)}#Intent;scheme=zapcakesprint;package=com.zapcakes.print;end;`
}

// Imprime o cupom da venda. Devolve uma mensagem de erro (texto) ou null.
export function printSale(sale, { prefs = readPrinterPrefs(), settings = readReceiptSettings() } = {}) {
  const lines = receiptLines(sale, settings, prefs.width)
  if (isWindows()) {
    printViaWindowsDriver(toEscPos(lines, prefs.width, prefs.quality))
    return null
  }
  if (!isAndroid()) return 'A impressão do cupom usa o driver ZapCakes Print, disponível para Android e Windows.'
  printViaZapCakesPrint(toEscPos(lines, prefs.width, prefs.quality))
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
