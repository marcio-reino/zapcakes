import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import toast from 'react-hot-toast'
import { FiX, FiSearch, FiPlus, FiEdit2, FiPhone, FiMail, FiRefreshCw } from 'react-icons/fi'
import { LuTruck } from 'react-icons/lu'
import api from '../../services/api.js'
import { brl, matchesName } from './pdvUtils.js'
import { PdvModal } from './PdvModals.jsx'
import { useListKeys } from './pdvListKeys.js'

// Fornecedores do PDV: criados sozinhos ao lançar notas de entrada, e também à mão aqui.

const FILTERS = [
  ['all', 'Todos'],
  ['open', 'Com contas a pagar'],
  ['bought', 'Com compras'],
  ['none', 'Sem compras'],
]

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

  const [refreshing, setRefreshing] = useState(false)
  async function refresh() {
    if (refreshing) return
    setRefreshing(true)
    await load()
    setRefreshing(false)
    toast.success('Fornecedores atualizados')
    setTimeout(() => searchRef.current?.focus(), 50)
  }

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape' && !editing) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, editing])

  const [filter, setFilter] = useState('all')

  // Busca pelo nome (razão social ou fantasia, sem diferenciar acento) ou pelo CNPJ/CPF (com ou sem pontuação)
  const shown = useMemo(() => {
    if (!list) return []
    const q = query.trim()
    const digits = q.replace(/\D/g, '')
    const onlyDoc = digits.length >= 2 && /^[\d.\-/\s]+$/.test(q)
    return list.filter((s) => {
      if (filter === 'open' && !(s.openAmount > 0)) return false
      if (filter === 'bought' && !s.invoiceCount) return false
      if (filter === 'none' && s.invoiceCount) return false
      if (!q) return true
      return onlyDoc ? s.document.includes(digits) : matchesName(`${s.name} ${s.tradeName || ''}`, q)
    })
  }, [list, query, filter])

  const openCount = (list || []).filter((s) => s.openAmount > 0).length

  // ↑ ↓ e Enter na busca para abrir o fornecedor marcado
  const searchRef = useRef(null)
  const listRef = useRef(null)
  const nav = useListKeys({ items: shown, onOpen: setEditing, resetKey: `${query}|${filter}`, hasQuery: !!query.trim(), listRef })
  const backToSearch = () => setTimeout(() => searchRef.current?.focus(), 50)

  async function saved() {
    setEditing(null)
    await load()
    backToSearch()
  }

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-stretch md:items-center justify-center bg-black/50 animate-fadeIn">
        <div className="w-full h-[100dvh] md:h-[88vh] md:max-w-6xl md:mx-6 bg-white dark:bg-gray-900 md:rounded-2xl shadow-2xl overflow-hidden flex flex-col" role="dialog" aria-label="Fornecedores">
          <div className="shrink-0 px-4 md:px-8 pt-4 md:pt-7 pb-3 md:pb-4 border-b border-gray-200 dark:border-gray-700">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">Fornecedores</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  {list ? `${list.length} ${list.length === 1 ? 'fornecedor cadastrado' : 'fornecedores cadastrados'}` : 'Carregando…'}
                  {openCount > 0 && <span className="text-amber-600 dark:text-amber-400"> · {openCount} com contas a pagar</span>}
                </p>
              </div>
              <button onClick={onClose} className="p-2 -mr-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Fechar"><FiX size={24} /></button>
            </div>
            <div className="mt-4">
              <div className="relative">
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
            </div>
            <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1">
              {FILTERS.map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => setFilter(id)}
                  className={`shrink-0 px-3.5 py-1.5 rounded-full text-sm font-medium ${filter === id ? 'bg-green-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'}`}
                >
                  {label}
                </button>
              ))}
              <span className="hidden lg:inline ml-auto shrink-0 text-xs text-gray-500 dark:text-gray-400">Use <b>↑ ↓</b> para escolher e <b>Enter</b> para abrir</span>
            </div>
          </div>

          {/* Lista */}
          <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto bg-gray-50 dark:bg-gray-900">
            {!list ? (
              <p className="p-10 text-center text-gray-500">Carregando fornecedores…</p>
            ) : shown.length === 0 ? (
              <div className="p-10 text-center text-gray-500">
                <LuTruck size={40} className="mx-auto mb-3 text-gray-300" />
                {list.length === 0 ? 'Nenhum fornecedor ainda. Eles aparecem aqui ao lançar uma nota de entrada.' : 'Nenhum fornecedor encontrado.'}
              </div>
            ) : (
              <>
                {/* PC: tabela */}
                <table className="hidden lg:table w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-white dark:bg-gray-800 text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 shadow-sm">
                    <tr>
                      <th className="text-left font-medium px-8 py-3">Fornecedor</th>
                      <th className="text-left font-medium px-3 py-3">CNPJ / CPF</th>
                      <th className="text-left font-medium px-3 py-3">Contato</th>
                      <th className="text-right font-medium px-3 py-3">Notas</th>
                      <th className="text-right font-medium px-3 py-3">Comprado</th>
                      <th className="text-right font-medium px-3 py-3">A pagar</th>
                      <th className="px-4 py-3"><span className="sr-only">Editar</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-gray-700 bg-white dark:bg-gray-800">
                    {shown.map((s, idx) => (
                      <tr
                        key={s.id}
                        data-idx={idx}
                        aria-selected={idx === nav.active}
                        onClick={() => setEditing(s)}
                        className={`cursor-pointer scroll-mt-12 ${idx === nav.active ? 'bg-green-50 dark:bg-green-900/30 shadow-[inset_4px_0_0_#16a34a]' : 'hover:bg-green-50/60 dark:hover:bg-gray-700/60'}`}
                      >
                        <td className="px-8 py-3 align-top max-w-sm">
                          <p className="font-semibold text-gray-900 dark:text-white">{s.tradeName || s.name}</p>
                          {s.tradeName && <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{s.name}</p>}
                          {s.notes && <p className="text-xs text-gray-400 italic truncate" title={s.notes}>Obs.: {s.notes}</p>}
                        </td>
                        <td className="px-3 py-3 align-top tabular-nums whitespace-nowrap">
                          <p>{fmtDoc(s.document)}</p>
                          <p className="text-xs text-gray-500">{[s.uf, s.stateReg && `IE ${s.stateReg}`].filter(Boolean).join(' · ') || '—'}</p>
                        </td>
                        <td className="px-3 py-3 align-top text-gray-600 dark:text-gray-300">
                          {s.phone || s.email ? (
                            <>
                              {s.phone && <p className="flex items-center gap-1.5 whitespace-nowrap"><FiPhone size={12} /> {phoneMask(s.phone)}</p>}
                              {s.email && <p className="flex items-center gap-1.5 text-xs max-w-[14rem]"><FiMail size={12} className="shrink-0" /> <span className="truncate">{s.email}</span></p>}
                            </>
                          ) : <span className="text-gray-400">—</span>}
                        </td>
                        <td className="px-3 py-3 align-top text-right tabular-nums">
                          <p className="font-semibold">{s.invoiceCount}</p>
                          {s.lastPurchaseAt && <p className="text-xs text-gray-500">última {dateBr(s.lastPurchaseAt)}</p>}
                        </td>
                        <td className="px-3 py-3 align-top text-right tabular-nums font-semibold">{brl(s.totalPurchased)}</td>
                        <td className={`px-3 py-3 align-top text-right tabular-nums font-semibold ${s.openAmount > 0 ? 'text-amber-600 dark:text-amber-400' : 'text-gray-400'}`}>{brl(s.openAmount)}</td>
                        <td className="px-4 py-3 align-top text-right"><FiEdit2 className="inline text-gray-400" size={16} /></td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Tablet e celular: cartões */}
                <div className="lg:hidden p-3 md:p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                  {shown.map((s, idx) => (
                    <button key={s.id} data-idx={idx} onClick={() => setEditing(s)} className={`text-left rounded-xl bg-white dark:bg-gray-800 shadow-sm p-4 border-2 ${idx === nav.active ? 'border-green-600' : 'border-transparent'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-900 dark:text-white">{s.tradeName || s.name}</p>
                          {s.tradeName && <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{s.name}</p>}
                        </div>
                        <div className="text-right shrink-0">
                          <p className={`font-bold tabular-nums ${s.openAmount > 0 ? 'text-amber-600 dark:text-amber-400' : ''}`}>{brl(s.openAmount)}</p>
                          <p className="text-xs text-gray-500">a pagar</p>
                        </div>
                      </div>
                      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                        <Info label={s.document.length === 11 ? 'CPF' : 'CNPJ'} value={fmtDoc(s.document)} />
                        <Info label="UF / IE" value={[s.uf, s.stateReg].filter(Boolean).join(' · ') || '—'} />
                        <Info label="Telefone" value={s.phone ? phoneMask(s.phone) : '—'} />
                        <Info label="E-mail" value={s.email || '—'} />
                        <Info label="Notas" value={`${s.invoiceCount}${s.lastPurchaseAt ? ` · última ${dateBr(s.lastPurchaseAt)}` : ''}`} />
                        <Info label="Comprado" value={brl(s.totalPurchased)} />
                        {s.notes && <div className="col-span-2"><Info label="Observação" value={s.notes} /></div>}
                      </dl>
                      <div className="mt-3 flex justify-end">
                        <span className="flex items-center gap-1 text-xs text-gray-400"><FiEdit2 size={13} /> Editar</span>
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>

          {/* Rodapé: ações */}
          <div className="shrink-0 flex gap-2 md:gap-3 justify-end px-4 md:px-8 py-3 md:py-4 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
            <button
              onClick={refresh}
              disabled={refreshing}
              className="flex-1 md:flex-none flex items-center justify-center gap-2 px-5 py-3 rounded-xl border-2 border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold text-gray-700 dark:text-gray-200 disabled:opacity-60"
            >
              <FiRefreshCw size={18} className={refreshing ? 'animate-spin' : ''} /> Atualizar fornecedores
            </button>
            <button onClick={() => setEditing('new')} className="flex-1 md:flex-none flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold">
              <FiPlus size={20} /> Novo fornecedor
            </button>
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
    notes: supplier?.notes || '',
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
        <div>
          <label className={label} htmlFor="pdv-s-notes">Observação {opt}</label>
          <textarea
            id="pdv-s-notes"
            rows={3}
            value={form.notes}
            onChange={(e) => set({ notes: e.target.value })}
            className={`${input} resize-y`}
            maxLength={2000}
            placeholder="Ex.: vendedor, dia de entrega, pedido mínimo, condições de pagamento"
          />
        </div>
        <button type="submit" className="hidden" />
      </form>
    </PdvModal>
  )
}

function Info({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-gray-400">{label}</dt>
      <dd className="truncate text-gray-700 dark:text-gray-200">{value}</dd>
    </div>
  )
}
