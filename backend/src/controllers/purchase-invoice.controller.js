import prisma from '../config/database.js'
import { pdvLog, brl } from '../services/pdv-log.service.js'
import {
  parseAccessKey, parseNfeXml, suggestSaleTax, stockFromItem, dateOnly,
} from '../services/purchase-invoice.service.js'
import { isValidGtin, parsePdvFields } from '../services/product-pdv.service.js'
import { getInvoiceDownloader } from '../services/fiscal/meudanfe.js'

const MAX_FACTOR = 10000 // unidades de estoque por unidade da nota (ex.: caixa com 10.000 itens)

const httpError = (statusCode, message) => Object.assign(new Error(message), { statusCode })
const fail = (reply, err) => {
  if (err.statusCode) return reply.status(err.statusCode).send({ error: err.message })
  throw err
}
const onlyDigits = (v) => String(v || '').replace(/\D/g, '')
const round2 = (v) => Math.round(Number(v) * 100) / 100

async function findDuplicate(userId, accessKey) {
  if (!accessKey) return null
  return prisma.purchaseInvoice.findUnique({
    where: { userId_accessKey: { userId, accessKey } },
    select: { id: true, entryDate: true, number: true },
  })
}

// "REFRIGERANTE LATA 350ML" → "Refrigerante Lata 350ml" (nome sugerido para o produto novo)
function niceName(text) {
  return String(text || '').toLowerCase().replace(/(^|\s)(\p{L})/gu, (m, sp, l) => sp + l.toUpperCase()).trim().slice(0, 191)
}

// Fator sugerido quando a nota informa a unidade tributável (ex.: 2 FD = 24 UN → 12 por fardo)
function suggestedFactor(item) {
  if (item.taxUnit && item.taxUnit !== item.unit && item.taxQuantity > 0 && item.quantity > 0) {
    const f = item.taxQuantity / item.quantity
    if (f > 1 && Number.isFinite(f)) return Math.round(f * 10000) / 10000
  }
  return 1
}

// Para cada item da nota, procura o produto/insumo: 1) vínculo com o fornecedor, 2) código de barras
async function matchItems(userId, supplierDocument, items) {
  const supplier = supplierDocument
    ? await prisma.supplier.findUnique({ where: { userId_document: { userId, document: supplierDocument } }, select: { id: true } })
    : null
  const links = supplier
    ? await prisma.supplierItem.findMany({
      where: { supplierId: supplier.id, supplierCode: { in: items.map((i) => i.supplierCode).filter(Boolean) } },
      include: {
        product: { select: { id: true, name: true, soldBy: true, price: true } },
        material: { select: { id: true, name: true, unit: true } },
      },
    })
    : []
  const gtins = items.flatMap((i) => [i.gtin, i.packGtin]).filter(Boolean)
  const byBarcode = gtins.length
    ? await prisma.product.findMany({ where: { userId, barcode: { in: gtins } }, select: { id: true, name: true, soldBy: true, price: true, barcode: true } })
    : []

  return items.map((item) => {
    const link = links.find((l) => l.supplierCode === item.supplierCode && (l.product || l.material))
    const saleTax = suggestSaleTax(item.taxSituation)
    const suggestion = {
      name: niceName(item.description),
      barcode: item.gtin && isValidGtin(item.gtin) ? item.gtin : null,
      ncm: item.ncm, cest: item.cest, fiscalOrigin: item.origin, ...saleTax,
    }
    if (link) {
      return {
        ...item, suggestion,
        match: link.product
          ? { target: 'PRODUCT', product: { ...link.product, price: Number(link.product.price) }, by: 'SUPPLIER_CODE' }
          : { target: 'MATERIAL', material: link.material, by: 'SUPPLIER_CODE' },
        conversionFactor: Number(link.conversionFactor),
      }
    }
    const unit = byBarcode.find((p) => p.barcode === item.gtin)
    const pack = byBarcode.find((p) => p.barcode === item.packGtin)
    const found = unit || pack
    return {
      ...item, suggestion,
      match: found ? { target: 'PRODUCT', product: { ...found, price: Number(found.price) }, by: 'BARCODE' } : null,
      conversionFactor: suggestedFactor(item),
    }
  })
}

// XML da nota → cabeçalho, itens com sugestão de destino e avisos (não grava nada)
async function interpretXml(userId, xml, expectedKeyRaw) {
  const parsed = parseNfeXml(xml)
  if (parsed.error) throw httpError(400, parsed.error)
  const nota = parsed.data
  const expectedKey = expectedKeyRaw ? onlyDigits(expectedKeyRaw) : null
  if (expectedKey && nota.accessKey && expectedKey !== nota.accessKey) {
    throw httpError(400, 'Este XML é de outra nota: a chave não bate com a lida no código de barras')
  }
  const account = await prisma.account.findUnique({ where: { userId }, select: { document: true } })
  const ownDocument = onlyDigits(account?.document)
  const [duplicate, items] = await Promise.all([
    findDuplicate(userId, nota.accessKey),
    matchItems(userId, nota.supplier.document, nota.items),
  ])
  return {
    ...nota,
    items,
    duplicate,
    recipientMismatch: !!(ownDocument && nota.recipientDocument && ownDocument !== nota.recipientDocument),
  }
}

export class PurchaseInvoiceController {
  // Leitura da chave (código de barras da DANFE): confere, decodifica e avisa se a nota já foi lançada
  async readKey(request, reply) {
    const parsed = parseAccessKey(request.body?.key)
    if (parsed.error) return reply.status(400).send({ error: parsed.error })
    const userId = request.user.id
    const [duplicate, supplier] = await Promise.all([
      findDuplicate(userId, parsed.key),
      prisma.supplier.findUnique({ where: { userId_document: { userId, document: parsed.document } }, select: { id: true, name: true, tradeName: true } }),
    ])
    // Download automático: só NF-e (modelo 55) e só se o serviço estiver configurado no servidor
    const canDownload = !!getInvoiceDownloader() && parsed.model === '55'
    return { ...parsed, duplicate, supplier, canDownload }
  }

  // Leitura do XML: devolve a nota interpretada e a sugestão de destino de cada item (não grava nada)
  async readXml(request, reply) {
    try {
      return await interpretXml(request.user.id, request.body?.xml, request.body?.key)
    } catch (err) {
      return fail(reply, err)
    }
  }

  // Baixa o XML da NF-e pela chave (serviço pago) e devolve igual à leitura do XML, junto com o próprio XML
  async download(request, reply) {
    const downloader = getInvoiceDownloader()
    if (!downloader) return reply.status(503).send({ error: 'O download de notas pela chave não está ativado' })
    const parsed = parseAccessKey(request.body?.key)
    if (parsed.error) return reply.status(400).send({ error: parsed.error })
    if (parsed.model !== '55') return reply.status(400).send({ error: 'Só dá para baixar NF-e (modelo 55). Use o XML ou lance à mão.' })
    const userId = request.user.id
    try {
      // Nota já lançada: não gasta consulta
      const duplicate = await findDuplicate(userId, parsed.key)
      if (duplicate) throw httpError(409, `Esta nota já foi lançada em ${duplicate.entryDate.toLocaleDateString('pt-BR', { timeZone: 'UTC' })}`)
      const { xml, charged } = await downloader.downloadNfeXml(parsed.key)
      request.log.info({ userId, key: parsed.key, charged }, 'NF-e baixada pela chave')
      const nota = await interpretXml(userId, xml, parsed.key)
      await pdvLog(request, { category: 'FINANCEIRO', action: 'NOTA_BAIXADA', description: `Nota baixada pela chave (Meu Danfe) · chave ${parsed.key}${charged ? ' · consulta cobrada' : ''}` })
      return { ...nota, xml, downloadedFrom: downloader.name }
    } catch (err) {
      if (err.statusCode && err.code) request.log.warn({ userId, key: parsed.key, code: err.code }, 'Falha ao baixar NF-e pela chave')
      return fail(reply, err)
    }
  }

  // Produtos (todos, não só os do PDV), insumos e categorias para vincular os itens da nota
  async options(request) {
    const userId = request.user.id
    const [products, materials, categories] = await Promise.all([
      prisma.product.findMany({ where: { userId }, select: { id: true, name: true, soldBy: true, price: true, barcode: true, active: true }, orderBy: { name: 'asc' } }),
      prisma.material.findMany({ where: { userId }, select: { id: true, name: true, unit: true, active: true }, orderBy: { name: 'asc' } }),
      prisma.category.findMany({ where: { userId, active: true }, select: { id: true, name: true }, orderBy: { name: 'asc' } }),
    ])
    return { products: products.map((p) => ({ ...p, price: Number(p.price) })), materials, categories }
  }

  async list(request) {
    const invoices = await prisma.purchaseInvoice.findMany({
      where: { userId: request.user.id },
      include: {
        supplier: { select: { name: true, tradeName: true } },
        installments: { orderBy: { dueDate: 'asc' } },
        _count: { select: { items: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: Math.min(Number(request.query?.limit) || 30, 100),
    })
    return invoices.map(({ xml, ...inv }) => inv)
  }

  // Lança a nota: cria produtos/insumos novos, dá entrada no estoque, atualiza custo,
  // grava o vínculo com o fornecedor e as parcelas a pagar. Tudo numa transação.
  async create(request, reply) {
    const userId = request.user.id
    const body = request.body || {}
    try {
      const source = body.source === 'XML' ? 'XML' : 'MANUAL'
      let header
      let sourceItems

      if (source === 'XML') {
        const parsed = parseNfeXml(body.xml)
        if (parsed.error) throw httpError(400, parsed.error)
        header = parsed.data
        sourceItems = parsed.data.items
      } else {
        const key = body.accessKey ? parseAccessKey(body.accessKey) : null
        if (key?.error) throw httpError(400, key.error)
        const document = onlyDigits(body.supplier?.document) || key?.document || ''
        header = {
          accessKey: key?.key || null,
          model: key?.model || null,
          series: body.series || key?.series || null,
          number: body.number || key?.number || null,
          issuedAt: body.issuedAt || null,
          supplier: document || body.supplier?.name ? { document, name: String(body.supplier?.name || '').trim() || 'Fornecedor' } : null,
          totalProducts: 0,
          totalInvoice: 0,
        }
        sourceItems = (body.items || []).map((i, idx) => ({
          itemNumber: idx + 1,
          supplierCode: i.supplierCode ? String(i.supplierCode).trim().slice(0, 60) : null,
          description: String(i.description || '').trim().slice(0, 255),
          gtin: i.gtin ? String(i.gtin).trim() : null,
          unit: String(i.unit || 'UN').toUpperCase().slice(0, 6),
          quantity: Number(i.quantity) || 0,
          unitPrice: Number(i.unitPrice) || 0,
          total: round2((Number(i.quantity) || 0) * (Number(i.unitPrice) || 0)),
        }))
        if (sourceItems.some((i) => !i.description || i.quantity <= 0)) throw httpError(400, 'Cada item precisa de descrição e quantidade')
        header.totalProducts = round2(sourceItems.reduce((s, i) => s + i.total, 0))
        header.totalInvoice = Number(body.totalInvoice) > 0 ? round2(body.totalInvoice) : header.totalProducts
      }

      if (!sourceItems.length) throw httpError(400, 'A nota não tem itens')
      // Quantidade negativa ou zerada viraria baixa de estoque: a nota é recusada
      if (sourceItems.some((i) => !(Number(i.quantity) > 0))) throw httpError(400, 'A nota tem item com quantidade zerada ou negativa')
      const entryDate = dateOnly(body.entryDate)
      if (!entryDate) throw httpError(400, 'Informe a data de entrada')
      const issuedAt = dateOnly(header.issuedAt) || (header.issuedAt ? new Date(header.issuedAt) : null)

      const installments = (body.installments || []).map((p) => ({ number: p.number ? String(p.number).slice(0, 20) : null, dueDate: dateOnly(p.dueDate), amount: round2(p.amount) }))
      if (installments.some((p) => !p.dueDate || !(p.amount > 0))) throw httpError(400, 'Confira as parcelas: cada uma precisa de vencimento e valor')

      if (await findDuplicate(userId, header.accessKey)) throw httpError(409, 'Esta nota já foi lançada')

      // Decisões do usuário por item (destino, produto/insumo, fator, cadastro novo)
      const decisions = new Map((body.items || []).map((d, idx) => [source === 'XML' ? Number(d.itemNumber) : idx + 1, d]))

      const result = await prisma.$transaction(async (tx) => {
        let supplierId = null
        if (header.supplier?.document) {
          const s = header.supplier
          const supplier = await tx.supplier.upsert({
            where: { userId_document: { userId, document: s.document } },
            create: { userId, document: s.document, name: s.name, tradeName: s.tradeName || null, stateReg: s.stateReg || null, uf: s.uf || null },
            update: { name: s.name, ...(s.tradeName ? { tradeName: s.tradeName } : {}), ...(s.stateReg ? { stateReg: s.stateReg } : {}), ...(s.uf ? { uf: s.uf } : {}) },
          })
          supplierId = supplier.id
        }

        const invoiceItems = []
        const created = { products: 0, materials: 0 }

        for (const item of sourceItems) {
          const d = decisions.get(item.itemNumber) || {}
          const target = ['PRODUCT', 'MATERIAL'].includes(d.target) ? d.target : 'IGNORED'
          const factor = Number(d.conversionFactor) > 0 ? Number(d.conversionFactor) : 1
          if (factor > MAX_FACTOR) throw httpError(400, `Fator de conversão do item ${item.itemNumber} acima de ${MAX_FACTOR}`)
          const { quantity: stockQty, unitCost } = stockFromItem(item, factor)
          let productId = null
          let materialId = null

          if (target === 'PRODUCT') {
            if (d.productId) {
              const p = await tx.product.findFirst({ where: { id: Number(d.productId), userId }, select: { id: true, stock: true } })
              if (!p) throw httpError(400, `Produto do item ${item.itemNumber} não encontrado`)
              productId = p.id
              await tx.product.update({
                where: { id: p.id },
                data: {
                  stock: p.stock === null ? stockQty : { increment: stockQty },
                  ...(d.updateCost !== false ? { costPrice: unitCost } : {}),
                },
              })
            } else {
              const np = d.newProduct || {}
              const category = await tx.category.findFirst({ where: { id: Number(np.categoryId), userId }, select: { id: true } })
              if (!category) throw httpError(400, `Escolha a categoria do produto novo (item ${item.itemNumber})`)
              if (!(Number(np.price) > 0)) throw httpError(400, `Informe o preço de venda do produto novo (item ${item.itemNumber})`)
              const pdv = parsePdvFields({
                soldBy: np.soldBy === 'KG' ? 'KG' : 'UNIT',
                barcode: np.barcode || '',
                commercialUnit: np.soldBy === 'KG' ? 'KG' : 'UN',
              })
              if (pdv.error) throw httpError(400, `Item ${item.itemNumber}: ${pdv.error}`)
              // Dados fiscais vindos da nota: campo fora do padrão é só descartado (são opcionais)
              const fiscalIn = { ncm: item.ncm, cest: item.cest, fiscalOrigin: item.origin, ...suggestSaleTax(item.taxSituation) }
              for (const [k, v] of Object.entries(fiscalIn)) {
                if (v === null || v === undefined || v === '') continue
                const r = parsePdvFields({ [k]: v })
                if (!r.error) Object.assign(pdv.data, r.data)
              }
              // Código de barras já usado por outro produto: cadastra sem ele para não travar o lançamento
              if (pdv.data.barcode && await tx.product.findFirst({ where: { userId, barcode: pdv.data.barcode }, select: { id: true } })) delete pdv.data.barcode
              const product = await tx.product.create({
                data: {
                  userId, categoryId: category.id, name: String(np.name || niceName(item.description)).trim().slice(0, 191),
                  price: round2(np.price), pdvVisible: true, stock: stockQty, costPrice: unitCost, ...pdv.data,
                },
              })
              productId = product.id
              created.products++
            }
          } else if (target === 'MATERIAL') {
            if (d.materialId) {
              const m = await tx.material.findFirst({ where: { id: Number(d.materialId), userId }, select: { id: true } })
              if (!m) throw httpError(400, `Insumo do item ${item.itemNumber} não encontrado`)
              materialId = m.id
              await tx.material.update({
                where: { id: m.id },
                data: { stock: { increment: stockQty }, ...(d.updateCost !== false ? { basePrice: unitCost } : {}) },
              })
            } else {
              const nm = d.newMaterial || {}
              const material = await tx.material.create({
                data: {
                  userId, name: String(nm.name || niceName(item.description)).trim().slice(0, 191),
                  unit: nm.unit ? String(nm.unit).slice(0, 50) : null,
                  category: nm.category ? String(nm.category).slice(0, 100) : null,
                  refCode: item.gtin ? item.gtin.slice(0, 50) : null,
                  basePrice: unitCost, stock: stockQty,
                },
              })
              materialId = material.id
              created.materials++
            }
            await tx.stockMovement.create({
              data: {
                materialId, quantity: stockQty, type: 'PURCHASE_INVOICE',
                description: `Nota ${header.number || 's/n'}${header.supplier?.name ? ` - ${header.supplier.name}` : ''}`.slice(0, 255),
              },
            })
          }

          // Vínculo com o fornecedor: a próxima nota já reconhece o item
          if (supplierId && item.supplierCode && (productId || materialId)) {
            const link = {
              productId, materialId, description: item.description.slice(0, 255), purchaseUnit: item.unit,
              conversionFactor: factor, packBarcode: item.packGtin && item.packGtin !== item.gtin ? item.packGtin : null,
            }
            await tx.supplierItem.upsert({
              where: { supplierId_supplierCode: { supplierId, supplierCode: item.supplierCode } },
              create: { supplierId, supplierCode: item.supplierCode, ...link },
              update: link,
            })
          }

          invoiceItems.push({
            itemNumber: item.itemNumber, supplierCode: item.supplierCode || null, description: item.description,
            gtin: item.gtin || null, ncm: item.ncm || null, cfop: item.cfop || null, taxSituation: item.taxSituation || null,
            unit: item.unit || null, quantity: item.quantity, unitPrice: item.unitPrice, total: item.total,
            target, productId, materialId, conversionFactor: factor, stockQuantity: target === 'IGNORED' ? 0 : stockQty,
          })
        }

        const invoice = await tx.purchaseInvoice.create({
          data: {
            userId, supplierId, supplierName: header.supplier?.name ? String(header.supplier.name).slice(0, 191) : null,
            accessKey: header.accessKey || null, model: header.model || null,
            series: header.series ? String(header.series).slice(0, 3) : null,
            number: header.number ? String(header.number).slice(0, 9) : null,
            issuedAt, entryDate, totalProducts: header.totalProducts || 0, totalInvoice: header.totalInvoice || 0,
            source, xml: source === 'XML' ? String(body.xml) : null,
            notes: body.notes ? String(body.notes).slice(0, 2000) : null,
            items: { create: invoiceItems },
            installments: { create: installments.map((p) => ({ ...p, userId })) },
          },
          include: { installments: true, _count: { select: { items: true } } },
        })
        return { invoice, created }
      }, { timeout: 30000 })

      const { xml, ...invoice } = result.invoice
      await pdvLog(request, {
        category: 'FINANCEIRO', action: 'NOTA_LANCADA', amount: Number(invoice.totalInvoice),
        description: `Nota fiscal lançada: nº ${invoice.number || 's/n'}${invoice.supplierName ? ` · ${invoice.supplierName}` : ''} · ${brl(invoice.totalInvoice)} · ${invoice._count?.items ?? 0} itens · ${invoice.installments?.length || 0} parcela(s)`,
      })
      return reply.status(201).send({ ...invoice, created: result.created })
    } catch (err) {
      if (err?.code === 'P2002' && String(err.meta?.target || '').includes('access_key')) {
        return reply.status(409).send({ error: 'Esta nota já foi lançada' })
      }
      return fail(reply, err)
    }
  }
}
