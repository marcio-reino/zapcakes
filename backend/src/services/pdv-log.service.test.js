import { describe, it, expect, vi } from 'vitest'

vi.mock('../config/database.js', () => ({ default: {} }))
const { parseLogQuery, paymentsText, brl } = await import('./pdv-log.service.js')

describe('parseLogQuery', () => {
  it('sem filtros traz os 100 mais recentes', () => {
    expect(parseLogQuery({})).toEqual({ where: {}, limit: 100 })
  })

  it('aceita categoria, busca, dia e paginação', () => {
    const { where, limit } = parseLogQuery({ category: 'venda', q: '  nº 12 ', date: '2026-12-08', before: '500', limit: '50' })
    expect(where.category).toBe('VENDA')
    expect(where.OR[0]).toEqual({ description: { contains: 'nº 12' } })
    expect(where.createdAt.gte.toISOString()).toBe('2026-12-08T03:00:00.000Z')
    expect(where.createdAt.lt.toISOString()).toBe('2026-12-09T03:00:00.000Z')
    expect(where.id).toEqual({ lt: 500 })
    expect(limit).toBe(50)
  })

  it('ignora valores inválidos', () => {
    const { where, limit } = parseLogQuery({ category: 'xpto', date: '08/12/2026', before: 'abc', limit: '9999' })
    expect(where).toEqual({})
    expect(limit).toBe(200)
  })
})

describe('textos do log', () => {
  it('formata valores e formas de pagamento', () => {
    expect(brl(1234.5)).toBe('R$ 1.234,50')
    expect(paymentsText([{ method: 'CASH', amount: 20 }, { method: 'PIX', amount: 5.5 }])).toBe('Dinheiro R$ 20,00 + Pix R$ 5,50')
  })
})
