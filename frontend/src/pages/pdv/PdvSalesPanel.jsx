import { useState, useEffect, useCallback } from 'react'
import toast from 'react-hot-toast'
import { FiX, FiChevronDown, FiChevronUp, FiSlash, FiArrowUpCircle, FiArrowDownCircle, FiPrinter, FiCloudOff } from 'react-icons/fi'
import { LuHandCoins } from 'react-icons/lu'
import api from '../../services/api.js'
import { ALL_PAYMENT_METHODS, brl, kg, methodLabel } from './pdvUtils.js'
import { showCachedThenFetch, cacheTime } from './pdvCache.js'
import { usePasswordConfirm } from './PdvPasswordConfirm.jsx'

const timeOf = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const methodName = (id) => ALL_PAYMENT_METHODS.find((m) => m.id === id)?.short || id

// Movimentação do caixa: vendas (com detalhe dos itens e cancelamento com motivo), sangrias e suprimentos,
// todos juntos por horário, do mais recente para o mais antigo
export function SalesPanel({ sessionId, queue = [], onDiscard, onClose, onChanged, title, onPrint }) {
  const [sales, setSales] = useState(null)
  const [movements, setMovements] = useState([])
  const [offlineAt, setOfflineAt] = useState(null) // sem internet: cópia guardada no aparelho
  const [open, setOpen] = useState(null)
  const [cancelling, setCancelling] = useState(null) // { id, reason }
  const [busy, setBusy] = useState(false)
  const [passwordEl, askPassword] = usePasswordConfirm()

  const load = useCallback(async () => {
    try {
      // Cópia na hora; atualiza quando o servidor responder
      await Promise.all([
        showCachedThenFetch(`sales.${sessionId}`, `/pdv/session/${sessionId}/sales`, null, (r) => {
          setSales(r.data)
          setOfflineAt(r.offline ? r.at : null)
        }),
        showCachedThenFetch(`session.${sessionId}`, `/pdv/session/${sessionId}`, null, (r) => setMovements(r.data.movements || [])),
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
    // Venda com cobrança a prazo em aberto: só com a senha de acesso do dono da conta
    const sale = (sales || []).find((x) => x.id === cancelling.id)
    if (sale?.termCustomer?.status === 'OPEN') {
      const ok = await askPassword({
        title: 'Cancelar venda a prazo',
        description: `A cobrança a prazo de ${sale.termCustomer.name} também será cancelada. Digite a senha de acesso para confirmar.`,
        confirmLabel: 'Cancelar venda',
        danger: true,
        action: (password) => api.post(`/pdv/sales/${cancelling.id}/cancel`, { reason: cancelling.reason, password }),
      })
      if (!ok) return
      toast.success('Venda cancelada')
      setCancelling(null)
      await load()
      onChanged?.()
      return
    }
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
  const recebimentos = movements.filter((m) => m.type === 'RECEBIMENTO').reduce((t, m) => t + m.amount, 0)
  // Vendas, sangrias e suprimentos numa lista só, por horário (mais recente em cima)
  const timeline = sales === null ? [] : [
    ...sales.map((sale) => ({ kind: 'sale', at: new Date(sale.soldAt).getTime(), sale })),
    ...movements.map((mv) => ({ kind: 'movement', at: new Date(mv.createdAt).getTime(), mv })),
  ].sort((a, b) => b.at - a.at)

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 animate-fadeIn" onClick={onClose}>
      {passwordEl && <div onClick={(e) => e.stopPropagation()}>{passwordEl}</div>}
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
              {recebimentos > 0 && <span className="text-emerald-700 dark:text-emerald-400"> · recebimentos a prazo +{brl(recebimentos)}</span>}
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
              // Recebimento de conta a prazo: entra no caixa na forma em que o cliente pagou
              if (mv.type === 'RECEBIMENTO') {
                return (
                  <div key={`m${mv.id}`} className="rounded-xl bg-white dark:bg-gray-800 shadow-sm border-l-4 border-l-emerald-500">
                    <div className="flex items-center gap-3 p-4">
                      <LuHandCoins className="shrink-0 text-emerald-600" size={18} />
                      <span className="text-sm font-semibold w-24">Recebimento</span>
                      <span className="text-sm text-gray-500 tabular-nums">{timeOf(mv.createdAt)}</span>
                      <span className="flex-1 text-sm text-gray-600 dark:text-gray-300 truncate" title={mv.reason || ''}>{methodLabel(mv.method, 'short')}{mv.reason ? ` · ${mv.reason}` : ''}</span>
                      <span className="font-bold tabular-nums text-emerald-700 dark:text-emerald-400">+{brl(mv.amount)}</span>
                    </div>
                  </div>
                )
              }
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
                      {s.termCustomer && <span>A prazo para <b className="text-gray-700 dark:text-gray-200">{s.termCustomer.name}</b>{s.termCustomer.status === 'PAID' ? ' · já quitada' : ''}</span>}
                    </div>
                    {s.termCustomer && !cancelled && cancelling?.id === s.id && (
                      <p className="text-sm text-red-700 dark:text-red-300">A conta a prazo de {s.termCustomer.name} também será cancelada.</p>
                    )}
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
