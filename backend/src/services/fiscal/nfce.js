// Emissão de NFC-e (cupom fiscal) — preparada, ainda desligada.
//
// Como ligar no futuro:
//  1. Configuração fiscal da padaria (regime tributário, IE, CSC/ID do token, série, ambiente, certificado A1).
//  2. Um provedor que implemente { emit(document, config), cancel(sale, reason, config), status(sale, config) }
//     — Focus NFe, NFe.io, ACBr etc. — registrado em getFiscalProvider().
//  3. Ao concluir a venda: sale.fiscalStatus = PENDING → provider.emit(buildNfceDocument(...)) →
//     grava fiscalKey/fiscalNumber/fiscalProtocol/fiscalXmlUrl e AUTHORIZED (ou ERROR + fiscalMessage).
// A venda já guarda tudo o que o cupom precisa: dados fiscais de cada item, forma de pagamento (tPag) e CPF na nota.

// Documento neutro (independe do provedor) com os dados da NFC-e e a lista do que falta para emitir
export function buildNfceDocument(sale) {
  const missing = []
  const items = (sale.items || []).map((it, idx) => {
    const n = idx + 1
    if (!it.ncm) missing.push(`Item ${n} (${it.name}): sem NCM`)
    if (!it.cfop) missing.push(`Item ${n} (${it.name}): sem CFOP`)
    if (!it.taxSituation) missing.push(`Item ${n} (${it.name}): sem CST/CSOSN`)
    if (it.fiscalOrigin === null || it.fiscalOrigin === undefined) missing.push(`Item ${n} (${it.name}): sem origem`)
    return {
      number: n,
      code: String(it.productId ?? n),
      gtin: it.barcode && /^\d{8}$|^\d{12,14}$/.test(it.barcode) ? it.barcode : 'SEM GTIN',
      description: it.name,
      ncm: it.ncm || null,
      cest: it.cest || null,
      cfop: it.cfop || null,
      unit: it.commercialUnit || (it.soldBy === 'KG' ? 'KG' : 'UN'),
      quantity: Number(it.quantity),
      unitPrice: Number(it.unitPrice),
      total: Number(it.total),
      origin: it.fiscalOrigin ?? null,
      taxSituation: it.taxSituation || null,
    }
  })
  const doc = String(sale.customerDocument || '')
  return {
    issuedAt: sale.soldAt,
    customer: doc ? (doc.length === 11 ? { cpf: doc } : { cnpj: doc }) : null,
    items,
    discount: Number(sale.discount || 0),
    total: Number(sale.total),
    payments: (sale.payments || []).map((p) => ({ tPag: p.fiscalCode, amount: Number(p.amount) })),
    change: Number(sale.change || 0),
    missing,
    ready: missing.length === 0,
  }
}

// Nenhum provedor configurado ainda: as vendas ficam com fiscalStatus NONE (controle interno)
export function getFiscalProvider() {
  return null
}
