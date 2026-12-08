import { useState, useEffect, useRef } from 'react'
import { FiX, FiCheckCircle, FiZap, FiCameraOff, FiMinus, FiPlus, FiImage } from 'react-icons/fi'
import { loadEmbedder, embed, squareCrop, rankMatches, confidentPick, VISION } from './pdvVision.js'

// ---------------------------------------------------------------------------
// Leitura pela câmera (webcam no PC, câmera traseira no celular/tablet).
// Usa o ZXing, que roda no próprio navegador e funciona offline.
// ---------------------------------------------------------------------------
const CAMERA_KEY = 'pdv.cameraId'

function readSavedCamera() {
  try { return localStorage.getItem(CAMERA_KEY) || '' } catch { return '' }
}

function saveCamera(id) {
  try { localStorage.setItem(CAMERA_KEY, id) } catch { /* sem armazenamento */ }
}

// Bipe curto para confirmar a leitura (o mesmo retorno que o leitor USB dá)
function beep() {
  try {
    const ctx = new (window.AudioContext || window.webkitAudioContext)()
    const osc = ctx.createOscillator()
    const gain = ctx.createGain()
    osc.frequency.value = 1800
    gain.gain.value = 0.15
    osc.connect(gain).connect(ctx.destination)
    osc.start()
    osc.stop(ctx.currentTime + 0.12)
    osc.onended = () => ctx.close()
  } catch { /* sem áudio */ }
  try { navigator.vibrate?.(80) } catch { /* sem vibração */ }
}

function cameraErrorMessage(err) {
  if (!window.isSecureContext) return 'A câmera só funciona em página segura (https ou localhost).'
  if (!navigator.mediaDevices?.getUserMedia) return 'Este navegador não dá acesso à câmera.'
  switch (err?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return 'Permissão da câmera negada. Libere a câmera no cadeado da barra de endereço e tente de novo.'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return 'Nenhuma câmera encontrada. Conecte uma webcam e tente de novo.'
    case 'ReaderLoadError':
      return 'Não foi possível carregar o leitor de código. Recarregue a página e tente de novo.'
    case 'NotReadableError':
      return 'A câmera está em uso por outro programa. Feche-o e tente de novo.'
    default:
      return 'Não foi possível abrir a câmera.'
  }
}

const corner = 'absolute w-8 h-8 border-green-400'

// Decodificador zxing-cpp em WebAssembly. O .wasm vai junto com o app (nada de CDN), então funciona offline.
const READER_OPTIONS = {
  formats: ['EAN13', 'EAN8', 'UPCA', 'UPCE', 'Code128', 'QRCode'],
  tryHarder: true,
  tryRotate: true,
  tryInvert: false,
  maxNumberOfSymbols: 1,
}

let readerPromise = null
function loadReader() {
  if (!readerPromise) {
    readerPromise = Promise.all([import('zxing-wasm/reader'), import('zxing-wasm/reader/zxing_reader.wasm?url')])
      .then(([mod, wasm]) => {
        mod.prepareZXingModule({
          overrides: { locateFile: (path, prefix) => (path.endsWith('.wasm') ? wasm.default : prefix + path) },
        })
        return mod.readBarcodes
      })
      .catch((err) => { readerPromise = null; throw err })
  }
  return readerPromise
}

// Realce de nitidez na horizontal (máscara de nitidez em tons de cinza).
// Webcam perto do código fica desfocada e as barras finas somem; o realce devolve as bordas.
function sharpen(img, amount, radius) {
  const { width: w, height: h, data: d } = img
  const gray = new Float32Array(w * h)
  for (let i = 0; i < w * h; i++) gray[i] = 0.299 * d[i * 4] + 0.587 * d[i * 4 + 1] + 0.114 * d[i * 4 + 2]
  const out = new ImageData(w, h)
  const o = out.data
  const n = 2 * radius + 1
  for (let y = 0; y < h; y++) {
    const row = y * w
    let sum = 0
    for (let x = -radius; x <= radius; x++) sum += gray[row + Math.min(w - 1, Math.max(0, x))]
    for (let x = 0; x < w; x++) {
      const v = gray[row + x]
      let val = v + amount * (v - sum / n)
      val = val < 0 ? 0 : val > 255 ? 255 : val
      const j = (row + x) * 4
      o[j] = o[j + 1] = o[j + 2] = val
      o[j + 3] = 255
      sum += gray[row + Math.min(w - 1, x + radius + 1)] - gray[row + Math.max(0, x - radius)]
    }
  }
  return out
}

// Cada tentativa usa uma variação da imagem; juntas cobrem imagem nítida, levemente e bem desfocada
const VARIANTS = [
  { sharpen: [3, 3], binarizer: 'LocalAverage' },
  { sharpen: null, binarizer: 'LocalAverage' },
  { sharpen: [6, 4], binarizer: 'LocalAverage' },
  { sharpen: [3, 3], binarizer: 'GlobalHistogram' },
]

// Códigos curtos (EAN-8/UPC-E) erram mais com webcam: pedem uma confirmação a mais
const confirmationsFor = (code) => (code.length >= 12 ? 2 : 3)

// Leitor por imagem: a câmera intercala a cada 1 segundo — 1 s lendo código de barras, 1 s lendo pela imagem.
// Só o modo que aparece na tela é processado. Sem fotos cadastradas (ou sem o modelo), fica só no código.
const SWITCH_MS = 1000

// vision (opcional): { load: () => Promise<índice>, onPick: (produto) => void }
export function CameraOverlay({ onClose, onDetect, vision = null }) {
  const videoRef = useRef(null)
  const trackRef = useRef(null)
  const doneRef = useRef(false)
  const onDetectRef = useRef(onDetect)
  onDetectRef.current = onDetect

  const [status, setStatus] = useState('starting') // starting | scanning | error
  const [error, setError] = useState('')
  const [devices, setDevices] = useState([])
  const [deviceId, setDeviceId] = useState(readSavedCamera)
  const [torch, setTorch] = useState(null) // null = sem lanterna; true/false = ligada/desligada
  const [detected, setDetected] = useState('')
  const [retry, setRetry] = useState(0)
  const [seen, setSeen] = useState(false) // código visto, mas ainda ilegível
  const [info, setInfo] = useState('') // resolução da câmera
  const [mirror, setMirror] = useState(false)
  // Foco da câmera: null = ainda não sabe; { manual: bool (aceita distância), auto: bool, min, max, step, value, mode }
  const [focus, setFocus] = useState(null)
  const frameRef = useRef(null)
  const visionRef = useRef(vision)
  visionRef.current = vision
  const [phase, setPhase] = useState('barcode') // barcode | vision
  const modeRef = useRef('barcode') // o que está sendo processado agora
  const [visionState, setVisionState] = useState('loading') // loading | ready | empty | error
  const [matches, setMatches] = useState([])

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  useEffect(() => {
    let cancelled = false
    let timer
    let stream
    setStatus('starting')
    setError('')
    setTorch(null)

    // Confirmação: o mesmo código precisa sair igual em leituras seguidas.
    // Evita os "números fantasmas" de uma leitura parcial (ex.: pedaço do EAN-13 lido como EAN-8).
    let hit = { code: '', count: 0, at: 0 }
    const canvas = document.createElement('canvas')
    const ctx = canvas.getContext('2d', { willReadFrequently: true })

    function accept(code) {
      doneRef.current = true
      beep()
      setDetected(code)
      stream?.getTracks().forEach((t) => t.stop())
      timer = setTimeout(() => onDetectRef.current(code), 450)
    }

    let attempt = 0
    let lastSeen = 0

    // Recorte da imagem que aparece no quadro (o vídeo usa object-cover), com uma folga,
    // na resolução cheia da câmera: reduzir a imagem afina as barras e a webcam deixa de ler.
    function cropRect(video) {
      const vw = video.videoWidth
      const vh = video.videoHeight
      const frame = frameRef.current
      const frameAspect = frame ? frame.clientWidth / frame.clientHeight : 2
      let w = vw
      let h = vw / frameAspect
      if (h > vh) { h = vh; w = vh * frameAspect }
      w = Math.min(vw, w * 1.2)
      h = Math.min(vh, h * 1.3)
      return { sx: Math.round((vw - w) / 2), sy: Math.round((vh - h) / 2), w: Math.round(w), h: Math.round(h) }
    }

    async function scanLoop(readBarcodes) {
      if (cancelled || doneRef.current) return
      // Segundo da leitura por imagem: o código espera a vez
      if (modeRef.current !== 'barcode') {
        setSeen(false)
        timer = setTimeout(() => scanLoop(readBarcodes), 40)
        return
      }
      const video = videoRef.current
      if (video && video.readyState >= 2 && video.videoWidth) {
        const { sx, sy, w, h } = cropRect(video)
        const scale = Math.min(1, 1920 / w)
        canvas.width = Math.round(w * scale)
        canvas.height = Math.round(h * scale)
        ctx.drawImage(video, sx, sy, w, h, 0, 0, canvas.width, canvas.height)
        const variant = VARIANTS[attempt++ % VARIANTS.length]
        try {
          let image = ctx.getImageData(0, 0, canvas.width, canvas.height)
          if (variant.sharpen) image = sharpen(image, ...variant.sharpen)
          const results = await readBarcodes(image, { ...READER_OPTIONS, binarizer: variant.binarizer, returnErrors: true })
          if (cancelled || doneRef.current) return
          const found = results.find((r) => r.isValid && r.text)
          const now = Date.now()
          if (found) {
            const code = found.text.trim()
            hit = code === hit.code && now - hit.at < 1500 ? { code, count: hit.count + 1, at: now } : { code, count: 1, at: now }
            if (hit.count >= confirmationsFor(code)) return accept(code)
          }
          // Código visto mas ainda ilegível: avisa para ajustar a distância
          if (results.length) lastSeen = now
          setSeen(now - lastSeen < 1200)
        } catch { /* quadro ruim: tenta o próximo */ }
      }
      timer = setTimeout(() => scanLoop(readBarcodes), 40)
    }

    async function start() {
      try {
        if (!navigator.mediaDevices?.getUserMedia) throw new Error('sem câmera')
        const size = { width: { ideal: 1920 }, height: { ideal: 1080 } }
        const video = deviceId ? { deviceId: { exact: deviceId }, ...size } : { facingMode: { ideal: 'environment' }, ...size }
        const reader = loadReader()
        reader.catch(() => {}) // o erro é tratado no await abaixo
        stream = await navigator.mediaDevices.getUserMedia({ video, audio: false })
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
        let readBarcodes
        try {
          readBarcodes = await reader
        } catch {
          stream.getTracks().forEach((t) => t.stop())
          throw Object.assign(new Error('leitor'), { name: 'ReaderLoadError' })
        }
        if (cancelled) return

        const track = stream.getVideoTracks()[0]
        trackRef.current = track
        const caps = track?.getCapabilities?.() || {}
        // Foco automático contínuo quando a câmera permite (webcams com autofoco e celulares)
        const hasAuto = !!caps.focusMode?.includes('continuous')
        if (hasAuto) track.applyConstraints({ advanced: [{ focusMode: 'continuous' }] }).catch(() => {})
        if (caps.torch) setTorch(false)
        const settings = track?.getSettings?.() || {}
        // Ajuste manual do foco (distância): Chrome/Android e várias webcams com foco motorizado
        const fd = caps.focusDistance
        const hasManual = !!(fd && Number.isFinite(fd.min) && Number.isFinite(fd.max) && fd.max > fd.min && (!caps.focusMode || caps.focusMode.includes('manual')))
        setFocus({
          auto: hasAuto,
          manual: hasManual,
          min: hasManual ? fd.min : 0,
          max: hasManual ? fd.max : 0,
          step: hasManual ? Math.max(fd.step || 0, (fd.max - fd.min) / 12) : 0,
          value: hasManual ? (Number.isFinite(settings.focusDistance) ? settings.focusDistance : (fd.min + fd.max) / 2) : null,
          mode: hasAuto ? 'auto' : 'manual',
        })
        setInfo(settings.width ? `${settings.width}×${settings.height}` : '')
        // Webcam (virada para a pessoa) aparece espelhada, como num espelho, para facilitar a mira.
        // A leitura usa a imagem original, sem espelhar.
        setMirror(settings.facingMode !== 'environment')

        const el = videoRef.current
        el.srcObject = stream
        await el.play().catch(() => {})
        if (cancelled) return
        setStatus('scanning')
        scanLoop(readBarcodes)

        // Os nomes das câmeras só aparecem depois da permissão
        const list = (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === 'videoinput')
        if (!cancelled) setDevices(list)
      } catch (err) {
        if (cancelled) return
        // Câmera salva que sumiu (webcam desconectada): volta para a padrão
        if (deviceId && (err?.name === 'OverconstrainedError' || err?.name === 'NotFoundError')) {
          saveCamera('')
          setDeviceId('')
          return
        }
        setError(cameraErrorMessage(err))
        setStatus('error')
      }
    }

    start()
    return () => {
      cancelled = true
      clearTimeout(timer)
      stream?.getTracks().forEach((t) => t.stop())
      trackRef.current = null
    }
  }, [deviceId, retry])

  // Produto reconhecido (sozinho ou tocado na sugestão)
  function acceptProduct(product) {
    if (doneRef.current) return
    doneRef.current = true
    beep()
    setDetected(product.name)
    trackRef.current?.stop()
    setTimeout(() => visionRef.current?.onPick(product), 450)
  }

  const hasVision = !!vision
  useEffect(() => {
    if (!hasVision || status !== 'scanning') return undefined
    let cancelled = false
    let timer
    let index = null
    let windowStart = Date.now()
    modeRef.current = 'barcode'
    setPhase('barcode')
    setMatches(null)
    setVisionState('loading')

    function setMode(mode) {
      modeRef.current = mode
      setPhase(mode)
      windowStart = Date.now()
    }

    // Uma leitura por imagem no começo de cada segundo de imagem
    async function readImage() {
      const video = videoRef.current
      if (!video?.videoWidth) return
      try {
        const vector = await embed(squareCrop(video, 256))
        if (cancelled || doneRef.current) return
        const found = rankMatches(vector, index).filter((m) => m.score >= VISION.MIN_SCORE)
        setMatches(found)
        // Mais de 70% de semelhança: já escolhe e abre a quantidade
        const pick = confidentPick(found)
        if (pick) acceptProduct(pick)
      } catch { /* quadro ruim: tenta no próximo segundo */ }
    }

    async function tick() {
      if (cancelled || doneRef.current) return
      if (Date.now() - windowStart >= SWITCH_MS) {
        if (modeRef.current === 'barcode') {
          setMode('vision')
          await readImage()
          if (cancelled || doneRef.current) return
        } else {
          setMode('barcode')
        }
      }
      timer = setTimeout(tick, 50)
    }

    // Enquanto o modelo e as fotos carregam, só o código é lido; depois começa a intercalar
    Promise.all([loadEmbedder(), visionRef.current.load()])
      .then(([, idx]) => {
        if (cancelled) return
        if (!idx.length) { setVisionState('empty'); return }
        index = idx
        setVisionState('ready')
        windowStart = Date.now()
        tick()
      })
      .catch(() => { if (!cancelled) setVisionState('error') })

    return () => { cancelled = true; clearTimeout(timer); modeRef.current = 'barcode' }
  }, [hasVision, status, deviceId, retry])

  function changeCamera(id) {
    saveCamera(id)
    setDeviceId(id)
  }

  // Foco: "Auto" volta ao automático; − aproxima (código perto da câmera); + afasta
  async function focusAuto() {
    if (!focus?.auto) return
    try {
      await trackRef.current?.applyConstraints({ advanced: [{ focusMode: 'continuous' }] })
      setFocus((f) => ({ ...f, mode: 'auto' }))
    } catch { /* câmera recusou: mantém como está */ }
  }
  async function focusStep(dir) {
    if (!focus?.manual) return
    const next = Math.min(focus.max, Math.max(focus.min, (focus.value ?? focus.min) + dir * focus.step))
    try {
      await trackRef.current?.applyConstraints({ advanced: [{ focusMode: 'manual', focusDistance: next }] })
      setFocus((f) => ({ ...f, value: next, mode: 'manual' }))
    } catch { /* câmera recusou: mantém como está */ }
  }

  async function toggleTorch() {
    try {
      await trackRef.current?.applyConstraints({ advanced: [{ torch: !torch }] })
      setTorch(!torch)
    } catch { setTorch(null) }
  }

  const showVideo = status === 'scanning' || !!detected

  // Só o quadro de leitura flutuando sobre o PDV (sem tela cheia)
  return (
    <div role="dialog" aria-label="Ler código de barras" className="fixed z-[60] left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 animate-fadeIn">
      <div ref={frameRef} className="relative w-72 h-44 md:w-[28rem] md:h-56 rounded-xl overflow-hidden bg-gray-900 shadow-2xl ring-1 ring-black/20">
        <video ref={videoRef} muted playsInline className={`absolute inset-0 w-full h-full object-cover ${mirror ? '-scale-x-100' : ''} ${showVideo ? '' : 'opacity-0'}`} />

        {status === 'scanning' && !detected && (
          <div className="absolute inset-x-0 bottom-0 flex items-end justify-between gap-2 px-3 pb-2 text-[11px] text-white/80 pointer-events-none">
            <span className={`px-2 py-0.5 rounded-full ${seen ? 'bg-amber-500 text-white font-semibold' : 'bg-black/40'}`}>
              {seen ? 'Código à vista: segure parado e ajuste a distância'
                : hasVision && phase === 'vision' ? 'Lendo pela imagem…' : hasVision && visionState === 'ready' ? 'Lendo código de barras…' : 'Procurando código…'}
            </span>
            {info && <span className="px-1.5 py-0.5 rounded bg-black/40">{info}</span>}
          </div>
        )}

        {hasVision && phase === 'vision' && status === 'scanning' && !detected && (
          <span className="absolute inset-y-2 left-1/2 -translate-x-1/2 aspect-square rounded-lg border-2 border-dashed border-white/80 pointer-events-none" />
        )}

        <span className={`${corner} top-0 left-0 border-t-4 border-l-4 rounded-tl-xl`} />
        <span className={`${corner} top-0 right-0 border-t-4 border-r-4 rounded-tr-xl`} />
        <span className={`${corner} bottom-0 left-0 border-b-4 border-l-4 rounded-bl-xl`} />
        <span className={`${corner} bottom-0 right-0 border-b-4 border-r-4 rounded-br-xl`} />

        {status === 'scanning' && !detected && !(hasVision && phase === 'vision') && (
          <span className="pdv-scan-line absolute left-3 right-3 h-0.5 bg-red-500 shadow-[0_0_12px_2px_rgba(239,68,68,0.7)]" />
        )}

        {status === 'starting' && !detected && (
          <p className="absolute inset-0 flex items-center justify-center text-sm text-gray-300">Abrindo a câmera…</p>
        )}

        {status === 'error' && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 px-6 text-center text-white">
            <FiCameraOff size={28} className="text-red-400" />
            <p className="text-sm">{error}</p>
            <button onClick={() => setRetry((r) => r + 1)} className="px-4 py-1.5 rounded-full bg-white text-gray-900 text-sm font-medium">Tentar de novo</button>
          </div>
        )}

        {detected && (
          <div className="absolute inset-0 flex items-center justify-center bg-green-600/30">
            <span className="inline-flex items-center gap-2 px-4 py-2 rounded-full bg-green-600 text-white font-semibold text-lg shadow-lg">
              <FiCheckCircle /> {detected}
            </span>
          </div>
        )}
      </div>

      {hasVision && status === 'scanning' && !detected && (
        <div className="mt-2 w-72 md:w-[28rem] rounded-xl bg-white dark:bg-gray-800 shadow-2xl ring-1 ring-black/10 p-2.5" aria-live="polite">
          <p className="flex items-center gap-1.5 px-1 text-xs font-semibold text-gray-500 dark:text-gray-400">
            <FiImage /> Reconhecimento por imagem
            {visionState === 'ready' && (
              <span className={`ml-auto px-2 py-0.5 rounded-full text-[11px] ${phase === 'vision' ? 'bg-green-600 text-white' : 'bg-gray-100 text-gray-500 dark:bg-gray-700 dark:text-gray-300'}`}>
                {phase === 'vision' ? 'lendo agora' : 'próximo segundo'}
              </span>
            )}
          </p>
          {visionState === 'loading' && <p className="px-1 py-2 text-sm text-gray-600 dark:text-gray-300">Preparando o reconhecimento… enquanto isso, só o código de barras.</p>}
          {visionState === 'error' && <p className="px-1 py-2 text-sm text-red-600 dark:text-red-400">Não foi possível carregar o reconhecimento. Na primeira vez ele precisa de internet.</p>}
          {visionState === 'empty' && <p className="px-1 py-2 text-sm text-gray-600 dark:text-gray-300">Nenhum produto tem fotos de reconhecimento. Cadastre em Produtos → editar produto → Fotos para reconhecimento.</p>}
          {visionState === 'ready' && matches === null && <p className="px-1 py-2 text-sm text-gray-600 dark:text-gray-300">A primeira leitura por imagem vem no próximo segundo.</p>}
          {visionState === 'ready' && matches !== null && (matches.length === 0 ? (
            <p className="px-1 py-2 text-sm text-gray-600 dark:text-gray-300">Não reconheci. Coloque o produto dentro do quadrado tracejado.</p>
          ) : (
            <div className="mt-1.5 grid gap-1.5">
              {matches.map((m, i) => (
                <button
                  key={m.product.id}
                  onClick={() => acceptProduct(m.product)}
                  className={`flex items-center justify-between gap-3 px-3 py-2.5 rounded-lg text-left font-medium ${i === 0 ? 'bg-green-600 hover:bg-green-700 text-white' : 'bg-gray-100 hover:bg-gray-200 text-gray-800 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-100'}`}
                >
                  <span className="truncate">{m.product.name}</span>
                  <span className={`shrink-0 text-sm tabular-nums ${i === 0 ? 'text-white/85' : 'text-gray-500 dark:text-gray-400'}`}>{Math.round(m.score * 100)}%</span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}

      <div className="mt-2 flex flex-wrap items-stretch justify-end gap-2">
        {devices.length > 1 && !detected && (
          <select
            value={deviceId}
            onChange={(e) => changeCamera(e.target.value)}
            aria-label="Escolher câmera"
            className="min-w-0 max-w-[14rem] rounded-lg bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 text-sm px-2 py-2 border border-gray-300 dark:border-gray-600 shadow-lg focus:outline-none"
          >
            <option value="">Câmera padrão</option>
            {devices.map((d, i) => (
              <option key={d.deviceId} value={d.deviceId}>{d.label || `Câmera ${i + 1}`}</option>
            ))}
          </select>
        )}
        {focus && !detected && (
          <div
            role="group"
            aria-label="Foco da câmera"
            title={focus.manual || focus.auto ? undefined : 'Esta câmera não permite ajustar o foco'}
            className="flex items-stretch rounded-lg shadow-lg overflow-hidden border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 text-sm"
          >
            <button
              onClick={focusAuto}
              disabled={!focus.auto}
              aria-pressed={focus.mode === 'auto'}
              title="Foco automático"
              className={`px-3 py-2 font-semibold disabled:opacity-40 ${focus.mode === 'auto' && focus.auto ? 'bg-green-600 text-white' : ''}`}
            >
              Auto
            </button>
            <button
              onClick={() => focusStep(-1)}
              disabled={!focus.manual || focus.value <= focus.min}
              aria-label="Focar mais perto"
              title="Focar mais perto"
              className="px-3 border-l border-gray-300 dark:border-gray-600 disabled:opacity-40"
            >
              <FiMinus />
            </button>
            <button
              onClick={() => focusStep(1)}
              disabled={!focus.manual || focus.value >= focus.max}
              aria-label="Focar mais longe"
              title="Focar mais longe"
              className="px-3 border-l border-gray-300 dark:border-gray-600 disabled:opacity-40"
            >
              <FiPlus />
            </button>
          </div>
        )}
        {torch !== null && !detected && (
          <button onClick={toggleTorch} aria-label="Lanterna" className={`p-2.5 rounded-lg shadow-lg ${torch ? 'bg-yellow-400 text-gray-900' : 'bg-white dark:bg-gray-800 text-gray-700 dark:text-gray-200 border border-gray-300 dark:border-gray-600'}`}>
            <FiZap />
          </button>
        )}
        <button
          onClick={onClose}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-semibold shadow-lg"
        >
          <FiX size={16} /> Fechar
        </button>
      </div>
    </div>
  )
}
