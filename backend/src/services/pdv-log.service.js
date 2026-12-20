import prisma from '../config/database.js'

// Log do PDV: cada operação feita no caixa vira uma linha com data e hora.
// Gravar o log nunca derruba a operação: se falhar, só aparece no log do servidor.

export const LOG_CATEGORIES = ['VENDA', 'CAIXA', 'CADASTRO', 'FINANCEIRO', 'SEGURANCA']

const brlFmt = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' })
export const brl = (v) => brlFmt.format(Number(v) || 0).replace(/ /g, ' ')

export const METHOD_LABELS = { CASH: 'Dinheiro', PIX: 'Pix', DEBIT: 'Débito', CREDIT: 'Crédito', TERM: 'A prazo' }

export function paymentsText(payments = []) {
  return payments.map((p) => `${METHOD_LABELS[p.method] || p.method} ${brl(p.amount)}`).join(' + ')
}

const clip = (v, n) => (v === null || v === undefined ? null : String(v).replace(/\s+/g, ' ').trim().slice(0, n) || null)

// Filtros da listagem: categoria, busca, dia (AAAA-MM-DD, no fuso de Brasília) e paginação por id
export function parseLogQuery(q = {}) {
  const where = {}
  const category = String(q.category || '').toUpperCase()
  if (LOG_CATEGORIES.includes(category)) where.category = category
  const search = clip(q.q, 100)
  if (search) where.OR = [{ description: { contains: search } }, { operatorName: { contains: search } }, { registerName: { contains: search } }]
  if (/^\d{4}-\d{2}-\d{2}$/.test(String(q.date || ''))) {
    const start = new Date(`${q.date}T00:00:00-03:00`)
    if (!Number.isNaN(start.getTime())) where.createdAt = { gte: start, lt: new Date(start.getTime() + 24 * 60 * 60 * 1000) }
  }
  const before = Number(q.before)
  if (Number.isInteger(before) && before > 0) where.id = { lt: before }
  const limit = Math.min(200, Math.max(1, Number(q.limit) || 100))
  return { where, limit }
}

// Quem fez: o caixa aberto deste aparelho (cabeçalho X-Pdv-Session, mandado pelo PDV)
async function contextOf(request, session) {
  if (session) {
    return { sessionId: session.id, operatorName: session.operatorName, registerName: session.register?.name || null }
  }
  const id = Number(request.headers?.['x-pdv-session'])
  if (!Number.isInteger(id) || id <= 0) return {}
  const s = await prisma.cashSession.findFirst({
    where: { id, userId: request.user.id },
    select: { id: true, operatorName: true, register: { select: { name: true } } },
  })
  return s ? { sessionId: s.id, operatorName: s.operatorName, registerName: s.register?.name || null } : {}
}

export async function pdvLog(request, { category, action, description, amount = null, session = null, at = null }) {
  try {
    const ctx = await contextOf(request, session)
    await prisma.pdvLog.create({
      data: {
        userId: request.user.id,
        category,
        action: clip(action, 40),
        description: clip(description, 500) || '-',
        amount: amount === null || amount === undefined ? null : Math.round(Number(amount) * 100) / 100,
        sessionId: ctx.sessionId || null,
        registerName: clip(ctx.registerName, 60),
        operatorName: clip(ctx.operatorName, 100),
        ...(at ? { createdAt: at } : {}),
      },
    })
  } catch (err) {
    request.log?.error?.({ err }, 'falha ao gravar o log do PDV')
  }
}

// O pedido veio do PDV? (o PDV manda o caixa aberto em todas as chamadas)
export const fromPdv = (request) => !!request.headers?.['x-pdv-session']
