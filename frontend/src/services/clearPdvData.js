// Apaga do aparelho as cópias que o PDV guarda para funcionar sem internet (vendas, pedidos com nome e
// endereço de clientes, log, produtos e o caixa aberto). Chamado ao sair da conta e quando o login expira.
// A fila de vendas feitas sem internet (pdv.queue.*) NÃO é apagada: são vendas ainda não enviadas.
const PREFIXES = ['pdv.cache.', 'pdv.session.', 'pdv.catalog.']

export function clearPdvData() {
  try {
    const keys = []
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i)
      if (k && PREFIXES.some((p) => k.startsWith(p))) keys.push(k)
    }
    keys.forEach((k) => localStorage.removeItem(k))
  } catch { /* navegador sem localStorage */ }
}
