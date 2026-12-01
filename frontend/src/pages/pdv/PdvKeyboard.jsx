import { useState } from 'react'
import { FiDelete, FiArrowUp, FiChevronDown, FiSearch } from 'react-icons/fi'
import { brl } from './pdvUtils.js'

// Teclado virtual do PDV (padrão brasileiro ABNT2), para tablet: abre no pé da coluna da venda,
// acima da barra de atalhos, no lugar do teclado do aparelho. Quem usa define a posição (className).
// Acentos como no teclado físico: ´ ~ (e com ⇧: ` ^) e depois a letra.

const ROWS = [
  ['1', '2', '3', '4', '5', '6', '7', '8', '9', '0'],
  ['q', 'w', 'e', 'r', 't', 'y', 'u', 'i', 'o', 'p', '´'],
  ['a', 's', 'd', 'f', 'g', 'h', 'j', 'k', 'l', 'ç', '~'],
  ['z', 'x', 'c', 'v', 'b', 'n', 'm', ',', '.', '-', '*'],
]
const SHIFTED = { '´': '`', '~': '^' }
const DEAD = new Set(['´', '`', '~', '^'])
const COMPOSE = {
  '´': { a: 'á', e: 'é', i: 'í', o: 'ó', u: 'ú' },
  '`': { a: 'à' },
  '~': { a: 'ã', o: 'õ', n: 'ñ' },
  '^': { a: 'â', e: 'ê', o: 'ô' },
}

// Junta o acento pendente com a letra (á, ã, ê...). Sem combinação, sai o acento e a letra.
export function composeKey(pending, ch) {
  if (!pending) return ch
  const lower = ch.toLowerCase()
  const composed = COMPOSE[pending]?.[lower]
  if (composed) return ch === lower ? composed : composed.toUpperCase()
  return ch === ' ' ? pending : pending + ch
}

export function VirtualKeyboard({ onKey, onBackspace, onEnter, onClose, suggestions = [], activeIdx = 0, onPick, className = '' }) {
  const [shift, setShift] = useState(false)
  const [pending, setPending] = useState(null)

  function press(raw) {
    let ch = raw
    if (shift && SHIFTED[raw]) ch = SHIFTED[raw]
    if (DEAD.has(ch)) { setPending(pending === ch ? null : ch); setShift(false); return }
    if (shift && /^[a-zç]$/.test(ch)) ch = ch.toUpperCase()
    onKey(composeKey(pending, ch))
    setPending(null)
    setShift(false)
  }

  const key = 'h-12 md:h-14 rounded-xl text-lg md:text-xl font-medium shadow-sm active:scale-95 active:brightness-95 transition select-none touch-manipulation'
  const normal = `${key} bg-white dark:bg-gray-700 text-gray-900 dark:text-white`
  const special = `${key} bg-gray-200 dark:bg-gray-600 text-gray-700 dark:text-gray-100`

  return (
    <div
      role="group"
      aria-label="Teclado virtual"
      // Não tira o foco do campo de busca ao tocar nas teclas
      onPointerDown={(e) => e.preventDefault()}
      onMouseDown={(e) => e.preventDefault()}
      className={`${className} rounded-2xl bg-gray-100/95 dark:bg-gray-900/95 backdrop-blur border border-gray-200 dark:border-gray-700 shadow-2xl p-2 md:p-3 animate-fadeIn`}
    >
      {/* Produtos encontrados enquanto digita: toque para lançar */}
      {suggestions.length > 0 && (
        <div className="flex gap-2 overflow-x-auto pb-2 mb-1 -mx-1 px-1">
          {suggestions.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              onClick={() => onPick(p)}
              className={`shrink-0 max-w-[16rem] flex items-center gap-2 px-4 py-2.5 rounded-xl text-left border-2 ${idx === activeIdx ? 'border-green-600 bg-green-50 dark:bg-green-900/40' : 'border-transparent bg-white dark:bg-gray-800'}`}
            >
              <span className="truncate font-medium">{p.name}</span>
              <span className="shrink-0 text-sm text-gray-500 dark:text-gray-400">{brl(p.price)}{p.soldBy === 'KG' ? '/kg' : ''}</span>
            </button>
          ))}
        </div>
      )}

      <div className="space-y-1.5 md:space-y-2">
        {ROWS.map((row, r) => (
          <div key={r} className="flex gap-1.5 md:gap-2">
            {r === 3 && (
              <button type="button" onClick={() => setShift((s) => !s)} aria-pressed={shift} aria-label="Maiúscula"
                className={`${special} flex-[1.4] flex items-center justify-center ${shift ? '!bg-green-600 !text-white' : ''}`}>
                <FiArrowUp />
              </button>
            )}
            {row.map((k) => {
              const label = shift ? (SHIFTED[k] || (/^[a-zç]$/.test(k) ? k.toUpperCase() : k)) : k
              const isDead = DEAD.has(shift && SHIFTED[k] ? SHIFTED[k] : k)
              return (
                <button key={k} type="button" onClick={() => press(k)}
                  className={`${isDead ? special : normal} flex-1 min-w-0 ${pending && pending === (shift && SHIFTED[k] ? SHIFTED[k] : k) ? '!bg-amber-400 !text-amber-950' : ''}`}>
                  {label}
                </button>
              )
            })}
            {r === 0 && (
              <button type="button" onClick={onBackspace} aria-label="Apagar" className={`${special} flex-[1.4] flex items-center justify-center`}>
                <FiDelete size={22} />
              </button>
            )}
          </div>
        ))}
        <div className="flex gap-1.5 md:gap-2">
          <button type="button" onClick={onClose} aria-label="Fechar teclado" className={`${special} flex-[1.4] flex items-center justify-center`}>
            <FiChevronDown size={24} />
          </button>
          <button type="button" onClick={() => press(' ')} aria-label="Espaço" className={`${normal} flex-[6]`}>espaço</button>
          <button type="button" onClick={onEnter}
            className={`${key} flex-[2.2] flex items-center justify-center gap-2 bg-green-600 active:bg-green-700 text-white font-semibold`}>
            <FiSearch size={20} /> Buscar
          </button>
        </div>
      </div>
    </div>
  )
}
