import { describe, it, expect } from 'vitest'
import { parseEmbedding, parseImageDataUrl } from './pdv-vision.service.js'

describe('parseEmbedding', () => {
  it('aceita vetor e arredonda a 4 casas', () => {
    const raw = Array.from({ length: 1024 }, (_, i) => (i % 2 ? 0.123456 : -0.5))
    const { value, error } = parseEmbedding(raw)
    expect(error).toBeUndefined()
    expect(value).toHaveLength(1024)
    expect(value[0]).toBe(-0.5)
    expect(value[1]).toBe(0.1235)
  })

  it('recusa formato errado', () => {
    expect(parseEmbedding('abc').error).toBeTruthy()
    expect(parseEmbedding([0.1, 0.2]).error).toBeTruthy() // curto demais
    expect(parseEmbedding(Array(100).fill(2)).error).toBeTruthy() // fora de -1..1
    expect(parseEmbedding([...Array(99).fill(0), 'x']).error).toBeTruthy()
  })
})

describe('parseImageDataUrl', () => {
  it('lê JPEG em base64', () => {
    const b64 = Buffer.from('foto de teste').toString('base64')
    const { value } = parseImageDataUrl(`data:image/jpeg;base64,${b64}`)
    expect(value.mimetype).toBe('image/jpeg')
    expect(value.buffer.toString()).toBe('foto de teste')
  })

  it('recusa outros tipos e foto grande', () => {
    expect(parseImageDataUrl('data:image/gif;base64,AAAA').error).toBeTruthy()
    expect(parseImageDataUrl('http://x/foto.jpg').error).toBeTruthy()
    const big = Buffer.alloc(2 * 1024 * 1024 + 10).toString('base64')
    expect(parseImageDataUrl(`data:image/jpeg;base64,${big}`).error).toMatch(/grande/)
  })
})
