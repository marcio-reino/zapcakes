import { useState, useEffect, useRef, useCallback } from 'react'
import toast from 'react-hot-toast'
import { FiCamera, FiUpload, FiX, FiImage, FiCameraOff } from 'react-icons/fi'
import api from '../../services/api.js'
import { photoFrom } from './pdvVision.js'

// Fotos para reconhecimento (até 3) no cadastro do produto.
// Produto já salvo: cada foto vai na hora para o servidor. Produto novo: ficam guardadas e sobem ao cadastrar.
export const MAX_PHOTOS = 3

export function VisionPhotos({ productId = null, pending = [], onPending }) {
  const [saved, setSaved] = useState(productId ? null : [])
  const [busy, setBusy] = useState('') // texto do que está acontecendo
  const [capturing, setCapturing] = useState(false)
  const fileRef = useRef(null)

  const load = useCallback(async () => {
    if (!productId) return
    try {
      const { data } = await api.get(`/pdv/products/${productId}/vision`)
      setSaved(data)
    } catch {
      setSaved((s) => s || [])
    }
  }, [productId])
  useEffect(() => { load() }, [load])

  const total = (saved?.length || 0) + pending.length
  const full = total >= MAX_PHOTOS

  async function addFrom(source) {
    setBusy('Preparando a foto…')
    try {
      const photo = await photoFrom(source)
      if (productId) {
        setBusy('Enviando a foto…')
        await api.post(`/pdv/products/${productId}/vision`, { image: photo.dataUrl, embedding: photo.embedding })
        await load()
        toast.success('Foto adicionada')
      } else {
        onPending([...pending, { key: Date.now(), ...photo }])
      }
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível usar esta foto. Na primeira vez o reconhecimento precisa de internet.')
    } finally {
      setBusy('')
    }
  }

  async function onFile(e) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    const url = URL.createObjectURL(file)
    try {
      const img = new Image()
      img.src = url
      await img.decode()
      await addFrom(img)
    } catch {
      toast.error('Não foi possível abrir esta imagem')
    } finally {
      URL.revokeObjectURL(url)
    }
  }

  async function removeSaved(photo) {
    setBusy('Removendo…')
    try {
      await api.delete(`/pdv/vision/${photo.id}`)
      await load()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível remover a foto')
    } finally {
      setBusy('')
    }
  }

  const thumbs = [
    ...(saved || []).map((p) => ({ id: `s${p.id}`, src: p.imageUrl, remove: () => removeSaved(p) })),
    ...pending.map((p) => ({ id: `p${p.key}`, src: p.dataUrl, remove: () => onPending(pending.filter((x) => x.key !== p.key)), pending: true })),
  ]

  return (
    <div className="rounded-xl border border-gray-200 dark:border-gray-700 p-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="font-medium flex items-center gap-1.5"><FiImage /> Fotos para reconhecimento</p>
          <p className="text-xs text-gray-500 dark:text-gray-400">Até {MAX_PHOTOS} fotos do produto, de ângulos diferentes, no lugar onde fica a câmera do caixa. A câmera tenta o código de barras e, se não ler, reconhece pela foto.</p>
        </div>
        <span className="shrink-0 text-sm tabular-nums text-gray-500">{total}/{MAX_PHOTOS}</span>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        {Array.from({ length: MAX_PHOTOS }).map((_, i) => {
          const t = thumbs[i]
          if (!t) return <div key={i} className="aspect-square rounded-lg border-2 border-dashed border-gray-200 dark:border-gray-700" />
          return (
            <div key={t.id} className="relative aspect-square rounded-lg overflow-hidden bg-gray-100 dark:bg-gray-800">
              <img src={t.src} alt={`Foto ${i + 1} para reconhecimento`} className="w-full h-full object-cover" />
              {t.pending && <span className="absolute left-1 bottom-1 px-1.5 py-0.5 rounded bg-black/60 text-white text-[10px]">sobe ao cadastrar</span>}
              <button type="button" onClick={t.remove} disabled={!!busy} aria-label={`Remover foto ${i + 1}`} className="absolute top-1 right-1 p-1 rounded-full bg-black/60 text-white hover:bg-red-600 disabled:opacity-50">
                <FiX size={14} />
              </button>
            </div>
          )
        })}
      </div>

      {busy ? (
        <p className="mt-3 text-sm text-gray-600 dark:text-gray-300">{busy}</p>
      ) : !full && saved !== null && (
        <div className="mt-3 grid grid-cols-2 gap-2">
          <button type="button" onClick={() => setCapturing(true)} className="flex items-center justify-center gap-2 py-2.5 rounded-xl bg-gray-900 dark:bg-gray-700 text-white font-medium">
            <FiCamera /> Tirar foto
          </button>
          <button type="button" onClick={() => fileRef.current?.click()} className="flex items-center justify-center gap-2 py-2.5 rounded-xl bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-100 font-medium">
            <FiUpload /> Enviar foto
          </button>
          <input ref={fileRef} type="file" accept="image/*" onChange={onFile} className="hidden" />
        </div>
      )}

      {capturing && (
        <VisionCapture
          onClose={() => setCapturing(false)}
          onCapture={(video) => addFrom(video).finally(() => setCapturing(false))}
        />
      )}
    </div>
  )
}

// Câmera para tirar a foto do produto (mesma câmera escolhida na leitura do código)
function VisionCapture({ onClose, onCapture }) {
  const videoRef = useRef(null)
  const [state, setState] = useState('starting') // starting | ready | taking | error
  const [mirror, setMirror] = useState(false)

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') { e.stopPropagation(); onClose() } }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [onClose])

  useEffect(() => {
    let stream
    let cancelled = false
    ;(async () => {
      try {
        let saved = ''
        try { saved = localStorage.getItem('pdv.cameraId') || '' } catch { /* sem armazenamento */ }
        const size = { width: { ideal: 1280 }, height: { ideal: 720 } }
        stream = await navigator.mediaDevices.getUserMedia({
          video: saved ? { deviceId: { exact: saved }, ...size } : { facingMode: { ideal: 'environment' }, ...size },
          audio: false,
        }).catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }))
        if (cancelled) { stream.getTracks().forEach((t) => t.stop()); return }
        setMirror(stream.getVideoTracks()[0]?.getSettings?.().facingMode !== 'environment')
        videoRef.current.srcObject = stream
        await videoRef.current.play().catch(() => {})
        if (!cancelled) setState('ready')
      } catch {
        if (!cancelled) setState('error')
      }
    })()
    return () => { cancelled = true; stream?.getTracks().forEach((t) => t.stop()) }
  }, [])

  function take() {
    if (state !== 'ready') return
    setState('taking')
    onCapture(videoRef.current)
  }

  return (
    <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 animate-fadeIn" role="dialog" aria-label="Tirar foto do produto">
      <div className="w-full max-w-sm bg-white dark:bg-gray-800 rounded-2xl shadow-2xl overflow-hidden">
        <div className="relative aspect-square bg-gray-900">
          {/* Mostra exatamente o quadrado que vai ser guardado */}
          <video ref={videoRef} muted playsInline className={`absolute inset-0 w-full h-full object-cover ${mirror ? '-scale-x-100' : ''}`} />
          {state === 'starting' && <p className="absolute inset-0 flex items-center justify-center text-sm text-gray-300">Abrindo a câmera…</p>}
          {state === 'taking' && <p className="absolute inset-0 flex items-center justify-center bg-black/40 text-white font-semibold">Preparando a foto…</p>}
          {state === 'error' && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white text-sm px-6 text-center">
              <FiCameraOff size={26} className="text-red-400" /> Não foi possível abrir a câmera. Use “Enviar foto”.
            </div>
          )}
        </div>
        <div className="p-3 flex gap-2">
          <button type="button" onClick={onClose} className="flex-1 py-3 rounded-xl font-medium bg-gray-100 hover:bg-gray-200 text-gray-700 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-100">Cancelar</button>
          <button type="button" onClick={take} disabled={state !== 'ready'} className="flex-1 py-3 rounded-xl font-semibold bg-green-600 hover:bg-green-700 text-white disabled:opacity-50 flex items-center justify-center gap-2">
            <FiCamera /> Capturar
          </button>
        </div>
      </div>
    </div>
  )
}
