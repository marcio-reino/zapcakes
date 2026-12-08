import prisma from '../config/database.js'
import { requireAccessPassword } from '../services/access-password.service.js'
import { pdvLog } from '../services/pdv-log.service.js'

// Caixas (PDV): cadastro e situação de cada um (aberto por quem, vendas do caixa aberto, último caixa).
// Um caixa pode estar aberto em um aparelho por vez; vários caixas podem estar abertos ao mesmo tempo.

const round2 = (v) => Math.round(Number(v) * 100) / 100
const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 60)

export class PdvRegisterController {
  async list(request) {
    const userId = request.user.id
    // Garante pelo menos um caixa (o primeiro uso do PDV cria o "Caixa 01")
    if (!(await prisma.pdvRegister.count({ where: { userId } }))) {
      await prisma.pdvRegister.create({ data: { userId, name: 'Caixa 01' } })
    }
    const registers = await prisma.pdvRegister.findMany({
      where: { userId },
      include: {
        _count: { select: { sessions: true } },
        sessions: { orderBy: { openedAt: 'desc' }, take: 1, select: { id: true, status: true, operatorName: true, openedAt: true, closedAt: true } },
      },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    })
    const lastIds = registers.map((r) => r.sessions[0]?.id).filter(Boolean)
    const totals = lastIds.length
      ? await prisma.sale.groupBy({ by: ['sessionId'], where: { sessionId: { in: lastIds }, status: 'COMPLETED' }, _count: { _all: true }, _sum: { total: true } })
      : []
    const bySession = new Map(totals.map((t) => [t.sessionId, t]))
    return registers.map((r) => {
      const last = r.sessions[0] || null
      const t = last ? bySession.get(last.id) : null
      return {
        id: r.id,
        name: r.name,
        active: r.active,
        sessions: r._count.sessions,
        lastSession: last && {
          ...last,
          salesCount: t?._count._all || 0,
          salesTotal: round2(t?._sum.total || 0),
        },
      }
    })
  }

  async create(request, reply) {
    const userId = request.user.id
    const name = cleanName(request.body?.name)
    if (!name) return reply.status(400).send({ error: 'Informe o nome do caixa' })
    if (await prisma.pdvRegister.findFirst({ where: { userId, name } })) return reply.status(409).send({ error: 'Já existe um caixa com este nome' })
    const r = await prisma.pdvRegister.create({ data: { userId, name } })
    await pdvLog(request, { category: 'CADASTRO', action: 'CAIXA_NOVO', description: `Caixa cadastrado: ${name}` })
    return reply.status(201).send({ id: r.id, name: r.name, active: r.active })
  }

  async update(request, reply) {
    const userId = request.user.id
    const id = Number(request.params.id)
    const r = await prisma.pdvRegister.findFirst({ where: { id, userId } })
    if (!r) return reply.status(404).send({ error: 'Caixa não encontrado' })
    if (!(await requireAccessPassword(request, reply))) return reply
    const data = {}
    if (request.body?.name !== undefined) {
      data.name = cleanName(request.body.name)
      if (!data.name) return reply.status(400).send({ error: 'Informe o nome do caixa' })
      if (await prisma.pdvRegister.findFirst({ where: { userId, name: data.name, id: { not: id } } })) return reply.status(409).send({ error: 'Já existe um caixa com este nome' })
    }
    if (request.body?.active !== undefined) {
      data.active = !!request.body.active
      if (!data.active) {
        const open = await prisma.cashSession.findFirst({ where: { registerId: id, status: 'OPEN' }, select: { id: true } })
        if (open) return reply.status(409).send({ error: 'Este caixa está aberto. Feche antes de desativar.' })
      }
    }
    const saved = await prisma.pdvRegister.update({ where: { id }, data })
    const what = [
      data.name && data.name !== r.name && `renomeado de ${r.name} para ${data.name}`,
      data.active !== undefined && data.active !== r.active && (data.active ? 'ativado' : 'desativado'),
    ].filter(Boolean)
    if (what.length) await pdvLog(request, { category: 'CADASTRO', action: 'CAIXA_EDITADO', description: `Caixa ${r.name} ${what.join(' e ')}` })
    return { id: saved.id, name: saved.name, active: saved.active }
  }
  // Caixa nunca é excluído (decisão do dono): só desativado ou ativado
}
