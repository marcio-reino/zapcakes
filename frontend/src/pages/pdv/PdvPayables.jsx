import { useState, useEffect, useCallback } from 'react'
import toast from 'react-hot-toast'
import { FiX, FiAlertTriangle, FiClock, FiCheckCircle, FiEdit2, FiRotateCcw } from 'react-icons/fi'
import api from '../../services/api.js'
import DatePicker from '../../components/DatePicker.jsx'
import { brl } from './pdvUtils.js'

// Contas a pagar das notas de entrada: aviso no topo do PDV + painel para pagar, ajustar e desfazer

const ymdToBr = (ymd) => (ymd ? String(ymd).slice(0, 10).split('-').reverse().join('/') : '')
const todayYmd = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
function moneyMask(raw) {
  const digits = String(raw).replace(/\D/g, '').replace(/^0+/, '')
  if (!digits) return ''
  return (Number(digits) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
const moneyValue = (masked) => Number(String(masked).replace(/\./g, '').replace(',', '.')) || 0
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`

// Resumo do vencimento, atualizado a cada 5 minutos
export function usePayablesSummary(enabled = true) {
  const [summary, setSummary] = useState(null)
  const reload = useCallback(async () => {
    try {
      const { data } = await api.get('/pdv/payables/summary')
      setSummary(data)
      return data
    } catch {
      return null
    }
  }, [])
  useEffect(() => {
    if (!enabled) return undefined
    reload()
    const t = setInterval(reload, 5 * 60 * 1000)
    return () => clearInterval(t)
  }, [enabled, reload])
  return { summary, reload }
}

// Aviso uma vez por dia quando há conta vencida ou vencendo hoje
export function usePayablesDailyAlert(summary, userId, onOpen) {
  useEffect(() => {
    if (!summary || !userId) return
    const urgent = summary.overdue.count + summary.dueToday.count
    if (!urgent) return
    const key = `pdv.payablesAlert.${userId}.${summary.today}`
    try {
      if (localStorage.getItem(key)) return
      localStorage.setItem(key, '1')
    } catch { /* sem armazenamento: mostra mesmo assim */ }
    const parts = []
    if (summary.overdue.count) parts.push(`${plural(summary.overdue.count, 'conta vencida', 'contas vencidas')} (${brl(summary.overdue.amount)})`)
    if (summary.dueToday.count) parts.push(`${plural(summary.dueToday.count, 'conta vence', 'contas vencem')} hoje (${brl(summary.dueToday.amount)})`)
    toast((t) => (
      <span className="flex items-center gap-3">
        <span><b>Contas a pagar:</b> {parts.join(' · ')}</span>
        <button onClick={() => { toast.dismiss(t.id); onOpen() }} className="shrink-0 px-3 py-1 rounded-lg bg-green-600 text-white text-sm font-semibold">Ver</button>
      </span>
    ), { icon: '⚠️', duration: 10000 })
  }, [summary, userId, onOpen])
}

// Etiqueta no cabeçalho do PDV
export function PayablesBadge({ summary, onClick }) {
  if (!summary) return null
  const { overdue, dueToday, dueSoon } = summary
  let tone = null
  let text = ''
  let count = 0
  if (overdue.count) { tone = 'bg-red-500 text-white'; count = overdue.count; text = `${plural(overdue.count, 'conta vencida', 'contas vencidas')} · ${brl(overdue.amount)}` }
  else if (dueToday.count) { tone = 'bg-amber-400 text-amber-950'; count = dueToday.count; text = `${plural(dueToday.count, 'conta vence', 'contas vencem')} hoje · ${brl(dueToday.amount)}` }
  else if (dueSoon.count) { tone = 'bg-white/15 text-white'; count = dueSoon.count; text = `${plural(dueSoon.count, 'conta vence', 'contas vencem')} em até ${summary.soonDays} dias` }
  if (!tone) return null
  const Icon = overdue.count ? FiAlertTriangle : FiClock
  // Celular e tablet: só o ícone e a quantidade
  return (
    <button onClick={onClick} className={`flex items-center gap-1.5 lg:gap-2 rounded-full px-2.5 lg:px-3 py-1.5 text-xs font-semibold ${tone} hover:opacity-90`} title={`Contas a pagar: ${text}`} aria-label={`Contas a pagar: ${text}`}>
      <Icon size={14} /> <span className="hidden lg:inline">{text}</span><span className="lg:hidden tabular-nums">{count}</span>
    </button>
  )
}

const GROUPS = [
  { key: 'OVERDUE', title: 'Vencidas', tone: 'text-red-600 dark:text-red-400', border: 'border-l-red-500' },
  { key: 'TODAY', title: 'Vencem hoje', tone: 'text-amber-600 dark:text-amber-400', border: 'border-l-amber-500' },
  { key: 'SOON', title: 'Próximos dias', tone: 'text-amber-600 dark:text-amber-400', border: 'border-l-amber-300' },
  { key: 'LATER', title: 'Depois', tone: 'text-gray-500 dark:text-gray-400', border: 'border-l-gray-300 dark:border-l-gray-600' },
]

export function PayablesPanel({ onClose, onChanged }) {
  const [tab, setTab] = useState('OPEN')
  const [list, setList] = useState(null)
  const [action, setAction] = useState(null) // { id, type: 'pay' | 'edit', paidAt, dueDate, amount }
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    setList(null)
    try {
      const { data } = await api.get('/pdv/payables', { params: { status: tab } })
      setList(data)
    } catch {
      setList([])
      toast.error('Erro ao carregar as contas')
    }
  }, [tab])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape' && !action) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, action])

  async function run(fn, success) {
    setBusy(true)
    try {
      await fn()
      toast.success(success)
      setAction(null)
      await load()
      onChanged?.()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível salvar')
    } finally {
      setBusy(false)
    }
  }

  const pay = (p) => run(() => api.post(`/pdv/payables/${p.id}/pay`, { paidAt: action.paidAt }), 'Conta marcada como paga')
  const save = (p) => run(() => api.patch(`/pdv/payables/${p.id}`, { dueDate: action.dueDate, amount: moneyValue(action.amount) }), 'Conta atualizada')
  const reopen = (p) => run(() => api.post(`/pdv/payables/${p.id}/reopen`), 'Pagamento desfeito')

  const openTotal = (list || []).reduce((s, p) => s + p.amount, 0)

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 animate-fadeIn" onClick={onClose}>
      <aside onClick={(e) => e.stopPropagation()} className="w-full max-w-xl h-full flex flex-col bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 shadow-2xl" aria-label="Contas a pagar">
        <header className="shrink-0 flex items-center justify-between px-5 py-4 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
          <div>
            <h2 className="text-lg font-bold">Contas a pagar</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">Parcelas das notas fiscais de entrada</p>
          </div>
          <button onClick={onClose} className="p-2 -mr-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Fechar"><FiX size={22} /></button>
        </header>

        <div className="shrink-0 flex gap-2 px-5 pt-4">
          {[['OPEN', 'A pagar'], ['PAID', 'Pagas']].map(([k, l]) => (
            <button key={k} onClick={() => { setTab(k); setAction(null) }} className={`px-4 py-2 rounded-full text-sm font-medium ${tab === k ? 'bg-green-600 text-white' : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700'}`}>{l}</button>
          ))}
          {tab === 'OPEN' && list?.length > 0 && <span className="ml-auto self-center text-sm text-gray-600 dark:text-gray-300">Em aberto: <b>{brl(openTotal)}</b></span>}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
          {list === null && <p className="text-center text-gray-500 py-10">Carregando…</p>}
          {list?.length === 0 && (
            <div className="text-center text-gray-500 py-16">
              <FiCheckCircle size={40} className="mx-auto text-green-600 mb-3" />
              {tab === 'OPEN' ? 'Nenhuma conta a pagar.' : 'Nenhuma conta paga ainda.'}
            </div>
          )}

          {list?.length > 0 && tab === 'OPEN' && GROUPS.map((g) => {
            const items = list.filter((p) => p.due === g.key)
            if (!items.length) return null
            return (
              <section key={g.key}>
                <h3 className={`text-xs font-bold uppercase tracking-wide mb-2 ${g.tone}`}>
                  {g.title} · {items.length} · {brl(items.reduce((s, p) => s + p.amount, 0))}
                </h3>
                <div className="space-y-2">
                  {items.map((p) => (
                    <PayableRow key={p.id} p={p} border={g.border} action={action?.id === p.id ? action : null} busy={busy}
                      onStartPay={() => setAction({ id: p.id, type: 'pay', paidAt: todayYmd() })}
                      onStartEdit={() => setAction({ id: p.id, type: 'edit', dueDate: p.dueDate, amount: moneyMask(Math.round(p.amount * 100)) })}
                      onChange={(patch) => setAction((a) => ({ ...a, ...patch }))}
                      onCancel={() => setAction(null)} onPay={() => pay(p)} onSave={() => save(p)} />
                  ))}
                </div>
              </section>
            )
          })}

          {list?.length > 0 && tab === 'PAID' && (
            <div className="space-y-2">
              {list.map((p) => (
                <div key={p.id} className="rounded-xl bg-white dark:bg-gray-800 shadow-sm p-4 border-l-4 border-l-green-500 flex items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">{p.invoice.supplier}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      NF {p.invoice.number || 's/n'}{p.invoice.installments > 1 ? ` · parcela ${p.number || ''}` : ''} · venceu {ymdToBr(p.dueDate)} · paga em {p.paidAt ? new Date(p.paidAt).toLocaleDateString('pt-BR', { timeZone: 'UTC' }) : '—'}
                    </p>
                  </div>
                  <span className="font-bold tabular-nums">{brl(p.amount)}</span>
                  <button disabled={busy} onClick={() => reopen(p)} className="flex items-center gap-1 text-sm text-gray-500 hover:text-red-600" title="Desfazer pagamento"><FiRotateCcw /> Desfazer</button>
                </div>
              ))}
            </div>
          )}
        </div>
      </aside>
    </div>
  )
}

function PayableRow({ p, border, action, busy, onStartPay, onStartEdit, onChange, onCancel, onPay, onSave }) {
  const input = 'px-3 py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-sm'
  return (
    <div className={`rounded-xl bg-white dark:bg-gray-800 shadow-sm p-4 border-l-4 ${border}`}>
      <div className="flex items-center gap-4">
        <div className="flex-1 min-w-0">
          <p className="font-semibold truncate">{p.invoice.supplier}</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">
            NF {p.invoice.number || 's/n'}{p.invoice.installments > 1 ? ` · parcela ${p.number || ''}`.trimEnd() : ''} · vence {ymdToBr(p.dueDate)} · <b className={p.due === 'OVERDUE' ? 'text-red-600 dark:text-red-400' : p.due === 'LATER' ? '' : 'text-amber-600 dark:text-amber-400'}>{p.dueText}</b>
          </p>
        </div>
        <span className="text-lg font-bold tabular-nums">{brl(p.amount)}</span>
      </div>

      {!action && (
        <div className="mt-3 flex justify-end gap-2">
          <button onClick={onStartEdit} className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-sm"><FiEdit2 size={14} /> Alterar</button>
          <button onClick={onStartPay} className="px-4 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-semibold">Marcar como paga</button>
        </div>
      )}

      {action?.type === 'pay' && (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2 rounded-lg bg-green-50 dark:bg-green-900/20 p-3">
          <label className="text-sm flex items-center gap-2">Pago em
            <DatePicker value={action.paidAt} max={todayYmd()} onChange={(v) => onChange({ paidAt: v })} placeholder="Data" ariaLabel="Data do pagamento" className="!py-1.5 !min-w-[150px]" />
          </label>
          <button onClick={onCancel} className="px-3 py-1.5 text-sm">Cancelar</button>
          <button disabled={busy || !action.paidAt} onClick={onPay} className="px-4 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-sm font-semibold">Confirmar pagamento</button>
        </div>
      )}

      {action?.type === 'edit' && (
        <div className="mt-3 flex flex-wrap items-center justify-end gap-2 rounded-lg bg-gray-50 dark:bg-gray-900/50 p-3">
          <label className="text-sm flex items-center gap-2">Vencimento
            <DatePicker value={action.dueDate} onChange={(v) => onChange({ dueDate: v })} placeholder="Data" ariaLabel="Novo vencimento" className="!py-1.5 !min-w-[150px]" />
          </label>
          <label className="text-sm flex items-center gap-2">Valor
            <input inputMode="numeric" value={action.amount} onChange={(e) => onChange({ amount: moneyMask(e.target.value) })} className={`${input} w-28`} aria-label="Novo valor" />
          </label>
          <button onClick={onCancel} className="px-3 py-1.5 text-sm">Cancelar</button>
          <button disabled={busy || !action.dueDate || !moneyValue(action.amount)} onClick={onSave} className="px-4 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-sm font-semibold">Salvar</button>
        </div>
      )}
    </div>
  )
}
