import crypto from 'node:crypto'

// Boas-vindas pelo WhatsApp para o cliente cadastrado no PDV: link do site, login (celular) e senha,
// para acompanhar o pedido em "Meus pedidos".

const fmtPhone = (d) => (d.length === 11
  ? d.replace(/^(\d{2})(\d{5})(\d{4})$/, '($1) $2-$3')
  : d.replace(/^(\d{2})(\d{4})(\d{4})$/, '($1) $2-$3'))

// Senha provisória fácil de digitar no celular: 6 caracteres sem letras/números confundíveis (0/O, 1/l/I)
export function temporaryPassword(random = crypto.randomInt) {
  const chars = 'abcdefghjkmnpqrstuvwxyz23456789'
  return Array.from({ length: 6 }, () => chars[random(chars.length)]).join('')
}

export function storeLoginUrl(frontendUrl, slug) {
  if (!frontendUrl || !slug) return null
  return `${String(frontendUrl).replace(/\/$/, '')}/loja/${slug}/login`
}

export function buildWelcomeMessage({ companyName, loginUrl, name, phone, password }) {
  const first = String(name || '').trim().split(/\s+/)[0] || 'cliente'
  return `*${companyName}*\n` +
    `Olá, ${first}! Seja bem-vindo(a)! 🎉\n\n` +
    'Seu cadastro foi feito na nossa loja. Para acompanhar seus pedidos pela internet:\n\n' +
    `🔗 Site: ${loginUrl}\n` +
    `📱 Login: ${fmtPhone(phone)}\n` +
    `🔑 Senha: ${password}\n\n` +
    'Depois de entrar, toque em *Meus pedidos*. Se quiser, troque a senha em *Minha conta*.'
}

// Número no formato do WhatsApp (55 + DDD + número)
export const whatsappNumber = (phone) => {
  const d = String(phone || '').replace(/\D/g, '')
  return d.startsWith('55') && d.length > 11 ? d : `55${d}`
}
