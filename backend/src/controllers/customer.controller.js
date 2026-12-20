import prisma from '../config/database.js'
import bcrypt from 'bcryptjs'
import { parseCustomerDocument } from '../services/pdv-sale.service.js'

// Cliente sem o hash da senha (o painel só precisa saber se ele já tem senha para o site)
const safe = ({ password, ...c }) => ({ ...c, hasPassword: !!password })

export class CustomerController {
  async list(request, reply) {
    const customers = await prisma.customer.findMany({
      where: { userId: request.user.id },
      orderBy: { name: 'asc' },
    })
    return customers.map(safe)
  }

  async getById(request, reply) {
    const customer = await prisma.customer.findFirst({
      where: { id: Number(request.params.id), userId: request.user.id },
    })
    if (!customer) {
      return reply.status(404).send({ error: 'Cliente não encontrado' })
    }
    return safe(customer)
  }

  async create(request, reply) {
    const { name, phone, email, password, notes, street, number, complement, neighborhood, city, state, zipCode, reference, document } = request.body

    if (!name) {
      return reply.status(400).send({ error: 'Nome é obrigatório' })
    }
    const doc = parseCustomerDocument(document)
    if (doc.error) return reply.status(400).send({ error: 'CPF inválido' })

    const data = {
      userId: request.user.id,
      name, phone: phone ? phone.replace(/\D/g, '') : phone, email, notes,
      street, number, complement, neighborhood, city, state, zipCode, reference,
      document: doc.value,
    }

    if (password) {
      data.password = await bcrypt.hash(password, 10)
    }

    const customer = await prisma.customer.create({ data })
    return reply.status(201).send(safe(customer))
  }

  async update(request, reply) {
    const customer = await prisma.customer.findFirst({
      where: { id: Number(request.params.id), userId: request.user.id },
    })
    if (!customer) {
      return reply.status(404).send({ error: 'Cliente não encontrado' })
    }

    const { name, phone, email, password, notes, street, number, complement, neighborhood, city, state, zipCode, reference, active, document } = request.body

    const data = { name, phone: phone ? phone.replace(/\D/g, '') : phone, email, notes, street, number, complement, neighborhood, city, state, zipCode, reference, active }
    if (document !== undefined) {
      const doc = parseCustomerDocument(document)
      if (doc.error) return reply.status(400).send({ error: 'CPF inválido' })
      data.document = doc.value
    }

    if (password) {
      data.password = await bcrypt.hash(password, 10)
    }

    const updated = await prisma.customer.update({
      where: { id: customer.id },
      data,
    })

    return safe(updated)
  }

  async delete(request, reply) {
    const customer = await prisma.customer.findFirst({
      where: { id: Number(request.params.id), userId: request.user.id },
    })
    if (!customer) {
      return reply.status(404).send({ error: 'Cliente não encontrado' })
    }

    await prisma.customer.delete({ where: { id: customer.id } })
    return { message: 'Cliente removido com sucesso' }
  }
}
