import prisma from '../config/database.js'
import { parseLogQuery } from '../services/pdv-log.service.js'

// Log do PDV: GET /pdv/logs?category=VENDA&q=texto&date=AAAA-MM-DD&before=<id>&limit=100
export class PdvLogController {
  async list(request) {
    const { where, limit } = parseLogQuery(request.query)
    const rows = await prisma.pdvLog.findMany({
      where: { ...where, userId: request.user.id },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      take: limit + 1,
    })
    const more = rows.length > limit
    const items = rows.slice(0, limit).map((r) => ({
      id: r.id,
      category: r.category,
      action: r.action,
      description: r.description,
      amount: r.amount === null ? null : Number(r.amount),
      registerName: r.registerName,
      operatorName: r.operatorName,
      createdAt: r.createdAt,
    }))
    return { items, nextBefore: more ? items[items.length - 1].id : null }
  }
}
