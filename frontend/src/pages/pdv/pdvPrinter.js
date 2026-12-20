// Cupom do PDV na impressora térmica.
// O cupom é montado aqui como linhas (texto, alinhamento, negrito, grande) e vira ESC/POS (bytes da térmica,
// com acentos em PC860 e corte), mandado pelo app ZapCakes Print no tablet Android, que entrega na impressora
// de rede configurada nele, sem janela de impressão.
import qrcode from 'qrcode-generator'
import { deflateSync } from 'fflate'
import receiptFontUrl from '@fontsource/roboto-mono/files/roboto-mono-latin-700-normal.woff2?url'
import { ALL_PAYMENT_METHODS } from './pdvUtils.js'

// ---------------------------------------------------------------------------
// Preferências deste aparelho e textos do cupom (da conta, guardados também no aparelho para funcionar sem internet)
// ---------------------------------------------------------------------------
const PREFS_KEY = 'pdv.printer'
const RECEIPT_KEY = 'pdv.receipt'
export const DEFAULT_PREFS = { auto: false, width: 48, quality: 'normal' }

// Qualidade da impressão: o cupom tem sempre o mesmo tamanho, as mesmas linhas e o mesmo QR.
// Nos modos econômicos o cupom é desenhado como imagem e só uma parte dos pontos de cada letra é impressa
// (dots: 75 = apaga 1 em cada 4 pontos, 50 = apaga metade, em xadrez): letra mais clara e a cabeça aquece menos.
// As térmicas comuns não aceitam comando para clarear (testado: GS ( K, DC2 #, ESC 7), por isso a imagem.
export const PRINT_QUALITY = {
  normal: { label: 'Normal', dots: 100 },
  eco: { label: 'Econômica', dots: 75 },
  max: { label: 'Máxima economia', dots: 50 },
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
const methodName = (id) => ALL_PAYMENT_METHODS.find((m) => m.id === id)?.label || id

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
  if (sale.termCustomer) for (const t of wrap(`Cliente (a prazo): ${sale.termCustomer.name}`, w)) push(t, { bold: true })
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

// Pedido da confeitaria (site, WhatsApp, painel): ficha para a produção e a entrega.
// order: { number, publicId, createdAt, status, customerName, customerPhone, deliveryType, deliveryAddress, estimatedDeliveryDate, notes,
//          items: [{ name, quantity, total?, additionals: [{ description, quantity }], attachments: [{ imageUrl, description }] }],
//          deliveryFee?, total?, reservation? }
// Valores só quando a confeitaria liga "Mostrar os valores" (o servidor só manda total/price nesse caso).
// QR Code com o link público do pedido (código UUID), se ligado nas configurações do PDV.
export const ORDER_QR_TEXT = 'Leia o QR Code com a câmera do seu celular para buscar mais informações do pedido.'
export const orderPublicUrl = (publicId) => `${typeof window !== 'undefined' ? window.location.origin : ''}/p/${publicId}`

export function orderLines(order, settings, width = 48) {
  const w = width
  const L = []
  const push = (text, opt = {}) => L.push({ text, ...opt })
  const rule = () => push('-'.repeat(w))

  const company = (settings.companyName || 'ZapCakes').trim()
  for (const t of wrap(company, w)) push(t, { align: 'center', bold: true })
  rule()
  push(`PEDIDO #${String(order.number).padStart(5, '0')}`, { align: 'center', bold: true, big: true })
  push('Pedido da confeitaria', { align: 'center' })
  rule()

  const when = new Date(order.createdAt || Date.now())
  push(pair('Feito em', `${when.toLocaleDateString('pt-BR')} ${when.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`, w))
  for (const t of wrap(`Cliente: ${order.customerName || '-'}`, w)) push(t, { bold: true })
  if (order.deliveryType) push(order.deliveryType === 'ENTREGA' ? 'Entrega' : 'Retirada na loja', { bold: true })
  if (order.deliveryType === 'ENTREGA' && order.deliveryAddress) for (const t of wrap(order.deliveryAddress, w)) push(t)
  if (order.estimatedDeliveryDate) for (const t of wrap(`Previsão: ${order.estimatedDeliveryDate}`, w)) push(t, { bold: true })
  rule()

  const prices = settings.orderShowPrices === true && order.total !== undefined && order.total !== null
  for (const it of order.items || []) {
    if (prices && it.total !== undefined) {
      const name = wrap(`${it.quantity}x ${it.name}`, w - 12)
      name.forEach((t, i) => push(i === name.length - 1 ? pair(t, money(it.total), w) : t, { bold: true }))
    } else for (const t of wrap(`${it.quantity}x ${it.name}`, w)) push(t, { bold: true })
    for (const a of it.additionals || []) for (const t of wrap(`+ ${a.description}${a.quantity > 1 ? ` (${a.quantity}x)` : ''}`, w - 2)) push(`  ${t}`)
    const pics = it.attachments || []
    for (const a of pics) if (a.description && a.description.trim()) for (const t of wrap(`Tema: ${a.description.trim()}`, w - 2)) push(`  ${t}`)
    if (pics.length) push(`  ${pics.length} ${pics.length === 1 ? 'foto' : 'fotos'} de inspiração no pedido`)
  }

  if (prices) {
    rule()
    if (order.deliveryFee > 0) push(pair('Taxa de entrega', `R$ ${money(order.deliveryFee)}`, w))
    push(pair('TOTAL', `R$ ${money(order.total)}`, Math.floor(w / 2)), { bold: true, big: true })
    if (order.reservation > 0 && order.reservation < order.total) {
      push(pair('Sinal', `R$ ${money(order.reservation)}`, w))
      push(pair('Falta receber', `R$ ${money(order.total - order.reservation)}`, w), { bold: true })
    }
  }

  if (order.notes && order.notes.trim()) {
    rule()
    push('Observações', { bold: true })
    for (const p of order.notes.trim().split(/\n+/)) for (const t of wrap(p, w)) push(t)
  }

  if (settings.orderQrEnabled !== false && order.publicId) {
    rule()
    push('', { qr: { url: orderPublicUrl(order.publicId), text: ORDER_QR_TEXT } })
  }
  push('')
  return L
}

// ---------------------------------------------------------------------------
// Fonte do cupom desenhado como imagem: vem com o ZapCakes (Roboto Mono negrito), para sair igual em todo aparelho
// (cada sistema tem fontes diferentes: Consolas no Windows, outra no Android)
// ---------------------------------------------------------------------------
const RECEIPT_FONT = 'ZapCakesReceipt'
const MONO = `"${RECEIPT_FONT}", monospace`
let fontLoading = null
export function loadReceiptFont() {
  if (typeof document === 'undefined' || typeof FontFace === 'undefined') return Promise.resolve(false)
  if (!fontLoading) {
    const face = new FontFace(RECEIPT_FONT, `url(${receiptFontUrl})`, { weight: '700' })
    fontLoading = face.load().then((f) => { document.fonts.add(f); return true }).catch(() => { fontLoading = null; return false })
  }
  return fontLoading
}
const receiptFontReady = () => {
  try { return document.fonts.check(`700 20px "${RECEIPT_FONT}"`) } catch { return false }
}
loadReceiptFont() // já carrega ao abrir o PDV (e fica no cache para funcionar sem internet)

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
  const lineH = Math.round(fontPx * 1.25)
  const gap = 18
  const textX = size + gap
  ctx.font = `bold ${fontPx}px ${MONO}`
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
    ctx.font = `bold ${fontPx}px ${MONO}`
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
  // Nos modos econômicos o texto ao lado fica mais claro; o QR continua inteiro para o celular ler
  if (lines.length) thinDots(d, W, size, qualityOf(quality).dots, textX)
  ctx.putImageData(img, 0, 0)
  return canvas
}

// Apaga parte dos pontos pretos (a partir da coluna x0): 75 = 1 em cada 4, 50 = metade, em xadrez
function thinDots(d, W, H, dots, x0 = 0) {
  if (dots >= 100) return
  for (let y = 0; y < H; y++) {
    for (let x = x0; x < W; x++) {
      const keep = dots >= 75 ? !(x % 2 === 1 && y % 2 === 1) : (x + y) % 2 === 0
      if (!keep) { const i = (y * W + x) * 4; d[i] = d[i + 1] = d[i + 2] = 255 }
    }
  }
}

// ---------------------------------------------------------------------------
// Cupom inteiro como imagem (modos econômicos), com a mesma grade da fonte da impressora:
// fonte A = 12 x 24 pontos, fonte B (small) = 9 pontos de largura, letra dupla = 24 x 48, 30 pontos por linha
// ---------------------------------------------------------------------------
const LINE_DOTS = 30

export function receiptCanvas(lines, width = 48, quality = 'normal') {
  const W = paperDots(width)
  const qrs = new Map()
  let H = 0
  for (const l of lines) {
    if (l.qr) {
      let c = null
      try { c = qrBlockCanvas(l.qr, width, quality) } catch { /* sem QR */ }
      qrs.set(l, c)
      H += (c ? c.height : 0) + LINE_DOTS
    } else H += l.big ? LINE_DOTS * 2 : LINE_DOTS
  }
  const canvas = document.createElement('canvas')
  canvas.width = W
  canvas.height = H
  const ctx = canvas.getContext('2d')
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, W, H)
  ctx.fillStyle = '#000'
  ctx.textBaseline = 'top'

  // Tamanho da letra que cabe na célula de cada fonte
  ctx.font = `bold 100px ${MONO}`
  const ratio = ctx.measureText('M').width / 100 || 0.6
  const fontFor = (cell, cellH) => Math.min(Math.floor(cell / ratio), cellH)

  const blocks = []
  let y = 0
  for (const l of lines) {
    if (l.qr) {
      const c = qrs.get(l)
      if (c) { blocks.push([c, y]); y += c.height }
      y += LINE_DOTS
      continue
    }
    const cell = l.big ? 24 : l.small ? 9 : 12
    const rowH = l.big ? LINE_DOTS * 2 : LINE_DOTS
    const px = fontFor(cell, l.big ? 46 : l.small ? 17 : 23)
    const cols = Math.floor(W / cell)
    const chars = Array.from(String(l.text || '')).slice(0, cols)
    const start = l.align === 'center' ? Math.floor((cols - chars.length) / 2) : l.align === 'right' ? cols - chars.length : 0
    ctx.font = `bold ${px}px ${MONO}`
    const top = y + Math.max(0, Math.floor(((l.big ? 48 : l.small ? 17 : 24) - px) / 2))
    chars.forEach((ch, i) => {
      if (ch === ' ') return
      const w = ctx.measureText(ch).width
      ctx.fillText(ch, (start + i) * cell + (cell - w) / 2, top)
    })
    y += rowH
  }

  // Preto ou branco e, nos modos econômicos, só parte dos pontos
  const img = ctx.getImageData(0, 0, W, H)
  const d = img.data
  for (let i = 0; i < d.length; i += 4) {
    const v = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000 < 140 ? 0 : 255
    d[i] = d[i + 1] = d[i + 2] = v
    d[i + 3] = 255
  }
  thinDots(d, W, H, qualityOf(quality).dots)
  ctx.putImageData(img, 0, 0)
  for (const [c, top] of blocks) ctx.drawImage(c, 0, top) // QR já pronto (inteiro), por cima
  return canvas
}

// Imagem do canvas em ESC/POS (GS v 0: 1 bit por ponto, 8 pontos por byte), em faixas de até 128 linhas
// (algumas térmicas têm memória pequena para uma imagem só)
function rasterBytes(canvas) {
  const W = canvas.width
  const H = canvas.height
  const rowBytes = Math.ceil(W / 8)
  const d = canvas.getContext('2d').getImageData(0, 0, W, H).data
  const out = []
  for (let y = 0; y < H; y++) {
    if (y % 128 === 0) {
      const h = Math.min(128, H - y)
      out.push(0x1d, 0x76, 0x30, 0x00, rowBytes & 0xff, rowBytes >> 8, h & 0xff, h >> 8)
    }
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
// Texto em bytes da impressora. Caracteres de controle (ESC, GS, DLE…) viram espaço: um nome ou observação
// digitado pelo cliente na loja não pode virar comando (abrir a gaveta, cortar, desconfigurar a impressora).
function encode(text) {
  const out = []
  for (const ch of String(text)) {
    const c = ch.charCodeAt(0)
    if (c < 0x20 || c === 0x7f) out.push(0x20)
    else if (c < 0x80) out.push(c)
    else if (CP860[ch] !== undefined) out.push(CP860[ch])
    else {
      const plain = ch.normalize('NFD').replace(/[̀-ͯ]/g, '')
      out.push(plain && plain.charCodeAt(0) < 0x80 ? plain.charCodeAt(0) : 0x3f) // "?" para o que a impressora não tem
    }
  }
  return out
}

export function toEscPos(lines, width = 48, quality = 'normal') {
  if (qualityOf(quality).dots < 100) {
    // Modos econômicos: o cupom inteiro como imagem, com parte dos pontos apagados
    try {
      const b = [0x1b, 0x40, 0x1b, 0x61, 0]
      for (const x of rasterBytes(receiptCanvas(lines, width, quality))) b.push(x)
      b.push(0x1b, 0x64, 5, 0x1d, 0x56, 66, 0) // avança e corta
      return new Uint8Array(b)
    } catch { /* sem canvas: sai no modo normal */ }
  }
  const b = [0x1b, 0x40, 0x1b, 0x74, 3] // inicia + tabela PC860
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
// Envio
// ---------------------------------------------------------------------------
function toBase64(bytes) {
  let s = ''
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i])
  return btoa(s)
}

function printViaWindowsDriver(bytes) {
  // ZapCakes Print para Windows: o link zapcakesprint: abre o driver instalado, que manda à impressora
  // (na primeira vez o Chrome pergunta se pode abrir; marque "Sempre permitir").
  // O Windows limita o tamanho do link (~32 mil caracteres): cupom grande (imagem, modos econômicos) vai compactado,
  // em base64url, e precisa do driver 1.1.0 ou mais novo.
  const plain = toBase64(bytes)
  if (plain.length < 20000) { window.location.href = `zapcakesprint:base64,${plain}`; return }
  const packed = toBase64(deflateSync(bytes, { level: 9 })).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  window.location.href = `zapcakesprint:deflate,${packed}`
}

function printViaZapCakesPrint(bytes) {
  // App ZapCakes Print (Android): recebe os bytes ESC/POS e manda direto à impressora de rede configurada nele
  window.location.href = `intent:base64,${toBase64(bytes)}#Intent;scheme=zapcakesprint;package=com.zapcakes.print;end;`
}

// Imprime o cupom da venda. Devolve uma mensagem de erro (texto) ou null.
export function printSale(sale, { prefs = readPrinterPrefs(), settings = readReceiptSettings() } = {}) {
  if (!isWindows() && !isAndroid()) return 'A impressão do cupom usa o driver ZapCakes Print, disponível para Android e Windows.'
  printLines(receiptLines(sale, settings, prefs.width), prefs)
  return null
}

// Imprime o pedido da confeitaria, sem valores. Devolve uma mensagem de erro (texto) ou null.
export function printOrder(order, { prefs = readPrinterPrefs(), settings = readReceiptSettings() } = {}) {
  if (!isWindows() && !isAndroid()) return 'A impressão usa o driver ZapCakes Print, disponível para Android e Windows.'
  printLines(orderLines(order, settings, prefs.width), prefs)
  return null
}

function printLines(lines, prefs) {
  const send = () => {
    const bytes = toEscPos(lines, prefs.width, prefs.quality)
    if (isWindows()) printViaWindowsDriver(bytes)
    else printViaZapCakesPrint(bytes)
  }
  // A imagem do cupom (QR e modos econômicos) usa a fonte do ZapCakes: se ainda não carregou, espera um instante
  if (receiptFontReady()) send()
  else loadReceiptFont().finally(send)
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
