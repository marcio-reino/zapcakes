import { useState, useEffect, useCallback, useMemo } from 'react'
import toast from 'react-hot-toast'
import { FiX, FiSearch, FiCheckCircle, FiAlertTriangle } from 'react-icons/fi'
import api from '../../services/api.js'
import DatePicker from '../../components/DatePicker.jsx'
import { PdvModal, METHOD_ICONS } from './PdvModals.jsx'
import { PAYMENT_METHODS, brl, round2, methodLabel } from './pdvUtils.js'
import { phoneMask, cpfMask } from './PdvTermPayment.jsx'
import { usePasswordConfirm } from './PdvPasswordConfirm.jsx'

// Contas a receber (vendas a prazo), no mesmo formato do painel de Contas a pagar.
// Busca por cliente (nome, CPF, celular ou nº da venda) e por dia; quita uma conta, todas de um cliente
// ou as marcadas, no caixa aberto deste aparelho, em dinheiro, Pix, débito ou crédito.

const dateTimeOf = (d) => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' })
const daysSince = (d) => Math.floor((Date.now() - new Date(d).getTime()) / (24 * 60 * 60 * 1000))
const contact = (c) => [c.phone && phoneMask(c.phone), c.document && `CPF ${cpfMask(c.document)}`].filter(Boolean).join(' · ')

export function ReceivablesPanel({ session, onClose }) {
  const [tab, setTab] = useState('OPEN')
  const [query, setQuery] = useState('')
  const [date, setDate] = useState('')
  const [list, setList] = useState(null)
  const [selected, setSelected] = useState(() => new Set())
  const [paying, setPaying] = useState(null) // contas a quitar (janela de recebimento)
  const [cancelling, setCancelling] = useState(null) // { row, reason }: cancelar a cobrança (só com a senha de acesso)
  const [passwordEl, askPassword] = usePasswordConfirm()

  const load = useCallback(async () => {
    try {
      const { data } = await api.get('/pdv/receivables', { params: { status: tab, q: query.trim() || undefined, date: date || undefined } })
      setList(data)
      setSelected((sel) => new Set([...sel].filter((id) => data.some((r) => r.id === id))))
    } catch (err) {
      setList((l) => l || [])
      toast.error(err.response?.data?.error || 'Erro ao carregar as contas a receber')
    }
  }, [tab, query, date])

  // Busca enquanto digita (espera uma pausa)
  useEffect(() => {
    const t = setTimeout(load, query ? 300 : 0)
    return () => clearTimeout(t)
  }, [load, query])

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape' && !paying && !cancelling) onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, paying, cancelling])

  async function cancelCharge() {
    const { row, reason } = cancelling
    if (!reason.trim()) return toast.error('Informe o motivo')
    const ok = await askPassword({
      title: 'Cancelar cobrança a prazo',
      description: `${row.customer.name} · venda nº ${row.saleNumber} · ${brl(row.amount)}. A venda continua; só a cobrança é cancelada. Digite a senha de acesso para confirmar.`,
      confirmLabel: 'Cancelar cobrança',
      danger: true,
      action: (password) => api.post(`/pdv/receivables/${row.id}/cancel`, { reason: reason.trim(), password }),
    })
    if (!ok) return
    toast.success('Cobrança a prazo cancelada')
    setCancelling(null)
    load()
  }

  // A receber: agrupado por cliente
  const groups = useMemo(() => {
    if (!list || tab !== 'OPEN') return []
    const map = new Map()
    for (const r of list) {
      if (!map.has(r.customer.id)) map.set(r.customer.id, { customer: r.customer, items: [] })
      map.get(r.customer.id).items.push(r)
    }
    return [...map.values()].map((g) => ({ ...g, total: round2(g.items.reduce((s, r) => s + r.amount, 0)) }))
      .sort((a, b) => a.customer.name.localeCompare(b.customer.name, 'pt-BR'))
  }, [list, tab])

  const total = round2((list || []).reduce((s, r) => s + r.amount, 0))
  const selectedRows = (list || []).filter((r) => selected.has(r.id))
  const selectedTotal = round2(selectedRows.reduce((s, r) => s + r.amount, 0))

  const toggle = (id) => setSelected((sel) => {
    const next = new Set(sel)
    if (next.has(id)) next.delete(id)
    else next.add(id)
    return next
  })

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-black/40 animate-fadeIn" onClick={onClose}>
      <aside onClick={(e) => e.stopPropagation()} className="w-full max-w-xl h-full flex flex-col bg-gray-50 dark:bg-gray-900 text-gray-900 dark:text-gray-100 shadow-2xl" aria-label="Contas a receber">
        <header className="shrink-0 flex items-center justify-between px-5 py-4 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
          <div>
            <h2 className="text-lg font-bold">Contas a receber</h2>
            <p className="text-xs text-gray-500 dark:text-gray-400">Vendas a prazo dos clientes</p>
          </div>
          <button onClick={onClose} className="p-2 -mr-2 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Fechar"><FiX size={22} /></button>
        </header>

        <div className="shrink-0 px-5 pt-4 space-y-3">
          <div className="flex gap-2">
            {[['OPEN', 'A receber'], ['PAID', 'Recebidas'], ['CANCELLED', 'Canceladas']].map(([k, l]) => (
              <button key={k} onClick={() => { setTab(k); setSelected(new Set()); setList(null) }} className={`px-4 py-2 rounded-full text-sm font-medium ${tab === k ? 'bg-green-600 text-white' : 'bg-white dark:bg-gray-800 text-gray-600 dark:text-gray-300 border border-gray-200 dark:border-gray-700'}`}>{l}</button>
            ))}
            {list?.length > 0 && tab !== 'CANCELLED' && <span className="ml-auto self-center text-sm text-gray-600 dark:text-gray-300">{tab === 'OPEN' ? 'Em aberto' : 'Recebido'}: <b>{brl(total)}</b></span>}
          </div>
          <div className="flex gap-2">
            <div className="relative flex-1 min-w-0">
              <FiSearch className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Cliente: nome, CPF, celular ou nº da venda"
                className="w-full pl-9 pr-3 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-sm focus:outline-none focus:ring-2 focus:ring-green-600" aria-label="Buscar cliente" />
            </div>
            <DatePicker value={date} onChange={setDate} placeholder={tab === 'OPEN' ? 'Dia da venda' : 'Dia do recebimento'} ariaLabel="Filtrar por dia" className="!py-2 !min-w-[150px]" />
            {date && <button onClick={() => setDate('')} className="px-2 text-sm text-gray-500 hover:text-gray-800 dark:hover:text-gray-200" aria-label="Limpar o dia"><FiX /></button>}
          </div>
          {tab === 'OPEN' && !session && (
            <p className="flex items-start gap-2 rounded-xl bg-amber-50 dark:bg-amber-900/20 text-amber-800 dark:text-amber-200 px-3 py-2 text-sm">
              <FiAlertTriangle className="mt-0.5 shrink-0" /> Abra o caixa para receber: o valor entra na movimentação do caixa do dia.
            </p>
          )}
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-4">
          {list === null && <p className="text-center text-gray-500 py-10">Carregando…</p>}
          {list?.length === 0 && (
            <div className="text-center text-gray-500 py-16">
              <FiCheckCircle size={40} className="mx-auto text-green-600 mb-3" />
              {query || date ? 'Nenhuma conta encontrada.' : tab === 'OPEN' ? 'Nenhuma conta a receber.' : tab === 'PAID' ? 'Nenhuma conta recebida ainda.' : 'Nenhuma cobrança cancelada.'}
            </div>
          )}

          {tab === 'OPEN' && groups.map((g) => (
            <section key={g.customer.id} className="rounded-xl bg-white dark:bg-gray-800 shadow-sm border-l-4 border-l-amber-500 overflow-hidden">
              <div className="flex items-center gap-3 px-4 py-3 border-b border-gray-100 dark:border-gray-700">
                <div className="flex-1 min-w-0">
                  <p className="font-semibold truncate">{g.customer.name}</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">{contact(g.customer) || 'Sem celular e CPF'}</p>
                </div>
                <span className="text-lg font-bold tabular-nums">{brl(g.total)}</span>
              </div>
              <ul className="divide-y divide-gray-100 dark:divide-gray-700">
                {g.items.map((r) => {
                  const days = daysSince(r.createdAt)
                  return (
                    <li key={r.id} className="flex items-center gap-3 px-4 py-2.5">
                      <input type="checkbox" checked={selected.has(r.id)} onChange={() => toggle(r.id)} className="w-5 h-5 accent-green-600" aria-label={`Marcar a venda nº ${r.saleNumber}`} />
                      <span className="flex-1 min-w-0 text-sm">
                        <span className="font-medium">Venda nº {r.saleNumber}</span>
                        <span className="text-gray-500 dark:text-gray-400"> · {dateTimeOf(r.createdAt)}</span>
                        {days >= 30 && <span className="ml-1 text-xs font-semibold text-red-600 dark:text-red-400">· há {days} dias</span>}
                      </span>
                      <span className="font-semibold tabular-nums">{brl(r.amount)}</span>
                      <button onClick={() => setCancelling({ row: r, reason: '' })} className="px-2 py-1.5 rounded-lg text-sm text-gray-400 hover:text-red-600" title="Cancelar cobrança (senha de acesso)" aria-label={`Cancelar a cobrança da venda nº ${r.saleNumber}`}><FiX /></button>
                      <button disabled={!session} onClick={() => setPaying([r])} className="px-3 py-1.5 rounded-lg border-2 border-green-600 text-green-700 dark:text-green-400 text-sm font-semibold hover:bg-green-50 dark:hover:bg-green-900/30 disabled:opacity-40">Quitar</button>
                    </li>
                  )
                })}
              </ul>
              {g.items.length > 1 && (
                <div className="flex justify-end px-4 py-2.5 bg-gray-50 dark:bg-gray-900/40">
                  <button disabled={!session} onClick={() => setPaying(g.items)} className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-40 text-white text-sm font-semibold">
                    Quitar todas de {g.customer.name.split(' ')[0]} · {brl(g.total)}
                  </button>
                </div>
              )}
            </section>
          ))}

          {tab === 'CANCELLED' && list?.length > 0 && (
            <div className="space-y-2">
              {list.map((r) => (
                <div key={r.id} className="rounded-xl bg-white dark:bg-gray-800 shadow-sm p-4 border-l-4 border-l-gray-300 flex items-center gap-4 opacity-80">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">{r.customer.name}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      Venda nº {r.saleNumber} de {dateTimeOf(r.createdAt)} · cancelada em {r.cancelledAt ? dateTimeOf(r.cancelledAt) : '—'}{r.cancelReason ? ` · ${r.cancelReason}` : ' · venda cancelada'}
                    </p>
                  </div>
                  <span className="font-bold tabular-nums line-through">{brl(r.amount)}</span>
                </div>
              ))}
            </div>
          )}

          {tab === 'PAID' && list?.length > 0 && (
            <div className="space-y-2">
              {list.map((r) => (
                <div key={r.id} className="rounded-xl bg-white dark:bg-gray-800 shadow-sm p-4 border-l-4 border-l-green-500 flex items-center gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="font-semibold truncate">{r.customer.name}</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400">
                      Venda nº {r.saleNumber} de {dateTimeOf(r.createdAt)} · recebida em {r.paidAt ? dateTimeOf(r.paidAt) : '—'} · {methodLabel(r.paidMethod, 'short')}{r.paidOperatorName ? ` · ${r.paidOperatorName}` : ''}
                    </p>
                  </div>
                  <span className="font-bold tabular-nums">{brl(r.amount)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Marcadas: quitar de uma vez */}
        {tab === 'OPEN' && selectedRows.length > 0 && (
          <div className="shrink-0 flex items-center gap-3 px-5 py-3 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700">
            <span className="flex-1 text-sm">{selectedRows.length} {selectedRows.length === 1 ? 'marcada' : 'marcadas'} · <b>{brl(selectedTotal)}</b></span>
            <button onClick={() => setSelected(new Set())} className="px-3 py-2 text-sm">Desmarcar</button>
            <button disabled={!session} onClick={() => setPaying(selectedRows)} className="px-5 py-2.5 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-40 text-white font-semibold">Quitar marcadas</button>
          </div>
        )}
      </aside>

      {passwordEl && <div onClick={(e) => e.stopPropagation()}>{passwordEl}</div>}
      {cancelling && (
        <div onClick={(e) => e.stopPropagation()}>
          <PdvModal
            title="Cancelar cobrança a prazo"
            onClose={() => setCancelling(null)}
            footer={
              <div className="flex justify-end gap-3">
                <button type="button" onClick={() => setCancelling(null)} className="px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">Voltar</button>
                <button type="button" onClick={cancelCharge} disabled={!cancelling.reason.trim()} className="px-6 py-3 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-semibold">Cancelar cobrança</button>
              </div>
            }
          >
            <div className="space-y-4">
              <div className="rounded-xl bg-gray-50 dark:bg-gray-900/40 p-4">
                <p className="font-semibold text-gray-900 dark:text-white">{cancelling.row.customer.name}</p>
                <p className="text-sm text-gray-500 dark:text-gray-400">Venda nº {cancelling.row.saleNumber} · {dateTimeOf(cancelling.row.createdAt)}</p>
                <p className="mt-1 text-2xl font-bold tabular-nums">{brl(cancelling.row.amount)}</p>
              </div>
              <p className="text-sm text-gray-600 dark:text-gray-300">A venda continua registrada; só a cobrança a prazo deixa de existir. É preciso a senha de acesso do dono da conta.</p>
              <div>
                <label htmlFor="pdv-rc-reason" className="block text-sm font-medium text-gray-600 dark:text-gray-300 mb-1">Motivo</label>
                <input id="pdv-rc-reason" autoFocus value={cancelling.reason} maxLength={255}
                  onChange={(e) => setCancelling((c) => ({ ...c, reason: e.target.value }))}
                  onKeyDown={(e) => { if (e.key === 'Enter') cancelCharge() }}
                  className="w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 focus:outline-none focus:ring-2 focus:ring-red-500"
                  placeholder="Ex.: cliente pagou na entrega do pedido" />
              </div>
            </div>
          </PdvModal>
        </div>
      )}
      {paying && (
        <div onClick={(e) => e.stopPropagation()}>
          <ReceiveModal
            rows={paying}
            session={session}
            onClose={() => setPaying(null)}
            onDone={() => { setPaying(null); setSelected(new Set()); load() }}
          />
        </div>
      )}
    </div>
  )
}

// Recebimento: escolhe a forma (nunca a prazo) e lança no caixa do dia
function ReceiveModal({ rows, session, onClose, onDone }) {
  const [method, setMethod] = useState(null)
  const [busy, setBusy] = useState(false)
  const total = round2(rows.reduce((s, r) => s + r.amount, 0))
  const names = [...new Set(rows.map((r) => r.customer.name))]

  async function confirm() {
    if (!method || busy) return
    if (!navigator.onLine) return toast.error('Sem internet: o recebimento precisa de conexão')
    setBusy(true)
    try {
      await api.post('/pdv/receivables/pay', { ids: rows.map((r) => r.id), method, sessionId: session.id })
      toast.success(`${brl(total)} recebido em ${methodLabel(method, 'short')}`)
      onDone()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível quitar')
      setBusy(false)
    }
  }

  return (
    <PdvModal
      title={rows.length === 1 ? 'Quitar conta a prazo' : `Quitar ${rows.length} contas a prazo`}
      onClose={onClose}
      footer={
        <div className="flex justify-end gap-3">
          <button type="button" onClick={onClose} className="px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">Voltar</button>
          <button type="button" disabled={!method || busy} onClick={confirm} className="px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">
            {busy ? 'Recebendo…' : `Confirmar recebimento ${brl(total)}`}
          </button>
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-xl bg-gray-50 dark:bg-gray-900/40 p-4">
          <p className="font-semibold text-gray-900 dark:text-white">{names.join(', ')}</p>
          <p className="text-sm text-gray-500 dark:text-gray-400">{rows.length === 1 ? 'Venda' : 'Vendas'} nº {rows.map((r) => r.saleNumber).sort((a, b) => a - b).join(', ')}</p>
          <p className="mt-2 text-3xl font-bold tabular-nums text-gray-900 dark:text-white">{brl(total)}</p>
        </div>
        <div>
          <p className="text-sm font-medium text-gray-600 dark:text-gray-300 mb-2">Como o cliente pagou?</p>
          <div className="grid grid-cols-2 gap-2">
            {PAYMENT_METHODS.map((m) => {
              const Icon = METHOD_ICONS[m.id]
              const active = method === m.id
              return (
                <button key={m.id} type="button" onClick={() => setMethod(m.id)}
                  className={`flex items-center justify-center gap-2 py-3.5 rounded-xl border-2 font-semibold ${active ? 'border-green-600 bg-green-50 text-green-800 dark:bg-green-900/30 dark:text-green-300' : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-green-500'}`}>
                  <Icon size={20} /> {m.short}
                </button>
              )
            })}
          </div>
        </div>
        <p className="text-xs text-gray-500 dark:text-gray-400">
          Entra na movimentação do {session?.register?.name || 'caixa'} ({session?.operatorName}) como recebimento e soma no fechamento, na forma escolhida.
        </p>
      </div>
    </PdvModal>
  )
}
