import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import toast from 'react-hot-toast'
import { FiX, FiSearch, FiPlus, FiEdit2, FiAlertTriangle, FiRefreshCw } from 'react-icons/fi'
import { LuPackage } from 'react-icons/lu'
import api from '../../services/api.js'
import { brl, matchesName } from './pdvUtils.js'
import { PdvProductForm } from './PdvProductForm.jsx'
import { useListKeys } from './pdvListKeys.js'

// Cadastro geral de produtos dentro do PDV: todos os produtos da conta (no PDV ou não),
// com venda, estoque, fiscal e fornecedores. Busca, novo produto e edição.

const FILTERS = [
  ['all', 'Todos'],
  ['pdv', 'No PDV'],
  ['off', 'Fora do PDV'],
  ['low', 'Estoque baixo'],
  ['inactive', 'Inativos'],
]

const qty = (v, soldBy) => (v === null || v === undefined ? '—'
  : `${Number(v).toLocaleString('pt-BR', { maximumFractionDigits: 3 })} ${soldBy === 'KG' ? 'kg' : 'un'}`)
const isLow = (p) => p.minStock !== null && p.stock !== null && p.stock <= p.minStock
const margin = (p) => (p.costPrice > 0 && p.price > 0 ? Math.round(((p.price - p.costPrice) / p.price) * 100) : null)

// Texto onde a busca procura: nome, categoria, códigos, fiscal e fornecedores
const haystack = (p) => [p.name, p.category?.name, p.barcode, p.scaleCode && `balanca ${p.scaleCode}`, p.ncm, p.cfop, ...(p.suppliers || [])].filter(Boolean).join(' ')

export function ProductsModal({ categories, onClose, onChanged, onRefreshCatalog }) {
  const [list, setList] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('all')
  const [editing, setEditing] = useState(null) // null | 'new' | produto

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/pdv/products')
      setList(data)
    } catch {
      toast.error('Não foi possível carregar os produtos')
      setList((l) => l || [])
    }
  }, [])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape' && !editing) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, editing])

  const shown = useMemo(() => {
    if (!list) return []
    const q = query.trim()
    const digits = q.replace(/\D/g, '')
    return list.filter((p) => {
      if (filter === 'pdv' && !(p.pdvVisible && p.active)) return false
      if (filter === 'off' && p.pdvVisible) return false
      if (filter === 'low' && !isLow(p)) return false
      if (filter === 'inactive' && p.active) return false
      if (!q) return true
      if (digits.length >= 3 && digits === q.replace(/\s/g, '') && (p.barcode || '').includes(digits)) return true
      return matchesName(haystack(p), q)
    })
  }, [list, query, filter])

  const counts = useMemo(() => ({
    low: (list || []).filter(isLow).length,
  }), [list])

  // ↑ ↓ e Enter na busca para abrir o produto marcado
  const searchRef = useRef(null)
  const listRef = useRef(null)
  const nav = useListKeys({ items: shown, onOpen: setEditing, resetKey: `${query}|${filter}`, hasQuery: !!query.trim(), listRef })
  const backToSearch = () => setTimeout(() => searchRef.current?.focus(), 50)

  // Atualizar produtos: traz de novo esta lista e os produtos da tela de vendas (mudanças feitas no painel)
  async function refresh() {
    if (refreshing) return
    setRefreshing(true)
    try {
      const [, catalog] = await Promise.all([load(), onRefreshCatalog?.()])
      if (onRefreshCatalog && !catalog) toast.error('Sem conexão com o servidor')
      else toast.success('Produtos atualizados')
    } finally {
      setRefreshing(false)
      backToSearch()
    }
  }

  async function saved() {
    setEditing(null)
    await load()
    onChanged?.()
    backToSearch()
  }

  return (
    <>
      <div className="fixed inset-0 z-50 flex items-stretch md:items-center justify-center bg-black/50 animate-fadeIn">
        <div className="w-full h-[100dvh] md:h-[88vh] md:max-w-6xl md:mx-6 bg-white dark:bg-gray-900 md:rounded-2xl shadow-2xl overflow-hidden flex flex-col" role="dialog" aria-label="Produtos">
          {/* Cabeçalho */}
          <div className="shrink-0 px-4 md:px-8 pt-4 md:pt-7 pb-3 md:pb-4 border-b border-gray-200 dark:border-gray-700">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">Produtos</h2>
                <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                  {list ? `${list.length} ${list.length === 1 ? 'produto cadastrado' : 'produtos cadastrados'}` : 'Carregando…'}
                  {counts.low > 0 && <span className="text-amber-600 dark:text-amber-400"> · {counts.low} com estoque baixo</span>}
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
                  placeholder="Buscar por nome, código de barras, categoria, NCM ou fornecedor"
                  className="w-full pl-11 pr-4 py-3 rounded-xl border-2 border-green-600 bg-white dark:bg-gray-800 text-base focus:outline-none focus:ring-4 focus:ring-green-600/20"
                  aria-label="Buscar produto"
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
              <p className="p-10 text-center text-gray-500">Carregando produtos…</p>
            ) : shown.length === 0 ? (
              <div className="p-10 text-center text-gray-500">
                <LuPackage size={40} className="mx-auto mb-3 text-gray-300" />
                {list.length === 0 ? 'Nenhum produto cadastrado ainda.' : 'Nenhum produto encontrado.'}
              </div>
            ) : (
              <>
                {/* PC: tabela */}
                <table className="hidden lg:table w-full text-sm">
                  <thead className="sticky top-0 z-10 bg-white dark:bg-gray-800 text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 shadow-sm">
                    <tr>
                      <th className="text-left font-medium px-8 py-3">Produto</th>
                      <th className="text-left font-medium px-3 py-3">Código</th>
                      <th className="text-right font-medium px-3 py-3">Preço</th>
                      <th className="text-right font-medium px-3 py-3">Custo</th>
                      <th className="text-right font-medium px-3 py-3">Estoque</th>
                      <th className="text-left font-medium px-3 py-3">Fiscal</th>
                      <th className="text-center font-medium px-3 py-3">PDV</th>
                      <th className="px-4 py-3"><span className="sr-only">Editar</span></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-gray-200 dark:divide-gray-700 bg-white dark:bg-gray-800">
                    {shown.map((p, idx) => (
                      <tr
                        key={p.id}
                        data-idx={idx}
                        aria-selected={idx === nav.active}
                        onClick={() => setEditing(p)}
                        className={`cursor-pointer scroll-mt-12 ${idx === nav.active ? 'bg-green-50 dark:bg-green-900/30 shadow-[inset_4px_0_0_#16a34a]' : 'hover:bg-green-50/60 dark:hover:bg-gray-700/60'} ${p.active ? '' : 'opacity-60'}`}
                      >
                        <td className="px-8 py-3 align-top">
                          <p className="font-semibold text-gray-900 dark:text-white">{p.name}</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {p.category?.name || 'Sem categoria'}
                            {!p.active && <span className="ml-1 font-semibold text-red-600">· Inativo</span>}
                          </p>
                          {p.suppliers.length > 0 && <p className="text-xs text-gray-400 truncate max-w-xs">Fornecedor: {p.suppliers.join(', ')}</p>}
                        </td>
                        <td className="px-3 py-3 align-top tabular-nums">
                          <p>{p.barcode || <span className="text-gray-400">—</span>}</p>
                          {p.scaleCode && <p className="text-xs text-gray-500">Balança {p.scaleCode}</p>}
                        </td>
                        <td className="px-3 py-3 align-top text-right tabular-nums">
                          <p className="font-semibold">{brl(p.price)}</p>
                          <p className="text-xs text-gray-500">{p.soldBy === 'KG' ? 'por kg' : 'por unidade'}</p>
                        </td>
                        <td className="px-3 py-3 align-top text-right tabular-nums">
                          <p>{p.costPrice !== null ? brl(p.costPrice) : <span className="text-gray-400">—</span>}</p>
                          {margin(p) !== null && <p className="text-xs text-gray-500">margem {margin(p)}%</p>}
                        </td>
                        <td className="px-3 py-3 align-top text-right tabular-nums">
                          <p className={isLow(p) ? 'font-semibold text-amber-600 dark:text-amber-400' : ''}>
                            {isLow(p) && <FiAlertTriangle className="inline mr-1 -mt-0.5" size={13} />}{qty(p.stock, p.soldBy)}
                          </p>
                          {p.minStock !== null && <p className="text-xs text-gray-500">mín. {qty(p.minStock, p.soldBy)}</p>}
                        </td>
                        <td className="px-3 py-3 align-top text-xs text-gray-600 dark:text-gray-300 leading-relaxed">
                          <FiscalInfo p={p} />
                        </td>
                        <td className="px-3 py-3 align-top text-center"><PdvBadge on={p.pdvVisible} /></td>
                        <td className="px-4 py-3 align-top text-right">
                          <FiEdit2 className="inline text-gray-400" size={16} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>

                {/* Tablet e celular: cartões */}
                <div className="lg:hidden p-3 md:p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                  {shown.map((p, idx) => (
                    <button key={p.id} data-idx={idx} onClick={() => setEditing(p)} className={`text-left rounded-xl bg-white dark:bg-gray-800 shadow-sm p-4 border-2 ${idx === nav.active ? 'border-green-600' : 'border-transparent'} ${p.active ? '' : 'opacity-60'}`}>
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="font-semibold text-gray-900 dark:text-white">{p.name}</p>
                          <p className="text-xs text-gray-500 dark:text-gray-400">
                            {p.category?.name || 'Sem categoria'}{!p.active && <span className="font-semibold text-red-600"> · Inativo</span>}
                          </p>
                        </div>
                        <div className="text-right shrink-0">
                          <p className="font-bold tabular-nums">{brl(p.price)}</p>
                          <p className="text-xs text-gray-500">{p.soldBy === 'KG' ? 'por kg' : 'por unidade'}</p>
                        </div>
                      </div>
                      <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                        <Info label="Código" value={p.barcode || (p.scaleCode ? `Balança ${p.scaleCode}` : '—')} />
                        <Info label="Custo" value={p.costPrice !== null ? `${brl(p.costPrice)}${margin(p) !== null ? ` · ${margin(p)}%` : ''}` : '—'} />
                        <Info label="Estoque" value={`${qty(p.stock, p.soldBy)}${p.minStock !== null ? ` (mín. ${qty(p.minStock, p.soldBy)})` : ''}`} warn={isLow(p)} />
                        <Info label="NCM / CFOP" value={[p.ncm, p.cfop].filter(Boolean).join(' · ') || '—'} />
                        {p.suppliers.length > 0 && <div className="col-span-2"><Info label="Fornecedor" value={p.suppliers.join(', ')} /></div>}
                      </dl>
                      <div className="mt-3 flex items-center justify-between">
                        <PdvBadge on={p.pdvVisible} />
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
              title="Traz de novo os produtos, inclusive o que foi alterado no painel"
              className="flex-1 md:flex-none flex items-center justify-center gap-2 px-5 py-3 rounded-xl border-2 border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold text-gray-700 dark:text-gray-200 disabled:opacity-60"
            >
              <FiRefreshCw size={18} className={refreshing ? 'animate-spin' : ''} /> Atualizar produtos
            </button>
            <button onClick={() => setEditing('new')} className="flex-1 md:flex-none flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold">
              <FiPlus size={20} /> Novo produto
            </button>
          </div>
        </div>
      </div>

      {editing && (
        <PdvProductForm
          categories={categories}
          product={editing === 'new' ? null : editing}
          onClose={() => { setEditing(null); backToSearch() }}
          onSaved={saved}
        />
      )}
    </>
  )
}

function PdvBadge({ on }) {
  return (
    <span className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-xs font-medium ${on ? 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300' : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-400'}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${on ? 'bg-green-600' : 'bg-gray-400'}`} />
      {on ? 'No PDV' : 'Fora'}
    </span>
  )
}

function FiscalInfo({ p }) {
  const rows = [
    p.ncm && `NCM ${p.ncm}`,
    p.cfop && `CFOP ${p.cfop}`,
    p.taxSituation && `${p.taxSituation.length === 3 ? 'CSOSN' : 'CST'} ${p.taxSituation}`,
    p.cest && `CEST ${p.cest}`,
    p.fiscalOrigin !== null && p.fiscalOrigin !== undefined && `Origem ${p.fiscalOrigin}`,
    p.commercialUnit && `Un. ${p.commercialUnit}`,
  ].filter(Boolean)
  if (!rows.length) return <span className="text-gray-400">—</span>
  return <span>{rows.join(' · ')}</span>
}

function Info({ label, value, warn }) {
  return (
    <div className="min-w-0">
      <dt className="text-gray-400">{label}</dt>
      <dd className={`truncate ${warn ? 'font-semibold text-amber-600 dark:text-amber-400' : 'text-gray-700 dark:text-gray-200'}`}>{value}</dd>
    </div>
  )
}
