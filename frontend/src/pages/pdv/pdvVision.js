// Leitor por imagem (prova de conceito).
// Cada foto vira uma "assinatura" (vetor de 1024 números) calculada no próprio aparelho pelo
// MediaPipe Image Embedder (MobileNet V3). Reconhecer = comparar a assinatura da câmera com as
// das fotos cadastradas e pegar as mais parecidas (similaridade de cosseno).

// O motor (.wasm) vai junto com o app; o modelo vem do Google na primeira vez e fica no cache do navegador.
const MODEL_URL = 'https://storage.googleapis.com/mediapipe-models/image_embedder/mobilenet_v3_small/float32/1/mobilenet_v3_small.tflite'

// Limites de semelhança (0 a 1). Ajustáveis depois dos testes com os produtos reais.
export const VISION = {
  MIN_SCORE: 0.55, // abaixo disso nem sugere
  AUTO_SCORE: 0.86, // a partir disso, com folga para o 2º, escolhe sozinho
  AUTO_MARGIN: 0.06,
  CROP: 512, // tamanho da foto guardada (quadrado do centro)
}

let embedderPromise = null
export function loadEmbedder() {
  if (!embedderPromise) {
    embedderPromise = Promise.all([
      import('@mediapipe/tasks-vision'),
      import('@mediapipe/tasks-vision/vision_wasm_internal.js?url'),
      import('@mediapipe/tasks-vision/vision_wasm_internal.wasm?url'),
    ])
      .then(([mp, loader, wasm]) => mp.ImageEmbedder.createFromOptions(
        { wasmLoaderPath: loader.default, wasmBinaryPath: wasm.default },
        {
          baseOptions: { modelAssetPath: MODEL_URL, delegate: 'CPU' },
          runningMode: 'IMAGE',
          l2Normalize: true,
          quantize: false,
        },
      ))
      .catch((err) => { embedderPromise = null; throw err })
  }
  return embedderPromise
}

// Quadrado do centro da imagem (vídeo, foto ou canvas), no tamanho pedido
export function squareCrop(source, size = VISION.CROP) {
  const sw = source.videoWidth || source.naturalWidth || source.width
  const sh = source.videoHeight || source.naturalHeight || source.height
  const side = Math.min(sw, sh)
  const canvas = document.createElement('canvas')
  canvas.width = size
  canvas.height = size
  canvas.getContext('2d').drawImage(source, (sw - side) / 2, (sh - side) / 2, side, side, 0, 0, size, size)
  return canvas
}

export async function embed(canvas) {
  const embedder = await loadEmbedder()
  const result = embedder.embed(canvas)
  return Array.from(result.embeddings[0].floatEmbedding)
}

// Foto para guardar no cadastro: recorte quadrado + assinatura
export async function photoFrom(source) {
  const canvas = squareCrop(source)
  const embedding = await embed(canvas)
  return { dataUrl: canvas.toDataURL('image/jpeg', 0.85), embedding }
}

function dot(a, b) {
  let s = 0
  const n = Math.min(a.length, b.length)
  for (let i = 0; i < n; i++) s += a[i] * b[i]
  return s
}

// Índice vindo do servidor ([{ productId, vectors }]) junto com os produtos do PDV
export function buildIndex(rows, products) {
  const byId = new Map(products.map((p) => [p.id, p]))
  return rows
    .filter((r) => byId.has(r.productId) && r.vectors?.length)
    .map((r) => ({ product: byId.get(r.productId), vectors: r.vectors.map((v) => Float32Array.from(v)) }))
}

// Os mais parecidos: nota de cada produto = a maior entre as suas fotos
export function rankMatches(vector, index, top = 3) {
  return index
    .map(({ product, vectors }) => ({ product, score: Math.max(...vectors.map((v) => dot(vector, v))) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, top)
}

// Decide se dá para escolher sozinho: nota alta e folga sobre o segundo
export function confidentPick(matches) {
  const [first, second] = matches
  if (!first || first.score < VISION.AUTO_SCORE) return null
  if (second && first.score - second.score < VISION.AUTO_MARGIN) return null
  return first.product
}
