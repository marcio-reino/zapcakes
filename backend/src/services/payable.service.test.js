import { describe, it, expect } from 'vitest'
import { spTodayYmd, addDaysYmd, classifyDue, summarize, describeDue, dateFromYmd } from './payable.service.js'

describe('spTodayYmd', () => {
  it('usa o dia de Brasília perto da meia-noite', () => {
    // 01/12 02:00 UTC ainda é 30/11 23:00 em São Paulo
    expect(spTodayYmd(new Date('2026-12-01T02:00:00Z'))).toBe('2026-11-30')
    expect(spTodayYmd(new Date('2026-12-01T03:30:00Z'))).toBe('2026-12-01')
  })
})

describe('addDaysYmd', () => {
  it('vira mês e ano', () => {
    expect(addDaysYmd('2026-11-30', 3)).toBe('2026-12-03')
    expect(addDaysYmd('2026-12-30', 3)).toBe('2027-01-02')
  })
})

describe('classifyDue', () => {
  const today = '2026-11-30'
  it('classifica vencido, hoje, em breve e depois', () => {
    expect(classifyDue('2026-11-29', today)).toBe('OVERDUE')
    expect(classifyDue('2026-11-30', today)).toBe('TODAY')
    expect(classifyDue('2026-12-01', today)).toBe('SOON')
    expect(classifyDue('2026-12-03', today)).toBe('SOON')
    expect(classifyDue('2026-12-04', today)).toBe('LATER')
  })
})

describe('summarize', () => {
  it('soma por grupo e lista o que pede atenção', () => {
    const p = (id, ymd, amount) => ({ id, dueDate: dateFromYmd(ymd), amount })
    const s = summarize([p(1, '2026-11-20', 100), p(2, '2026-11-30', 50.5), p(3, '2026-12-02', 10), p(4, '2027-01-10', 999)], '2026-11-30')
    expect(s.overdue).toEqual({ count: 1, amount: 100 })
    expect(s.dueToday).toEqual({ count: 1, amount: 50.5 })
    expect(s.dueSoon).toEqual({ count: 1, amount: 10 })
    expect(s.later).toEqual({ count: 1, amount: 999 })
    expect(s.attention.map((x) => x.id)).toEqual([1, 2, 3])
    expect(s.attention[0].dueDate).toBe('2026-11-20')
  })
})

describe('describeDue', () => {
  it('texto amigável', () => {
    const t = '2026-11-30'
    expect(describeDue('2026-11-29', t)).toBe('venceu ontem')
    expect(describeDue('2026-11-25', t)).toBe('venceu há 5 dias')
    expect(describeDue('2026-11-30', t)).toBe('vence hoje')
    expect(describeDue('2026-12-01', t)).toBe('vence amanhã')
    expect(describeDue('2026-12-10', t)).toBe('vence em 10 dias')
  })
})
