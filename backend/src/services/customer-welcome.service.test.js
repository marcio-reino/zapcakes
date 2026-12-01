import { describe, it, expect } from 'vitest'
import { temporaryPassword, storeLoginUrl, buildWelcomeMessage, whatsappNumber } from './customer-welcome.service.js'

describe('boas-vindas do cliente', () => {
  it('senha provisória com 6 caracteres fáceis de ler', () => {
    const p = temporaryPassword()
    expect(p).toMatch(/^[a-hj-km-np-z2-9]{6}$/)
    expect(temporaryPassword(() => 0)).toBe('aaaaaa')
  })

  it('link de login da loja', () => {
    expect(storeLoginUrl('https://app.zapcakes.com/', 'bii-cakes')).toBe('https://app.zapcakes.com/loja/bii-cakes/login')
    expect(storeLoginUrl('', 'x')).toBeNull()
    expect(storeLoginUrl('https://a.com', null)).toBeNull()
  })

  it('mensagem com site, login e senha', () => {
    const msg = buildWelcomeMessage({ companyName: 'Bii Cakes', loginUrl: 'https://a.com/loja/b/login', name: 'Ana Maria', phone: '21999998888', password: 'k7mp2x' })
    expect(msg).toContain('*Bii Cakes*')
    expect(msg).toContain('Olá, Ana!')
    expect(msg).toContain('Site: https://a.com/loja/b/login')
    expect(msg).toContain('Login: (21) 99999-8888')
    expect(msg).toContain('Senha: k7mp2x')
    expect(msg).toContain('Meus pedidos')
  })

  it('número do WhatsApp com 55', () => {
    expect(whatsappNumber('21999998888')).toBe('5521999998888')
    expect(whatsappNumber('5521999998888')).toBe('5521999998888')
  })
})
