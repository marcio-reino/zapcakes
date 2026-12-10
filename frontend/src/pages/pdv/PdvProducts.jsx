import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import toast from 'react-hot-toast'
import { FiPlus, FiEdit2, FiAlertTriangle, FiRefreshCw } from 'react-icons/fi'
import { LuPackage } from 'react-icons/lu'
import api from '../../services/api.js'
import { brl, matchesName } from './pdvUtils.js'
import { PdvProductForm } from './PdvProductForm.jsx'
import { useListKeys } from './pdvListKeys.js'
import { PdvListModal, ListInfo, listFooterPrimary, listFooterSecondary, listRowClass, listCardClass, listTableClass, listTheadClass, listTbodyClass, listCardsClass } from './PdvListModal.jsx'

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
      <PdvListModal
        title="Produtos"
        subtitle={<>
          {list ? `${list.length} ${list.length === 1 ? 'produto cadastrado' : 'produtos cadastrados'}` : 'Carregando…'}
          {counts.low > 0 && <span className="text-amber-600 dark:text-amber-400"> · {counts.low} com estoque baixo</span>}
        </>}
        onClose={onClose}
        search={{ ref: searchRef, value: query, onChange: setQuery, onKeyDown: nav.onKeyDown, placeholder: 'Buscar por nome, código de barras, categoria, NCM ou fornecedor', label: 'Buscar produto' }}
        filters={FILTERS}
        filter={filter}
        onFilter={setFilter}
        listRef={listRef}
        footer={<>
          <button onClick={refresh} disabled={refreshing} title="Traz de novo os produtos, inclusive o que foi alterado no painel" className={listFooterSecondary}>
            <FiRefreshCw size={18} className={refreshing ? 'animate-spin' : ''} /> Atualizar produtos
          </button>
          <button onClick={() => setEditing('new')} className={listFooterPrimary}>
            <FiPlus size={20} /> Novo produto
          </button>
        </>}
      >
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
            <table className={listTableClass}>
              <thead className={listTheadClass}>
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
              <tbody className={listTbodyClass}>
                {shown.map((p, idx) => (
                  <tr
                    key={p.id}
                    data-idx={idx}
                    aria-selected={idx === nav.active}
                    onClick={() => setEditing(p)}
                    className={`${listRowClass(idx === nav.active)} ${p.active ? '' : 'opacity-60'}`}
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
            <div className={listCardsClass}>
              {shown.map((p, idx) => (
                <button key={p.id} data-idx={idx} onClick={() => setEditing(p)} className={`${listCardClass(idx === nav.active)} ${p.active ? '' : 'opacity-60'}`}>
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
                    <ListInfo label="Código" value={p.barcode || (p.scaleCode ? `Balança ${p.scaleCode}` : '—')} />
                    <ListInfo label="Custo" value={p.costPrice !== null ? `${brl(p.costPrice)}${margin(p) !== null ? ` · ${margin(p)}%` : ''}` : '—'} />
                    <ListInfo label="Estoque" value={`${qty(p.stock, p.soldBy)}${p.minStock !== null ? ` (mín. ${qty(p.minStock, p.soldBy)})` : ''}`} warn={isLow(p)} />
                    <ListInfo label="NCM / CFOP" value={[p.ncm, p.cfop].filter(Boolean).join(' · ') || '—'} />
                    {p.suppliers.length > 0 && <div className="col-span-2"><ListInfo label="Fornecedor" value={p.suppliers.join(', ')} /></div>}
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
      </PdvListModal>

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

