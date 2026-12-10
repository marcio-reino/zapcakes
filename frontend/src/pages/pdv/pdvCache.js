// Cópias guardadas no aparelho para o PDV funcionar sem internet (Caixas, Movimentação do caixa e Log).
// Cada leitura com internet atualiza a cópia; sem internet, a tela usa a última cópia e mostra de quando ela é.
import api from '../../services/api.js'

let userId = 'anon'
export function setCacheUser(id) { userId = id || 'anon' }

const keyOf = (name) => `pdv.cache.${userId}.${name}`

export function cacheSet(name, data) {
  try { localStorage.setItem(keyOf(name), JSON.stringify({ at: Date.now(), data })) } catch { /* sem espaço: segue sem cópia */ }
  if (/^(sales|session)\./.test(name)) pruneOld(name.split('.')[0])
}

// Cópias por caixa (vendas e movimentação): fica só a dos 5 caixas mais recentes, para não acumular dados no aparelho
const KEEP = 5
function pruneOld(kind) {
  try {
    const prefix = keyOf(`${kind}.`)
    const found = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && k.startsWith(prefix)) found.push({ k, at: JSON.parse(localStorage.getItem(k))?.at || 0 })
    }
    found.sort((a, b) => b.at - a.at).slice(KEEP).forEach(({ k }) => localStorage.removeItem(k))
  } catch { /* cópia com defeito: fica como está */ }
}

export function cacheGet(name) {
  try { return JSON.parse(localStorage.getItem(keyOf(name))) } catch { return null }
}

// GET com cópia: com internet devolve { data, offline: false }; sem resposta do servidor, a cópia { data, at, offline: true }.
// Erro de verdade do servidor (4xx) não usa a cópia.
export async function cachedGet(name, url, params) {
  try {
    if (!navigator.onLine) throw Object.assign(new Error('sem internet'), { response: undefined })
    // Internet ruim não deixa a tela esperando: em 8 s usa a cópia
    const { data } = await api.get(url, { params, timeout: 8000 })
    cacheSet(name, data)
    return { data, at: Date.now(), offline: false }
  } catch (err) {
    if (err.response && err.response.status < 500) throw err
    const c = cacheGet(name)
    if (c) return { data: c.data, at: c.at, offline: true }
    throw err
  }
}

// Mostra a cópia na hora e atualiza por trás. `apply({ data, at, offline })` é chamado com a cópia (offline: false,
// ainda tentando), depois com os dados novos ou, sem resposta do servidor, de novo com a cópia e offline: true.
// Tablet no Wi-Fi sem internet "acha" que está online: sem isso a tela esperaria o tempo limite para mostrar algo.
export async function showCachedThenFetch(name, url, params, apply) {
  const copy = cacheGet(name)
  if (copy) apply({ data: copy.data, at: copy.at, offline: false })
  try {
    const fresh = await cachedGet(name, url, params)
    apply(fresh)
    return fresh
  } catch (err) {
    if (copy) { apply({ data: copy.data, at: copy.at, offline: true }); return null }
    throw err
  }
}

export const cacheTime =(at) => (at ? new Date(at).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '')

// Baixa de tempos em tempos o que o PDV precisa ver sem internet
export async function refreshOfflineCopies(sessionId) {
  const jobs = [
    cachedGet('registers', '/pdv/registers'),
    cachedGet('logs.recent', '/pdv/logs', { limit: 20 }),
    cachedGet('orders', '/pdv/orders'),
  ]
  if (sessionId) {
    jobs.push(cachedGet(`sales.${sessionId}`, `/pdv/session/${sessionId}/sales`))
    jobs.push(cachedGet(`session.${sessionId}`, `/pdv/session/${sessionId}`))
  }
  await Promise.allSettled(jobs)
}
