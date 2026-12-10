import { useState, useEffect, useCallback } from 'react'
import toast from 'react-hot-toast'
import { FiX, FiChevronDown, FiChevronUp, FiSlash, FiArrowUpCircle, FiArrowDownCircle, FiPrinter, FiCloudOff, FiTruck, FiCalendar, FiPhone, FiMessageSquare } from 'react-icons/fi'
import { LuCake } from 'react-icons/lu'
import api from '../../services/api.js'
import PhotoViewer from '../../components/PhotoViewer.jsx'
import { PAYMENT_METHODS, brl, kg } from './pdvUtils.js'
import { showCachedThenFetch, cacheTime } from './pdvCache.js'

const timeOf = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const methodName = (id) => PAYMENT_METHODS.find((m) => m.id === id)?.short || id
const orderNo = (n) => `#${String(n).padStart(5, '0')}`
const ORDER_STATUS = {
  PENDING: 'Pendente', RESERVATION: 'Reserva', CONFIRMED: 'Confirmado', PREPARING: 'Preparando',
  READY: 'Pronto', DELIVERED: 'Entregue', CANCELLED: 'Cancelado',
}

// Movimentação do caixa: vendas (com detalhe dos itens e cancelamento com motivo), sangrias, suprimentos
// e os pedidos da confeitaria feitos enquanto o caixa esteve aberto (em todos os caixas),
// todos juntos por horário, do mais recente para o mais antigo
export function SalesPanel({ sessionId, queue = [], onDiscard, onClose, onChanged, title, onPrint, onPrintOrder }) {
  const [sales, setSales] = useState(null)
  const [movements, setMovements] = useState([])
  const [orders, setOrders] = useState([]) // pedidos da confeitaria (site, WhatsApp, painel)
  const [offlineAt, setOfflineAt] = useState(null) // sem internet: cópia guardada no aparelho
  const [open, setOpen] = useState(null)
  const [cancelling, setCancelling] = useState(null) // { id, reason }
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      // Cópia na hora; atualiza quando o servidor responder
      await Promise.all([
        showCachedThenFetch(`sales.${sessionId}`, `/pdv/session/${sessionId}/sales`, null, (r) => {
          setSales(r.data)
          setOfflineAt(r.offline ? r.at : null)
        }),
        showCachedThenFetch(`session.${sessionId}`, `/pdv/session/${sessionId}`, null, (r) => setMovements(r.data.movements || [])),
        // Pedidos da confeitaria: se falhar, o resto da movimentação aparece do mesmo jeito
        showCachedThenFetch(`orders.${sessionId}`, `/pdv/session/${sessionId}/orders`, null, (r) => setOrders(r.data || [])).catch(() => {}),
      ])
    } catch {
      setSales((s) => s || [])
      toast.error(navigator.onLine ? 'Erro ao carregar a movimentação do caixa' : 'Sem internet e sem cópia deste caixa no aparelho')
    }
  }, [sessionId])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape' && !cancelling) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, cancelling])

  async function cancel() {
    if (!cancelling?.reason.trim()) return toast.error('Informe o motivo')
    if (!navigator.onLine || offlineAt) return toast.error('Sem internet: o cancelamento precisa de conexão. Tente quando ela voltar.')
    setBusy(true)
    try {
      await api.post(`/pdv/sales/${cancelling.id}/cancel`, { reason: cancelling.reason })
      toast.success('Venda cancelada')
      setCancelling(null)
      await load()
      onChanged?.()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível cancelar')
    } finally {
      setBusy(false)
    }
  }

  const completed = (sales || []).filter((s) => s.status === 'COMPLETED')
  const total = completed.reduce((t, s) => t + s.total, 0)
  const sangrias = movements.filter((m) => m.type === 'SANGRIA').reduce((t, m) => t + m.amount, 0)
  const suprimentos = movements.filter((m) => m.type === 'SUPRIMENTO').reduce((t, m) => t + m.amount, 0)
  // Vendas, sangrias e suprimentos numa lista só, por horário (mais recente em cima)
  const timeline = sales === null ? [] : [
    ...sales.map((sale) => ({ kind: 'sale', at: new Date(sale.soldAt).getTime(), sale })),
    ...movements.map((mv) => ({ kind: 'movement', at: new Date(mv.createdAt).getTime(), mv })),
    ...orders.map((order) => ({ kind: 'order', at: new Date(order.createdAt).getTime(), order })),
  ].sort((a, b) => b.at - a.at)

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 animate-fadeIn" onClick={onClose}>
      <aside onClick={(e) => e.stopPropagation()} className="w-full max-w-xl h-full flex flex-col bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 shadow-2xl" aria-label="Movimentação do caixa">
        <header className="shrink-0 flex items-center justify-between px-5 py-4 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
          <div>
            <h2 className="text-lg font-bold">Movimentação · {title || 'este caixa'}</h2>
            {offlineAt && (
              <p className="mt-1 inline-flex items-center gap-1.5 text-xs font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                <FiCloudOff /> Sem internet · dados de {cacheTime(offlineAt)}
              </p>
            )}
            <p className="text-xs text-gray-500 dark:text-gray-400">
              {completed.length} {completed.length === 1 ? 'venda' : 'vendas'} · {brl(total)}
              {sangrias > 0 && <span className="text-red-600 dark:text-red-400"> · sangrias −{brl(sangrias)}</span>}
              {suprimentos > 0 && <span className="text-green-700 dark:text-green-400"> · suprimentos +{brl(suprimentos)}</span>}
              {orders.length > 0 && <span className="text-violet-700 dark:text-violet-300"> · {orders.length} {orders.length === 1 ? 'pedido' : 'pedidos'} da confeitaria</span>}
            </p>
          </div>
          <button onClick={onClose} className="p-2 -mr-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Fechar"><FiX size={22} /></button>
        </header>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-2">
          {queue.length > 0 && (
            <section className="space-y-2 pb-3">
              <h3 className="text-xs font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400">Guardadas no aparelho · aguardando envio</h3>
              {queue.map((q) => (
                <div key={q.clientId} className={`rounded-xl bg-white dark:bg-gray-800 shadow-sm p-4 border-l-4 ${q.status === 'FAILED' ? 'border-l-red-500' : 'border-l-amber-400'}`}>
                  <div className="flex items-center gap-3 text-sm">
                    <span className="text-gray-500 tabular-nums">{timeOf(q.payload.soldAt || q.queuedAt)}</span>
                    <span className="flex-1 text-gray-600 dark:text-gray-300">
                      {q.meta?.items || q.payload.items.length} {(q.meta?.items || q.payload.items.length) === 1 ? 'item' : 'itens'} · {(q.meta?.payments || q.payload.payments.map((p) => p.method)).map(methodName).join(' + ')}
                    </span>
                    <span className="font-bold tabular-nums">{brl(q.meta?.total ?? 0)}</span>
                  </div>
                  {q.status === 'FAILED' ? (
                    <div className="mt-2 flex items-center justify-between gap-3 text-sm">
                      <span className="text-red-600">Recusada pelo servidor: {q.error}</span>
                      <button onClick={() => { if (window.confirm('Descartar esta venda? Ela não será gravada.')) onDiscard?.(q.clientId) }} className="shrink-0 text-red-600 font-semibold hover:underline">Descartar</button>
                    </div>
                  ) : (
                    <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">Será enviada automaticamente quando a internet voltar</p>
                  )}
                </div>
              ))}
            </section>
          )}
          {sales === null && <p className="text-center text-gray-500 py-10">Carregando…</p>}
          {sales !== null && timeline.length === 0 && queue.length === 0 && <p className="text-center text-gray-500 py-16">Nenhuma movimentação neste caixa ainda.</p>}
          {timeline.map((entry) => {
            if (entry.kind === 'movement') {
              const mv = entry.mv
              const out = mv.type === 'SANGRIA'
              return (
                <div key={`m${mv.id}`} className={`rounded-xl bg-white dark:bg-gray-800 shadow-sm border-l-4 ${out ? 'border-l-red-500' : 'border-l-blue-500'}`}>
                  <div className="flex items-center gap-3 p-4">
                    {out ? <FiArrowUpCircle className="shrink-0 text-red-500" size={18} /> : <FiArrowDownCircle className="shrink-0 text-blue-600" size={18} />}
                    <span className="text-sm font-semibold w-20">{out ? 'Sangria' : 'Suprimento'}</span>
                    <span className="text-sm text-gray-500 tabular-nums">{timeOf(mv.createdAt)}</span>
                    <span className="flex-1 text-sm text-gray-600 dark:text-gray-300 truncate" title={mv.reason || ''}>{mv.reason || ''}</span>
                    <span className={`font-bold tabular-nums ${out ? 'text-red-600 dark:text-red-400' : 'text-blue-700 dark:text-blue-300'}`}>{out ? '−' : '+'}{brl(mv.amount)}</span>
                  </div>
                </div>
              )
            }
            if (entry.kind === 'order') {
              const o = entry.order
              return <OrderCard key={`o${o.id}`} order={o} expanded={open === `o${o.id}`} onToggle={() => setOpen(open === `o${o.id}` ? null : `o${o.id}`)} onPrint={onPrintOrder} />
            }
            const s = entry.sale
            const cancelled = s.status === 'CANCELLED'
            const expanded = open === s.id
            return (
              <div key={s.id} className={`rounded-xl bg-white dark:bg-gray-800 shadow-sm border-l-4 ${cancelled ? 'border-l-gray-300 opacity-70' : 'border-l-green-500'}`}>
                <button onClick={() => setOpen(expanded ? null : s.id)} className="w-full flex items-center gap-3 p-4 text-left">
                  <span className="text-sm font-semibold tabular-nums text-gray-500 w-14">nº {s.number}</span>
                  <span className="text-sm text-gray-500 tabular-nums">{timeOf(s.soldAt)}</span>
                  <span className="flex-1 text-sm text-gray-600 dark:text-gray-300 truncate">
                    {s.items.length} {s.items.length === 1 ? 'item' : 'itens'} · {s.payments.map((p) => methodName(p.method)).join(' + ')}
                  </span>
                  {s.order && <span className="shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full bg-pink-100 text-pink-800 dark:bg-pink-900/40 dark:text-pink-200" title={`Pedido para ${s.order.customerName}`}>Pedido #{String(s.order.number).padStart(5, '0')}</span>}
                  {cancelled && <span className="text-xs font-semibold px-2 py-0.5 rounded-full bg-gray-200 dark:bg-gray-700">Cancelada</span>}
                  <span className={`font-bold tabular-nums ${cancelled ? 'line-through' : ''}`}>{brl(s.total)}</span>
                  {expanded ? <FiChevronUp className="text-gray-400" /> : <FiChevronDown className="text-gray-400" />}
                </button>

                {expanded && (
                  <div className="px-4 pb-4 space-y-3 text-sm">
                    <ul className="divide-y divide-gray-100 dark:divide-gray-700 border-t border-gray-100 dark:border-gray-700">
                      {s.items.map((it) => (
                        <li key={it.id} className="flex justify-between py-1.5">
                          <span>{it.soldBy === 'KG' ? kg(it.quantity) : `${it.quantity}×`} {it.name}</span>
                          <span className="tabular-nums">{brl(it.total)}</span>
                        </li>
                      ))}
                    </ul>
                    <div className="flex flex-wrap gap-x-4 gap-y-1 text-gray-500">
                      {s.discount > 0 && <span>Desconto {brl(s.discount)}</span>}
                      {s.payments.map((p, i) => <span key={i}>{methodName(p.method)} {brl(p.amount)}</span>)}
                      {s.change > 0 && <span>Troco {brl(s.change)}</span>}
                      {s.customerDocument && <span>CPF/CNPJ na nota</span>}
                      {s.order && <span>Pedido da confeitaria para <b className="text-gray-700 dark:text-gray-200">{s.order.customerName}</b></span>}
                    </div>
                    {s.order && !cancelled && cancelling?.id === s.id && (
                      <p className="text-sm text-red-700 dark:text-red-300">O pedido #{String(s.order.number).padStart(5, '0')} da confeitaria também será cancelado.</p>
                    )}
                    {cancelled ? (
                      <p className="text-gray-500">Cancelada às {timeOf(s.cancelledAt)} · {s.cancelReason}</p>
                    ) : cancelling?.id === s.id ? (
                      <div className="flex items-center gap-2 rounded-lg bg-red-50 dark:bg-red-900/20 p-3">
                        <input autoFocus value={cancelling.reason} onChange={(e) => setCancelling({ ...cancelling, reason: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') cancel() }}
                          placeholder="Motivo do cancelamento" aria-label="Motivo do cancelamento" maxLength={255}
                          className="flex-1 px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900" />
                        <button onClick={() => setCancelling(null)} className="px-3 py-2">Voltar</button>
                        <button disabled={busy} onClick={cancel} className="px-4 py-2 rounded-lg bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-semibold">Cancelar venda</button>
                      </div>
                    ) : (
                      <div className="flex justify-end gap-2">
                        {onPrint && <button onClick={() => onPrint(s)} className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-gray-100 hover:bg-gray-200 text-gray-800 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-100 font-semibold"><FiPrinter size={16} /> Imprimir</button>}
                        <button onClick={() => setCancelling({ id: s.id, reason: '' })} className="flex items-center gap-2 px-5 py-2.5 rounded-lg bg-red-600 hover:bg-red-700 text-white font-semibold shadow-sm"><FiSlash size={16} /> Cancelar</button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </aside>
    </div>
  )
}

// Pedido da confeitaria (site, WhatsApp, painel): cartão em violeta, diferente das vendas do PDV.
// Aberto mostra um resumo: itens, adicionais, fotos de inspiração com o tema, entrega e observações.
// Valores só quando "Mostrar os valores" está ligado nas configurações do PDV (o servidor só os manda nesse caso).
function OrderCard({ order: o, expanded, onToggle, onPrint }) {
  const cancelled = o.status === 'CANCELLED'
  const prices = o.total !== undefined && o.total !== null
  const pics = o.items.flatMap((it) => it.attachments || [])
  const [photo, setPhoto] = useState(null) // índice da foto aberta em tela cheia
  return (
    <div className={`rounded-xl shadow-sm border border-violet-200 dark:border-violet-800 border-l-4 ${cancelled ? 'border-l-gray-300 opacity-70 bg-white dark:bg-gray-800' : 'border-l-violet-500 bg-violet-50 dark:bg-violet-950/40'}`}>
      <button onClick={onToggle} className="w-full flex items-center gap-3 p-4 text-left">
        <LuCake className="shrink-0 text-violet-600 dark:text-violet-300" size={18} />
        <span className="text-sm text-gray-500 tabular-nums">{timeOf(o.createdAt)}</span>
        <span className="flex-1 min-w-0 text-sm truncate">
          <b className="text-violet-800 dark:text-violet-200">Pedido {orderNo(o.number)}</b>
          <span className="text-gray-600 dark:text-gray-300"> · {o.customerName}</span>
        </span>
        {pics.length > 0 && <span className="hidden sm:inline shrink-0 text-xs text-violet-700 dark:text-violet-300">{pics.length} {pics.length === 1 ? 'foto' : 'fotos'}</span>}
        <span className={`shrink-0 text-xs font-semibold px-2 py-0.5 rounded-full ${cancelled ? 'bg-gray-200 dark:bg-gray-700' : 'bg-violet-600 text-white'}`}>
          {cancelled ? 'Cancelado' : 'Confeitaria'}
        </span>
        {expanded ? <FiChevronUp className="text-gray-400" /> : <FiChevronDown className="text-gray-400" />}
      </button>

      {photo !== null && <PhotoViewer photos={pics} index={photo} onIndex={setPhoto} onClose={() => setPhoto(null)} />}
      {expanded && (
        <div className="px-4 pb-4 space-y-3 text-sm">
          <div className="flex flex-wrap gap-x-4 gap-y-1 pt-3 border-t border-violet-200 dark:border-violet-800 text-gray-600 dark:text-gray-300">
            <span>Situação: <b>{ORDER_STATUS[o.status] || o.status}</b></span>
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
              <li key={it.id} className="rounded-lg bg-white dark:bg-gray-800 p-3">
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
              <p className="whitespace-pre-line rounded-lg bg-white dark:bg-gray-800 px-3 py-2 text-gray-700 dark:text-gray-200">{o.notes}</p>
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
