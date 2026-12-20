import { useState, useEffect, useRef } from 'react'
import toast from 'react-hot-toast'
import { FiSearch, FiUserPlus, FiCheckCircle, FiUser, FiUsers } from 'react-icons/fi'
import api from '../../services/api.js'
import { PdvModal, METHOD_ICONS } from './PdvModals.jsx'
import { ALL_PAYMENT_METHODS, brl, round2 } from './pdvUtils.js'

// Pagamento "Outros" e "A prazo" da janela de pagamento do PDV.
// A prazo: o cliente (da base de clientes, ou cadastrado na hora) paga depois; a venda gera uma conta a receber.

export function phoneMask(raw) {
  const d = String(raw || '').replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11)
  if (d.length <= 2) return d ? `(${d}` : ''
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}
export function cpfMask(raw) {
  const d = String(raw || '').replace(/\D/g, '').slice(0, 11)
  return d.replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d)/, '$1.$2').replace(/(\d{3})(\d{1,2})$/, '$1-$2')
}
const digitsOf = (v) => String(v || '').replace(/\D/g, '')
function moneyMask(raw) {
  const digits = String(raw).replace(/\D/g, '').replace(/^0+/, '')
  if (!digits) return ''
  return (Number(digits) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
const moneyValue = (masked) => Number(String(masked).replace(/\./g, '').replace(',', '.')) || 0
const SUBTITLES = { CASH: 'Gera troco', PIX: 'Na hora', DEBIT: 'Cartão', CREDIT: 'Cartão', TERM: 'O cliente paga depois' }

// Todas as formas de pagamento (o botão "Outros" da janela de pagamento)
export function OtherMethodsModal({ current, termDisabled, onPick, onClose }) {
  return (
    <PdvModal title="Formas de pagamento" onClose={onClose} size="md:max-w-xl">
      <div className="grid grid-cols-2 gap-3">
        {ALL_PAYMENT_METHODS.map((m) => {
          const Icon = METHOD_ICONS[m.id]
          const disabled = m.id === 'TERM' && !!termDisabled
          const active = current === m.id
          return (
            <button
              key={m.id}
              type="button"
              disabled={disabled}
              onClick={() => onPick(m.id)}
              className={`flex items-center gap-3 p-4 rounded-xl border-2 text-left disabled:opacity-40 ${
                active ? 'border-green-600 bg-green-50 text-green-800 dark:bg-green-900/30 dark:text-green-300' : 'border-gray-200 dark:border-gray-700 hover:border-green-500 text-gray-800 dark:text-gray-100'
              } ${m.id === 'TERM' ? 'col-span-2' : ''}`}
            >
              <Icon size={26} className="shrink-0" />
              <span>
                <span className="block font-semibold text-lg">{m.label}</span>
                <span className="block text-sm text-gray-500 dark:text-gray-400">{disabled ? termDisabled : SUBTITLES[m.id]}</span>
              </span>
            </button>
          )
        })}
      </div>
    </PdvModal>
  )
}

// A prazo: escolhe o cliente (nome, CPF ou celular) ou cadastra um novo, e o valor que fica para depois
export function TermPaymentModal({ due, remaining, initialCustomer = null, onConfirm, onClose }) {
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null) // null | 'loading' | []
  const [listing, setListing] = useState(false) // janela com a lista dos clientes habilitados (botão ao lado da busca)
  const [customer, setCustomer] = useState(initialCustomer)
  const [creating, setCreating] = useState(false)
  const [form, setForm] = useState({ name: '', phone: '', document: '' })
  const [saving, setSaving] = useState(false)
  const [amount, setAmount] = useState(moneyMask(Math.round(remaining * 100)))
  const searchRef = useRef(null)
  const seq = useRef(0)

  useEffect(() => { setTimeout(() => searchRef.current?.focus(), 80) }, [])

  // Busca enquanto digita (espera uma pausa de 300 ms)
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { setResults(null); return undefined }
    const my = ++seq.current
    setResults('loading')
    const t = setTimeout(async () => {
      try {
        const { data } = await api.get('/pdv/customers/search', { params: { q } })
        if (my === seq.current) setResults(data.customers || [])
      } catch (err) {
        if (my === seq.current) {
          setResults([])
          toast.error(err.response?.data?.error || (err.response ? 'Não foi possível buscar o cliente' : 'Sem internet: a venda a prazo precisa de conexão'))
        }
      }
    }, 300)
    return () => clearTimeout(t)
  }, [query])

  function startCreate() {
    const q = query.trim()
    const d = digitsOf(q)
    // Aproveita o que foi digitado na busca: número vira celular (ou CPF, se tiver 11 dígitos e não parecer celular)
    setForm({
      name: d.length < 3 ? q : '',
      phone: d.length >= 10 && d.length <= 11 && d[2] === '9' ? phoneMask(d) : '',
      document: d.length === 11 && d[2] !== '9' ? cpfMask(d) : '',
    })
    setCreating(true)
  }

  async function register() {
    if (saving) return
    if (!form.name.trim()) return toast.error('Informe o nome do cliente')
    const phone = digitsOf(form.phone)
    if (phone.length < 10) return toast.error('Informe o celular com DDD')
    const doc = digitsOf(form.document)
    if (doc && doc.length !== 11) return toast.error('CPF incompleto')
    setSaving(true)
    try {
      const { data } = await api.post('/pdv/customers', { name: form.name.trim(), phone, document: doc || undefined })
      setCustomer(data.customer)
      setCreating(false)
      if (data.customer?.canTerm === false) toast('Cliente cadastrado, mas ainda não habilitado para venda a prazo (Configurações → Clientes)', { icon: '⚠️', duration: 6000 })
      else if (data.welcome?.sent) toast.success('Cliente cadastrado. Site, login e senha enviados pelo WhatsApp')
      else toast.success('Cliente cadastrado')
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível cadastrar o cliente')
    } finally {
      setSaving(false)
    }
  }

  const value = moneyValue(amount)
  const blocked = customer && customer.canTerm === false // venda a prazo só para os habilitados
  const valid = !!customer && !blocked && value > 0 && value <= round2(remaining) + 0.001

  function confirm() {
    if (!customer) return toast.error('Escolha ou cadastre o cliente')
    if (blocked) return toast.error(`${customer.name} não está habilitado para venda a prazo`)
    if (!(value > 0)) return toast.error('Informe o valor a prazo')
    if (value > round2(remaining) + 0.001) return toast.error(`O valor a prazo não pode passar de ${brl(remaining)}`)
    onConfirm({ customer, amount: round2(value) })
  }

  const input = 'w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-base focus:outline-none focus:ring-2 focus:ring-green-600'
  const label = 'block text-sm font-medium text-gray-600 dark:text-gray-300 mb-1'

  return (
    <>
    <PdvModal
      title="Venda a prazo"
      onClose={() => { if (!listing) onClose() }}
      size="md:max-w-xl"
      footer={
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">Voltar</button>
          <button type="button" onClick={startCreate} disabled={creating} className="flex items-center gap-2 px-5 py-3 rounded-xl border-2 border-green-600 text-green-700 dark:text-green-400 font-semibold hover:bg-green-50 dark:hover:bg-green-900/30 disabled:opacity-40">
            <FiUserPlus /> Novo cliente
          </button>
          <button type="button" onClick={confirm} disabled={!valid} className="px-8 py-3 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">
            Lançar
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        {/* Cliente */}
        {customer ? (
          <div className={`flex items-center gap-3 rounded-xl border-2 p-4 ${blocked ? 'border-amber-500 bg-amber-50 dark:bg-amber-900/20' : 'border-green-600 bg-green-50 dark:bg-green-900/20'}`}>
            <FiCheckCircle className={`shrink-0 ${blocked ? 'text-amber-600' : 'text-green-600'}`} size={22} />
            <div className="flex-1 min-w-0">
              <p className="font-semibold text-lg text-gray-900 dark:text-white">{customer.name}</p>
              <p className="text-sm text-gray-600 dark:text-gray-300 tabular-nums">
                {[customer.phone && phoneMask(customer.phone), customer.document && `CPF ${cpfMask(customer.document)}`].filter(Boolean).join(' · ') || 'Sem celular e CPF'}
              </p>
              {blocked && <p className="mt-1 text-sm font-medium text-amber-800 dark:text-amber-200">Não está habilitado para venda a prazo. Habilite em Configurações → Clientes.</p>}
            </div>
            <button type="button" onClick={() => { setCustomer(null); setTimeout(() => searchRef.current?.focus(), 50) }}
              className="shrink-0 px-5 py-2.5 rounded-xl bg-white dark:bg-gray-800 border-2 border-green-600 text-green-700 dark:text-green-400 font-semibold hover:bg-green-100 dark:hover:bg-gray-700">
              Trocar
            </button>
          </div>
        ) : creating ? (
          <div className="rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600 p-4 space-y-3">
            <p className="flex items-center gap-2 font-semibold text-gray-900 dark:text-white"><FiUserPlus /> Cadastrar novo cliente</p>
            <div>
              <label className={label} htmlFor="pdv-term-name">Nome</label>
              <input id="pdv-term-name" autoFocus value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} className={input} maxLength={191} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className={label} htmlFor="pdv-term-phone">Celular</label>
                <input id="pdv-term-phone" inputMode="tel" value={form.phone} onChange={(e) => setForm((f) => ({ ...f, phone: phoneMask(e.target.value) }))} className={`${input} tabular-nums`} placeholder="(00) 00000-0000" />
              </div>
              <div>
                <label className={label} htmlFor="pdv-term-cpf">CPF <span className="font-normal text-gray-400">(opcional)</span></label>
                <input id="pdv-term-cpf" inputMode="numeric" value={form.document} onChange={(e) => setForm((f) => ({ ...f, document: cpfMask(e.target.value) }))} className={`${input} tabular-nums`} placeholder="000.000.000-00" />
              </div>
            </div>
            <p className="text-xs text-gray-500 dark:text-gray-400">É o mesmo cadastro do site: o cliente recebe pelo WhatsApp o link da loja, o login e a senha.</p>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setCreating(false)} className="px-4 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">Voltar à busca</button>
              <button type="button" onClick={register} disabled={saving} className="px-5 py-2.5 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">
                {saving ? 'Cadastrando…' : 'Cadastrar e usar'}
              </button>
            </div>
          </div>
        ) : (
          <div>
            <label className={label} htmlFor="pdv-term-search">Cliente</label>
            <div className="flex gap-2">
              <div className="relative flex-1 min-w-0">
                <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input
                  id="pdv-term-search"
                  ref={searchRef}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  autoComplete="off"
                  placeholder="Nome, CPF ou celular"
                  className={`${input} pl-11 border-2 border-green-600`}
                />
              </div>
              <button type="button" onClick={() => setListing(true)}
                title="Clientes habilitados para venda a prazo" aria-label="Clientes habilitados para venda a prazo"
                className="shrink-0 px-4 rounded-xl border-2 border-green-600 text-green-700 dark:text-green-400 hover:bg-green-50 dark:hover:bg-green-900/30">
                <FiUsers size={20} />
              </button>
            </div>
            <div className="mt-2 max-h-64 overflow-y-auto space-y-1.5">
              {results === 'loading' && <p className="text-sm text-gray-500 px-1 py-2">Procurando…</p>}
              {Array.isArray(results) && results.map((c) => (
                <button key={c.id} type="button" onClick={() => setCustomer(c)}
                  className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-green-500 hover:bg-green-50 dark:hover:bg-green-900/20 text-left">
                  <FiUser className="shrink-0 text-gray-400" />
                  <span className="flex-1 min-w-0">
                    <span className="block font-medium text-gray-900 dark:text-white truncate">{c.name}</span>
                    <span className="block text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                      {[c.phone && phoneMask(c.phone), c.document && `CPF ${cpfMask(c.document)}`].filter(Boolean).join(' · ') || 'Sem celular e CPF'}
                    </span>
                  </span>
                  {c.canTerm === false && <span className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">Não habilitado</span>}
                </button>
              ))}
              {Array.isArray(results) && results.length === 0 && (
                <p className="text-sm text-gray-500 px-1 py-2">Nenhum cliente encontrado.</p>
              )}
            </div>
          </div>
        )}

        {/* Valor a prazo */}
        <div>
          <label className={label} htmlFor="pdv-term-amount">Valor a prazo</label>
          <input
            id="pdv-term-amount"
            inputMode="numeric"
            value={amount}
            onChange={(e) => setAmount(moneyMask(e.target.value))}
            className={`${input} text-2xl font-bold text-right tabular-nums`}
            placeholder="0,00"
          />
          <div className="mt-2 flex gap-2">
            {round2(remaining) < round2(due) ? (
              <button type="button" onClick={() => setAmount(moneyMask(Math.round(remaining * 100)))} className="flex-1 px-3 py-2.5 rounded-lg bg-gray-100 dark:bg-gray-700 text-sm font-medium">Restante {brl(remaining)}</button>
            ) : (
              <button type="button" onClick={() => setAmount(moneyMask(Math.round(due * 100)))} className="flex-1 px-3 py-2.5 rounded-lg bg-gray-100 dark:bg-gray-700 text-sm font-medium">Valor total {brl(due)}</button>
            )}
          </div>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Vai para Contas a receber. Quando o cliente pagar, quite a conta no caixa do dia.</p>
        </div>
      </div>
    </PdvModal>
    {listing && <AllowedCustomersModal onPick={(c) => { setCustomer(c); setListing(false) }} onClose={() => setListing(false)} />}
    </>
  )
}

// Clientes habilitados individualmente para venda a prazo (Configurações → Clientes): escolha rápida
function AllowedCustomersModal({ onPick, onClose }) {
  const [list, setList] = useState(null)
  const [filter, setFilter] = useState('')

  useEffect(() => {
    api.get('/pdv/term-settings')
      .then(({ data }) => setList(data.customers.map((c) => ({ ...c, canTerm: true }))))
      .catch((err) => {
        setList([])
        toast.error(err.response?.data?.error || (err.response ? 'Não foi possível carregar os clientes' : 'Sem internet: a venda a prazo precisa de conexão'))
      })
  }, [])

  const f = filter.trim().toLowerCase()
  const fd = digitsOf(f)
  const shown = (list || []).filter((c) => !f || c.name.toLowerCase().includes(f) || (fd.length >= 3 && (digitsOf(c.phone).includes(fd) || digitsOf(c.document).includes(fd))))

  return (
    <PdvModal title="Clientes habilitados para venda a prazo" onClose={onClose} size="md:max-w-xl">
      <div className="space-y-3">
        <div className="relative">
          <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
          <input autoFocus value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filtrar por nome, CPF ou celular" aria-label="Filtrar clientes habilitados"
            className="w-full pl-11 pr-4 py-3 rounded-xl border-2 border-green-600 bg-white dark:bg-gray-900 text-base focus:outline-none focus:ring-2 focus:ring-green-600" />
        </div>
        {list === null && <p className="text-sm text-gray-500 py-4 text-center">Carregando…</p>}
        {list && list.length === 0 && (
          <p className="text-sm text-gray-500 rounded-xl border-2 border-dashed border-gray-200 dark:border-gray-700 p-4">Nenhum cliente habilitado individualmente. Habilite em Configurações → Clientes.</p>
        )}
        {list && list.length > 0 && shown.length === 0 && <p className="text-sm text-gray-500 py-2">Nenhum cliente encontrado.</p>}
        <div className="space-y-1.5">
          {shown.map((c) => (
            <button key={c.id} type="button" onClick={() => onPick(c)}
              className="w-full flex items-center gap-3 px-3 py-3 rounded-xl border border-gray-200 dark:border-gray-700 hover:border-green-500 hover:bg-green-50 dark:hover:bg-green-900/20 text-left">
              <FiUser className="shrink-0 text-gray-400" />
              <span className="flex-1 min-w-0">
                <span className="block font-medium text-gray-900 dark:text-white truncate">{c.name}</span>
                <span className="block text-xs text-gray-500 dark:text-gray-400 tabular-nums">
                  {[c.phone && phoneMask(c.phone), c.document && `CPF ${cpfMask(c.document)}`].filter(Boolean).join(' · ') || 'Sem celular e CPF'}
                </span>
              </span>
              <span className="shrink-0 text-sm font-semibold text-green-700 dark:text-green-400">Escolher</span>
            </button>
          ))}
        </div>
      </div>
    </PdvModal>
  )
}
