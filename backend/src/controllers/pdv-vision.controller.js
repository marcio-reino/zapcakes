import prisma from '../config/database.js'
import { UploadService } from '../services/upload.service.js'
import { MAX_VISION_IMAGES, parseEmbedding, parseImageDataUrl } from '../services/pdv-vision.service.js'
import { pdvLog } from '../services/pdv-log.service.js'

// Leitor por imagem (prova de conceito): fotos de referência dos produtos e suas assinaturas.
const VISION_PRESET = { maxDimension: 640, quality: 82 }

const present = (v) => ({ id: v.id, productId: v.productId, imageUrl: v.imageUrl, createdAt: v.createdAt })

export class PdvVisionController {
  // Assinaturas de todos os produtos com foto, para a câmera comparar no próprio aparelho
  async index(request) {
    const rows = await prisma.productVisionImage.findMany({
      where: { userId: request.user.id, product: { active: true } },
      select: { productId: true, embedding: true },
      orderBy: { id: 'asc' },
    })
    const byProduct = new Map()
    for (const r of rows) {
      if (!byProduct.has(r.productId)) byProduct.set(r.productId, [])
      byProduct.get(r.productId).push(r.embedding)
    }
    return [...byProduct].map(([productId, vectors]) => ({ productId, vectors }))
  }

  async list(request, reply) {
    const userId = request.user.id
    const productId = Number(request.params.id)
    const product = await prisma.product.findFirst({ where: { id: productId, userId }, select: { id: true } })
    if (!product) return reply.status(404).send({ error: 'Produto não encontrado' })
    const rows = await prisma.productVisionImage.findMany({ where: { productId, userId }, orderBy: { id: 'asc' } })
    return rows.map(present)
  }

  // POST /pdv/products/:id/vision { image: dataURL, embedding: number[] }
  async add(request, reply) {
    const userId = request.user.id
    const productId = Number(request.params.id)
    const product = await prisma.product.findFirst({ where: { id: productId, userId }, select: { id: true, name: true } })
    if (!product) return reply.status(404).send({ error: 'Produto não encontrado' })
    const count = await prisma.productVisionImage.count({ where: { productId, userId } })
    if (count >= MAX_VISION_IMAGES) return reply.status(409).send({ error: `Cada produto aceita até ${MAX_VISION_IMAGES} fotos. Remova uma para trocar.` })
    const image = parseImageDataUrl(request.body?.image)
    if (image.error) return reply.status(400).send({ error: image.error })
    const embedding = parseEmbedding(request.body?.embedding)
    if (embedding.error) return reply.status(400).send({ error: embedding.error })

    const { url } = await UploadService.uploadBuffer(image.value.buffer, image.value.mimetype, `pdv-vision/${userId}`, VISION_PRESET)
    const row = await prisma.productVisionImage.create({ data: { userId, productId, imageUrl: url, embedding: embedding.value } })
    await pdvLog(request, { category: 'CADASTRO', action: 'FOTO_RECONHECIMENTO', description: `Foto de reconhecimento adicionada: ${product.name} (${count + 1} de ${MAX_VISION_IMAGES})` })
    return reply.status(201).send(present(row))
  }

  async remove(request, reply) {
    const userId = request.user.id
    const row = await prisma.productVisionImage.findFirst({ where: { id: Number(request.params.id), userId }, include: { product: { select: { name: true } } } })
    if (!row) return reply.status(404).send({ error: 'Foto não encontrada' })
    await prisma.productVisionImage.delete({ where: { id: row.id } })
    const key = UploadService.getKeyFromUrl(row.imageUrl)
    if (key) UploadService.deleteFile(key).catch((err) => request.log.warn({ err }, 'falha ao apagar a foto de reconhecimento'))
    await pdvLog(request, { category: 'CADASTRO', action: 'FOTO_RECONHECIMENTO', description: `Foto de reconhecimento removida: ${row.product.name}` })
    return { ok: true }
  }
}
