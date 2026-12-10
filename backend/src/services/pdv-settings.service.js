// Textos do cupom do PDV: linha abaixo do nome da empresa e 3 linhas de rodapé (até 48 caracteres, a largura do papel de 80 mm),
// e o QR Code com o link da loja online no rodapé, com um texto ao lado
export const RECEIPT_LINE_MAX = 48
export const QR_TEXT_MAX = 90

const clean = (v, max = RECEIPT_LINE_MAX) => {
  const s = String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)
  return s || null
}

export function parseReceiptSettings(body = {}) {
  const footer = Array.isArray(body.receiptFooter) ? body.receiptFooter : []
  return {
    receiptHeader: clean(body.receiptHeader),
    receiptFooter1: clean(footer[0]),
    receiptFooter2: clean(footer[1]),
    receiptFooter3: clean(footer[2]),
    qrEnabled: body.qrEnabled === true,
    qrText: clean(body.qrText, QR_TEXT_MAX),
    orderShowPrices: body.orderShowPrices === true,
    orderQrEnabled: body.orderQrEnabled !== false,
  }
}

// Link da loja online da conta (null enquanto a loja não tem endereço)
export function storeUrlOf(frontendUrl, slug) {
  if (!frontendUrl || !slug) return null
  return `${String(frontendUrl).replace(/\/$/, '')}/loja/${slug}`
}

export function presentReceiptSettings(row, companyName, store = {}) {
  return {
    companyName: companyName || '',
    receiptHeader: row?.receiptHeader || '',
    receiptFooter: [row?.receiptFooter1 || '', row?.receiptFooter2 || '', row?.receiptFooter3 || ''],
    qrEnabled: !!row?.qrEnabled,
    qrText: row?.qrText || '',
    // Pedidos da confeitaria: valores (desligado de fábrica) e QR Code com o link público do pedido (ligado de fábrica)
    orderShowPrices: !!row?.orderShowPrices,
    orderQrEnabled: row ? row.orderQrEnabled !== false : true,
    storeUrl: store.url || null,
    storeActive: !!store.active,
  }
}
