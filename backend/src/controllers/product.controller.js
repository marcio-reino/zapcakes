import prisma from '../config/database.js'
import { resolveOwnedEventId } from '../services/catalog-event.service.js'
import { parsePdvFields, duplicateFieldMessage } from '../services/product-pdv.service.js'
import { pdvLog, fromPdv, brl } from '../services/pdv-log.service.js'

// Salva o produto e transforma "código repetido" em 409 com mensagem clara
async function savePdvAware(reply, fn) {
  try {
    return await fn()
  } catch (err) {
    const msg = duplicateFieldMessage(err)
    if (msg) {
      reply.status(409).send({ error: msg })
      return null
    }
    throw err
  }
}

const eventSelect = { id: true, name: true, slug: true }

const productAdditionalsInclude = {
  productAdditionals: {
    where: { additional: { active: true } },
    include: { additional: true },
    orderBy: { sortOrder: 'asc' },
  },
}

function mapAdditionals(product) {
  if (!product) return product
  const additionals = (product.productAdditionals || []).map((pa) => ({
    id: pa.additional.id,
    description: pa.additional.description,
    imageUrl: pa.additional.imageUrl,
    price: pa.additional.price,
  }))
  const { productAdditionals, ...rest } = product
  return { ...rest, additionals }
}

async function syncProductAdditionals(userId, productId, additionalIds) {
  if (!Array.isArray(additionalIds)) return
  const unique = [...new Set(additionalIds.map((x) => Number(x)).filter((x) => !isNaN(x)))]
  if (unique.length > 0) {
    const owned = await prisma.additional.findMany({
      where: { id: { in: unique }, userId, active: true },
      select: { id: true },
    })
    if (owned.length !== unique.length) {
      const err = new Error('Um ou mais adicionais inválidos')
      err.statusCode = 400
      throw err
    }
  }
  await prisma.$transaction([
    prisma.productAdditional.deleteMany({ where: { productId } }),
    ...(unique.length > 0
      ? [
          prisma.productAdditional.createMany({
            data: unique.map((additionalId, idx) => ({ productId, additionalId, sortOrder: idx })),
          }),
        ]
      : []),
  ])
}

// Categoria e ficha técnica precisam ser da própria conta (senão o produto ficaria ligado a dados de outra conta)
async function foreignRef(userId, categoryId, recipeId) {
  if (categoryId !== undefined && categoryId !== null && categoryId !== '') {
    const ok = await prisma.category.findFirst({ where: { id: Number(categoryId), userId }, select: { id: true } })
    if (!ok) return 'Categoria não encontrada'
  }
  if (recipeId) {
    const ok = await prisma.recipe.findFirst({ where: { id: Number(recipeId), userId }, select: { id: true } })
    if (!ok) return 'Ficha técnica não encontrada'
  }
  return null
}

export class ProductController {
  async list(request, reply) {
    const { categoryId, active, eventId } = request.query
    const where = { userId: request.user.id }
    if (categoryId) where.categoryId = Number(categoryId)
    if (active !== undefined) where.active = active === 'true'
    if (eventId === 'none') where.eventId = null
    else if (eventId) where.eventId = Number(eventId)

    const products = await prisma.product.findMany({
      where,
      include: {
        category: true,
        event: { select: eventSelect },
        recipe: {
          include: {
            items: { include: { material: { select: { id: true, name: true, unit: true, basePrice: true } } } },
          },
        },
        ...productAdditionalsInclude,
      },
      orderBy: { name: 'asc' },
    })
    return products.map(mapAdditionals)
  }

  async create(request, reply) {
    const { categoryId, name, description, price, imageUrl, minOrder, maxOrder, allowInspirationImages, inspirationInstruction, maxInspirationImages, recipeId, additionalIds } = request.body

    let eventId
    try {
      eventId = await resolveOwnedEventId(request.user.id, request.body.eventId)
    } catch (err) {
      return reply.status(err.statusCode || 500).send({ error: err.message })
    }

    const pdv = parsePdvFields(request.body)
    if (pdv.error) return reply.status(400).send({ error: pdv.error })
    const foreign = await foreignRef(request.user.id, categoryId, recipeId)
    if (foreign) return reply.status(400).send({ error: foreign })

    const product = await savePdvAware(reply, () => prisma.product.create({
      data: {
        userId: request.user.id, categoryId, name, description, price, imageUrl,
        minOrder: minOrder || 1,
        maxOrder: maxOrder || 500,
        allowInspirationImages: allowInspirationImages || false,
        inspirationInstruction: inspirationInstruction || null,
        maxInspirationImages: maxInspirationImages || 3,
        recipeId: recipeId || null,
        eventId: eventId ?? null,
        ...pdv.data,
      },
    }))
    if (!product) return reply

    if (Array.isArray(additionalIds)) {
      try {
        await syncProductAdditionals(request.user.id, product.id, additionalIds)
      } catch (err) {
        return reply.status(err.statusCode || 500).send({ error: err.message })
      }
    }

    const created = await prisma.product.findUnique({
      where: { id: product.id },
      include: { category: true, event: { select: eventSelect }, ...productAdditionalsInclude },
    })
    if (fromPdv(request)) await pdvLog(request, { category: 'CADASTRO', action: 'PRODUTO_NOVO', description: `Produto cadastrado: ${created.name} · ${brl(created.price)}` })
    return reply.status(201).send(mapAdditionals(created))
  }

  async getById(request, reply) {
    const { id } = request.params
    const product = await prisma.product.findFirst({
      where: { id: Number(id), userId: request.user.id },
      include: {
        category: true,
        event: { select: eventSelect },
        recipe: {
          include: {
            items: { include: { material: { select: { id: true, name: true, unit: true, basePrice: true } } } },
          },
        },
        ...productAdditionalsInclude,
      },
    })

    if (!product) {
      return reply.status(404).send({ error: 'Produto não encontrado' })
    }

    return mapAdditionals(product)
  }

  async update(request, reply) {
    const { id } = request.params
    const { categoryId, name, description, price, imageUrl, active, minOrder, maxOrder, allowInspirationImages, inspirationInstruction, maxInspirationImages, recipeId, additionalIds } = request.body

    const product = await prisma.product.findFirst({
      where: { id: Number(id), userId: request.user.id },
    })
    if (!product) {
      return reply.status(404).send({ error: 'Produto não encontrado' })
    }

    let eventId
    try {
      eventId = await resolveOwnedEventId(request.user.id, request.body.eventId)
    } catch (err) {
      return reply.status(err.statusCode || 500).send({ error: err.message })
    }

    const pdv = parsePdvFields(request.body)
    if (pdv.error) return reply.status(400).send({ error: pdv.error })
    const foreign = await foreignRef(request.user.id, categoryId, recipeId)
    if (foreign) return reply.status(400).send({ error: foreign })

    const saved = await savePdvAware(reply, () => prisma.product.update({
      where: { id: Number(id) },
      data: { categoryId, name, description, price, imageUrl, active, minOrder, maxOrder, allowInspirationImages, inspirationInstruction, maxInspirationImages, recipeId: recipeId !== undefined ? (recipeId || null) : undefined, eventId, ...pdv.data },
    }))
    if (!saved) return reply

    if (Array.isArray(additionalIds)) {
      try {
        await syncProductAdditionals(request.user.id, product.id, additionalIds)
      } catch (err) {
        return reply.status(err.statusCode || 500).send({ error: err.message })
      }
    }

    const updated = await prisma.product.findUnique({
      where: { id: product.id },
      include: { category: true, event: { select: eventSelect }, ...productAdditionalsInclude },
    })
    if (fromPdv(request)) await pdvLog(request, { category: 'CADASTRO', action: 'PRODUTO_EDITADO', description: `Produto editado: ${updated.name} · ${brl(updated.price)}` })
    return mapAdditionals(updated)
  }

  async delete(request, reply) {
    const product = await prisma.product.findFirst({
      where: { id: Number(request.params.id), userId: request.user.id },
    })
    if (!product) {
      return reply.status(404).send({ error: 'Produto não encontrado' })
    }

    await prisma.product.delete({ where: { id: product.id } })
    return { message: 'Produto removido com sucesso' }
  }
}
