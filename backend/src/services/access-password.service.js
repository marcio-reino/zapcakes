import bcrypt from 'bcryptjs'
import prisma from '../config/database.js'
import { pdvLog } from './pdv-log.service.js'

// Senha de acesso (a mesma do login) para confirmar operações sensíveis do PDV:
// editar/desativar caixas e editar/desativar/excluir operadores.
// Erra 5 vezes seguidas → bloqueia por 5 minutos (por conta).
// Resposta 403 com code ACCESS_PASSWORD (401 derrubaria a sessão no front).

export const MAX_TRIES = 5
export const LOCK_MS = 5 * 60 * 1000

export function createAccessGuard({ findHash, compare, now = () => Date.now() }) {
  const fails = new Map() // userId -> { count, lockedUntil }

  return async function check(userId, password) {
    const f = fails.get(userId)
    if (f?.lockedUntil && f.lockedUntil > now()) return 'locked'
    if (typeof password !== 'string' || !password) return 'missing'
    // A tentativa conta ANTES de comparar a senha (sem await no meio): pedidos em paralelo não escapam da trava
    const count = (f && !(f.lockedUntil && f.lockedUntil <= now()) ? f.count : 0) + 1
    fails.set(userId, count >= MAX_TRIES ? { count: 0, lockedUntil: now() + LOCK_MS } : { count, lockedUntil: null })
    const hash = await findHash(userId)
    if (hash && (await compare(password, hash))) {
      fails.delete(userId)
      return 'ok'
    }
    return count >= MAX_TRIES ? 'locked' : 'wrong'
  }
}

const MESSAGES = {
  missing: 'Digite a senha de acesso para confirmar',
  wrong: 'Senha incorreta',
  locked: 'Muitas tentativas erradas. Aguarde 5 minutos e tente de novo.',
}

const check = createAccessGuard({
  findHash: async (id) => (await prisma.user.findUnique({ where: { id }, select: { password: true } }))?.password,
  compare: (plain, hash) => bcrypt.compare(plain, hash),
})

// Uso no controller: if (!(await requireAccessPassword(request, reply))) return reply
export async function requireAccessPassword(request, reply) {
  const result = await check(request.user.id, request.body?.password)
  if (result === 'ok') return true
  if (result !== 'missing') {
    await pdvLog(request, {
      category: 'SEGURANCA', action: result === 'locked' ? 'SENHA_BLOQUEADA' : 'SENHA_INCORRETA',
      description: `${result === 'locked' ? 'Confirmação bloqueada por 5 minutos (muitas senhas erradas)' : 'Senha de acesso incorreta'} ao tentar ${request.method === 'DELETE' ? 'excluir' : 'alterar'} ${request.url.includes('/operators') ? 'operador' : /term/.test(request.url) ? 'a venda a prazo' : /receivables|sales/.test(request.url) ? 'cobrança a prazo' : 'caixa'}`,
    })
  }
  reply.status(403).send({ error: MESSAGES[result], code: 'ACCESS_PASSWORD' })
  return false
}
