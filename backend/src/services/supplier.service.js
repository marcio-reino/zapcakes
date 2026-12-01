import { parseCustomerDocument } from './pdv-sale.service.js'

const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO']

const text = (v, max) => {
  const s = String(v ?? '').trim()
  return s ? s.slice(0, max) : null
}

// Dados do fornecedor vindos do formulário do PDV → campos do banco (ou { error })
export function parseSupplier(body = {}) {
  const doc = parseCustomerDocument(body.document)
  if (doc.error) return { error: 'CNPJ/CPF inválido: confira os números' }
  if (!doc.value) return { error: 'Informe o CNPJ ou CPF do fornecedor' }

  const name = text(body.name, 191)
  if (!name) return { error: 'Informe a razão social (ou nome) do fornecedor' }

  const uf = text(body.uf, 2)?.toUpperCase() || null
  if (uf && !UFS.includes(uf)) return { error: 'UF inválida' }

  const phone = String(body.phone ?? '').replace(/\D/g, '')
  if (phone && (phone.length < 10 || phone.length > 13)) return { error: 'Telefone inválido: informe com DDD' }

  const email = text(body.email, 191)
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: 'E-mail inválido' }

  const stateReg = String(body.stateReg ?? '').replace(/[^0-9A-Za-z]/g, '').toUpperCase().slice(0, 20) || null

  return {
    data: {
      document: doc.value,
      name,
      tradeName: text(body.tradeName, 191),
      stateReg,
      uf,
      phone: phone || null,
      email: email ? email.toLowerCase() : null,
      notes: text(body.notes, 2000),
    },
  }
}
