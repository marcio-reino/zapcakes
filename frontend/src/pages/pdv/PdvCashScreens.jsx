import { useState, useEffect } from 'react'
import toast from 'react-hot-toast'
import { FiUnlock, FiLock, FiArrowLeft, FiCheckCircle, FiArrowUpCircle, FiArrowDownCircle, FiAlertTriangle } from 'react-icons/fi'
import api from '../../services/api.js'
import { Numpad, useDigitEntry, METHOD_ICONS } from './PdvModals.jsx'
import { PAYMENT_METHODS, brl, round2 } from './pdvUtils.js'

const timeOf = (d) => (d ? new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')
const dateTimeOf = (d) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')

// ---------------------------------------------------------------------------
// Abertura de caixa
// ---------------------------------------------------------------------------
export function OpenCashScreen({ operatorName, onOpen }) {
  const [saving, setSaving] = useState(false)
  const entry = useDigitEntry(0, { onEnter: () => submit() })

  async function submit() {
    if (saving) return
    setSaving(true)
    try {
      await onOpen(entry.value / 100)
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className="flex-1 overflow-y-auto bg-white lg:bg-gray-100 dark:bg-gray-900 flex lg:items-center justify-center p-0 md:p-6">
      <div className="w-full md:max-w-md bg-white dark:bg-gray-800 md:rounded-2xl md:shadow-xl p-5 md:p-8 flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <span className="w-12 h-12 rounded-xl bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400 flex items-center justify-center">
            <FiUnlock size={22} />
          </span>
          <div>
            <h1 className="text-2xl md:text-xl font-bold text-gray-900 dark:text-white">Abrir caixa</h1>
            <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Informe o dinheiro que está na gaveta para troco</p>
          </div>
        </div>

        <div className="rounded-xl bg-gray-50 dark:bg-gray-900/40 px-4 py-3 text-sm text-gray-600 dark:text-gray-300">
          Operador: <b className="text-gray-900 dark:text-white">{operatorName || '—'}</b>
        </div>

        <div className="rounded-2xl border-2 border-green-600 px-4 py-3 text-right">
          <p className="text-xs text-gray-500 dark:text-gray-400 text-left">Troco inicial</p>
          <p className="text-4xl font-bold text-gray-900 dark:text-white tabular-nums">{brl(entry.value / 100)}</p>
        </div>

        <Numpad onPress={entry.press} />

        <button onClick={submit} disabled={saving} className="w-full py-3.5 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-lg font-semibold">
          {saving ? 'Abrindo…' : 'Abrir caixa'}
        </button>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Fechamento de caixa: esperado x contado por forma de pagamento
// ---------------------------------------------------------------------------
function parseMoney(text) {
  return Number(String(text).replace(/\./g, '').replace(',', '.')) || 0
}
const moneyText = (n) => Number(n || 0).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export function CloseCashScreen({ sessionId, pendingSales = 0, onSync, onBack, onClosed }) {
  const [data, setData] = useState(null)
  const [counted, setCounted] = useState(null)
  const [notes, setNotes] = useState('')
  const [saving, setSaving] = useState(false)
  const [closed, setClosed] = useState(null)

  // Busca o resumo só depois que as vendas guardadas no aparelho foram enviadas (senão a conferência fica velha)
  useEffect(() => {
    if (pendingSales > 0) return
    setData(null)
    api.get(`/pdv/session/${sessionId}`)
      .then(({ data: d }) => {
        setData(d)
        // Pix e cartões vêm preenchidos com o esperado (confira com os relatórios); dinheiro é contado na gaveta
        setCounted({ CASH: '', PIX: moneyText(d.summary.expected.PIX), DEBIT: moneyText(d.summary.expected.DEBIT), CREDIT: moneyText(d.summary.expected.CREDIT) })
      })
      .catch(() => toast.error('Não foi possível carregar o caixa'))
  }, [sessionId, pendingSales])

  // O fechamento confere com o servidor: as vendas guardadas no aparelho precisam ser enviadas antes
  if (pendingSales > 0) {
    return (
      <div className="flex-1 flex items-center justify-center p-6">
        <div className="max-w-md text-center space-y-4 bg-white dark:bg-gray-800 rounded-2xl shadow-sm p-8">
          <FiAlertTriangle size={44} className="mx-auto text-amber-500" />
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">Há {pendingSales} {pendingSales === 1 ? 'venda' : 'vendas'} ainda não {pendingSales === 1 ? 'enviada' : 'enviadas'}</h1>
          <p className="text-gray-600 dark:text-gray-300">Elas estão guardadas neste aparelho. Conecte à internet e envie antes de fechar o caixa, para a conferência bater. Vendas com erro aparecem em "Vendas do caixa".</p>
          <div className="flex justify-center gap-3">
            <button onClick={onBack} className="px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">Voltar às vendas</button>
            <button onClick={onSync} className="px-5 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold">Enviar agora</button>
          </div>
        </div>
      </div>
    )
  }

  if (!data || !counted) return <div className="flex-1 flex items-center justify-center text-gray-500">Carregando o caixa…</div>

  const { session, summary: s, movements } = data
  const expected = s.expected
  const diff = (id) => (counted[id] === '' ? null : round2(parseMoney(counted[id]) - expected[id]))
  const totalExpected = round2(Object.values(expected).reduce((t, v) => t + v, 0))
  const totalCounted = round2(Object.keys(expected).reduce((t, id) => t + parseMoney(counted[id]), 0))
  const allFilled = Object.values(counted).every((v) => v !== '')

  async function close() {
    if (!allFilled || saving) return
    setSaving(true)
    try {
      const body = { counted: Object.fromEntries(Object.entries(counted).map(([k, v]) => [k, parseMoney(v)])), notes }
      const { data: result } = await api.post(`/pdv/session/${sessionId}/close`, body)
      setClosed(result)
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível fechar o caixa')
    } finally {
      setSaving(false)
    }
  }

  if (closed) {
    const d = closed.session.difference
    return (
      <div className="flex-1 overflow-y-auto flex items-center justify-center p-6 bg-white lg:bg-gray-100 dark:bg-gray-900">
        <div className="w-full max-w-md bg-white dark:bg-gray-800 md:rounded-2xl md:shadow-xl p-8 text-center flex flex-col items-center gap-4">
          <FiCheckCircle size={64} className="text-green-600" />
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">Caixa fechado</h1>
          <p className="text-gray-600 dark:text-gray-300">
            {closed.summary.salesCount} {closed.summary.salesCount === 1 ? 'venda' : 'vendas'} · {brl(closed.summary.totalSold)}
            <br />
            Diferença total: <strong className={d < 0 ? 'text-red-600' : d > 0 ? 'text-blue-600' : 'text-green-700'}>{d === 0 ? 'confere' : brl(d)}</strong>
          </p>
          <button onClick={onClosed} className="w-full py-3.5 rounded-xl bg-green-600 hover:bg-green-700 text-white text-lg font-semibold">Abrir novo caixa</button>
        </div>
      </div>
    )
  }

  return (
    <div className="flex-1 overflow-y-auto bg-gray-100 dark:bg-gray-900">
      <div className="max-w-4xl mx-auto p-4 md:p-6 lg:p-8 flex flex-col gap-4 md:gap-5">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-2 -ml-2 rounded-lg text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-800" aria-label="Voltar">
            <FiArrowLeft size={22} />
          </button>
          <div>
            <h1 className="text-2xl md:text-xl font-bold text-gray-900 dark:text-white">Fechar caixa</h1>
            <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">{session.register?.name} · {session.operatorName} · aberto em {dateTimeOf(session.openedAt)}</p>
          </div>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
          <Stat label="Vendas" value={s.salesCount} hint={s.cancelledCount ? `${s.cancelledCount} cancelada${s.cancelledCount > 1 ? 's' : ''}` : null} />
          <Stat label="Total vendido" value={brl(s.totalSold)} hint={s.salesCount ? `ticket médio ${brl(s.averageTicket)}` : null} />
          <Stat label="Troco inicial" value={brl(s.openingAmount)} />
          <Stat label="Sangrias" value={`-${brl(s.sangrias)}`} />
          <Stat label="Suprimentos" value={`+${brl(s.suprimentos)}`} />
        </div>

        {/* Conferência por forma de pagamento */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="px-4 md:px-5 py-3 border-b border-gray-200 dark:border-gray-700">
            <h2 className="font-semibold text-gray-800 dark:text-white">Conferência</h2>
            <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Conte o dinheiro da gaveta e confira os relatórios da maquininha e do Pix</p>
          </div>

          <table className="hidden md:table w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-900/40 text-gray-500 dark:text-gray-400">
              <tr>
                <th className="text-left font-medium px-5 py-2.5">Forma</th>
                <th className="text-right font-medium px-5 py-2.5">Esperado</th>
                <th className="text-right font-medium px-5 py-2.5 w-44">Contado</th>
                <th className="text-right font-medium px-5 py-2.5 w-36">Diferença</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
              {PAYMENT_METHODS.map((m) => {
                const Icon = METHOD_ICONS[m.id]
                return (
                  <tr key={m.id}>
                    <td className="px-5 py-3"><span className="flex items-center gap-2 text-gray-800 dark:text-gray-200"><Icon size={18} className="text-gray-400" />{m.label}</span></td>
                    <td className="px-5 py-3 text-right text-gray-700 dark:text-gray-300 tabular-nums">{brl(expected[m.id])}</td>
                    <td className="px-5 py-3"><MoneyInput label={`Contado em ${m.label}`} value={counted[m.id]} onChange={(v) => setCounted({ ...counted, [m.id]: v })} /></td>
                    <td className="px-5 py-3 text-right"><Diff value={diff(m.id)} /></td>
                  </tr>
                )
              })}
            </tbody>
            <tfoot className="bg-gray-50 dark:bg-gray-900/40 font-semibold text-gray-800 dark:text-gray-100">
              <tr>
                <td className="px-5 py-3">Total</td>
                <td className="px-5 py-3 text-right tabular-nums">{brl(totalExpected)}</td>
                <td className="px-5 py-3 text-right tabular-nums">{brl(totalCounted)}</td>
                <td className="px-5 py-3 text-right"><Diff value={allFilled ? round2(totalCounted - totalExpected) : null} /></td>
              </tr>
            </tfoot>
          </table>

          <div className="md:hidden divide-y divide-gray-100 dark:divide-gray-700">
            {PAYMENT_METHODS.map((m) => {
              const Icon = METHOD_ICONS[m.id]
              return (
                <div key={m.id} className="p-4 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 font-medium text-gray-800 dark:text-gray-200"><Icon size={18} className="text-gray-400" />{m.label}</span>
                    <span className="text-sm text-gray-500 dark:text-gray-400">Esperado {brl(expected[m.id])}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <MoneyInput label={`Contado em ${m.label}`} value={counted[m.id]} onChange={(v) => setCounted({ ...counted, [m.id]: v })} />
                    <span className="w-28 text-right"><Diff value={diff(m.id)} /></span>
                  </div>
                </div>
              )
            })}
            <div className="p-4 flex items-center justify-between font-semibold text-gray-800 dark:text-gray-100">
              <span>Total contado</span>
              <span>{brl(totalCounted)}</span>
            </div>
          </div>
        </div>

        {/* Movimentações */}
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm">
          <h2 className="px-4 md:px-5 py-3 border-b border-gray-200 dark:border-gray-700 font-semibold text-gray-800 dark:text-white">Sangrias e suprimentos</h2>
          {movements.length === 0 ? (
            <p className="px-5 py-4 text-sm text-gray-500 dark:text-gray-400">Nenhuma sangria ou suprimento neste caixa.</p>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-gray-700">
              {movements.map((mv) => (
                <li key={mv.id} className="flex items-center gap-3 px-4 md:px-5 py-3">
                  {mv.type === 'SANGRIA'
                    ? <FiArrowUpCircle className="text-red-500 shrink-0" size={20} />
                    : <FiArrowDownCircle className="text-green-600 shrink-0" size={20} />}
                  <div className="flex-1 min-w-0">
                    <p className="text-gray-800 dark:text-gray-200">{mv.type === 'SANGRIA' ? 'Sangria' : 'Suprimento'} · {timeOf(mv.createdAt)}</p>
                    {mv.reason && <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400 truncate">{mv.reason}</p>}
                  </div>
                  <span className={`font-semibold tabular-nums ${mv.type === 'SANGRIA' ? 'text-red-600' : 'text-green-700 dark:text-green-400'}`}>
                    {mv.type === 'SANGRIA' ? '-' : '+'}{brl(mv.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div>
          <label htmlFor="pdv-close-notes" className="block text-base lg:text-sm text-gray-700 dark:text-gray-300 mb-1">Observação</label>
          <textarea id="pdv-close-notes" rows={2} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Opcional" className="w-full px-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 dark:text-white text-base md:text-sm" />
        </div>

        <div className="flex flex-col-reverse md:flex-row md:justify-end gap-2 pb-4">
          <button onClick={onBack} className="py-3 md:py-2.5 md:px-5 rounded-xl border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 font-medium">
            Voltar às vendas
          </button>
          <button
            onClick={close}
            disabled={!allFilled || saving}
            className="flex items-center justify-center gap-2 py-3 md:py-2.5 md:px-6 rounded-xl bg-gray-900 hover:bg-black dark:bg-green-600 dark:hover:bg-green-700 text-white font-semibold disabled:opacity-40"
          >
            <FiLock /> {saving ? 'Fechando…' : 'Fechar caixa'}
          </button>
        </div>
      </div>
    </div>
  )
}

function Stat({ label, value, hint }) {
  return (
    <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-sm p-4">
      <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">{label}</p>
      <p className="font-bold text-gray-900 dark:text-white mt-1 text-2xl md:text-xl">{value}</p>
      {hint && <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">{hint}</p>}
    </div>
  )
}

// Valor em reais digitado como na maquininha: "150800" → "1.508,00". Apagar tudo deixa o campo vazio (não contado).
function moneyMask(raw) {
  const digits = String(raw).replace(/\D/g, '').slice(0, 12)
  if (!digits) return ''
  return (Number(digits) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function MoneyInput({ value, onChange, label }) {
  return (
    <div className="relative flex-1">
      <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400 text-base md:text-sm">R$</span>
      <input
        inputMode="numeric"
        value={value}
        placeholder="0,00"
        aria-label={label}
        onChange={(e) => onChange(moneyMask(e.target.value))}
        className="w-full pl-10 pr-3 py-2.5 md:py-2 text-right rounded-lg border border-gray-300 dark:border-gray-600 dark:bg-gray-900 dark:text-white text-base md:text-sm tabular-nums"
      />
    </div>
  )
}

function Diff({ value }) {
  if (value === null) return <span className="text-gray-400">—</span>
  if (value === 0) return <span className="text-green-700 dark:text-green-400 font-medium">Confere</span>
  return (
    <span className={`font-semibold tabular-nums ${value < 0 ? 'text-red-600' : 'text-blue-600 dark:text-blue-400'}`}>
      {value > 0 ? '+' : ''}{brl(value)}
    </span>
  )
}
