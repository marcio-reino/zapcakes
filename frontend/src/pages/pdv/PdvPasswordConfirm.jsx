import { useState, useEffect, useCallback, useRef } from 'react'
import toast from 'react-hot-toast'
import { FiLock, FiEye, FiEyeOff } from 'react-icons/fi'

// Confirmação com a senha de acesso (a mesma do login) antes de editar/remover caixas e operadores.
// const [passwordEl, askPassword] = usePasswordConfirm()
// const ok = await askPassword({ title, description, confirmLabel, danger, action: (password) => api.put(..., { password }) })
// A janela fica aberta enquanto a senha estiver errada; outro erro do servidor vira aviso e fecha.

export function usePasswordConfirm() {
  const [req, setReq] = useState(null)
  const ask = useCallback((opts) => new Promise((resolve) => setReq({ ...opts, resolve })), [])
  const el = req && (
    <PasswordConfirmModal
      {...req}
      onDone={(ok) => { req.resolve(ok); setReq(null) }}
    />
  )
  return [el, ask]
}

function PasswordConfirmModal({ title, description, confirmLabel = 'Confirmar', danger = false, action, onDone }) {
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const inputRef = useRef(null)

  // Esc fecha só esta janela (captura antes das janelas de baixo e dos atalhos do PDV)
  useEffect(() => {
    function onKey(e) {
      if (e.key !== 'Escape') return
      e.stopPropagation()
      e.preventDefault()
      if (!busy) onDone(false)
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [busy, onDone])

  useEffect(() => { inputRef.current?.focus() }, [])

  async function submit(e) {
    e.preventDefault()
    if (busy) return
    if (!password) { setError('Digite a senha de acesso'); inputRef.current?.focus(); return }
    setBusy(true)
    setError('')
    try {
      await action(password)
      onDone(true)
    } catch (err) {
      const data = err.response?.data
      if (data?.code === 'ACCESS_PASSWORD') {
        setError(data.error || 'Senha incorreta')
        setPassword('')
        setBusy(false)
        setTimeout(() => inputRef.current?.focus(), 0)
        return
      }
      toast.error(data?.error || 'Não foi possível salvar')
      onDone(false)
    }
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/60 p-4 animate-fadeIn" onKeyDown={(e) => e.stopPropagation()}>
      <form onSubmit={submit} className="w-full max-w-sm bg-white dark:bg-gray-800 rounded-2xl shadow-2xl p-5 md:p-6" role="dialog" aria-label={title}>
        <div className="flex items-center gap-3">
          <span className={`w-11 h-11 rounded-full flex items-center justify-center shrink-0 ${danger ? 'bg-red-100 text-red-600 dark:bg-red-900/40 dark:text-red-300' : 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300'}`}>
            <FiLock size={20} />
          </span>
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">{title}</h2>
        </div>
        {description && <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">{description}</p>}

        <label htmlFor="pdv-access-password" className="block mt-4 text-sm font-medium text-gray-700 dark:text-gray-200">Senha de acesso</label>
        <div className="relative mt-1">
          <input
            id="pdv-access-password"
            ref={inputRef}
            type={show ? 'text' : 'password'}
            autoComplete="current-password"
            value={password}
            onChange={(e) => { setPassword(e.target.value); if (error) setError('') }}
            className={`w-full pl-4 pr-12 py-3 rounded-xl border bg-white dark:bg-gray-900 text-base focus:outline-none focus:ring-2 ${error ? 'border-red-500 focus:ring-red-500' : 'border-gray-300 dark:border-gray-600 focus:ring-green-600'}`}
            aria-invalid={!!error}
            aria-describedby={error ? 'pdv-access-password-error' : undefined}
          />
          <button type="button" onClick={() => setShow((s) => !s)} className="absolute right-2 top-1/2 -translate-y-1/2 p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label={show ? 'Esconder senha' : 'Mostrar senha'}>
            {show ? <FiEyeOff /> : <FiEye />}
          </button>
        </div>
        {error && <p id="pdv-access-password-error" className="mt-2 text-sm text-red-600 dark:text-red-400">{error}</p>}
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">A mesma senha usada para entrar no ZapCakes.</p>

        <div className="mt-5 flex gap-2">
          <button type="button" onClick={() => onDone(false)} disabled={busy} className="flex-1 py-3 rounded-xl font-medium bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-100 disabled:opacity-50">Cancelar</button>
          <button type="submit" disabled={busy} className={`flex-1 py-3 rounded-xl font-semibold text-white disabled:opacity-50 ${danger ? 'bg-red-600 hover:bg-red-700' : 'bg-green-600 hover:bg-green-700'}`}>
            {busy ? 'Conferindo…' : confirmLabel}
          </button>
        </div>
      </form>
    </div>
  )
}
