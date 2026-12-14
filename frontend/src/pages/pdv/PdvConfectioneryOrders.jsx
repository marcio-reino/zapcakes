import { useState, useEffect, useMemo, useCallback, useRef } from 'react'
import toast from 'react-hot-toast'
import { FiPrinter, FiTruck, FiCalendar, FiPhone, FiMessageSquare, FiCloudOff } from 'react-icons/fi'
import { LuCake } from 'react-icons/lu'
import api from '../../services/api.js'
import PhotoViewer from '../../components/PhotoViewer.jsx'
import { brl, matchesName } from './pdvUtils.js'
import { showCachedThenFetch, cacheTime } from './pdvCache.js'
import { useListKeys } from './pdvListKeys.js'
import { PdvModal } from './PdvModals.jsx'
import { PdvListModal, ListInfo, listRowClass, listCardClass, listTableClass, listTheadClass, listTbodyClass, listCardsClass } from './PdvListModal.jsx'

// Pedidos da confeitaria (site, WhatsApp, painel) dentro do PDV: botão no cabeçalho, igual em todos os caixas.
// Lista dos últimos 60 dias no molde padrão dos modais de lista (PdvListModal, o mesmo de Produtos); cada pedido
// abre uma janela com o resumo (itens, adicionais, fotos de inspiração com o tema, entrega, observações) e imprime a ficha.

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
  ['new', 'Novos'],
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

// Lista no mesmo padrão do modal de Produtos: tabela no PC, cartões no tablet e no celular, busca com ↑ ↓ e Enter,
// e o pedido abre numa janela com o resumo e o botão Imprimir.
// seenId: último pedido já visto neste aparelho antes de abrir (os mais novos aparecem como "Novo")
export function ConfectioneryOrdersModal({ onClose, onPrint, seenId = 0, onSeen }) {
  const [list, setList] = useState(null)
  const [offlineAt, setOfflineAt] = useState(null)
  const [refreshing, setRefreshing] = useState(false)
  const [query, setQuery] = useState('')
  const [filter, setFilter] = useState('open')
  const [viewing, setViewing] = useState(null) // pedido aberto na janela de detalhe

  const load = useCallback(async () => {
    try {
      await showCachedThenFetch('orders', '/pdv/orders', null, (r) => {
        setList(r.data || [])
        setOfflineAt(r.offline ? r.at : null)
        if (!r.offline && r.data?.length) onSeen?.(Math.max(...r.data.map((o) => o.id)))
      })
      return true
    } catch {
      setList((l) => l || [])
      toast.error(navigator.onLine ? 'Não foi possível carregar os pedidos' : 'Sem internet e sem cópia dos pedidos no aparelho')
      return false
    }
  }, [onSeen])
  useEffect(() => { load() }, [load])

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape' && !viewing) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, viewing])

  const shown = useMemo(() => {
    if (!list) return []
    const q = query.trim()
    return list.filter((o) => {
      if (filter === 'open' && DONE.includes(o.status)) return false
      if (filter === 'new' && !(o.id > seenId)) return false
      if (filter === 'delivered' && o.status !== 'DELIVERED') return false
      if (filter === 'cancelled' && o.status !== 'CANCELLED') return false
      if (!q) return true
      const digits = q.replace(/\D/g, '')
      if (digits && digits === q.replace(/[\s#]/g, '') && String(o.number).includes(String(Number(digits)))) return true
      return matchesName(haystack(o), q)
    })
  }, [list, query, filter, seenId])

  const counts = useMemo(() => ({
    open: (list || []).filter((o) => !DONE.includes(o.status)).length,
    fresh: (list || []).filter((o) => o.id > seenId).length,
  }), [list, seenId])

  // ↑ ↓ e Enter na busca para abrir o pedido marcado
  const searchRef = useRef(null)
  const listRef = useRef(null)
  const nav = useListKeys({ items: shown, onOpen: setViewing, resetKey: `${query}|${filter}`, hasQuery: !!query.trim(), listRef })
  const backToSearch = () => setTimeout(() => searchRef.current?.focus(), 50)

  async function refresh() {
    if (refreshing) return
    setRefreshing(true)
    try {
      if (await load()) toast.success('Pedidos atualizados')
    } finally {
      setRefreshing(false)
      backToSearch()
    }
  }

  return (
    <>
      <PdvListModal
        title="Pedidos da confeitaria"
        subtitle={<>
          {list ? `${counts.open} ${counts.open === 1 ? 'pedido em aberto' : 'pedidos em aberto'} · últimos 60 dias` : 'Carregando…'}
          {counts.fresh > 0 && <span className="text-red-600 dark:text-red-400"> · {counts.fresh} {counts.fresh === 1 ? 'novo' : 'novos'}</span>}
        </>}
        notice={offlineAt && (
          <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
            <FiCloudOff /> Sem internet · dados de {cacheTime(offlineAt)}
          </p>
        )}
        onClose={onClose}
        onRefresh={refresh}
        refreshing={refreshing}
        refreshTitle="Atualizar pedidos (traz os que acabaram de chegar)"
        search={{ ref: searchRef, value: query, onChange: setQuery, onKeyDown: nav.onKeyDown, placeholder: 'Buscar por número, cliente, telefone, produto ou tema', label: 'Buscar pedido' }}
        filters={FILTERS}
        filter={filter}
        onFilter={setFilter}
        listRef={listRef}
      >
        {!list ? (
          <p className="p-10 text-center text-gray-500">Carregando pedidos…</p>
        ) : shown.length === 0 ? (
          <div className="p-10 text-center text-gray-500">
            <LuCake size={40} className="mx-auto mb-3 text-gray-300" />
            {list.length === 0 ? 'Nenhum pedido da confeitaria nos últimos 60 dias.' : 'Nenhum pedido encontrado.'}
          </div>
        ) : (
          <>
            {/* PC: tabela */}
            <table className={listTableClass}>
              <thead className={listTheadClass}>
                <tr>
                  <th className="text-left font-medium px-8 py-3">Pedido</th>
                  <th className="text-left font-medium px-3 py-3">Feito em</th>
                  <th className="text-left font-medium px-3 py-3">Previsão</th>
                  <th className="text-left font-medium px-3 py-3">Itens</th>
                  <th className="text-center font-medium px-3 py-3">Fotos</th>
                  <th className="text-right font-medium px-3 py-3">Total</th>
                  <th className="text-center font-medium px-3 py-3">Situação</th>
                  <th className="px-4 py-3"><span className="sr-only">Abrir o pedido</span></th>
                </tr>
              </thead>
              <tbody className={listTbodyClass}>
                {shown.map((o, idx) => {
                  const isNew = o.id > seenId
                  const pics = o.items.flatMap((it) => it.attachments || []).length
                  return (
                    <tr
                      key={o.id}
                      data-idx={idx}
                      aria-selected={idx === nav.active}
                      onClick={() => setViewing(o)}
                      className={`${listRowClass(idx === nav.active)} ${o.status === 'CANCELLED' ? 'opacity-60' : ''}`}
                    >
                      <td className="px-8 py-3 align-top">
                        <p className="flex items-center gap-2 font-semibold text-gray-900 dark:text-white">
                          {isNew && <PulseDot />}
                          Pedido {orderNo(o.number)}
                          {isNew && <span className="text-xs font-bold px-2 py-0.5 rounded-full bg-red-500 text-white">Novo</span>}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400">{o.customerName}{o.customerPhone ? ` · ${o.customerPhone}` : ''}</p>
                        {o.saleNumber && <PdvTag saleNumber={o.saleNumber} />}
                      </td>
                      <td className="px-3 py-3 align-top tabular-nums">{whenOf(o.createdAt)}</td>
                      <td className="px-3 py-3 align-top">
                        <p>{o.estimatedDeliveryDate || <span className="text-gray-400">—</span>}</p>
                        {o.deliveryType && <p className="text-xs text-gray-500">{o.deliveryType === 'ENTREGA' ? 'Entrega' : 'Retirada'}</p>}
                      </td>
                      <td className="px-3 py-3 align-top text-gray-600 dark:text-gray-300 max-w-xs">
                        <p className="line-clamp-2">{itemsText(o)}</p>
                      </td>
                      <td className="px-3 py-3 align-top text-center tabular-nums">{pics || <span className="text-gray-400">—</span>}</td>
                      <td className="px-3 py-3 align-top text-right tabular-nums">
                        <p className="font-semibold">{brl(o.total)}</p>
                        {o.reservation > 0 && o.reservation < o.total && <p className="text-xs text-gray-500">sinal {brl(o.reservation)}</p>}
                      </td>
                      <td className="px-3 py-3 align-top text-center"><StatusBadge status={o.status} /></td>
                      <td className="px-4 py-3 align-top text-right">
                        <button type="button" onClick={(e) => { e.stopPropagation(); setViewing(o) }} className={openBtn}>Abrir</button>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>

            {/* Tablet e celular: cartões */}
            <div className={listCardsClass}>
              {shown.map((o, idx) => {
                const isNew = o.id > seenId
                const pics = o.items.flatMap((it) => it.attachments || []).length
                return (
                  <div key={o.id} data-idx={idx} onClick={() => setViewing(o)} className={`cursor-pointer ${listCardClass(idx === nav.active)} ${o.status === 'CANCELLED' ? 'opacity-60' : ''}`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="flex items-center gap-2 font-semibold text-gray-900 dark:text-white">
                          {isNew && <PulseDot />}
                          Pedido {orderNo(o.number)}
                        </p>
                        <p className="text-xs text-gray-500 dark:text-gray-400 truncate">{o.customerName}</p>
                        {o.saleNumber && <PdvTag saleNumber={o.saleNumber} />}
                      </div>
                      <div className="text-right shrink-0 space-y-1">
                        <p className="font-bold tabular-nums">{brl(o.total)}</p>
                        {isNew && <span className="block text-xs font-bold px-2 py-0.5 rounded-full bg-red-500 text-white text-center">Novo</span>}
                        <StatusBadge status={o.status} />
                      </div>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-1.5 text-xs">
                      <ListInfo label="Feito em" value={whenOf(o.createdAt)} />
                      <ListInfo label="Previsão" value={o.estimatedDeliveryDate || '—'} />
                      <ListInfo label={o.deliveryType === 'ENTREGA' ? 'Entrega' : 'Retirada'} value={o.deliveryType === 'ENTREGA' ? (o.deliveryAddress || '—') : 'Na loja'} />
                      <ListInfo label="Fotos" value={pics ? `${pics} ${pics === 1 ? 'foto' : 'fotos'}` : '—'} />
                      <div className="col-span-2"><ListInfo label="Itens" value={itemsText(o)} /></div>
                    </dl>
                    <div className="mt-3 flex items-center justify-end">
                      <button type="button" onClick={(e) => { e.stopPropagation(); setViewing(o) }} className={openBtn}>Abrir</button>
                    </div>
                  </div>
                )
              })}
            </div>
          </>
        )}
      </PdvListModal>

      {viewing && (
        <OrderDetail
          order={viewing}
          onPrint={onPrint}
          onChanged={(fresh) => { setViewing(fresh); setList((l) => (l || []).map((x) => (x.id === fresh.id ? fresh : x))) }}
          onClose={() => { setViewing(null); backToSearch() }}
        />
      )}
    </>
  )
}

// Botão Abrir de cada pedido da lista (abre a janela com o pedido, Imprimir e Fechar)
const openBtn = 'inline-flex items-center px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white font-semibold text-sm whitespace-nowrap'

const itemsText = (o) => o.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')

// Selo do pedido feito numa venda do PDV ("Pedido para a confeitaria")
function PdvTag({ saleNumber }) {
  return <span className="inline-flex items-center mt-1 px-2 py-0.5 rounded-full text-xs font-medium bg-pink-100 text-pink-800 dark:bg-pink-900/40 dark:text-pink-200">Feito no PDV · venda nº {saleNumber}</span>
}

function StatusBadge({ status }) {
  const [label, tone] = ORDER_STATUS[status] || [status, 'bg-gray-100 text-gray-700']
  return <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${tone}`}>{label}</span>
}


// Janela do pedido (mesma do "Editar produto"): resumo com os valores, fotos de inspiração com o tema,
// troca da situação do pedido e os botões Imprimir e Fechar. A ficha impressa só leva os valores se
// "Mostrar os valores" estiver ligado nas configurações do PDV.
function OrderDetail({ order: o, onPrint, onClose, onChanged }) {
  const prices = o.total !== undefined && o.total !== null
  const pics = o.items.flatMap((it) => it.attachments || [])
  const [photo, setPhoto] = useState(null) // índice da foto aberta em tela cheia
  const [changing, setChanging] = useState(null) // { status, notify } esperando confirmação
  return (
    <>
      <PdvModal
        title={`Pedido ${orderNo(o.number)}`}
        size="md:max-w-2xl"
        onClose={() => { if (photo === null && !changing) onClose() }}
        footer={
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} className="px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">Fechar</button>
            {onPrint && (
              <button type="button" onClick={() => onPrint(o)} className="flex items-center gap-2 px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold">
                <FiPrinter size={18} /> Imprimir
              </button>
            )}
          </div>
        }
      >
        <div className="space-y-4 text-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-lg font-semibold text-gray-900 dark:text-white">{o.customerName}</p>
              <p className="text-gray-500 dark:text-gray-400">Feito em {new Date(o.createdAt).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })}</p>
            </div>
            <StatusBadge status={o.status} />
          </div>

          {o.saleNumber && <p className="text-sm text-gray-600 dark:text-gray-300"><PdvTag saleNumber={o.saleNumber} /> <span className="ml-1">Pago no caixa. Para cancelar, cancele a venda na movimentação do caixa.</span></p>}

          <StatusControl status={o.status} fromPdv={!!o.saleNumber} onPick={(status) => setChanging({ status })} />

          <div className="flex flex-wrap gap-x-4 gap-y-1 text-gray-600 dark:text-gray-300">
            {o.customerPhone && <span className="inline-flex items-center gap-1"><FiPhone size={13} /> {o.customerPhone}</span>}
            {o.deliveryType && (
              <span className="inline-flex items-center gap-1">
                <FiTruck size={13} /> {o.deliveryType === 'ENTREGA' ? 'Entrega' : 'Retirada na loja'}
                {o.deliveryType === 'ENTREGA' && o.deliveryAddress && ` · ${o.deliveryAddress}`}
              </span>
            )}
            {o.estimatedDeliveryDate && <span className="inline-flex items-center gap-1"><FiCalendar size={13} /> Previsão: <b>{o.estimatedDeliveryDate}</b></span>}
          </div>

          <ul className="divide-y divide-gray-200 dark:divide-gray-700 border-y border-gray-200 dark:border-gray-700">
            {o.items.map((it) => (
              <li key={it.id} className="py-3">
                <p className="flex justify-between gap-3 font-semibold text-gray-900 dark:text-white">
                  <span>{it.quantity}× {it.name}</span>
                  {prices && it.total !== undefined && <span className="tabular-nums">{brl(it.total)}</span>}
                </p>
                {it.additionals?.length > 0 && (
                  <ul className="mt-1 pl-3 border-l-2 border-green-200 dark:border-green-800 text-gray-600 dark:text-gray-300">
                    {it.additionals.map((a) => <li key={a.id}>+ {a.description}{a.quantity > 1 ? ` (${a.quantity}×)` : ''}</li>)}
                  </ul>
                )}
                {it.attachments?.length > 0 && (
                  <div className="mt-2">
                    <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1.5">Fotos de inspiração e temas</p>
                    <div className="flex flex-wrap gap-3">
                      {it.attachments.map((a) => (
                        <button type="button" key={a.id} onClick={() => setPhoto(pics.findIndex((p) => p.id === a.id))} className="w-24 group text-left" title="Ver a foto">
                          <img src={a.imageUrl} alt={a.description || 'Foto de inspiração'} loading="lazy" referrerPolicy="no-referrer"
                            className="w-24 h-24 rounded-lg object-cover border border-gray-200 dark:border-gray-700 group-hover:opacity-80" />
                          {a.description && <span className="mt-1 block text-xs leading-snug text-gray-600 dark:text-gray-300 line-clamp-3">{a.description}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>

          {prices && (
            <div className="flex flex-wrap justify-end gap-x-4 gap-y-1 text-gray-600 dark:text-gray-300">
              {o.deliveryFee > 0 && <span>Taxa de entrega {brl(o.deliveryFee)}</span>}
              {o.reservation > 0 && o.reservation < o.total && <span>Sinal {brl(o.reservation)}</span>}
              <span className="font-bold text-gray-900 dark:text-white">Total {brl(o.total)}</span>
            </div>
          )}

          {o.notes && (
            <div>
              <p className="flex items-center gap-1 text-xs font-semibold text-gray-500 dark:text-gray-400 mb-1"><FiMessageSquare size={12} /> Observações do cliente</p>
              <p className="whitespace-pre-line rounded-lg bg-gray-100 dark:bg-gray-900 px-3 py-2 text-gray-700 dark:text-gray-200">{o.notes}</p>
            </div>
          )}
        </div>
      </PdvModal>
      {photo !== null && <PhotoViewer photos={pics} index={photo} onIndex={setPhoto} onClose={() => setPhoto(null)} />}
      {changing && <StatusConfirm order={o} change={changing} onCancel={() => setChanging(null)} onDone={(fresh) => { setChanging(null); onChanged?.(fresh) }} />}
    </>
  )
}

// Situação do pedido: as mesmas do painel de Pedidos. A atual fica marcada; pedido cancelado não muda mais.
const STATUS_STEPS = ['CONFIRMED', 'PREPARING', 'READY', 'DELIVERED']
function StatusControl({ status, fromPdv, onPick }) {
  const cancelled = status === 'CANCELLED'
  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-3">
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-2">Situação do pedido</p>
      {cancelled ? (
        <p className="text-sm text-red-600 dark:text-red-400">Pedido cancelado. A situação não muda mais.</p>
      ) : (
        <div className="flex flex-wrap gap-2">
          {STATUS_STEPS.map((s) => {
            const current = status === s
            return (
              <button key={s} type="button" disabled={current} onClick={() => onPick(s)}
                className={`px-4 py-2.5 md:py-2 rounded-lg text-sm font-semibold border-2 ${current ? 'border-green-600 bg-green-600 text-white cursor-default' : 'border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:border-green-600 hover:text-green-700 dark:hover:text-green-400'}`}>
                {ORDER_STATUS[s][0]}
              </button>
            )
          })}
          {!fromPdv && <button type="button" onClick={() => onPick('CANCELLED')}
            className="ml-auto px-4 py-2.5 md:py-2 rounded-lg text-sm font-semibold border-2 border-red-300 text-red-600 hover:bg-red-50 dark:border-red-800 dark:text-red-400 dark:hover:bg-red-900/30">
            Cancelar pedido
          </button>}
        </div>
      )}
    </div>
  )
}

// Confirmação da troca de situação, com o aviso ao cliente pelo WhatsApp (igual ao painel de Pedidos)
function StatusConfirm({ order: o, change, onCancel, onDone }) {
  const [notify, setNotify] = useState(true)
  const [busy, setBusy] = useState(false)
  const cancel = change.status === 'CANCELLED'
  const label = ORDER_STATUS[change.status][0]

  async function confirm() {
    if (!navigator.onLine) return toast.error('Sem internet: a troca de situação precisa de conexão')
    setBusy(true)
    try {
      const { data } = await api.put(`/pdv/orders/${o.id}/status`, { status: change.status, notify })
      toast.success(cancel ? 'Pedido cancelado' : `Pedido ${orderNo(o.number)}: ${label}`)
      onDone(data)
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível mudar a situação')
      setBusy(false)
    }
  }

  return (
    <PdvModal
      title={cancel ? 'Cancelar pedido' : 'Mudar a situação'}
      onClose={onCancel}
      footer={
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onCancel} className="px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">Voltar</button>
          <button type="button" disabled={busy} onClick={confirm}
            className={`px-6 py-3 rounded-xl text-white font-semibold disabled:opacity-50 ${cancel ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700'}`}>
            {busy ? 'Salvando…' : cancel ? 'Cancelar pedido' : 'Confirmar'}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <p className="text-gray-700 dark:text-gray-200">
          {cancel
            ? <>Cancelar o pedido <b>{orderNo(o.number)}</b> de <b>{o.customerName}</b>? Depois de cancelado, ele não muda mais de situação.</>
            : <>Mudar o pedido <b>{orderNo(o.number)}</b> de <b>{o.customerName}</b> para <b>{label}</b>?</>}
        </p>
        {change.status === 'CONFIRMED' && (
          <p className="text-sm text-gray-500 dark:text-gray-400">O cliente recebe pelo WhatsApp o aviso de pedido confirmado.</p>
        )}
        {(change.status === 'READY' || cancel) && (
          <label className="flex items-center justify-between gap-4 rounded-lg bg-gray-50 dark:bg-gray-900 p-3 cursor-pointer">
            <span>
              <span className="block font-medium text-gray-900 dark:text-white">Avisar o cliente pelo WhatsApp</span>
              <span className="block text-sm text-gray-500 dark:text-gray-400">{cancel ? 'Mensagem de pedido cancelado, com o contato da loja.' : 'Mensagem de pedido pronto para retirar ou sair para entrega.'}</span>
            </span>
            <button type="button" role="switch" aria-checked={notify} onClick={() => setNotify((v) => !v)}
              className={`relative shrink-0 w-11 h-6 rounded-full transition-colors ${notify ? 'bg-green-600' : 'bg-gray-300 dark:bg-gray-600'}`}>
              <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${notify ? 'translate-x-5' : ''}`} />
            </button>
          </label>
        )}
      </div>
    </PdvModal>
  )
}
