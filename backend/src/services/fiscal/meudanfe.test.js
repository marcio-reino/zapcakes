import { describe, it, expect } from 'vitest'
import { createMeuDanfeClient } from './meudanfe.js'

const KEY = '35240112345678000195550010000012341000012340'

// fetch falso: responde na ordem da fila e guarda as chamadas
function fakeFetch(responses) {
  const calls = []
  const fn = async (url, opts) => {
    calls.push({ url, method: opts.method, apiKey: opts.headers['Api-Key'] })
    const next = responses.shift()
    if (!next) throw new Error('chamada a mais')
    return { status: next.status, json: async () => next.body ?? null }
  }
  return { fn, calls }
}

const noSleep = async () => {}

describe('Meu Danfe', () => {
  it('sem Api-Key não há cliente', () => {
    expect(createMeuDanfeClient({ apiKey: '' })).toBeNull()
  })

  it('nota já na conta: baixa direto, sem nova busca (grátis)', async () => {
    const { fn, calls } = fakeFetch([{ status: 200, body: { data: '<nfeProc/>' } }])
    const client = createMeuDanfeClient({ apiKey: 'k', fetchImpl: fn, sleep: noSleep })
    expect(await client.downloadNfeXml(KEY)).toEqual({ xml: '<nfeProc/>', charged: false })
    expect(calls).toEqual([{ url: `https://api.meudanfe.com.br/v2/fd/get/xml/${KEY}`, method: 'GET', apiKey: 'k' }])
  })

  it('nota nova: pede a busca, acompanha o status e baixa o XML', async () => {
    const { fn, calls } = fakeFetch([
      { status: 404 },
      { status: 200, body: { status: 'WAITING' } },
      { status: 200, body: { status: 'SEARCHING' } },
      { status: 200, body: { status: 'OK' } },
      { status: 200, body: { data: '<nfeProc>ok</nfeProc>' } },
    ])
    const sleeps = []
    const client = createMeuDanfeClient({ apiKey: 'k', fetchImpl: fn, sleep: async (ms) => sleeps.push(ms) })
    expect(await client.downloadNfeXml(KEY)).toEqual({ xml: '<nfeProc>ok</nfeProc>', charged: true })
    expect(calls.map((c) => c.method)).toEqual(['GET', 'PUT', 'PUT', 'PUT', 'GET'])
    expect(calls[1].url).toBe(`https://api.meudanfe.com.br/v2/fd/add/${KEY}`)
    // pausa de pelo menos 1 s antes de cada nova chamada da mesma chave
    expect(sleeps.length).toBe(4)
    expect(sleeps.every((ms) => ms >= 1000)).toBe(true)
  })

  it('nota não encontrada e falha na busca', async () => {
    let f = fakeFetch([{ status: 404 }, { status: 200, body: { status: 'NOT_FOUND' } }])
    let client = createMeuDanfeClient({ apiKey: 'k', fetchImpl: f.fn, sleep: noSleep })
    await expect(client.downloadNfeXml(KEY)).rejects.toMatchObject({ statusCode: 404, code: 'NOT_FOUND' })

    f = fakeFetch([{ status: 404 }, { status: 200, body: { status: 'ERROR' } }])
    client = createMeuDanfeClient({ apiKey: 'k', fetchImpl: f.fn, sleep: noSleep })
    await expect(client.downloadNfeXml(KEY)).rejects.toMatchObject({ code: 'SEARCH_ERROR' })
  })

  it('para de consultar depois do limite de tentativas', async () => {
    const pending = Array.from({ length: 20 }, () => ({ status: 200, body: { status: 'SEARCHING' } }))
    const { fn, calls } = fakeFetch([{ status: 404 }, ...pending])
    const client = createMeuDanfeClient({ apiKey: 'k', fetchImpl: fn, sleep: noSleep })
    await expect(client.downloadNfeXml(KEY)).rejects.toMatchObject({ statusCode: 504, code: 'PENDING' })
    expect(calls.length).toBe(13) // 1 GET + 12 consultas de status
  })

  it('erros do serviço viram mensagens claras', async () => {
    for (const [status, code] of [[402, 'NO_BALANCE'], [401, 'AUTH'], [403, 'AUTH'], [500, 'UNAVAILABLE']]) {
      const { fn } = fakeFetch([{ status: 404 }, { status }])
      const client = createMeuDanfeClient({ apiKey: 'k', fetchImpl: fn, sleep: noSleep })
      await expect(client.downloadNfeXml(KEY)).rejects.toMatchObject({ code })
    }
  })

  it('cliques repetidos na mesma chave usam a mesma busca', async () => {
    const { fn, calls } = fakeFetch([{ status: 200, body: { data: '<x/>' } }])
    const client = createMeuDanfeClient({ apiKey: 'k', fetchImpl: fn, sleep: noSleep })
    const [a, b] = await Promise.all([client.downloadNfeXml(KEY), client.downloadNfeXml(KEY)])
    expect(a).toEqual(b)
    expect(calls.length).toBe(1)
  })

  it('sem conexão com o serviço', async () => {
    const client = createMeuDanfeClient({ apiKey: 'k', fetchImpl: async () => { throw new Error('ECONNRESET') }, sleep: noSleep })
    await expect(client.downloadNfeXml(KEY)).rejects.toMatchObject({ statusCode: 502, code: 'UNAVAILABLE' })
  })
})
