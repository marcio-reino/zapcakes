import { describe, it, expect, vi } from 'vitest'

vi.mock('../config/database.js', () => ({ default: {} }))
const { createAccessGuard, MAX_TRIES, LOCK_MS } = await import('./access-password.service.js')

function guard() {
  let t = 1_000_000
  const clock = { now: () => t, advance: (ms) => { t += ms } }
  const check = createAccessGuard({
    findHash: async (id) => (id === 1 ? 'hash-certa' : null),
    compare: async (plain, hash) => hash === 'hash-certa' && plain === 'segredo',
    now: clock.now,
  })
  return { check, clock }
}

describe('senha de acesso', () => {
  it('aceita a senha certa', async () => {
    expect(await guard().check(1, 'segredo')).toBe('ok')
  })

  it('pede a senha quando vem vazia', async () => {
    const { check } = guard()
    expect(await check(1, '')).toBe('missing')
    expect(await check(1, undefined)).toBe('missing')
  })

  it('recusa senha errada e usuário sem senha', async () => {
    const { check } = guard()
    expect(await check(1, 'errada')).toBe('wrong')
    expect(await check(2, 'segredo')).toBe('wrong')
  })

  it('bloqueia após 5 erros e libera depois de 5 minutos', async () => {
    const { check, clock } = guard()
    for (let i = 1; i < MAX_TRIES; i++) expect(await check(1, 'errada')).toBe('wrong')
    expect(await check(1, 'errada')).toBe('locked')
    expect(await check(1, 'segredo')).toBe('locked') // nem a certa passa no bloqueio
    clock.advance(LOCK_MS + 1)
    expect(await check(1, 'segredo')).toBe('ok')
  })

  it('acertar zera a contagem de erros', async () => {
    const { check } = guard()
    for (let i = 1; i < MAX_TRIES; i++) await check(1, 'errada')
    expect(await check(1, 'segredo')).toBe('ok')
    expect(await check(1, 'errada')).toBe('wrong')
  })
})
