// Download do XML da NF-e pela chave de acesso usando a API v2 do Meu Danfe (https://meudanfe.com.br/api).
// - Busca nova de NF-e custa R$ 0,03; baixar de novo uma nota que já está na conta não é cobrado.
// - A API bloqueia a conta se a mesma chave for consultada várias vezes em menos de 1 segundo:
//   por isso há sempre uma pausa entre as chamadas e só uma busca por chave ao mesmo tempo.
// - Só NF-e (modelo 55); NFC-e não é buscada na Receita por esse serviço.
// A Api-Key fica só no .env do servidor (MEUDANFE_API_KEY), nunca no código nem no navegador.

const BASE_URL = 'https://api.meudanfe.com.br/v2'
const GAP_MS = 1200 // pausa mínima entre chamadas da mesma chave
const MAX_STATUS_CHECKS = 12 // ~15 s esperando a Receita responder
const REQUEST_TIMEOUT_MS = 20000

const httpError = (statusCode, message, code) => Object.assign(new Error(message), { statusCode, code })

// Erros HTTP do serviço → mensagem para quem está no caixa
function serviceError(status) {
  if (status === 400) return httpError(400, 'O serviço de download recusou a chave de acesso. Confira os números.', 'INVALID_KEY')
  if (status === 401 || status === 403) return httpError(502, 'A chave do serviço de download de notas está inválida ou foi trocada. Avise o suporte.', 'AUTH')
  if (status === 402) return httpError(402, 'Acabou o saldo do serviço de download de notas. Use o XML ou lance à mão.', 'NO_BALANCE')
  if (status === 429) return httpError(429, 'Muitas consultas seguidas. Aguarde um minuto e tente de novo.', 'RATE_LIMIT')
  return httpError(502, 'O serviço de download de notas não respondeu. Tente de novo ou use o XML.', 'UNAVAILABLE')
}

export function createMeuDanfeClient({ apiKey, fetchImpl = globalThis.fetch, sleep = (ms) => new Promise((r) => setTimeout(r, ms)), baseUrl = BASE_URL } = {}) {
  if (!apiKey) return null
  const inFlight = new Map()

  async function call(method, path) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS)
    try {
      const res = await fetchImpl(`${baseUrl}${path}`, {
        method,
        headers: { 'Api-Key': apiKey, Accept: 'application/json' },
        signal: controller.signal,
      })
      let body = null
      try { body = await res.json() } catch { body = null }
      return { status: res.status, body }
    } catch {
      throw httpError(502, 'Não foi possível falar com o serviço de download de notas. Tente de novo ou use o XML.', 'UNAVAILABLE')
    } finally {
      clearTimeout(timer)
    }
  }

  async function getXml(key) {
    const { status, body } = await call('GET', `/fd/get/xml/${key}`)
    if (status === 404) return null
    if (status !== 200) throw serviceError(status)
    const xml = body?.data
    if (!xml || typeof xml !== 'string') throw httpError(502, 'O serviço de download devolveu a nota sem o XML. Tente de novo ou use o XML.', 'EMPTY')
    return xml
  }

  async function download(key) {
    // 1) Já está na conta do serviço? Baixar de novo é grátis.
    const existing = await getXml(key)
    if (existing) return { xml: existing, charged: false }

    // 2) Pede a busca na Receita e acompanha o status pelo mesmo endpoint
    let status = null
    for (let i = 0; i < MAX_STATUS_CHECKS; i++) {
      await sleep(GAP_MS)
      const res = await call('PUT', `/fd/add/${key}`)
      if (res.status !== 200) throw serviceError(res.status)
      status = res.body?.status
      if (status === 'OK') break
      if (status === 'NOT_FOUND') throw httpError(404, 'A Receita não encontrou esta nota. Confira a chave ou use o XML do fornecedor.', 'NOT_FOUND')
      if (status === 'ERROR') throw httpError(502, 'A consulta da nota falhou. Tente de novo mais tarde ou use o XML.', 'SEARCH_ERROR')
    }
    if (status !== 'OK') throw httpError(504, 'A Receita está demorando para responder. Tente baixar de novo em alguns instantes.', 'PENDING')

    // 3) Baixa o XML que ficou guardado na conta
    await sleep(GAP_MS)
    const xml = await getXml(key)
    if (!xml) throw httpError(502, 'A nota foi encontrada, mas o XML ainda não ficou disponível. Tente de novo em instantes.', 'EMPTY')
    return { xml, charged: true }
  }

  return {
    name: 'Meu Danfe',
    // Uma busca por chave de cada vez (cliques repetidos esperam a mesma resposta)
    downloadNfeXml(key) {
      if (inFlight.has(key)) return inFlight.get(key)
      const p = download(key).finally(() => inFlight.delete(key))
      inFlight.set(key, p)
      return p
    },
  }
}

let cached
export function getInvoiceDownloader() {
  if (cached === undefined) cached = createMeuDanfeClient({ apiKey: process.env.MEUDANFE_API_KEY?.trim() })
  return cached
}
