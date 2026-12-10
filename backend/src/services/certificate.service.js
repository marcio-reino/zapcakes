import crypto from 'node:crypto'
import forge from 'node-forge'

// Certificado digital A1 (arquivo .pfx/.p12 + senha) da padaria.
// Serve para emitir o cupom fiscal (NFC-e) e baixar notas de entrada na SEFAZ.
// O arquivo e a senha são guardados criptografados (AES-256-GCM) com a chave CERT_ENCRYPTION_KEY do servidor.

// ---------------------------------------------------------------------------
// Criptografia
// ---------------------------------------------------------------------------
export function encryptionKey(raw = process.env.CERT_ENCRYPTION_KEY) {
  if (!raw) return null
  const key = /^[0-9a-f]{64}$/i.test(raw) ? Buffer.from(raw, 'hex') : Buffer.from(raw, 'base64')
  return key.length === 32 ? key : null
}

export function encrypt(data, key) {
  const iv = crypto.randomBytes(12)
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv)
  const body = Buffer.concat([cipher.update(Buffer.isBuffer(data) ? data : Buffer.from(String(data), 'utf8')), cipher.final()])
  return ['v1', iv.toString('base64'), cipher.getAuthTag().toString('base64'), body.toString('base64')].join(':')
}

export function decrypt(payload, key) {
  const [version, iv, tag, body] = String(payload).split(':')
  if (version !== 'v1') throw new Error('Formato de criptografia desconhecido')
  // Etiqueta de autenticação sempre com 16 bytes (etiqueta curta enfraqueceria a verificação do GCM)
  const authTag = Buffer.from(tag || '', 'base64')
  if (authTag.length !== 16) throw new Error('Etiqueta de autenticação inválida')
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64'), { authTagLength: 16 })
  decipher.setAuthTag(authTag)
  return Buffer.concat([decipher.update(Buffer.from(body, 'base64')), decipher.final()])
}

// ---------------------------------------------------------------------------
// Leitura do certificado
// ---------------------------------------------------------------------------
const attr = (subject, shortName) => subject.getField(shortName)?.value || null

// CNPJ do e-CNPJ ICP-Brasil: no nome ("RAZÃO SOCIAL:12345678000199") ou no campo 2.16.76.1.3.3 do certificado
function findDocument(cert) {
  const cn = attr(cert.subject, 'CN') || ''
  const fromName = cn.match(/:(\d{14}|\d{11})$/)
  if (fromName) return fromName[1]
  const san = cert.getExtension('subjectAltName')
  if (san?.value) {
    const oid = '\x06\x05\x60\x4c\x01\x03\x03' // OID 2.16.76.1.3.3 (CNPJ) em DER
    const at = san.value.indexOf(oid)
    if (at >= 0) {
      const digits = san.value.slice(at + oid.length, at + oid.length + 40).match(/\d{14}/)
      if (digits) return digits[0]
    }
  }
  return null
}

// Abre o .pfx com a senha e devolve os dados do certificado (sem a chave privada)
export function readPfx(buffer, password) {
  let p12
  try {
    const asn1 = forge.asn1.fromDer(forge.util.createBuffer(buffer.toString('binary')))
    p12 = forge.pkcs12.pkcs12FromAsn1(asn1, false, String(password ?? ''))
  } catch (err) {
    const msg = String(err?.message || '')
    if (/password|mac|Invalid|decrypt/i.test(msg)) return { error: 'Senha incorreta ou arquivo de certificado inválido' }
    return { error: 'Não foi possível ler o arquivo. Envie o certificado A1 (.pfx ou .p12)' }
  }

  const keys = [
    ...(p12.getBags({ bagType: forge.pki.oids.pkcs8ShroudedKeyBag })[forge.pki.oids.pkcs8ShroudedKeyBag] || []),
    ...(p12.getBags({ bagType: forge.pki.oids.keyBag })[forge.pki.oids.keyBag] || []),
  ]
  if (!keys.length || !keys[0].key) return { error: 'O arquivo não tem a chave privada. Exporte o certificado A1 com a chave' }

  const certs = (p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || []).map((b) => b.cert).filter(Boolean)
  if (!certs.length) return { error: 'O arquivo não contém certificado' }

  // O certificado da empresa é o que combina com a chave privada (os outros são da cadeia da certificadora)
  let pubPem = null
  try { pubPem = forge.pki.publicKeyToPem(forge.pki.setRsaPublicKey(keys[0].key.n, keys[0].key.e)) } catch { /* chave não RSA */ }
  const cert = (pubPem && certs.find((c) => { try { return forge.pki.publicKeyToPem(c.publicKey) === pubPem } catch { return false } })) || certs[0]

  const cn = attr(cert.subject, 'CN') || 'Certificado'
  return {
    data: {
      subjectName: cn.replace(/:(\d{14}|\d{11})$/, '').trim().slice(0, 255),
      document: findDocument(cert),
      issuerName: (attr(cert.issuer, 'CN') || attr(cert.issuer, 'O') || '').slice(0, 255) || null,
      serialNumber: String(cert.serialNumber || '').slice(0, 64) || null,
      validFrom: cert.validity.notBefore,
      validTo: cert.validity.notAfter,
    },
  }
}

// Situação da validade (para avisar antes de vencer)
export function certificateStatus(validTo, now = new Date()) {
  const days = Math.floor((new Date(validTo).getTime() - now.getTime()) / 86400000)
  if (days < 0) return { status: 'EXPIRED', days }
  if (days <= 30) return { status: 'EXPIRING', days }
  return { status: 'VALID', days }
}
