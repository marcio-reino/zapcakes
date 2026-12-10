import prisma from '../config/database.js'
import { parseReceiptSettings, presentReceiptSettings, storeUrlOf } from '../services/pdv-settings.service.js'
import { pdvLog } from '../services/pdv-log.service.js'

// Configurações do PDV da conta: textos do cupom e QR Code da loja online.
// O cabeçalho é sempre o nome da empresa (cadastro da Empresa) e o QR leva ao endereço da loja (Loja online no painel).
async function accountOf(userId) {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    select: { name: true, account: { select: { companyName: true, slug: true, storeActive: true } } },
  })
  return {
    companyName: user?.account?.companyName || user?.name || '',
    store: { url: storeUrlOf(process.env.FRONTEND_URL, user?.account?.slug), active: !!user?.account?.storeActive },
  }
}

export class PdvSettingsController {
  async get(request) {
    const userId = request.user.id
    const [row, acc] = await Promise.all([prisma.pdvSettings.findUnique({ where: { userId } }), accountOf(userId)])
    return presentReceiptSettings(row, acc.companyName, acc.store)
  }

  async update(request) {
    const userId = request.user.id
    const data = parseReceiptSettings(request.body)
    const row = await prisma.pdvSettings.upsert({ where: { userId }, create: { userId, ...data }, update: data })
    await pdvLog(request, {
      category: 'CADASTRO',
      action: 'CUPOM_CONFIG',
      description: `Cupom alterado (cabeçalho, rodapé e QR Code da loja ${data.qrEnabled ? 'ligado' : 'desligado'}; pedidos da confeitaria ${data.orderShowPrices ? 'com' : 'sem'} valores e ${data.orderQrEnabled ? 'com' : 'sem'} QR Code)`,
    })
    const acc = await accountOf(userId)
    return presentReceiptSettings(row, acc.companyName, acc.store)
  }
}
