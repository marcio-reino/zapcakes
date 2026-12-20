import bcrypt from 'bcryptjs'
import prisma from '../config/database.js'
import evolutionApi from '../config/evolution.js'
import { normalizePhone, isValidPhone } from '../services/pdv-order.service.js'
import { parseCustomerDocument } from '../services/pdv-sale.service.js'
import { temporaryPassword, storeLoginUrl, buildWelcomeMessage, whatsappNumber } from '../services/customer-welcome.service.js'
import { pdvLog } from '../services/pdv-log.service.js'
import { requireAccessPassword } from '../services/access-password.service.js'

// Envia as boas-vindas (site, login e senha) pelo WhatsApp do ZapCakes; se ele estiver fora do ar,
// pelo WhatsApp conectado da própria confeitaria. Nunca derruba o cadastro: devolve o que aconteceu.
// Limite de boas-vindas por conta (a mensagem sai pelo número da plataforma: evita uso para spam)
const WELCOME_PER_HOUR = 30
// Nome da empresa na mensagem: uma linha, sem links e sem formatação do WhatsApp
const safeCompanyName = (name) => String(name || '')
  .replace(/[\u0000-\u001f\u007f]+/g, ' ')
  .replace(/(https?:\/\/|www\.)\S*/gi, '')
  .replace(/[*_~`]/g, '')
  .replace(/\s+/g, ' ')
  .trim()
  .slice(0, 60) || 'ZapCakes'

async function sendWelcome(request, userId, customer, password) {
  try {
    const recent = await prisma.customer.count({ where: { userId, createdAt: { gte: new Date(Date.now() - 60 * 60 * 1000) } } })
    if (recent > WELCOME_PER_HOUR) return { sent: false, reason: `Limite de ${WELCOME_PER_HOUR} boas-vindas por hora atingido` }
    const account = await prisma.account.findUnique({ where: { userId }, select: { companyName: true, slug: true, storeActive: true } })
    const loginUrl = account?.storeActive ? storeLoginUrl(process.env.FRONTEND_URL, account.slug) : null
    if (!loginUrl) return { sent: false, reason: 'Loja online desativada: sem link para mandar' }

    const instance = await prisma.instance.findFirst({ where: { instanceName: 'ZapCakes-System', status: 'CONNECTED' } })
      || await prisma.instance.findFirst({ where: { userId, status: 'CONNECTED' } })
    if (!instance) return { sent: false, reason: 'Nenhum WhatsApp conectado para enviar' }

    const text = buildWelcomeMessage({ companyName: safeCompanyName(account.companyName), loginUrl, name: customer.name, phone: customer.phone, password })
    await evolutionApi.post(`/message/sendText/${instance.instanceName}`, { number: whatsappNumber(customer.phone), text }, { timeout: 15000 })
    return { sent: true, via: instance.instanceName === 'ZapCakes-System' ? 'zapcakes' : 'loja' }
  } catch (err) {
    request.log.warn({ userId, customerId: customer.id, err: err.response?.data?.message || err.message }, 'Falha ao enviar boas-vindas do cliente')
    return { sent: false, reason: 'O WhatsApp não aceitou a mensagem' }
  }
}

// Clientes da confeitaria vistos pelo PDV ("Pedido para a confeitaria"): busca pelo telefone e cadastro rápido.
// É o mesmo cadastro do site: o cliente entra com o celular e a senha e vê o pedido em "Meus pedidos".
// Ao cadastrar, ele recebe pelo WhatsApp o link do site, o login e a senha (digitada ou provisória).

const present = (c) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email, document: c.document || null, hasPassword: !!c.password, termAllowed: !!c.termAllowed })

// Venda a prazo: para todos os clientes (padrão) ou só para os habilitados nas Configurações do PDV → Clientes
export async function termForAll(userId) {
  const row = await prisma.pdvSettings.findUnique({ where: { userId }, select: { termAllCustomers: true } })
  return row ? row.termAllCustomers !== false : true
}

async function findByPhone(userId, phone) {
  const norm = normalizePhone(phone)
  const candidates = await prisma.customer.findMany({
    where: { userId, active: true, phone: { not: null } },
    select: { id: true, name: true, phone: true, email: true, password: true, document: true },
  })
  return candidates.find((c) => normalizePhone(c.phone) === norm) || null
}

export class PdvCustomerController {
  // GET /pdv/customers/lookup?phone=
  async lookup(request, reply) {
    const phone = request.query?.phone
    if (!isValidPhone(phone)) return reply.status(400).send({ error: 'Informe o celular com DDD' })
    const customer = await findByPhone(request.user.id, phone)
    return { customer: customer ? present(customer) : null }
  }

  // GET /pdv/customers/search?q= → clientes por nome, CPF ou celular (venda a prazo)
  async search(request, reply) {
    const userId = request.user.id
    const q = String(request.query?.q || '').trim().slice(0, 100)
    if (q.length < 2) return reply.status(400).send({ error: 'Digite pelo menos 2 letras ou números' })
    const d = q.replace(/\D/g, '')
    const or = [{ name: { contains: q } }]
    if (d.length >= 3) {
      or.push({ phone: { contains: normalizePhone(d) || d } }, { document: { contains: d } })
    }
    const rows = await prisma.customer.findMany({
      where: { userId, active: true, OR: or },
      select: { id: true, name: true, phone: true, email: true, password: true, document: true, termAllowed: true },
      orderBy: { name: 'asc' },
      take: 20,
    })
    const all = await termForAll(userId)
    return { termForAll: all, customers: rows.map((c) => ({ ...present(c), canTerm: all || !!c.termAllowed })) }
  }

  // GET /pdv/term-settings → { allCustomers, customers: [habilitados] }
  async termSettings(request) {
    const userId = request.user.id
    const [all, customers] = await Promise.all([
      termForAll(userId),
      prisma.customer.findMany({
        where: { userId, active: true, termAllowed: true },
        select: { id: true, name: true, phone: true, email: true, password: true, document: true, termAllowed: true },
        orderBy: { name: 'asc' },
      }),
    ])
    return { allCustomers: all, customers: customers.map(present) }
  }

  // PUT /pdv/term-settings { allCustomers, password } (senha de acesso)
  async updateTermSettings(request, reply) {
    const userId = request.user.id
    if (typeof request.body?.allCustomers !== 'boolean') return reply.status(400).send({ error: 'Informe se a venda a prazo vale para todos' })
    if (!(await requireAccessPassword(request, reply))) return reply
    const allCustomers = request.body.allCustomers
    await prisma.pdvSettings.upsert({ where: { userId }, create: { userId, termAllCustomers: allCustomers }, update: { termAllCustomers: allCustomers } })
    await pdvLog(request, {
      category: 'CADASTRO', action: 'A_PRAZO_CONFIG',
      description: allCustomers ? 'Venda a prazo liberada para todos os clientes' : 'Venda a prazo só para os clientes habilitados',
    })
    return { allCustomers }
  }

  // PUT /pdv/customers/:id/term { allowed, password } (senha de acesso): habilita ou tira o cliente da venda a prazo
  async setTerm(request, reply) {
    const userId = request.user.id
    if (typeof request.body?.allowed !== 'boolean') return reply.status(400).send({ error: 'Informe se o cliente fica habilitado' })
    const customer = await prisma.customer.findFirst({ where: { id: Number(request.params.id) || 0, userId, active: true }, select: { id: true, name: true } })
    if (!customer) return reply.status(404).send({ error: 'Cliente não encontrado' })
    if (!(await requireAccessPassword(request, reply))) return reply
    const allowed = request.body.allowed
    const row = await prisma.customer.update({
      where: { id: customer.id },
      data: { termAllowed: allowed },
      select: { id: true, name: true, phone: true, email: true, password: true, document: true, termAllowed: true },
    })
    await pdvLog(request, {
      category: 'CADASTRO', action: allowed ? 'A_PRAZO_HABILITADO' : 'A_PRAZO_DESABILITADO',
      description: `${customer.name} ${allowed ? 'habilitado para' : 'tirado da'} venda a prazo`,
    })
    return { customer: present(row) }
  }

  // POST /pdv/customers { name, phone, document?, password? }
  async create(request, reply) {
    const userId = request.user.id
    const { name, phone, password, document } = request.body || {}
    const cleanName = String(name || '').trim().slice(0, 191)
    if (!cleanName) return reply.status(400).send({ error: 'Informe o nome do cliente' })
    if (!isValidPhone(phone)) return reply.status(400).send({ error: 'Informe o celular com DDD' })
    if (password && String(password).length < 4) return reply.status(400).send({ error: 'A senha precisa ter pelo menos 4 caracteres' })
    const doc = parseCustomerDocument(document)
    if (doc.error) return reply.status(400).send({ error: 'CPF inválido' })
    if (doc.value && await prisma.customer.findFirst({ where: { userId, document: doc.value, active: true }, select: { id: true } })) {
      return reply.status(409).send({ error: 'Já existe um cliente com este CPF' })
    }

    if (await findByPhone(userId, phone)) return reply.status(409).send({ error: 'Já existe um cliente com este celular' })

    // Sem senha digitada, o PDV cria uma provisória para mandar nas boas-vindas
    const plain = password ? String(password) : temporaryPassword()
    const customer = await prisma.customer.create({
      data: {
        userId,
        name: cleanName,
        phone: normalizePhone(phone),
        document: doc.value,
        password: await bcrypt.hash(plain, 10),
      },
    })
    const welcome = await sendWelcome(request, userId, customer, plain)
    const termAll = await termForAll(userId)
    await pdvLog(request, { category: 'CADASTRO', action: 'CLIENTE_NOVO', description: `Cliente cadastrado: ${customer.name} · ${welcome.sent ? 'boas-vindas enviadas no WhatsApp' : `boas-vindas não enviadas (${welcome.reason})`}` })
    // canTerm: se pode vender a prazo para ele já (cliente novo não é habilitado sozinho quando é "só alguns")
    return reply.status(201).send({ customer: { ...present(customer), canTerm: termAll }, welcome })
  }
}
