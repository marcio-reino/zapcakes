// Fotos de reconhecimento do produto (prova de conceito do leitor por imagem).
// A "assinatura" (embedding) é calculada no navegador pelo mesmo modelo que a câmera do PDV usa;
// aqui só conferimos o formato e guardamos.

export const MAX_VISION_IMAGES = 3
const MIN_DIM = 64
const MAX_DIM = 2048
const MAX_IMAGE_BYTES = 2 * 1024 * 1024

// Lista de números finitos (vetor normalizado, valores entre -1 e 1), arredondada a 4 casas para ocupar menos
export function parseEmbedding(raw) {
  if (!Array.isArray(raw) || raw.length < MIN_DIM || raw.length > MAX_DIM) return { error: 'Assinatura da imagem inválida' }
  const out = new Array(raw.length)
  for (let i = 0; i < raw.length; i++) {
    const v = Number(raw[i])
    if (!Number.isFinite(v) || v < -1.0001 || v > 1.0001) return { error: 'Assinatura da imagem inválida' }
    out[i] = Math.round(v * 10000) / 10000
  }
  return { value: out }
}

// "data:image/jpeg;base64,..." → { buffer, mimetype }
export function parseImageDataUrl(raw) {
  const m = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=]+)$/.exec(String(raw || ''))
  if (!m) return { error: 'Foto inválida (use JPG, PNG ou WebP)' }
  const buffer = Buffer.from(m[2], 'base64')
  if (!buffer.length) return { error: 'Foto vazia' }
  if (buffer.length > MAX_IMAGE_BYTES) return { error: 'Foto grande demais (máximo 2 MB)' }
  return { value: { buffer, mimetype: m[1] } }
}
