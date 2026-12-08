import prisma from '../config/database.js'
import { requireAccessPassword } from '../services/access-password.service.js'
import { pdvLog } from '../services/pdv-log.service.js'

// Operadores do caixa: cadastro simples (nome e ativo). Quem abre o caixa escolhe um deles.
// Excluir não apaga o histórico: o nome continua gravado nos caixas já abertos/fechados.

const DUPLICATE = 'Já existe um operador com este nome'

function cleanName(v) {
  return String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, 100)
}

const present = (o, sessions = 0) => ({ id: o.id, name: o.name, active: o.active, sessions })

export class PdvOperatorController {
  async list(request) {
    const userId = request.user.id
    const operators = await prisma.pdvOperator.findMany({
      where: { userId },
      include: { _count: { select: { sessions: true } } },
      orderBy: [{ active: 'desc' }, { name: 'asc' }],
    })
    return operators.map((o) => present(o, o._count.sessions))
  }

  async create(request, reply) {
    const name = cleanName(request.body?.name)
    if (!name) return reply.status(400).send({ error: 'Informe o nome do operador' })
    try {
      const op = await prisma.pdvOperator.create({ data: { userId: request.user.id, name } })
      await pdvLog(request, { category: 'CADASTRO', action: 'OPERADOR_NOVO', description: `Operador cadastrado: ${name}` })
      return reply.status(201).send(present(op))
    } catch (err) {
      if (err.code === 'P2002') return reply.status(409).send({ error: DUPLICATE })
      throw err
    }
  }

  async update(request, reply) {
    const userId = request.user.id
    const id = Number(request.params.id)
    const op = await prisma.pdvOperator.findFirst({ where: { id, userId } })
    if (!op) return reply.status(404).send({ error: 'Operador não encontrado' })
    if (!(await requireAccessPassword(request, reply))) return reply
    const data = {}
    if (request.body?.name !== undefined) {
      data.name = cleanName(request.body.name)
      if (!data.name) return reply.status(400).send({ error: 'Informe o nome do operador' })
    }
    if (request.body?.active !== undefined) data.active = !!request.body.active
    try {
      const saved = await prisma.pdvOperator.update({ where: { id }, data })
      const what = [
        data.name && data.name !== op.name && `renomeado de ${op.name} para ${data.name}`,
        data.active !== undefined && data.active !== op.active && (data.active ? 'ativado' : 'desativado'),
      ].filter(Boolean)
      if (what.length) await pdvLog(request, { category: 'CADASTRO', action: 'OPERADOR_EDITADO', description: `Operador ${op.name} ${what.join(' e ')}` })
      return present(saved)
    } catch (err) {
      if (err.code === 'P2002') return reply.status(409).send({ error: DUPLICATE })
      throw err
    }
  }

  async remove(request, reply) {
    const userId = request.user.id
    const id = Number(request.params.id)
    const op = await prisma.pdvOperator.findFirst({ where: { id, userId } })
    if (!op) return reply.status(404).send({ error: 'Operador não encontrado' })
    if (!(await requireAccessPassword(request, reply))) return reply
    const open = await prisma.cashSession.findFirst({ where: { userId, operatorId: id, status: 'OPEN' }, select: { id: true } })
    if (open) return reply.status(409).send({ error: 'Este operador está com o caixa aberto. Feche o caixa antes de excluir.' })
    await prisma.pdvOperator.delete({ where: { id } })
    await pdvLog(request, { category: 'CADASTRO', action: 'OPERADOR_EXCLUIDO', description: `Operador excluído: ${op.name}` })
    return { ok: true }
  }
}
