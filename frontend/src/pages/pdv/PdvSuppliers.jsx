import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import toast from 'react-hot-toast'
import { FiX, FiSearch, FiPlus, FiEdit2, FiPhone, FiMail } from 'react-icons/fi'
import { LuTruck } from 'react-icons/lu'
import api from '../../services/api.js'
import { brl, matchesName } from './pdvUtils.js'
import { PdvModal } from './PdvModals.jsx'
import { useListKeys } from './pdvListKeys.js'

// Fornecedores do PDV: criados sozinhos ao lançar notas de entrada, e também à mão aqui.

const UFS = ['AC', 'AL', 'AM', 'AP', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MG', 'MS', 'MT', 'PA', 'PB', 'PE', 'PI', 'PR', 'RJ', 'RN', 'RO', 'RR', 'RS', 'SC', 'SE', 'SP', 'TO']

export function fmtDoc(d) {
  const s = String(d || '').replace(/\D/g, '')
  if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  return s
}
// Máscara enquanto digita: até 11 números = CPF, acima disso = CNPJ
function docMask(raw) {
  const d = String(raw).replace(/\D/g, '').slice(0, 14)
  if (d.length <= 11) return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1-$2')
  return d.replace(/^(\d{2})(\d)/, '$1.$2').replace(/^(\d{2})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d)/, '.$1/$2').replace(/(\d{4})(\d)/, '$1-$2')
}
function phoneMask(raw) {
  const d = String(raw).replace(/\D/g, '').slice(0, 11)
  if (d.length <= 2) return d ? `(${d}` : ''
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
}
const dateBr = (d) => (d ? new Date(d).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : null)

export function SuppliersModal({ onClose }) {
  const [list, setList] = useState(null)
  const [query, setQuery] = useState('')
  const [editing, setEditing] = useState(null) // null | 'new' | fornecedor

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/pdv/suppliers')
      setList(data)
    } catch {
      toast.error('Não foi possível carregar os fornecedores')
      setList((l) => l || [])
    }
  }, [])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape' && !editing) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, editing])

  // Busca pelo nome (razão social ou fantasia, sem diferenciar acento) ou pelo CNPJ/CPF (com ou sem pontuação)
  const shown = useMemo(() => {
    if (!list) return []
    const q = query.trim()
    if (!q) return list
    const digits = q.replace(/\D/g, '')
    const onlyDoc = digits.length >= 2 && /^[\d.\-/\s]+$/.test(q)
    return list.filter((s) => (onlyDoc ? s.document.includes(digits) : matchesName(`${s.name} ${s.tradeName || ''}`, q)))
  }, [list, query])

  // ↑ ↓ e Enter na busca para abrir o fornecedor marcado
  const searchRef = useRef(null)
  const listRef = useRef(null)
  const nav = useListKeys({ items: shown, onOpen: setEditing, resetKey: query, hasQuery: !!query.trim(), listRef })
  const backToSearch = () => setTimeout(() => searchRef.current?.focus(), 50)

  async function saved() {
    setEditing(null)
    await load()
    backToSearch()
  }

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-stretch md:items-center justify-center bg-black/50 animate-fadeIn">
        <div className="w-full h-[100dvh] md:h-[88vh] md:max-w-5xl md:mx-6 bg-white dark:bg-gray-900 md:rounded-2xl shadow-2xl overflow-hidden flex flex-col" role="dialog" aria-label="Fornecedores">
          <div className="shrink-0 px-4 md:px-8 pt-4 md:pt-7 pb-4 border-b border-gray-200 dark:border-gray-700">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">Fornecedores</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  {list ? `${list.length} ${list.length === 1 ? 'fornecedor' : 'fornecedores'} · criados ao lançar notas ou cadastrados aqui` : 'Carregando…'}
                </p>
              </div>
              <button onClick={onClose} className="p-2 -mr-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Fechar"><FiX size={24} /></button>
            </div>
            <div className="mt-4 flex flex-col md:flex-row gap-2 md:gap-3">
              <div className="relative flex-1">
                <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input
                  ref={searchRef}
                  autoFocus
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={nav.onKeyDown}
                  placeholder="Buscar por nome ou CNPJ/CPF"
                  className="w-full pl-11 pr-4 py-3 rounded-xl border-2 border-green-600 bg-white dark:bg-gray-800 text-base focus:outline-none focus:ring-4 focus:ring-green-600/20"
                  aria-label="Buscar fornecedor"
                />
              </div>
              <button onClick={() => setEditing('new')} className="shrink-0 flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold">
                <FiPlus size={20} /> Novo fornecedor
              </button>
            </div>
            <p className="hidden lg:block mt-2 text-xs text-gray-500 dark:text-gray-400">Use <b>↑ ↓</b> para escolher e <b>Enter</b> para abrir o fornecedor.</p>
          </div>

          <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto bg-gray-50 dark:bg-gray-900 p-3 md:p-6">
            {!list ? (
              <p className="p-10 text-center text-gray-500">Carregando fornecedores…</p>
            ) : shown.length === 0 ? (
              <div className="p-10 text-center text-gray-500">
                <LuTruck size={40} className="mx-auto mb-3 text-gray-300" />
                {list.length === 0 ? 'Nenhum fornecedor ainda. Eles aparecem aqui ao lançar uma nota de entrada.' : 'Nenhum fornecedor encontrado.'}
              </div>
            ) : (
              <div className="grid grid-cols-1 lg:grid-cols-2 gap-3">
                {shown.map((s, idx) => (
                  <button
                    key={s.id}
                    data-idx={idx}
                    onClick={() => setEditing(s)}
                    className={`text-left rounded-xl shadow-sm p-4 md:p-5 border-2 scroll-my-3 ${idx === nav.active ? 'border-green-600 bg-green-50 dark:bg-green-900/30' : 'border-transparent bg-white dark:bg-gray-800 hover:border-green-600'}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="font-semibold text-gray-900 dark:text-white">{s.tradeName || s.name}</p>
                        {s.tradeName && <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{s.name}</p>}
                        <p className="text-sm text-gray-600 dark:text-gray-300 tabular-nums mt-0.5">
                          {s.document.length === 11 ? 'CPF' : 'CNPJ'} {fmtDoc(s.document)}{s.uf ? ` · ${s.uf}` : ''}{s.stateReg ? ` · IE ${s.stateReg}` : ''}
                        </p>
                      </div>
                      <FiEdit2 className="shrink-0 text-gray-400 mt-1" size={16} />
                    </div>
                    {(s.phone || s.email) && (
                      <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-600 dark:text-gray-300">
                        {s.phone && <span className="flex items-center gap-1.5"><FiPhone size={13} /> {phoneMask(s.phone)}</span>}
                        {s.email && <span className="flex items-center gap-1.5 min-w-0"><FiMail size={13} /> <span className="truncate">{s.email}</span></span>}
                      </p>
                    )}
                    <dl className="mt-3 pt-3 border-t border-gray-100 dark:border-gray-700 grid grid-cols-3 gap-2 text-xs">
                      <div><dt className="text-gray-400">Notas</dt><dd className="font-semibold text-gray-800 dark:text-gray-100">{s.invoiceCount}{s.lastPurchaseAt ? <span className="font-normal text-gray-500"> · última {dateBr(s.lastPurchaseAt)}</span> : ''}</dd></div>
                      <div><dt className="text-gray-400">Comprado</dt><dd className="font-semibold text-gray-800 dark:text-gray-100 tabular-nums">{brl(s.totalPurchased)}</dd></div>
                      <div><dt className="text-gray-400">A pagar</dt><dd className={`font-semibold tabular-nums ${s.openAmount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-800 dark:text-gray-100'}`}>{brl(s.openAmount)}</dd></div>
                    </dl>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {editing && <SupplierForm supplier={editing === 'new' ? null : editing} onClose={() => { setEditing(null); backToSearch() }} onSaved={saved} />}
    </>
  )
}

function SupplierForm({ supplier, onClose, onSaved }) {
  const editing = !!supplier
  const [form, setForm] = useState(() => ({
    document: supplier ? docMask(supplier.document) : '',
    name: supplier?.name || '',
    tradeName: supplier?.tradeName || '',
    stateReg: supplier?.stateReg || '',
    uf: supplier?.uf || '',
    phone: supplier?.phone ? phoneMask(supplier.phone) : '',
    email: supplier?.email || '',
  }))
  const [saving, setSaving] = useState(false)
  const firstRef = useRef(null)
  useEffect(() => { setTimeout(() => firstRef.current?.focus(), 50) }, [])
  const set = (patch) => setForm((f) => ({ ...f, ...patch }))

  async function submit(e) {
    e?.preventDefault()
    if (saving) return
    const digits = form.document.replace(/\D/g, '')
    if (digits.length !== 11 && digits.length !== 14) return toast.error('Informe o CNPJ (14 números) ou CPF (11 números)')
    if (!form.name.trim()) return toast.error('Informe a razão social')
    setSaving(true)
    try {
      const body = { ...form, document: digits }
      if (editing) await api.put(`/pdv/suppliers/${supplier.id}`, body)
      else await api.post('/pdv/suppliers', body)
      toast.success(editing ? 'Fornecedor atualizado' : 'Fornecedor cadastrado')
      onSaved()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Erro ao salvar o fornecedor')
    } finally {
      setSaving(false)
    }
  }

  const input = 'w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-base focus:outline-none focus:ring-2 focus:ring-green-600'
  const label = 'block text-sm font-medium text-gray-600 dark:text-gray-300 mb-1'
  const opt = <span className="font-normal text-gray-400">(opcional)</span>

  return (
    <PdvModal
      title={editing ? 'Editar fornecedor' : 'Novo fornecedor'}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">Cancelar</button>
          <button type="submit" form="pdv-supplier-form" disabled={saving} className="px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">
            {saving ? 'Salvando…' : editing ? 'Salvar' : 'Cadastrar'}
          </button>
        </div>
      }
    >
      <form id="pdv-supplier-form" onSubmit={submit} className="space-y-4">
        <div>
          <label className={label} htmlFor="pdv-s-doc">CNPJ ou CPF</label>
          <input id="pdv-s-doc" ref={firstRef} inputMode="numeric" value={form.document} onChange={(e) => set({ document: docMask(e.target.value) })} className={`${input} tabular-nums`} placeholder="00.000.000/0000-00" />
        </div>
        <div>
          <label className={label} htmlFor="pdv-s-name">Razão social</label>
          <input id="pdv-s-name" value={form.name} onChange={(e) => set({ name: e.target.value })} className={input} maxLength={191} />
        </div>
        <div>
          <label className={label} htmlFor="pdv-s-trade">Nome fantasia {opt}</label>
          <input id="pdv-s-trade" value={form.tradeName} onChange={(e) => set({ tradeName: e.target.value })} className={input} maxLength={191} />
        </div>
        <div className="grid grid-cols-[1fr_6.5rem] gap-3">
          <div>
            <label className={label} htmlFor="pdv-s-ie">Inscrição estadual {opt}</label>
            <input id="pdv-s-ie" value={form.stateReg} onChange={(e) => set({ stateReg: e.target.value })} className={input} maxLength={20} />
          </div>
          <div>
            <label className={label} htmlFor="pdv-s-uf">UF</label>
            <select id="pdv-s-uf" value={form.uf} onChange={(e) => set({ uf: e.target.value })} className={input}>
              <option value="">—</option>
              {UFS.map((u) => <option key={u} value={u}>{u}</option>)}
            </select>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className={label} htmlFor="pdv-s-phone">Telefone {opt}</label>
            <input id="pdv-s-phone" inputMode="tel" value={form.phone} onChange={(e) => set({ phone: phoneMask(e.target.value) })} className={input} placeholder="(00) 00000-0000" />
          </div>
          <div>
            <label className={label} htmlFor="pdv-s-email">E-mail {opt}</label>
            <input id="pdv-s-email" type="email" value={form.email} onChange={(e) => set({ email: e.target.value })} className={input} maxLength={191} />
          </div>
        </div>
        <button type="submit" className="hidden" />
      </form>
    </PdvModal>
  )
}
