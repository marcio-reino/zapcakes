import bcrypt from 'bcryptjs'
import prisma from '../config/database.js'
import { normalizePhone, isValidPhone } from '../services/pdv-order.service.js'

// Clientes da confeitaria vistos pelo PDV ("Pedido para a confeitaria"): busca pelo telefone e cadastro rápido.
// É o mesmo cadastro do site: com senha, o cliente entra e vê o pedido em "Meus pedidos";
// sem senha, ele cria uma em "Esqueci minha senha" com o mesmo celular.

const present = (c) => ({ id: c.id, name: c.name, phone: c.phone, email: c.email, hasPassword: !!c.password })

async function findByPhone(userId, phone) {
  const norm = normalizePhone(phone)
  const candidates = await prisma.customer.findMany({
    where: { userId, active: true, phone: { not: null } },
    select: { id: true, name: true, phone: true, email: true, password: true },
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

  // POST /pdv/customers { name, phone, password? }
  async create(request, reply) {
    const userId = request.user.id
    const { name, phone, password } = request.body || {}
    const cleanName = String(name || '').trim().slice(0, 191)
    if (!cleanName) return reply.status(400).send({ error: 'Informe o nome do cliente' })
    if (!isValidPhone(phone)) return reply.status(400).send({ error: 'Informe o celular com DDD' })
    if (password && String(password).length < 4) return reply.status(400).send({ error: 'A senha precisa ter pelo menos 4 caracteres' })

    if (await findByPhone(userId, phone)) return reply.status(409).send({ error: 'Já existe um cliente com este celular' })

    const customer = await prisma.customer.create({
      data: {
        userId,
        name: cleanName,
        phone: normalizePhone(phone),
        password: password ? await bcrypt.hash(String(password), 10) : null,
      },
    })
    return reply.status(201).send({ customer: present(customer) })
  }
}
