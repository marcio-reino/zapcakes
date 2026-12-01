import { useState, useEffect, useRef } from 'react'
import toast from 'react-hot-toast'
import { FiCheckCircle, FiUserPlus, FiSearch, FiGlobe } from 'react-icons/fi'
import api from '../../services/api.js'
import DatePicker from '../../components/DatePicker.jsx'
import { PdvModal } from './PdvModals.jsx'

// "Pedido para a confeitaria": antes do pagamento, identifica o cliente pelo celular
// (ou cadastra na hora) e anota a retirada. O pedido cai em Pedidos e em "Meus pedidos" no site.

function phoneMask(raw) {
  const d = String(raw).replace(/\D/g, '').replace(/^55(?=\d{10,11}$)/, '').slice(0, 11)
  if (d.length <= 2) return d ? `(${d}` : ''
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}
const digitsOf = (v) => String(v).replace(/\D/g, '')

export function OrderCustomerModal({ onClose, onConfirm }) {
  const [phone, setPhone] = useState('')
  const [lookup, setLookup] = useState(null) // null | 'loading' | { customer } | { notFound: true }
  const [newCustomer, setNewCustomer] = useState({ name: '', password: '' })
  const [saving, setSaving] = useState(false)
  const [pickupDate, setPickupDate] = useState('')
  const [pickupTime, setPickupTime] = useState('')
  const [notes, setNotes] = useState('')
  const phoneRef = useRef(null)
  const nameRef = useRef(null)
  const lastSearched = useRef('')

  useEffect(() => { setTimeout(() => phoneRef.current?.focus(), 80) }, [])

  async function search(value = phone) {
    const d = digitsOf(value)
    if (d.length < 10) return toast.error('Informe o celular com DDD')
    if (lastSearched.current === d && lookup && lookup !== 'loading') return
    lastSearched.current = d
    setLookup('loading')
    try {
      const { data } = await api.get('/pdv/customers/lookup', { params: { phone: d } })
      setLookup(data.customer ? { customer: data.customer } : { notFound: true })
      if (!data.customer) setTimeout(() => nameRef.current?.focus(), 50)
    } catch (err) {
      setLookup(null)
      lastSearched.current = ''
      toast.error(err.response?.data?.error || (err.response ? 'Não foi possível buscar o cliente' : 'Sem internet: o pedido para a confeitaria precisa de conexão'))
    }
  }

  function onPhoneChange(v) {
    const masked = phoneMask(v)
    setPhone(masked)
    const d = digitsOf(masked)
    if (d !== lastSearched.current) setLookup(null)
    if (d.length === 11) search(masked) // celular completo: já procura
  }

  async function register() {
    if (saving) return
    if (!newCustomer.name.trim()) return toast.error('Informe o nome do cliente')
    if (newCustomer.password && newCustomer.password.length < 4) return toast.error('A senha precisa ter pelo menos 4 caracteres')
    setSaving(true)
    try {
      const { data } = await api.post('/pdv/customers', { name: newCustomer.name.trim(), phone: digitsOf(phone), password: newCustomer.password || undefined })
      setLookup({ customer: data.customer, created: true, welcome: data.welcome })
      if (data.welcome?.sent) toast.success('Cliente cadastrado. Site, login e senha enviados pelo WhatsApp')
      else toast(`Cliente cadastrado, mas a mensagem não foi enviada: ${data.welcome?.reason || 'erro no WhatsApp'}`, { icon: '⚠️', duration: 6000 })
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível cadastrar o cliente')
    } finally {
      setSaving(false)
    }
  }

  const customer = lookup?.customer
  function confirm() {
    if (!customer) return toast.error('Identifique ou cadastre o cliente')
    onConfirm({ customer, pickupDate: pickupDate || null, pickupTime: pickupTime || null, notes: notes.trim() || null })
  }

  const input = 'w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-base focus:outline-none focus:ring-2 focus:ring-green-600'
  const label = 'block text-sm font-medium text-gray-600 dark:text-gray-300 mb-1'

  return (
    <PdvModal
      title="Pedido para a confeitaria"
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">Voltar</button>
          <button type="button" onClick={confirm} disabled={!customer} className="px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">
            Continuar para o pagamento
          </button>
        </div>
      }
    >
      <div className="space-y-5">
        <div>
          <label className={label} htmlFor="pdv-oc-phone">Celular do cliente</label>
          <form onSubmit={(e) => { e.preventDefault(); search() }} className="flex gap-2">
            <input
              id="pdv-oc-phone"
              ref={phoneRef}
              inputMode="tel"
              autoComplete="off"
              value={phone}
              onChange={(e) => onPhoneChange(e.target.value)}
              className={`${input} text-lg tabular-nums`}
              placeholder="(00) 00000-0000"
            />
            <button type="submit" className="shrink-0 flex items-center gap-2 px-4 rounded-xl bg-gray-900 dark:bg-gray-700 text-white font-medium">
              <FiSearch size={18} /> <span className="hidden sm:inline">Buscar</span>
            </button>
          </form>
          <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">É o mesmo celular que o cliente usa para entrar no site e ver o pedido.</p>
        </div>

        {lookup === 'loading' && <p className="text-sm text-gray-500">Procurando…</p>}

        {customer && (
          <div className="flex items-start gap-3 rounded-xl border-2 border-green-600 bg-green-50 dark:bg-green-900/20 p-4">
            <FiCheckCircle className="text-green-600 mt-0.5 shrink-0" size={22} />
            <div className="min-w-0">
              <p className="font-semibold text-lg text-gray-900 dark:text-white">{customer.name}</p>
              <p className="text-sm text-gray-600 dark:text-gray-300 tabular-nums">{phoneMask(customer.phone || '')}{lookup.created ? ' · cadastrado agora' : ''}</p>
              <p className="mt-1 flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400">
                <FiGlobe size={12} />
                {lookup.created
                  ? (lookup.welcome?.sent
                    ? 'Site, login e senha enviados pelo WhatsApp. Ele vê o pedido em “Meus pedidos”.'
                    : <span className="text-amber-700 dark:text-amber-300">Boas-vindas não enviadas ({lookup.welcome?.reason || 'erro no WhatsApp'}). No site, ele pode usar “Esqueci minha senha”.</span>)
                  : customer.hasPassword
                    ? 'Já tem senha: vê o pedido no site em “Meus pedidos”.'
                    : 'Ainda sem senha: no site, ele cria a senha em “Esqueci minha senha” com este celular.'}
              </p>
            </div>
          </div>
        )}

        {lookup?.notFound && (
          <div className="rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600 p-4 space-y-3">
            <p className="flex items-center gap-2 font-semibold text-gray-900 dark:text-white"><FiUserPlus /> Cliente novo: cadastrar</p>
            <p className="text-sm text-gray-500 dark:text-gray-400 -mt-2">Nenhum cliente com o celular {phone}.</p>
            <div>
              <label className={label} htmlFor="pdv-oc-name">Nome</label>
              <input id="pdv-oc-name" ref={nameRef} value={newCustomer.name} onChange={(e) => setNewCustomer((c) => ({ ...c, name: e.target.value }))} className={input} maxLength={191} />
            </div>
            <div>
              <label className={label} htmlFor="pdv-oc-pass">Senha para o site <span className="font-normal text-gray-400">(opcional, o cliente digita)</span></label>
              <input id="pdv-oc-pass" type="password" autoComplete="new-password" value={newCustomer.password} onChange={(e) => setNewCustomer((c) => ({ ...c, password: e.target.value }))} className={input} placeholder="Mínimo 4 caracteres" />
              <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">Em branco, o PDV cria uma senha. O link do site, o login e a senha vão para o WhatsApp do cliente.</p>
            </div>
            <button type="button" onClick={register} disabled={saving} className="w-full sm:w-auto px-5 py-3 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">
              {saving ? 'Cadastrando…' : 'Cadastrar cliente'}
            </button>
          </div>
        )}

        <div className={`grid grid-cols-1 sm:grid-cols-2 gap-3 ${customer ? '' : 'opacity-50 pointer-events-none'}`}>
          <div>
            <span className={label}>Retirada <span className="font-normal text-gray-400">(opcional)</span></span>
            <DatePicker value={pickupDate} onChange={setPickupDate} placeholder="Data" className="w-full !min-w-0 !rounded-xl" />
          </div>
          <div>
            <label className={label} htmlFor="pdv-oc-time">Horário</label>
            <input id="pdv-oc-time" type="time" value={pickupTime} onChange={(e) => setPickupTime(e.target.value)} className={input} />
          </div>
          <div className="sm:col-span-2">
            <label className={label} htmlFor="pdv-oc-notes">Observação do pedido <span className="font-normal text-gray-400">(opcional)</span></label>
            <textarea id="pdv-oc-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} className={`${input} resize-y`} maxLength={1000} placeholder="Ex.: escrever “Parabéns, Ana” no bolo" />
          </div>
        </div>
      </div>
    </PdvModal>
  )
}
