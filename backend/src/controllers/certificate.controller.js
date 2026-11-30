import prisma from '../config/database.js'
import { encryptionKey, encrypt, readPfx, certificateStatus } from '../services/certificate.service.js'

const MAX_SIZE = 200 * 1024 // um .pfx A1 tem poucos KB

function present(c, accountDocument) {
  if (!c) return null
  const own = String(accountDocument || '').replace(/\D/g, '')
  return {
    subjectName: c.subjectName,
    document: c.document,
    issuerName: c.issuerName,
    serialNumber: c.serialNumber,
    validFrom: c.validFrom,
    validTo: c.validTo,
    ...certificateStatus(c.validTo),
    documentMismatch: !!(own && c.document && own !== c.document),
    updatedAt: c.updatedAt,
  }
}

async function accountDocument(userId) {
  const account = await prisma.account.findUnique({ where: { userId }, select: { document: true } })
  return account?.document || null
}

export class CertificateController {
  // Dados do certificado cadastrado (nunca devolve o arquivo nem a senha)
  async get(request) {
    const userId = request.user.id
    const [cert, doc] = await Promise.all([
      prisma.digitalCertificate.findUnique({ where: { userId } }),
      accountDocument(userId),
    ])
    return { certificate: present(cert, doc) }
  }

  // Cadastra ou substitui o certificado: { file: base64 do .pfx, password }
  async save(request, reply) {
    const key = encryptionKey()
    if (!key) return reply.status(503).send({ error: 'O servidor ainda não está configurado para guardar certificados. Avise o suporte.' })

    const { file, password, fileName } = request.body || {}
    if (!file) return reply.status(400).send({ error: 'Selecione o arquivo do certificado (.pfx ou .p12)' })
    if (fileName && !/\.(pfx|p12)$/i.test(String(fileName))) return reply.status(400).send({ error: 'O certificado A1 é um arquivo .pfx ou .p12' })
    if (!password) return reply.status(400).send({ error: 'Informe a senha do certificado' })

    let buffer
    try {
      buffer = Buffer.from(String(file).replace(/^data:[^,]*,/, ''), 'base64')
    } catch {
      return reply.status(400).send({ error: 'Arquivo inválido' })
    }
    if (!buffer.length || buffer.length > MAX_SIZE) return reply.status(400).send({ error: 'Arquivo inválido ou grande demais para um certificado A1' })

    const parsed = readPfx(buffer, password)
    if (parsed.error) return reply.status(400).send({ error: parsed.error })
    const info = parsed.data
    if (certificateStatus(info.validTo).status === 'EXPIRED') {
      return reply.status(400).send({ error: `Este certificado venceu em ${info.validTo.toLocaleDateString('pt-BR')}. Envie um certificado válido.` })
    }

    const userId = request.user.id
    const data = {
      fileData: encrypt(buffer, key),
      passwordData: encrypt(String(password), key),
      subjectName: info.subjectName,
      document: info.document,
      issuerName: info.issuerName,
      serialNumber: info.serialNumber,
      validFrom: info.validFrom,
      validTo: info.validTo,
    }
    const saved = await prisma.digitalCertificate.upsert({ where: { userId }, create: { userId, ...data }, update: data })
    return reply.status(201).send({ certificate: present(saved, await accountDocument(userId)) })
  }

  async remove(request) {
    await prisma.digitalCertificate.deleteMany({ where: { userId: request.user.id } })
    return { certificate: null }
  }
}
