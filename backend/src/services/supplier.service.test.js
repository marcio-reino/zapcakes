import { describe, it, expect } from 'vitest'
import { parseSupplier } from './supplier.service.js'

describe('parseSupplier', () => {
  const ok = { document: '08.969.770/0001-59', name: '  Rio Quality Comercio de Alimentos S/A ' }

  it('limpa e normaliza os campos', () => {
    const { data, error } = parseSupplier({
      ...ok, tradeName: 'Rio Quality', stateReg: '12.345.678', uf: 'rj', phone: '(21) 99999-8888', email: ' Vendas@RioQuality.com.br ',
      notes: '  Entrega às terças.\nPedido mínimo R$ 300  ',
    })
    expect(error).toBeUndefined()
    expect(data).toEqual({
      document: '08969770000159', name: 'Rio Quality Comercio de Alimentos S/A', tradeName: 'Rio Quality',
      stateReg: '12345678', uf: 'RJ', phone: '21999998888', email: 'vendas@rioquality.com.br',
      notes: 'Entrega às terças.\nPedido mínimo R$ 300',
    })
  })

  it('campos opcionais vazios viram null', () => {
    expect(parseSupplier(ok).data).toMatchObject({ tradeName: null, stateReg: null, uf: null, phone: null, email: null, notes: null })
  })

  it('observação longa é cortada em 2000 caracteres', () => {
    expect(parseSupplier({ ...ok, notes: 'a'.repeat(2500) }).data.notes).toHaveLength(2000)
  })

  it('aceita CPF', () => {
    expect(parseSupplier({ document: '529.982.247-25', name: 'Produtor' }).data.document).toBe('52998224725')
  })

  it('recusa dados inválidos', () => {
    expect(parseSupplier({ name: 'X' }).error).toMatch(/Informe o CNPJ/)
    expect(parseSupplier({ ...ok, document: '08969770000158' }).error).toMatch(/inválido/)
    expect(parseSupplier({ ...ok, name: ' ' }).error).toMatch(/razão social/)
    expect(parseSupplier({ ...ok, uf: 'XX' }).error).toMatch(/UF/)
    expect(parseSupplier({ ...ok, phone: '9999' }).error).toMatch(/Telefone/)
    expect(parseSupplier({ ...ok, email: 'sem-arroba' }).error).toMatch(/E-mail/)
  })
})
