import { useState, useEffect, useCallback, useRef } from 'react'
import toast from 'react-hot-toast'
import { FiX, FiSearch, FiRefreshCw, FiChevronDown, FiFileText, FiCloudOff } from 'react-icons/fi'
import api from '../../services/api.js'
import DatePicker from '../../components/DatePicker.jsx'
import { brl, ALL_PAYMENT_METHODS } from './pdvUtils.js'
import { cacheGet, cacheSet, cacheTime } from './pdvCache.js'

const plain = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
const dayOf = (d) => new Date(d).toLocaleDateString('sv-SE') // AAAA-MM-DD no fuso do aparelho
const methodShort = (id) => ALL_PAYMENT_METHODS.find((m) => m.id === id)?.short || id

// Filtros aplicados no aparelho (cópia guardada e vendas que ainda não foram enviadas)
function matches(l, { filter, q, date }) {
  if (filter && l.category !== filter) return false
  if (date && dayOf(l.createdAt) !== date) return false
  if (q && !plain([l.description, l.operatorName, l.registerName].join(' ')).includes(plain(q))) return false
  return true
}

// Log do PDV: tudo o que foi feito no caixa, do mais recente para o mais antigo, com data e hora.
// Mesmo padrão da janela de Produtos: busca, filtros, tabela no PC e cartões no tablet/celular.

const FILTERS = [
  ['', 'Todos'],
  ['VENDA', 'Vendas'],
  ['CAIXA', 'Caixa'],
  ['CADASTRO', 'Cadastros'],
  ['FINANCEIRO', 'Financeiro'],
  ['SEGURANCA', 'Segurança'],
]

const BADGES = {
  VENDA: ['Venda', 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-300'],
  CAIXA: ['Caixa', 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300'],
  CADASTRO: ['Cadastro', 'bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300'],
  FINANCEIRO: ['Financeiro', 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300'],
  SEGURANCA: ['Segurança', 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300'],
}
// Ações que merecem destaque em vermelho
const ALERT = new Set(['CANCELAMENTO', 'SENHA_INCORRETA', 'SENHA_BLOQUEADA', 'OPERADOR_EXCLUIDO'])

const dateOf = (d) => new Date(d).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
const timeOf = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' })

export function LogsModal({ onClose, pending = [], session = null }) {
  const [items, setItems] = useState(null)
  const [nextBefore, setNextBefore] = useState(null)
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [debounced, setDebounced] = useState('')
  const [filter, setFilter] = useState('')
  const [date, setDate] = useState('')
  const reqId = useRef(0)
  const [offlineAt, setOfflineAt] = useState(null) // sem internet: cópia dos últimos registros guardada no aparelho

  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300)
    return () => clearTimeout(t)
  }, [query])

  const load = useCallback(async (before = null) => {
    const id = ++reqId.current
    setLoading(true)
    // Primeira tela: mostra na hora a cópia dos últimos registros (filtrada aqui) enquanto busca no servidor
    if (!before) {
      const copy = cacheGet('logs.recent')
      if (copy) setItems((prev) => prev ?? copy.data.items.filter((l) => matches(l, { filter, q: debounced, date })))
    }
    try {
      const params = { limit: 100 }
      if (filter) params.category = filter
      if (debounced) params.q = debounced
      if (date) params.date = date
      if (before) params.before = before
      if (!navigator.onLine) throw new Error('sem internet')
      const { data } = await api.get('/pdv/logs', { params, timeout: 8000 })
      if (id !== reqId.current) return // chegou depois de outra busca
      setItems((prev) => (before ? [...(prev || []), ...data.items] : data.items))
      setNextBefore(data.nextBefore)
      setOfflineAt(null)
      // Sem filtro: atualiza a cópia dos últimos registros (para ver sem internet)
      if (!before && !filter && !debounced && !date) cacheSet('logs.recent', { items: data.items.slice(0, 20), nextBefore: null })
    } catch (err) {
      if (id !== reqId.current) return
      const copy = cacheGet('logs.recent')
      if (!err.response && copy) {
        // Sem internet: últimos registros guardados, com os filtros feitos aqui mesmo
        setItems(copy.data.items.filter((l) => matches(l, { filter, q: debounced, date })))
        setNextBefore(null)
        setOfflineAt(copy.at)
      } else {
        toast.error(navigator.onLine ? 'Não foi possível carregar o log' : 'Sem internet e sem cópia do log neste aparelho')
        setItems((prev) => prev || [])
      }
    } finally {
      if (id === reqId.current) setLoading(false)
    }
  }, [filter, debounced, date])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const filtered = !!(filter || debounced || date)

  // Vendas feitas sem internet que ainda não chegaram ao servidor: aparecem no topo até serem enviadas
  const pendingRows = pending.map((qi) => ({
    id: `q${qi.clientId}`,
    pending: true,
    failed: qi.status === 'FAILED',
    category: 'VENDA',
    action: 'VENDA',
    createdAt: qi.payload?.soldAt || qi.queuedAt,
    amount: qi.meta?.total ?? null,
    registerName: session?.register?.name || null,
    operatorName: session?.operatorName || null,
    description: `Venda feita sem internet · ${qi.meta?.items || qi.payload?.items?.length || 0} ${(qi.meta?.items || qi.payload?.items?.length) === 1 ? 'item' : 'itens'}`
      + ` · ${(qi.meta?.payments || qi.payload?.payments?.map((p) => p.method) || []).map(methodShort).join(' + ')}`
      + (qi.status === 'FAILED' ? ` · recusada pelo servidor: ${qi.error}` : ''),
  })).filter((l) => matches(l, { filter, q: debounced, date })).sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt))
  const rows = items === null ? null : [...pendingRows, ...items]

  return (
    <div className="fixed inset-0 z-50 flex items-stretch md:items-center justify-center bg-black/50 animate-fadeIn">
      <div className="w-full h-[100dvh] md:h-[88vh] md:max-w-6xl md:mx-6 bg-white dark:bg-gray-900 md:rounded-2xl shadow-2xl overflow-hidden flex flex-col" role="dialog" aria-label="Log do PDV">
        {/* Cabeçalho */}
        <div className="shrink-0 px-4 md:px-8 pt-4 md:pt-7 pb-3 md:pb-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">Log</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                {rows === null ? 'Carregando…' : `${rows.length}${nextBefore ? '+' : ''} ${rows.length === 1 ? 'registro' : 'registros'}${filtered ? ' no filtro' : ''} · tudo o que foi feito no PDV, do mais recente ao mais antigo`}
              </p>
              {offlineAt && (
                <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                  <FiCloudOff /> Sem internet · últimos registros guardados em {cacheTime(offlineAt)}
                </p>
              )}
            </div>
            <button onClick={onClose} className="p-2 -mr-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Fechar"><FiX size={24} /></button>
          </div>

          <div className="mt-4 flex flex-col md:flex-row gap-2 md:gap-3">
            <div className="relative flex-1">
              <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Buscar por venda, valor, operador, caixa, produto ou fornecedor"
                className="w-full pl-11 pr-4 py-3 rounded-xl border-2 border-green-600 bg-white dark:bg-gray-800 text-base focus:outline-none focus:ring-4 focus:ring-green-600/20"
                aria-label="Buscar no log"
              />
            </div>
            <div className="flex items-center gap-2">
              <DatePicker value={date} onChange={setDate} max={new Date().toLocaleDateString('sv-SE')} placeholder="Qualquer dia" ariaLabel="Dia" className="!py-3 md:!min-w-[180px]" />
              {date && <button onClick={() => setDate('')} className="shrink-0 px-3 py-3 rounded-xl text-sm font-medium bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-100">Todos os dias</button>}
            </div>
          </div>

          <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            {FILTERS.map(([id, label]) => (
              <button
                key={id || 'all'}
                onClick={() => setFilter(id)}
                className={`shrink-0 px-3.5 py-1.5 rounded-full text-sm font-medium ${filter === id ? 'bg-green-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Lista */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-gray-50 dark:bg-gray-900">
          {rows === null ? (
            <p className="p-10 text-center text-gray-500">Carregando o log…</p>
          ) : rows.length === 0 ? (
            <div className="p-10 text-center text-gray-500">
              <FiFileText size={40} className="mx-auto mb-3 text-gray-300" />
              {filtered ? 'Nada encontrado com este filtro.' : 'Nenhum registro ainda. As próximas operações do PDV aparecem aqui.'}
            </div>
          ) : (
            <>
              {/* PC: tabela */}
              <table className="hidden lg:table w-full text-sm">
                <thead className="sticky top-0 z-10 bg-white dark:bg-gray-800 text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 shadow-sm">
                  <tr>
                    <th className="text-left font-medium pl-8 pr-3 py-3 w-36">Data e hora</th>
                    <th className="text-left font-medium px-3 py-3 w-28">Tipo</th>
                    <th className="text-left font-medium px-3 py-3">O que foi feito</th>
                    <th className="text-left font-medium px-3 py-3 w-48">Caixa / operador</th>
                    <th className="text-right font-medium pl-3 pr-8 py-3 w-32">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-200 dark:divide-gray-700 bg-white dark:bg-gray-800">
                  {rows.map((l) => (
                    <tr key={l.id} className={ALERT.has(l.action) ? 'bg-red-50/60 dark:bg-red-900/10' : ''}>
                      <td className="pl-8 pr-3 py-3 align-top tabular-nums whitespace-nowrap">
                        <p className="font-medium text-gray-900 dark:text-white">{dateOf(l.createdAt)}</p>
                        <p className="text-xs text-gray-500">{timeOf(l.createdAt)}</p>
                      </td>
                      <td className="px-3 py-3 align-top"><Badge category={l.category} /></td>
                      <td className={`px-3 py-3 align-top ${ALERT.has(l.action) || l.failed ? 'text-red-700 dark:text-red-300 font-medium' : 'text-gray-800 dark:text-gray-100'}`}>
                        {l.description}
                        {l.pending && <PendingBadge failed={l.failed} />}
                      </td>
                      <td className="px-3 py-3 align-top text-gray-600 dark:text-gray-300">
                        {l.registerName || l.operatorName ? (
                          <>
                            {l.registerName && <p>{l.registerName}</p>}
                            {l.operatorName && <p className="text-xs text-gray-500">{l.operatorName}</p>}
                          </>
                        ) : <span className="text-gray-400">—</span>}
                      </td>
                      <td className="pl-3 pr-8 py-3 align-top text-right tabular-nums font-semibold">{l.amount !== null ? brl(l.amount) : <span className="text-gray-400 font-normal">—</span>}</td>
                    </tr>
                  ))}
                </tbody>
              </table>

              {/* Tablet e celular: cartões */}
              <div className="lg:hidden p-3 md:p-4 grid grid-cols-1 md:grid-cols-2 gap-3">
                {rows.map((l) => (
                  <div key={l.id} className={`rounded-xl bg-white dark:bg-gray-800 shadow-sm p-4 border-l-4 ${ALERT.has(l.action) ? 'border-red-500' : 'border-transparent'}`}>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-sm font-medium tabular-nums text-gray-900 dark:text-white">{dateOf(l.createdAt)} · {timeOf(l.createdAt)}</span>
                      <Badge category={l.category} />
                    </div>
                    <p className={`mt-2 text-sm ${ALERT.has(l.action) || l.failed ? 'text-red-700 dark:text-red-300 font-medium' : 'text-gray-800 dark:text-gray-100'}`}>
                      {l.description}
                      {l.pending && <PendingBadge failed={l.failed} />}
                    </p>
                    <div className="mt-2 flex items-center justify-between gap-3 text-xs text-gray-500 dark:text-gray-400">
                      <span className="truncate">{[l.registerName, l.operatorName].filter(Boolean).join(' · ') || '—'}</span>
                      {l.amount !== null && <span className="shrink-0 text-sm font-semibold tabular-nums text-gray-900 dark:text-white">{brl(l.amount)}</span>}
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}
        </div>

        {/* Rodapé: ações */}
        <div className="shrink-0 flex gap-2 md:gap-3 justify-end px-4 md:px-8 py-3 md:py-4 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
          {nextBefore && (
            <button
              onClick={() => load(nextBefore)}
              disabled={loading}
              className="flex-1 md:flex-none flex items-center justify-center gap-2 px-5 py-3 rounded-xl border-2 border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold text-gray-700 dark:text-gray-200 disabled:opacity-60"
            >
              <FiChevronDown size={18} /> Carregar mais antigos
            </button>
          )}
          <button
            onClick={() => load()}
            disabled={loading}
            className="flex-1 md:flex-none flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold disabled:opacity-60"
          >
            <FiRefreshCw size={18} className={loading ? 'animate-spin' : ''} /> Atualizar
          </button>
        </div>
      </div>
    </div>
  )
}

function PendingBadge({ failed }) {
  return (
    <span className={`ml-2 inline-flex items-center gap-1 align-middle px-2 py-0.5 rounded-full text-[11px] font-semibold ${failed ? 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300' : 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'}`}>
      <FiCloudOff size={11} /> {failed ? 'não enviada' : 'aguardando envio'}
    </span>
  )
}

function Badge({ category }) {
  const [label, cls] = BADGES[category] || [category, 'bg-gray-100 text-gray-700']
  return <span className={`inline-block px-2 py-0.5 rounded-full text-xs font-semibold ${cls}`}>{label}</span>
}
