import { useState, useEffect, useCallback, useRef } from 'react'

// Vendas feitas sem internet: ficam guardadas no aparelho e são enviadas quando a conexão volta.
// Cada venda tem o id gerado no PDV (clientId); o servidor ignora reenvios, então nunca duplica.

const queueKey = (userId) => `pdv.queue.${userId}`

export function readQueue(userId) {
  try {
    const list = JSON.parse(localStorage.getItem(queueKey(userId)))
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

function writeQueue(userId, list) {
  localStorage.setItem(queueKey(userId), JSON.stringify(list)) // erro de espaço sobe para quem chamou
}

export function enqueueSale(userId, payload, meta = {}) {
  const list = readQueue(userId)
  if (list.some((q) => q.clientId === payload.clientId)) return list
  const next = [...list, { clientId: payload.clientId, payload, meta, status: 'PENDING', error: null, queuedAt: new Date().toISOString() }]
  writeQueue(userId, next)
  return next
}

export function discardQueued(userId, clientId) {
  const next = readQueue(userId).filter((q) => q.clientId !== clientId)
  writeQueue(userId, next)
  return next
}

// Envia as pendentes em ordem. Para na primeira falha de rede; erro do servidor (4xx) marca a venda para conferência.
export async function flushQueue(userId, post) {
  let sent = 0
  for (const item of readQueue(userId)) {
    if (item.status !== 'PENDING') continue
    try {
      await post(item.payload)
      writeQueue(userId, readQueue(userId).filter((q) => q.clientId !== item.clientId))
      sent++
    } catch (err) {
      if (!err.response || err.response.status >= 500) break // sem internet ou servidor fora: tenta depois
      writeQueue(userId, readQueue(userId).map((q) => (q.clientId === item.clientId
        ? { ...q, status: 'FAILED', error: err.response.data?.error || 'Venda recusada pelo servidor' }
        : q)))
    }
  }
  return sent
}

// Sincronização automática: ao abrir, quando a internet volta e a cada 30 segundos
export function usePdvSync(userId, post, onSent) {
  const [queue, setQueue] = useState(() => (userId ? readQueue(userId) : []))
  const [syncing, setSyncing] = useState(false)
  const busy = useRef(false)
  const postRef = useRef(post)
  const onSentRef = useRef(onSent)
  postRef.current = post
  onSentRef.current = onSent

  const refresh = useCallback(() => { if (userId) setQueue(readQueue(userId)) }, [userId])

  const syncNow = useCallback(async () => {
    if (!userId || busy.current || !navigator.onLine) return 0
    if (!readQueue(userId).some((q) => q.status === 'PENDING')) return 0
    busy.current = true
    setSyncing(true)
    try {
      const sent = await flushQueue(userId, (payload) => postRef.current(payload))
      if (sent) onSentRef.current?.(sent)
      return sent
    } finally {
      busy.current = false
      setSyncing(false)
      setQueue(readQueue(userId))
    }
  }, [userId])

  useEffect(() => {
    if (!userId) return undefined
    refresh()
    syncNow()
    const onOnline = () => syncNow()
    const onStorage = (e) => { if (e.key === queueKey(userId)) refresh() } // outra aba do PDV
    window.addEventListener('online', onOnline)
    window.addEventListener('storage', onStorage)
    const t = setInterval(syncNow, 30000)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('storage', onStorage)
      clearInterval(t)
    }
  }, [userId, refresh, syncNow])

  return {
    queue,
    pending: queue.filter((q) => q.status === 'PENDING').length,
    failed: queue.filter((q) => q.status === 'FAILED').length,
    syncing,
    syncNow,
    refresh,
    enqueue: (payload, meta) => setQueue(enqueueSale(userId, payload, meta)),
    discard: (clientId) => setQueue(discardQueued(userId, clientId)),
  }
}
