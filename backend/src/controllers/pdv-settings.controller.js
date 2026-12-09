import prisma from '../config/database.js'
import { parseReceiptSettings, presentReceiptSettings } from '../services/pdv-settings.service.js'
import { pdvLog } from '../services/pdv-log.service.js'

// Configurações do PDV da conta: textos do cupom. O cabeçalho é sempre o nome da empresa (cadastro da Empresa).
async function companyNameOf(userId) {
  const user = await prisma.user.findUnique({ where: { id: userId }, select: { name: true, account: { select: { companyName: true } } } })
  return user?.account?.companyName || user?.name || ''
}

export class PdvSettingsController {
  async get(request) {
    const userId = request.user.id
    const [row, companyName] = await Promise.all([prisma.pdvSettings.findUnique({ where: { userId } }), companyNameOf(userId)])
    return presentReceiptSettings(row, companyName)
  }

  async update(request) {
    const userId = request.user.id
    const data = parseReceiptSettings(request.body)
    const row = await prisma.pdvSettings.upsert({ where: { userId }, create: { userId, ...data }, update: data })
    await pdvLog(request, { category: 'CADASTRO', action: 'CUPOM_CONFIG', description: 'Textos do cupom alterados (cabeçalho e rodapé)' })
    return presentReceiptSettings(row, await companyNameOf(userId))
  }
}
