import { useEffect } from 'react'
import { createPortal } from 'react-dom'
import { FiX, FiChevronLeft, FiChevronRight } from 'react-icons/fi'

// Foto em tela cheia dentro do sistema (sem abrir outra aba), com o tema/descrição embaixo e o botão Fechar.
// photos: [{ imageUrl, description }]; index: a foto aberta; onIndex troca de foto; onClose fecha.
// Esc fecha só esta janela (não a tela de trás); ← → passam as fotos.
export default function PhotoViewer({ photos, index, onIndex, onClose }) {
  const photo = photos[index]
  const many = photos.length > 1
  const go = (step) => onIndex((index + step + photos.length) % photos.length)

  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); onClose() }
      else if (many && e.key === 'ArrowRight') { e.stopPropagation(); go(1) }
      else if (many && e.key === 'ArrowLeft') { e.stopPropagation(); go(-1) }
    }
    window.addEventListener('keydown', onKey, true) // antes dos atalhos da tela de trás
    return () => window.removeEventListener('keydown', onKey, true)
  })

  if (!photo) return null
  return createPortal(
    <div className="fixed inset-0 z-[100] flex flex-col bg-black/90 animate-fadeIn" onClick={onClose} role="dialog" aria-modal="true" aria-label="Foto do pedido">
      <div className="shrink-0 flex items-center justify-between gap-3 px-4 py-3 text-white">
        <span className="text-sm text-white/70">{many ? `Foto ${index + 1} de ${photos.length}` : 'Foto de inspiração'}</span>
        <button onClick={onClose} autoFocus className="flex items-center gap-2 px-4 py-2.5 rounded-lg bg-white text-gray-900 font-semibold hover:bg-gray-200">
          <FiX size={18} /> Fechar
        </button>
      </div>
      <div className="relative flex-1 min-h-0 flex items-center justify-center px-4">
        <img src={photo.imageUrl} alt={photo.description || 'Foto de inspiração'} referrerPolicy="no-referrer" onClick={(e) => e.stopPropagation()}
          className="max-w-full max-h-full object-contain rounded-lg shadow-2xl" />
        {many && (
          <>
            <button onClick={(e) => { e.stopPropagation(); go(-1) }} aria-label="Foto anterior"
              className="absolute left-2 md:left-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-white/15 hover:bg-white/30 text-white"><FiChevronLeft size={26} /></button>
            <button onClick={(e) => { e.stopPropagation(); go(1) }} aria-label="Próxima foto"
              className="absolute right-2 md:right-4 top-1/2 -translate-y-1/2 p-3 rounded-full bg-white/15 hover:bg-white/30 text-white"><FiChevronRight size={26} /></button>
          </>
        )}
      </div>
      <div className="shrink-0 min-h-[3.5rem] px-6 py-4 text-center text-white text-base" onClick={(e) => e.stopPropagation()}>
        {photo.description || ''}
      </div>
    </div>,
    document.body,
  )
}
