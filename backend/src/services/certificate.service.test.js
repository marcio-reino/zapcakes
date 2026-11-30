import { describe, it, expect } from 'vitest'
import crypto from 'node:crypto'
import forge from 'node-forge'
import { encryptionKey, encrypt, decrypt, readPfx, certificateStatus } from './certificate.service.js'

// Certificado de teste no formato do e-CNPJ ICP-Brasil ("RAZÃO SOCIAL:CNPJ"), empacotado em .pfx com senha
function makePfx({ password = 'senha123', cn = 'PADARIA TESTE LTDA:11222333000181', withKey = true, days = 365 } = {}) {
  const keys = forge.pki.rsa.generateKeyPair(1024)
  const cert = forge.pki.createCertificate()
  cert.publicKey = keys.publicKey
  cert.serialNumber = '0a1b2c'
  cert.validity.notBefore = new Date(Date.now() - 86400000)
  cert.validity.notAfter = new Date(Date.now() + days * 86400000)
  cert.setSubject([{ shortName: 'CN', value: cn }])
  cert.setIssuer([{ shortName: 'CN', value: 'AC TESTE RFB' }])
  cert.sign(keys.privateKey, forge.md.sha256.create())
  const asn1 = forge.pkcs12.toPkcs12Asn1(withKey ? keys.privateKey : null, [cert], password, { algorithm: '3des' })
  return Buffer.from(forge.asn1.toDer(asn1).getBytes(), 'binary')
}

describe('criptografia', () => {
  const key = crypto.randomBytes(32)
  it('ida e volta (arquivo e senha)', () => {
    const file = crypto.randomBytes(2000)
    expect(decrypt(encrypt(file, key), key).equals(file)).toBe(true)
    expect(decrypt(encrypt('minha senha', key), key).toString('utf8')).toBe('minha senha')
  })
  it('não abre com outra chave nem se o conteúdo for alterado', () => {
    const enc = encrypt('segredo', key)
    expect(() => decrypt(enc, crypto.randomBytes(32))).toThrow()
    const parts = enc.split(':')
    parts[3] = Buffer.from('outra coisa').toString('base64')
    expect(() => decrypt(parts.join(':'), key)).toThrow()
  })
  it('aceita a chave em hex ou base64 de 32 bytes', () => {
    const raw = crypto.randomBytes(32)
    expect(encryptionKey(raw.toString('hex')).equals(raw)).toBe(true)
    expect(encryptionKey(raw.toString('base64')).equals(raw)).toBe(true)
    expect(encryptionKey('curta')).toBeNull()
    expect(encryptionKey('')).toBeNull()
  })
})

describe('readPfx', () => {
  const pfx = makePfx()

  it('lê empresa, CNPJ, emissor e validade', () => {
    const { data, error } = readPfx(pfx, 'senha123')
    expect(error).toBeUndefined()
    expect(data).toMatchObject({ subjectName: 'PADARIA TESTE LTDA', document: '11222333000181', issuerName: 'AC TESTE RFB', serialNumber: '0a1b2c' })
    expect(data.validTo.getTime()).toBeGreaterThan(Date.now())
  })

  it('recusa senha errada', () => {
    expect(readPfx(pfx, 'errada').error).toMatch(/Senha incorreta/)
  })

  it('recusa arquivo que não é certificado', () => {
    expect(readPfx(Buffer.from('não sou um pfx'), 'x').error).toBeTruthy()
  })

  it('recusa certificado sem a chave privada', () => {
    expect(readPfx(makePfx({ withKey: false }), 'senha123').error).toMatch(/chave privada/)
  })
})

describe('certificateStatus', () => {
  const now = new Date('2026-11-30T12:00:00Z')
  it('válido, vencendo em até 30 dias e vencido', () => {
    expect(certificateStatus(new Date('2027-06-01T00:00:00Z'), now).status).toBe('VALID')
    expect(certificateStatus(new Date('2026-12-20T12:00:00Z'), now)).toEqual({ status: 'EXPIRING', days: 20 })
    expect(certificateStatus(new Date('2026-11-01T00:00:00Z'), now).status).toBe('EXPIRED')
  })
})
