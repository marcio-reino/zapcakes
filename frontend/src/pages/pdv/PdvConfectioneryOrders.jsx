import { useState, useEffect, useMemo, useCallback } from 'react'
import toast from 'react-hot-toast'
import { FiX, FiSearch, FiChevronDown, FiChevronUp, FiPrinter, FiTruck, FiCalendar, FiPhone, FiMessageSquare, FiCloudOff, FiRefreshCw } from 'react-icons/fi'
import { LuCake } from 'react-icons/lu'
import api from '../../services/api.js'
import PhotoViewer from '../../components/PhotoViewer.jsx'
import { brl, matchesName } from './pdvUtils.js'
import { showCachedThenFetch, cacheTime } from './pdvCache.js'

// Pedidos da confeitaria (site, WhatsApp, painel) dentro do PDV: botão no cabeçalho, igual em todos os caixas.
// Lista dos últimos 60 dias com busca e filtros, no padrão do modal de Produtos; cada pedido abre um resumo
// (itens, adicionais, fotos de inspiração com o tema, entrega, observações) e imprime a ficha.

const ORDER_STATUS = {
  PENDING: ['Pendente', 'bg-yellow-100 text-yellow-800 dark:bg-yellow-900/40 dark:text-yellow-200'],
  RESERVATION: ['Reserva', 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200'],
  CONFIRMED: ['Confirmado', 'bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-200'],
  PREPARING: ['Preparando', 'bg-violet-100 text-violet-800 dark:bg-violet-900/40 dark:text-violet-200'],
  READY: ['Pronto', 'bg-green-100 text-green-800 dark:bg-green-900/40 dark:text-green-200'],
  DELIVERED: ['Entregue', 'bg-gray-200 text-gray-700 dark:bg-gray-700 dark:text-gray-200'],
  CANCELLED: ['Cancelado', 'bg-red-100 text-red-800 dark:bg-red-900/40 dark:text-red-200'],
}
const DONE = ['DELIVERED', 'CANCELLED']
const FILTERS = [
  ['open', 'Em aberto'],
  ['all', 'Todos'],
  ['delivered', 'Entregues'],
  ['cancelled', 'Cancelados'],
]

const orderNo = (n) => `#${String(n).padStart(5, '0')}`
const whenOf = (d) => {
  const t = new Date(d)
  const today = new Date().toDateString() === t.toDateString()
  const hm = t.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
  return today ? `Hoje ${hm}` : `${t.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} ${hm}`
}
const haystack = (o) => [o.number, orderNo(o.number), o.customerName, o.customerPhone, o.estimatedDeliveryDate, ...o.items.map((i) => i.name),
  ...o.items.flatMap((i) => (i.attachments || []).map((a) => a.description))].filter(Boolean).join(' ')

// Aviso de pedido novo: de tempos em tempos pergunta ao servidor o último pedido da confeitaria e compara com o
// último já visto neste aparelho (guardado no navegador). Na primeira vez, os pedidos que já existem contam como vistos.
const POLL_MS = 45000
export function useOrdersAlert(userId) {
  const key = `pdv.orders.seen.${userId || 'anon'}`
  const [seenId, setSeenId] = useState(() => Number(localStorage.getItem(key)) || 0)
  const [lastId, setLastId] = useState(0)

  useEffect(() => { setSeenId(Number(localStorage.getItem(key)) || 0) }, [key])

  const markSeen = useCallback((id) => {
    if (!id) return
    setSeenId((s) => {
      const next = Math.max(s, id)
      try { localStorage.setItem(key, String(next)) } catch { /* sem espaço */ }
      return next
    })
  }, [key])

  useEffect(() => {
    if (!userId) return undefined
    let stop = false
    async function check() {
      if (!navigator.onLine || document.hidden) return
      try {
        const { data } = await api.get('/pdv/orders/latest', { timeout: 8000 })
        if (stop) return
        setLastId(data.lastId || 0)
        if (!localStorage.getItem(key)) markSeen(data.lastId || 0) // primeira vez neste aparelho
      } catch { /* tenta de novo na próxima volta */ }
    }
    check()
    const t = setInterval(check, POLL_MS)
    const onVisible = () => { if (!document.hidden) check() }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('online', check)
    return () => { stop = true; clearInterval(t); document.removeEventListener('visibilitychange', onVisible); window.removeEventListener('online', check) }
  }, [userId, key, markSeen])

  return { hasNew: lastId > seenId, seenId, markSeen }
}

// Ponto vermelho pulsando: pedido novo ainda não visto neste PDV
export function PulseDot({ className = '' }) {
  return (
    <span className={`relative flex h-3 w-3 ${className}`} aria-hidden="true">
      <span className="absolute inline-flex h-full w-full rounded-full bg-red-500 opacity-75 animate-ping" />
      <span className="relative inline-flex h-3 w-3 rounded-full bg-red-500 ring-2 ring-white dark:ring-gray-800" />
    </span>
  )
}

// seenId: último pedido já visto neste aparelho antes de abrir (os de número maior aparecem como "Novo")
export function ConfectioneryOrdersModal({ onClose, onPrint, seenId = 0, onSeen }) {
  const [list, setList] = useState(null)
  const [offlineAt, setOfflineAt] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('open')
  const [open, setOpen] = useState(null)

  const load = useCallback(async () => {
    try {
      await showCachedThenFetch('orders', '/pdv/orders', null, (r) => {
        setList(r.data || [])
        setOfflineAt(r.offline ? r.at : null)
        if (!r.offline && r.data?.length) onSeen?.(Math.max(...r.data.map((o) => o.id)))
      })
    } catch {
      setList((l) => l || [])
      toast.error(navigator.onLine ? 'Não foi possível carregar os pedidos' : 'Sem internet e sem cópia dos pedidos no aparelho')
    }
  }, [onSeen])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const shown = useMemo(() => {
    if (!list) return []
    const q = query.trim()
    return list.filter((o) => {
      if (filter === 'open' && DONE.includes(o.status)) return false
      if (filter === 'delivered' && o.status !== 'DELIVERED') return false
      if (filter === 'cancelled' && o.status !== 'CANCELLED') return false
      if (!q) return true
      const digits = q.replace(/\D/g, '')
      if (digits && digits === q.replace(/[\s#]/g, '') && String(o.number).includes(String(Number(digits)))) return true
      return matchesName(haystack(o), q)
    })
  }, [list, query, filter])

  const counts = useMemo(() => ({
    open: (list || []).filter((o) => !DONE.includes(o.status)).length,
    fresh: (list || []).filter((o) => o.id > seenId).length,
  }), [list, seenId])

  async function refresh() {
    if (refreshing) return
    setRefreshing(true)
    try { await load() } finally { setRefreshing(false) }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-stretch md:items-center justify-center bg-black/50 animate-fadeIn">
      <div className="w-full h-[100dvh] md:h-[88vh] md:max-w-4xl md:mx-6 bg-white dark:bg-gray-900 md:rounded-2xl shadow-2xl overflow-hidden flex flex-col" role="dialog" aria-label="Pedidos da confeitaria">
        {/* Cabeçalho */}
        <div className="shrink-0 px-4 md:px-8 pt-4 md:pt-7 pb-3 md:pb-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">Pedidos da confeitaria</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
                {list ? `${counts.open} em aberto · últimos 60 dias` : 'Carregando…'}
                {counts.fresh > 0 && <span className="text-red-600 dark:text-red-400 font-semibold"> · {counts.fresh} {counts.fresh === 1 ? 'novo' : 'novos'}</span>}
              </p>
              {offlineAt && (
                <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                  <FiCloudOff /> Sem internet · dados de {cacheTime(offlineAt)}
                </p>
              )}
            </div>
            <div className="flex items-center gap-1">
              <button onClick={refresh} disabled={refreshing} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-50" aria-label="Atualizar pedidos" title="Atualizar pedidos">
                <FiRefreshCw size={20} className={refreshing ? 'animate-spin' : ''} />
              </button>
              <button onClick={onClose} className="p-2 -mr-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Fechar"><FiX size={24} /></button>
            </div>
          </div>

          <div className="mt-4 relative">
            <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
            <input
              autoFocus
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Buscar por número, cliente, telefone, produto ou tema"
              className="w-full pl-11 pr-4 py-3 rounded-xl border-2 border-violet-600 bg-white dark:bg-gray-800 text-base focus:outline-none focus:ring-4 focus:ring-violet-600/20"
              aria-label="Buscar pedido"
            />
          </div>

          <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1">
            {FILTERS.map(([id, label]) => (
              <button
                key={id}
                onClick={() => setFilter(id)}
                className={`shrink-0 px-3.5 py-1.5 rounded-full text-sm font-medium ${filter === id ? 'bg-violet-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Lista */}
        <div className="flex-1 min-h-0 overflow-y-auto bg-gray-50 dark:bg-gray-900 p-3 md:px-8 md:py-5 space-y-2">
          {!list ? (
            <p className="p-10 text-center text-gray-500">Carregando pedidos…</p>
          ) : shown.length === 0 ? (
            <div className="p-10 text-center text-gray-500">
              <LuCake size={40} className="mx-auto mb-3 text-gray-300" />
              {list.length === 0 ? 'Nenhum pedido da confeitaria nos últimos 60 dias.' : 'Nenhum pedido encontrado.'}
            </div>
          ) : shown.map((o) => (
            <OrderCard key={o.id} order={o} isNew={o.id > seenId} expanded={open === o.id} onToggle={() => setOpen(open === o.id ? null : o.id)} onPrint={onPrint} />
          ))}
        </div>
      </div>
    </div>
  )
}

// Pedido da confeitaria: aberto mostra o resumo (itens, adicionais, fotos de inspiração com o tema, entrega e observações).
// Valores só quando "Mostrar os valores" está ligado nas configurações do PDV (o servidor só os manda nesse caso).
function OrderCard({ order: o, isNew, expanded, onToggle, onPrint }) {
  const cancelled = o.status === 'CANCELLED'
  const prices = o.total !== undefined && o.total !== null
  const pics = o.items.flatMap((it) => it.attachments || [])
  const [photo, setPhoto] = useState(null) // índice da foto aberta em tela cheia
  const [statusLabel, statusTone] = ORDER_STATUS[o.status] || [o.status, 'bg-gray-100 text-gray-700']
  return (
    <div className={`rounded-xl bg-white dark:bg-gray-800 shadow-sm border-l-4 ${cancelled ? 'border-l-gray-300 opacity-70' : 'border-l-violet-500'} ${isNew ? 'ring-2 ring-red-400/60' : ''}`}>
      <button onClick={onToggle} className="w-full flex items-center gap-3 p-4 text-left">
        {isNew ? <PulseDot className="shrink-0" /> : <LuCake className="shrink-0 text-violet-600 dark:text-violet-300" size={18} />}
        <span className="shrink-0 w-24 text-sm text-gray-500 tabular-nums">{whenOf(o.createdAt)}</span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm truncate">
            <b className="text-violet-800 dark:text-violet-200">Pedido {orderNo(o.number)}</b>
            <span className="text-gray-700 dark:text-gray-200"> · {o.customerName}</span>
          </span>
          {o.estimatedDeliveryDate && <span className="block text-xs text-gray-500 dark:text-gray-400 truncate">Previsão: {o.estimatedDeliveryDate}</span>}
        </span>
        {pics.length > 0 && <span className="hidden sm:inline shrink-0 text-xs text-violet-700 dark:text-violet-300">{pics.length} {pics.length === 1 ? 'foto' : 'fotos'}</span>}
        {isNew && <span className="shrink-0 text-xs font-bold px-2 py-0.5 rounded-full bg-red-500 text-white">Novo</span>}
        <span className={`shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full ${statusTone}`}>{statusLabel}</span>
        {expanded ? <FiChevronUp className="text-gray-400" /> : <FiChevronDown className="text-gray-400" />}
      </button>

      {photo !== null && <PhotoViewer photos={pics} index={photo} onIndex={setPhoto} onClose={() => setPhoto(null)} />}
      {expanded && (
        <div className="px-4 pb-4 space-y-3 text-sm">
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-3 border-t border-gray-100 dark:border-gray-700 text-gray-600 dark:text-gray-300">
            {o.customerPhone && <span className="inline-flex items-center gap-1"><FiPhone size={12} /> {o.customerPhone}</span>}
            {o.deliveryType && (
              <span className="inline-flex items-center gap-1">
                <FiTruck size={12} /> {o.deliveryType === 'ENTREGA' ? 'Entrega' : 'Retirada'}
                {o.deliveryType === 'ENTREGA' && o.deliveryAddress && ` · ${o.deliveryAddress}`}
              </span>
            )}
            {o.estimatedDeliveryDate && <span className="inline-flex items-center gap-1"><FiCalendar size={12} /> Previsão: <b>{o.estimatedDeliveryDate}</b></span>}
          </div>

          <ul className="space-y-3">
            {o.items.map((it) => (
              <li key={it.id} className="rounded-lg bg-violet-50 dark:bg-violet-950/40 p-3">
                <p className="flex justify-between gap-3 font-semibold">
                  <span>{it.quantity}× {it.name}</span>
                  {prices && it.total !== undefined && <span className="tabular-nums">{brl(it.total)}</span>}
                </p>
                {it.additionals?.length > 0 && (
                  <ul className="mt-1 pl-3 border-l-2 border-violet-200 dark:border-violet-800 text-gray-600 dark:text-gray-300">
                    {it.additionals.map((a) => <li key={a.id}>+ {a.description}{a.quantity > 1 ? ` (${a.quantity}×)` : ''}</li>)}
                  </ul>
                )}
                {it.attachments?.length > 0 && (
                  <div className="mt-2">
                    <p className="text-xs font-semibold text-violet-700 dark:text-violet-300 mb-1.5">Fotos de inspiração e temas</p>
                    <div className="flex flex-wrap gap-3">
                      {it.attachments.map((a) => (
                        <button type="button" key={a.id} onClick={() => setPhoto(pics.findIndex((p) => p.id === a.id))} className="w-24 group text-left" title="Ver a foto">
                          <img src={a.imageUrl} alt={a.description || 'Foto de inspiração'} loading="lazy"
                            className="w-24 h-24 rounded-lg object-cover border-2 border-violet-200 dark:border-violet-700 group-hover:opacity-80" />
                          {a.description && <span className="mt-1 block text-xs leading-snug text-gray-600 dark:text-gray-300 line-clamp-3">{a.description}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>

          {o.notes && (
            <div>
              <p className="flex items-center gap-1 text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1"><FiMessageSquare size={12} /> Observações do cliente</p>
              <p className="whitespace-pre-line rounded-lg bg-gray-50 dark:bg-gray-900 px-3 py-2 text-gray-700 dark:text-gray-200">{o.notes}</p>
            </div>
          )}

          {prices && (
            <div className="flex flex-wrap justify-end gap-x-4 gap-y-1 text-gray-600 dark:text-gray-300">
              {o.deliveryFee > 0 && <span>Taxa de entrega {brl(o.deliveryFee)}</span>}
              {o.reservation > 0 && o.reservation < o.total && <span>Sinal {brl(o.reservation)}</span>}
              <span className="font-bold text-gray-900 dark:text-white">Total {brl(o.total)}</span>
            </div>
          )}

          {onPrint && (
            <div className="flex items-center justify-end gap-3">
              <button onClick={() => onPrint(o)} className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-violet-600 hover:bg-violet-700 text-white font-semibold shadow-sm"><FiPrinter size={16} /> Imprimir</button>
            </div>
          )}
        </div>
      )}
    </div>
  )
}
