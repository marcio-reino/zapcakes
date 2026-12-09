// Textos do cupom do PDV: linha abaixo do nome da empresa e 3 linhas de rodapé (até 48 caracteres, a largura do papel de 80 mm)
export const RECEIPT_LINE_MAX = 48

const clean = (v) => {
  const s = String(v ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, RECEIPT_LINE_MAX)
  return s || null
}

export function parseReceiptSettings(body = {}) {
  const footer = Array.isArray(body.receiptFooter) ? body.receiptFooter : []
  return {
    receiptHeader: clean(body.receiptHeader),
    receiptFooter1: clean(footer[0]),
    receiptFooter2: clean(footer[1]),
    receiptFooter3: clean(footer[2]),
  }
}

export function presentReceiptSettings(row, companyName) {
  return {
    companyName: companyName || '',
    receiptHeader: row?.receiptHeader || '',
    receiptFooter: [row?.receiptFooter1 || '', row?.receiptFooter2 || '', row?.receiptFooter3 || ''],
  }
}
