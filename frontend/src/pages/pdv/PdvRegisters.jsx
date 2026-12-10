import { useState, useEffect, useCallback } from 'react'
import toast from 'react-hot-toast'
import { FiX, FiPlus, FiEdit2, FiPower, FiChevronRight, FiMonitor, FiCloudOff } from 'react-icons/fi'
import api from '../../services/api.js'
import { brl } from './pdvUtils.js'
import { usePasswordConfirm } from './PdvPasswordConfirm.jsx'
import { showCachedThenFetch, cacheTime } from './pdvCache.js'

// Caixas do PDV: cadastro (novo, renomear, desativar/ativar; caixa nunca é excluído) e situação de cada um.
// Tocar num caixa abre o resumo das vendas do caixa aberto (ou do último, se estiver fechado).

const hm = (d) => new Date(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
const dm = (d) => new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })

export function RegistersModal({ currentRegisterId, onClose, onOpenSales }) {
  const [list, setList] = useState(null)
  const [newName, setNewName] = useState('')
  const [adding, setAdding] = useState(false)
  const [editing, setEditing] = useState(null) // { id, name }
  const [busy, setBusy] = useState(false)
  const [passwordEl, askPassword] = usePasswordConfirm()
  const [offlineAt, setOfflineAt] = useState(null) // sem internet: mostra a cópia guardada no aparelho

  const load = useCallback(async () => {
    try {
      // Cópia na hora; atualiza quando o servidor responder
      await showCachedThenFetch('registers', '/pdv/registers', null, (r) => {
        setList(r.data)
        setOfflineAt(r.offline ? r.at : null)
      })
    } catch {
      toast.error('Não foi possível carregar os caixas')
      setList((l) => l || [])
    }
  }, [])
  // Alterar caixa precisa do servidor
  const needOnline = () => {
    if (!offlineAt && navigator.onLine) return false
    toast.error('Sem internet: para alterar os caixas, espere a conexão voltar')
    return true
  }
  useEffect(() => { load() }, [load])

  useEffect(() => {
    function onKey(e) {
      if (e.key !== 'Escape') return
      if (editing) setEditing(null)
      else if (adding) setAdding(false)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose, editing, adding])

  async function run(fn, ok) {
    if (busy) return false
    setBusy(true)
    try {
      await fn()
      await load()
      if (ok) toast.success(ok)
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
    if (needOnline()) return
    if (!newName.trim()) return toast.error('Informe o nome do caixa')
    if (await run(() => api.post('/pdv/registers', { name: newName.trim() }), 'Caixa cadastrado')) { setNewName(''); setAdding(false) }
  }
  // Editar (renomear, desativar, ativar) pede a senha de acesso antes de gravar
  async function guarded(opts, ok) {
    if (busy) return false
    setBusy(true)
    try {
      const done = await askPassword(opts)
      if (done) { await load(); toast.success(ok) }
      return done
    } finally {
      setBusy(false)
    }
  }
  async function rename() {
    if (needOnline()) return
    const name = editing.name.trim()
    if (!name) return toast.error('Informe o nome do caixa')
    const old = (list || []).find((r) => r.id === editing.id)?.name
    if (name === old) return setEditing(null)
    const done = await guarded({
      title: 'Renomear caixa',
      description: `${old} passa a se chamar ${name}.`,
      confirmLabel: 'Salvar',
      action: (password) => api.put(`/pdv/registers/${editing.id}`, { name, password }),
    }, 'Caixa renomeado')
    if (done) setEditing(null)
  }
  // Caixa nunca é excluído: só desativado (some da abertura) ou ativado de novo
  const toggle = (r) => !needOnline() && guarded({
    title: `${r.active ? 'Desativar' : 'Ativar'} ${r.name}`,
    description: r.active ? 'O caixa deixa de aparecer na abertura. O histórico de vendas continua.' : 'O caixa volta a aparecer na abertura.',
    confirmLabel: r.active ? 'Desativar' : 'Ativar',
    danger: r.active,
    action: (password) => api.put(`/pdv/registers/${r.id}`, { active: !r.active, password }),
  }, r.active ? 'Caixa desativado' : 'Caixa ativado')

  const openCount = (list || []).filter((r) => r.lastSession?.status === 'OPEN').length

  return (
    <>
    <div className="fixed inset-0 z-50 flex items-stretch md:items-center justify-center bg-black/50 animate-fadeIn">
      <div className="w-full h-[100dvh] md:h-[85vh] md:max-w-4xl md:mx-6 bg-white dark:bg-gray-900 md:rounded-2xl shadow-2xl overflow-hidden flex flex-col" role="dialog" aria-label="Caixas">
        <div className="shrink-0 px-4 md:px-8 pt-4 md:pt-7 pb-4 border-b border-gray-200 dark:border-gray-700 flex items-start justify-between gap-3">
          <div>
            <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">Caixas</h2>
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">
              {list ? `${list.length} ${list.length === 1 ? 'caixa' : 'caixas'} · ${openCount} ${openCount === 1 ? 'aberto' : 'abertos'} agora` : 'Carregando…'}
              <span className="hidden md:inline"> · toque num caixa para ver as vendas</span>
            </p>
            {offlineAt && (
              <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                <FiCloudOff /> Sem internet · dados de {cacheTime(offlineAt)}
              </p>
            )}
          </div>
          <button onClick={onClose} className="p-2 -mr-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Fechar"><FiX size={24} /></button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto bg-gray-50 dark:bg-gray-900 p-3 md:p-6">
          {!list ? <p className="p-10 text-center text-gray-500">Carregando caixas…</p> : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {list.map((r) => {
                const s = r.lastSession
                const isOpen = s?.status === 'OPEN'
                const mine = r.id === currentRegisterId
                return (
                  <div key={r.id} className={`rounded-xl bg-white dark:bg-gray-800 shadow-sm border-2 ${mine ? 'border-green-600' : 'border-transparent'}`}>
                    {editing?.id === r.id ? (
                      <div className="flex items-center gap-2 p-4">
                        <input autoFocus value={editing.name} onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                          onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); rename() } }}
                          maxLength={60} aria-label={`Novo nome do ${r.name}`}
                          className="flex-1 min-w-0 px-3 py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900" />
                        <button onClick={() => setEditing(null)} className="px-3.5 py-2.5 rounded-lg text-sm font-medium bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-100">Cancelar</button>
                        <button onClick={rename} disabled={busy} className="px-3.5 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-semibold disabled:opacity-50">Salvar</button>
                      </div>
                    ) : (
                      <>
                        <button
                          onClick={() => (s ? onOpenSales(r) : toast('Este caixa ainda não foi aberto'))}
                          className={`w-full text-left p-4 flex items-start gap-3 hover:bg-gray-50 dark:hover:bg-gray-700/40 rounded-t-xl ${r.active ? '' : 'opacity-60'}`}
                        >
                          <span className={`mt-0.5 w-10 h-10 shrink-0 rounded-xl flex items-center justify-center ${isOpen ? 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300' : 'bg-gray-100 text-gray-500 dark:bg-gray-700'}`}>
                            <FiMonitor size={20} />
                          </span>
                          <span className="flex-1 min-w-0">
                            <span className="flex items-center gap-2 flex-wrap">
                              <span className="text-lg font-semibold text-gray-900 dark:text-white">{r.name}</span>
                              {mine && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-green-600 text-white">Este aparelho</span>}
                              {!r.active && <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-gray-200 dark:bg-gray-700">Desativado</span>}
                            </span>
                            <span className="block text-sm text-gray-600 dark:text-gray-300 mt-0.5">
                              {isOpen ? <>Aberto por <b>{s.operatorName}</b> às {hm(s.openedAt)}</>
                                : s ? `Fechado · último fechamento ${dm(s.closedAt || s.openedAt)}`
                                  : 'Nunca aberto'}
                            </span>
                            {s && (
                              <span className="block text-sm mt-1">
                                <b className="tabular-nums">{s.salesCount}</b> {s.salesCount === 1 ? 'venda' : 'vendas'} · <b className="tabular-nums">{brl(s.salesTotal)}</b>
                                <span className="text-gray-400"> {isOpen ? 'neste caixa aberto' : 'no último caixa'}</span>
                              </span>
                            )}
                          </span>
                          {s && <FiChevronRight className="mt-3 shrink-0 text-gray-400" />}
                        </button>
                        <div className="flex justify-end gap-2 px-3 pb-3">
                          <button onClick={() => setEditing({ id: r.id, name: r.name })} className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-100"><FiEdit2 size={14} /> Renomear</button>
                          {r.active ? (
                            <button onClick={() => toggle(r)} disabled={busy} className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg text-sm font-medium disabled:opacity-50 bg-amber-100 hover:bg-amber-200 text-amber-900 dark:bg-amber-900/40 dark:hover:bg-amber-900/60 dark:text-amber-100"><FiPower size={14} /> Desativar</button>
                          ) : (
                            <button onClick={() => toggle(r)} disabled={busy} className="flex items-center gap-1.5 px-5 py-2 rounded-lg text-sm font-semibold disabled:opacity-50 bg-green-600 hover:bg-green-700 text-white shadow-sm"><FiPower size={14} /> Ativar</button>
                          )}
                        </div>
                      </>
                    )}
                  </div>
                )
              })}
            </div>
          )}
        </div>

        {/* Rodapé: novo caixa */}
        <div className="shrink-0 px-4 md:px-8 py-3 md:py-4 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
          {adding ? (
            <form onSubmit={add} className="flex gap-2 md:gap-3">
              <input autoFocus value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nome do caixa (ex.: Caixa 02, Balcão)" maxLength={60}
                aria-label="Nome do novo caixa" className="flex-1 min-w-0 px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-base" />
              <button type="button" onClick={() => setAdding(false)} className="px-5 py-3 rounded-xl font-medium bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-100">Cancelar</button>
              <button type="submit" disabled={busy} className="px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">Salvar</button>
            </form>
          ) : (
            <div className="flex justify-end">
              <button onClick={() => setAdding(true)} className="flex-1 md:flex-none flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold">
                <FiPlus size={20} /> Novo caixa
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
    {passwordEl}
    </>
  )
}
