import { useState, useEffect, useCallback } from 'react'
import toast from 'react-hot-toast'
import {
  FiUnlock, FiLock, FiArrowLeft, FiCheckCircle, FiArrowUpCircle, FiArrowDownCircle, FiAlertTriangle,
  FiUsers, FiPlus, FiEdit2, FiTrash2, FiUserX, FiUserCheck,
} from 'react-icons/fi'
import api from '../../services/api.js'
import { Numpad, useDigitEntry, METHOD_ICONS, PdvModal } from './PdvModals.jsx'
import { PAYMENT_METHODS, brl, round2 } from './pdvUtils.js'
import { usePasswordConfirm } from './PdvPasswordConfirm.jsx'

const timeOf = (d) => (d ? new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) : '')
const dateTimeOf = (d) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')

// ---------------------------------------------------------------------------
// Abertura de caixa
// ---------------------------------------------------------------------------
const LAST_OPERATOR = 'pdv.lastOperator' // último operador escolhido neste aparelho

export function OpenCashScreen({ operatorName, onOpen, initialRegisterId }) {
  const [saving, setSaving] = useState(false)
  // Caixa que está sendo iniciado (lembra o deste aparelho; caixa já aberto em outro aparelho aparece marcado)
  const [registers, setRegisters] = useState(null)
  const [registerId, setRegisterId] = useState(initialRegisterId ? String(initialRegisterId) : '')
  useEffect(() => {
    api.get('/pdv/registers').then(({ data }) => {
      const usable = data.filter((r) => r.active)
      setRegisters(usable)
      setRegisterId((cur) => {
        const free = (r) => r.lastSession?.status !== 'OPEN'
        if (cur && usable.some((r) => String(r.id) === cur && free(r))) return cur
        return String((usable.find(free) || usable[0])?.id || '')
      })
    }).catch(() => setRegisters([]))
  }, [])
  const currentRegister = (registers || []).find((r) => String(r.id) === registerId)
  const [operators, setOperators] = useState(null) // null = carregando
  const [operatorId, setOperatorId] = useState(() => { try { return localStorage.getItem(LAST_OPERATOR) || '' } catch { return '' } })
  const [managing, setManaging] = useState(false)
  const entry = useDigitEntry(0, { onEnter: () => submit(), enabled: !managing })

  const loadOperators = useCallback(async () => {
    try {
      const { data } = await api.get('/pdv/operators')
      setOperators(data)
      // Operador guardado que foi excluído ou desativado: volta para o dono da conta
      setOperatorId((cur) => (cur && !data.some((o) => String(o.id) === String(cur) && o.active) ? '' : cur))
    } catch {
      setOperators((l) => l || [])
    }
  }, [])
  useEffect(() => { loadOperators() }, [loadOperators])

  async function submit() {
    if (saving) return
    setSaving(true)
    try {
      try { localStorage.setItem(LAST_OPERATOR, operatorId) } catch { /* sem armazenamento */ }
      await onOpen(entry.value / 100, operatorId ? Number(operatorId) : null, registerId ? Number(registerId) : null)
    } finally {
      setSaving(false)
    }
  }

  const activeOperators = (operators || []).filter((o) => o.active)

  return (
    <div className="flex-1 overflow-y-auto bg-white lg:bg-gray-100 dark:bg-gray-900 flex lg:items-center justify-center p-0 md:p-6">
      <div className="w-full md:max-w-md bg-white dark:bg-gray-800 md:rounded-2xl md:shadow-xl p-5 md:p-8 flex flex-col gap-5">
        <div className="flex items-center gap-3">
          <span className="w-12 h-12 rounded-xl bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400 flex items-center justify-center">
            <FiUnlock size={22} />
          </span>
          <div className="min-w-0">
            <h1 className="text-2xl md:text-xl font-bold text-gray-900 dark:text-white truncate">
              Abrir caixa{currentRegister ? <span className="text-green-700 dark:text-green-400"> · {currentRegister.name}</span> : ''}
            </h1>
            <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Informe o dinheiro que está na gaveta para troco</p>
          </div>
        </div>

        {registers && registers.length > 1 && (
          <div>
            <label htmlFor="pdv-open-register" className="block text-sm font-medium text-gray-600 dark:text-gray-300 mb-1">Caixa</label>
            <select
              id="pdv-open-register"
              value={registerId}
              onChange={(e) => setRegisterId(e.target.value)}
              className="w-full px-3 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-base text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-600"
            >
              {registers.map((r) => (
                <option key={r.id} value={r.id} disabled={r.lastSession?.status === 'OPEN'}>
                  {r.name}{r.lastSession?.status === 'OPEN' ? ` — aberto (${r.lastSession.operatorName})` : ''}
                </option>
              ))}
            </select>
          </div>
        )}

        <div>
          <label htmlFor="pdv-open-operator" className="block text-sm font-medium text-gray-600 dark:text-gray-300 mb-1">Operador</label>
          <div className="flex gap-2">
            <select
              id="pdv-open-operator"
              value={operatorId}
              onChange={(e) => setOperatorId(e.target.value)}
              className="flex-1 min-w-0 px-3 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-base text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-600"
            >
              <option value="">{operatorName || 'Dono da conta'}{activeOperators.length ? ' (dono da conta)' : ''}</option>
              {activeOperators.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
            </select>
            <button
              type="button"
              onClick={() => setManaging(true)}
              className="shrink-0 flex items-center gap-2 px-4 rounded-xl border-2 border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-700 text-gray-700 dark:text-gray-200 font-medium"
              title="Cadastrar, editar ou excluir operadores"
            >
              <FiUsers size={18} /> <span className="hidden sm:inline">Operadores</span>
            </button>
          </div>
        </div>

        <div className="rounded-2xl border-2 border-green-600 px-4 py-3 text-right">
          <p className="text-xs text-gray-500 dark:text-gray-400 text-left">Troco inicial</p>
          <p className="text-4xl font-bold text-gray-900 dark:text-white tabular-nums">{brl(entry.value / 100)}</p>
        </div>

        <Numpad onPress={entry.press} />

        {registers && registers.length === 0 && (
          <p className="rounded-xl bg-amber-50 dark:bg-amber-900/30 text-amber-900 dark:text-amber-100 px-4 py-3 text-sm">
            Nenhum caixa ativo. Abra o menu (⋮) → <b>Caixas</b> e ative ou cadastre um caixa.
          </p>
        )}
        <button onClick={submit} disabled={saving || (registers && registers.length === 0)} className="w-full py-3.5 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-lg font-semibold">
          {saving ? 'Abrindo…' : 'Abrir caixa'}
        </button>
      </div>

      {managing && (
        <OperatorsModal
          operators={operators || []}
          onChanged={loadOperators}
          onPick={(id) => { setOperatorId(String(id)); setManaging(false) }}
          onClose={() => setManaging(false)}
        />
      )}
    </div>
  )
}

// Cadastro de operadores do caixa: novo, renomear, ativar/desativar e excluir
function OperatorsModal({ operators, onChanged, onPick, onClose }) {
  const [newName, setNewName] = useState('')
  const [editing, setEditing] = useState(null) // { id, name }
  const [busy, setBusy] = useState(false)
  const [passwordEl, askPassword] = usePasswordConfirm()

  async function run(fn, okMsg) {
    if (busy) return false
    setBusy(true)
    try {
      await fn()
      await onChanged()
      if (okMsg) toast.success(okMsg)
      return true
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível salvar')
      return false
    } finally {
      setBusy(false)
    }
  }

  async function add(e) {
    e.preventDefault()
    const name = newName.trim()
    if (!name) return toast.error('Informe o nome do operador')
    if (await run(() => api.post('/pdv/operators', { name }), 'Operador cadastrado')) setNewName('')
  }
  // Editar, desativar/ativar e excluir pedem a senha de acesso antes de gravar
  async function guarded(opts, okMsg) {
    if (busy) return false
    setBusy(true)
    try {
      const done = await askPassword(opts)
      if (done) { await onChanged(); toast.success(okMsg) }
      return done
    } finally {
      setBusy(false)
    }
  }
  async function saveEdit() {
    const name = editing.name.trim()
    if (!name) return toast.error('Informe o nome do operador')
    const old = operators.find((o) => o.id === editing.id)?.name
    if (name === old) return setEditing(null)
    const done = await guarded({
      title: 'Renomear operador',
      description: `${old} passa a se chamar ${name}.`,
      confirmLabel: 'Salvar',
      action: (password) => api.put(`/pdv/operators/${editing.id}`, { name, password }),
    }, 'Operador atualizado')
    if (done) setEditing(null)
  }
  const toggle = (o) => guarded({
    title: `${o.active ? 'Desativar' : 'Ativar'} ${o.name}`,
    description: o.active ? 'O operador deixa de aparecer na abertura do caixa. O histórico continua.' : 'O operador volta a aparecer na abertura do caixa.',
    confirmLabel: o.active ? 'Desativar' : 'Ativar',
    danger: o.active,
    action: (password) => api.put(`/pdv/operators/${o.id}`, { active: !o.active, password }),
  }, o.active ? 'Operador desativado' : 'Operador ativado')
  const remove = (o) => guarded({
    title: `Excluir ${o.name}`,
    description: o.sessions ? `Os ${o.sessions} caixa(s) que ${o.name} já abriu continuam com o nome no histórico.` : 'O operador sai do cadastro.',
    confirmLabel: 'Excluir',
    danger: true,
    action: (password) => api.delete(`/pdv/operators/${o.id}`, { data: { password } }),
  }, 'Operador excluído')

  const input = 'flex-1 min-w-0 px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-base focus:outline-none focus:ring-2 focus:ring-green-600'

  return (
    <>
    <PdvModal title="Operadores do caixa" onClose={onClose}>
      <form onSubmit={add} className="flex gap-2">
        <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nome do novo operador" maxLength={100} className={input} aria-label="Nome do novo operador" />
        <button type="submit" disabled={busy} className="shrink-0 flex items-center gap-2 px-4 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">
          <FiPlus size={18} /> <span className="hidden sm:inline">Adicionar</span>
        </button>
      </form>

      {operators.length === 0 ? (
        <p className="mt-6 text-center text-sm text-gray-500 dark:text-gray-400">Nenhum operador ainda. Sem cadastro, o caixa abre no nome do dono da conta.</p>
      ) : (
        <ul className="mt-4 divide-y divide-gray-200 dark:divide-gray-700 rounded-xl border border-gray-200 dark:border-gray-700">
          {operators.map((o) => (
            <li key={o.id} className={`flex items-center gap-2 px-3 py-2.5 ${o.active ? '' : 'opacity-60'}`}>
              {editing?.id === o.id ? (
                <>
                  <input
                    autoFocus
                    value={editing.name}
                    onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                    onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); saveEdit() } if (e.key === 'Escape') { e.stopPropagation(); setEditing(null) } }}
                    maxLength={100}
                    className={`${input} py-2`}
                    aria-label={`Novo nome de ${o.name}`}
                  />
                  <button onClick={saveEdit} disabled={busy} className="px-3 py-2 rounded-lg bg-green-600 text-white text-sm font-semibold disabled:opacity-50">Salvar</button>
                  <button onClick={() => setEditing(null)} className="px-2 py-2 text-sm">Cancelar</button>
                </>
              ) : (
                <>
                  <span className="flex-1 min-w-0">
                    <span className="block font-medium text-gray-900 dark:text-white truncate">{o.name}</span>
                    <span className="block text-xs text-gray-500 dark:text-gray-400">
                      {o.active ? 'Ativo' : 'Desativado'}{o.sessions ? ` · ${o.sessions} ${o.sessions === 1 ? 'caixa aberto' : 'caixas abertos'}` : ''}
                    </span>
                  </span>
                  {o.active && (
                    <button onClick={() => onPick(o.id)} className="px-3 py-2 rounded-lg border border-green-600 text-green-700 dark:text-green-400 text-sm font-semibold hover:bg-green-50 dark:hover:bg-green-900/30">Usar</button>
                  )}
                  <button onClick={() => setEditing({ id: o.id, name: o.name })} title="Renomear" aria-label={`Renomear ${o.name}`} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700"><FiEdit2 /></button>
                  <button onClick={() => toggle(o)} disabled={busy} title={o.active ? 'Desativar' : 'Ativar'} aria-label={`${o.active ? 'Desativar' : 'Ativar'} ${o.name}`} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700">
                    {o.active ? <FiUserX /> : <FiUserCheck />}
                  </button>
                  <button onClick={() => remove(o)} disabled={busy} title="Excluir" aria-label={`Excluir ${o.name}`} className="p-2 rounded-lg text-red-600 hover:bg-red-50 dark:hover:bg-red-900/20"><FiTrash2 /></button>
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <p className="mt-3 text-xs text-gray-500 dark:text-gray-400">Desativado some da lista de abertura do caixa, mas continua no histórico.</p>
    </PdvModal>
    {passwordEl}
    </>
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

        {/* A prazo: as vendas a prazo não entram na conferência (o dinheiro ainda não veio);
            as contas a prazo quitadas neste caixa já estão somadas no esperado de cada forma */}
        {(s.byMethod?.TERM > 0 || s.receivedTotal > 0) && (
          <div className="rounded-2xl bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 px-4 md:px-5 py-3 text-sm text-amber-900 dark:text-amber-100 space-y-1">
            {s.byMethod?.TERM > 0 && <p>Vendas a prazo: <b>{brl(s.byMethod.TERM)}</b> · ficaram em Contas a receber e não entram na conferência.</p>}
            {s.receivedTotal > 0 && (
              <p>
                Contas a prazo recebidas neste caixa: <b>{brl(s.receivedTotal)}</b>
                {' '}({PAYMENT_METHODS.filter((m) => s.received?.[m.id] > 0).map((m) => `${m.short} ${brl(s.received[m.id])}`).join(' · ')}) · já somadas no esperado.
              </p>
            )}
          </div>
        )}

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
