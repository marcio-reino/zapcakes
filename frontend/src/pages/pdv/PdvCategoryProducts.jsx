import { useState, useEffect, useRef } from 'react'
import toast from 'react-hot-toast'
import { FiX, FiMove, FiMinus, FiPlus, FiTrendingUp, FiGrid } from 'react-icons/fi'
import { LuScale } from 'react-icons/lu'
import api from '../../services/api.js'
import { brl } from './pdvUtils.js'

// Produtos de uma categoria em tela cheia. Tocar num produto abre a escolha da quantidade;
// "Ordenar" deixa arrastar os cards (mouse ou dedo) e grava a ordem para todos os caixas.

const QUICK = [1, 3, 5, 10, 15, 20, 30, 40, 50]

export function CategoryProductsModal({ category, products, color, inCart, cartCount, subtotal, onAdd, onWeigh, onClose, onOrderSaved, categories = [], onPickCategory }) {
  const [sorting, setSorting] = useState(false)
  const [choosing, setChoosing] = useState(false) // mostrando os cards das categorias (botão Categorias)
  const [order, setOrder] = useState(products)
  const [dragIdx, setDragIdx] = useState(null)
  const [saving, setSaving] = useState(false)
  const [qtyFor, setQtyFor] = useState(null) // produto com a janelinha de quantidade aberta
  const gridRef = useRef(null)

  useEffect(() => { if (!sorting) setOrder(products) }, [products, sorting])

  useEffect(() => {
    function onKey(e) {
      if (e.key !== 'Escape') return
      if (qtyFor) setQtyFor(null)
      else if (sorting) setSorting(false)
      else if (choosing) setChoosing(false)
      else onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [qtyFor, sorting, choosing, onClose])

  // ---- Arrastar para ordenar (pointer events: funciona com mouse e no tablet) ----
  function startDrag(e, idx) {
    if (!sorting) return
    e.preventDefault()
    e.currentTarget.setPointerCapture?.(e.pointerId)
    setDragIdx(idx)
  }
  function moveDrag(e) {
    if (dragIdx === null) return
    const el = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-sort-idx]')
    if (!el || !gridRef.current?.contains(el)) return
    const target = Number(el.dataset.sortIdx)
    if (target === dragIdx) return
    setOrder((list) => {
      const next = [...list]
      const [item] = next.splice(dragIdx, 1)
      next.splice(target, 0, item)
      return next
    })
    setDragIdx(target)
  }
  const endDrag = () => setDragIdx(null)

  async function bestSellersFirst() {
    try {
      const { data } = await api.get('/pdv/products/sales-rank')
      const rank = new Map(data.map((r) => [r.productId, r.times]))
      setOrder((list) => [...list].sort((a, b) => (rank.get(b.id) || 0) - (rank.get(a.id) || 0)))
      toast.success('Mais vendidos dos últimos 90 dias primeiro. Confira e salve.')
    } catch {
      toast.error('Não foi possível ver os mais vendidos')
    }
  }

  async function saveOrder() {
    setSaving(true)
    try {
      await api.put('/pdv/products/order', { productIds: order.map((p) => p.id) })
      toast.success('Ordem salva')
      setSorting(false)
      onOrderSaved?.()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível salvar a ordem')
    } finally {
      setSaving(false)
    }
  }

  function tap(p) {
    if (sorting) return
    if (p.soldBy === 'KG') onWeigh(p)
    else setQtyFor(p)
  }

  const list = sorting ? order : products

  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-gray-100 dark:bg-gray-900 animate-fadeIn" role="dialog" aria-label={category?.name || 'Produtos'}>
      {/* Topo */}
      <header className="shrink-0 flex items-center gap-3 px-4 md:px-6 h-16 bg-white dark:bg-gray-800 border-b border-gray-200 dark:border-gray-700">
        {choosing ? (
          <h2 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white truncate">Categorias</h2>
        ) : (
          <>
            <span className={`w-1.5 h-8 rounded-full border-l-4 ${color}`} />
            <h2 className="text-xl md:text-2xl font-bold text-gray-900 dark:text-white truncate">{category?.name || 'Produtos'}</h2>
            <span className="text-sm text-gray-500 dark:text-gray-400 shrink-0">{products.length} {products.length === 1 ? 'produto' : 'produtos'}</span>
          </>
        )}
        <div className="flex-1" />
        {choosing ? (
          <button onClick={onClose} className="p-2.5 -mr-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Fechar"><FiX size={24} /></button>
        ) : sorting ? (
          <>
            <button onClick={bestSellersFirst} className="hidden sm:flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-100 dark:hover:bg-gray-700">
              <FiTrendingUp /> Mais vendidos primeiro
            </button>
            <button onClick={() => { setSorting(false); setOrder(products) }} className="px-4 py-2.5 rounded-xl font-medium text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-700">Cancelar</button>
            <button onClick={saveOrder} disabled={saving} className="px-5 py-2.5 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">{saving ? 'Salvando…' : 'Salvar ordem'}</button>
          </>
        ) : (
          <>
            <button onClick={() => { setOrder(products); setSorting(true) }} disabled={products.length < 2} className="flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 font-medium hover:bg-gray-100 dark:hover:bg-gray-700 disabled:opacity-40">
              <FiMove /> Ordenar
            </button>
            <button onClick={onClose} className="p-2.5 -mr-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Fechar"><FiX size={24} /></button>
          </>
        )}
      </header>

      {sorting && (
        <p className="shrink-0 px-4 md:px-6 py-2 text-sm bg-amber-50 dark:bg-amber-900/30 text-amber-900 dark:text-amber-100">
          Arraste os cards para a posição desejada. Os primeiros aparecem no topo, em todos os caixas.
          <button onClick={bestSellersFirst} className="sm:hidden ml-1 font-semibold underline">Mais vendidos primeiro</button>
        </p>
      )}

      {/* Categorias (botão Categorias): escolher outra sem sair da venda */}
      {choosing && (
        <div className="flex-1 min-h-0 overflow-y-auto p-3 md:p-6">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3">
            {categories.map((c) => (
              <button
                key={c.id}
                onClick={() => { setChoosing(false); setQtyFor(null); onPickCategory?.(c.id) }}
                className={`text-left rounded-xl border-2 bg-white dark:bg-gray-800 border-l-[6px] ${c.color} px-4 py-4 min-h-[6rem] shadow-sm ${c.id === category?.id ? 'border-green-600 ring-2 ring-green-600/20' : 'border-gray-200 dark:border-gray-700 hover:border-green-400'}`}
              >
                <span className="block text-base md:text-lg font-semibold leading-tight line-clamp-2 text-gray-900 dark:text-white">{c.name}</span>
                <span className="mt-2 block text-sm text-gray-500 dark:text-gray-400">{c.count} {c.count === 1 ? 'produto' : 'produtos'}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Produtos */}
      <div className={`flex-1 min-h-0 overflow-y-auto p-3 md:p-6 ${choosing ? 'hidden' : ''}`}>
        <div ref={gridRef} className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-3" onPointerMove={moveDrag} onPointerUp={endDrag} onPointerCancel={endDrag}>
          {list.map((p, idx) => {
            const count = inCart(p)
            return (
              <button
                key={p.id}
                data-sort-idx={idx}
                onPointerDown={(e) => startDrag(e, idx)}
                onClick={() => tap(p)}
                className={`relative text-left rounded-xl border-2 bg-white dark:bg-gray-800 border-l-[6px] ${color} px-4 py-4 min-h-[6rem] shadow-sm transition-transform select-none ${
                  sorting ? 'cursor-grab touch-none border-dashed' : 'border-gray-200 dark:border-gray-700 hover:border-green-400 active:bg-green-50 dark:active:bg-gray-700'
                } ${dragIdx === idx ? 'scale-105 shadow-2xl ring-4 ring-green-600/30 z-10 cursor-grabbing' : ''} ${count && !sorting ? 'bg-green-50 dark:bg-green-900/20' : ''}`}
              >
                {sorting && <span className="absolute top-2 right-2 text-xs font-bold text-gray-400 tabular-nums">{idx + 1}</span>}
                {sorting && <FiMove className="absolute bottom-2 right-2 text-gray-400" />}
                {count > 0 && !sorting && (
                  <span className="absolute -top-2 -right-2 min-w-[1.75rem] h-7 px-2 rounded-full bg-green-600 text-white text-sm font-bold flex items-center justify-center shadow" aria-label={`${count} na venda`}>{count}</span>
                )}
                <span className="block text-base md:text-lg font-semibold leading-tight line-clamp-2 text-gray-900 dark:text-white pr-4">{p.name}</span>
                <span className="mt-2 flex items-center gap-1 text-sm md:text-base text-gray-600 dark:text-gray-300 tabular-nums">
                  {brl(p.price)}{p.soldBy === 'KG' ? '/kg' : ''} {p.soldBy === 'KG' && <LuScale size={14} />}
                </span>
              </button>
            )
          })}
          {list.length === 0 && <p className="col-span-full py-10 text-center text-gray-500">Nenhum produto nesta categoria.</p>}
        </div>
      </div>

      {/* Rodapé */}
      <footer className="shrink-0 flex items-center justify-between gap-4 px-4 md:px-6 py-3 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700">
        <div className="min-w-0">
          <p className="text-sm text-gray-500 dark:text-gray-400">Venda · {cartCount} {cartCount === 1 ? 'item' : 'itens'}</p>
          <p className="text-2xl md:text-3xl font-bold tabular-nums text-gray-900 dark:text-white">{brl(subtotal)}</p>
        </div>
        <div className="flex items-stretch gap-2 md:gap-3">
          {categories.length > 0 && (
            <button
              onClick={() => { setChoosing((v) => !v); setSorting(false) }}
              disabled={sorting}
              aria-pressed={choosing}
              className={`flex items-center gap-2 px-4 md:px-6 rounded-xl text-lg md:text-xl font-semibold disabled:opacity-50 ${choosing ? 'bg-gray-700 text-white dark:bg-gray-600' : 'bg-gray-200 hover:bg-gray-300 text-gray-800 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-100'}`}
            >
              <FiGrid size={20} /> Categorias
            </button>
          )}
          <button onClick={onClose} disabled={sorting} className="w-40 md:w-64 py-4 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-2xl font-bold">
            Concluir
          </button>
        </div>
      </footer>

      {qtyFor && (
        <QuantityPicker
          product={qtyFor}
          onCancel={() => setQtyFor(null)}
          onConfirm={(q) => { onAdd(qtyFor, q); setQtyFor(null) }}
        />
      )}
    </div>
  )
}

// Janelinha de quantidade: atalhos (1, 3, 5... 50) ou − / + e digitar.
// Também abre ao bipar um código de barras na tela de vendas.
export function QuantityPicker({ product, onCancel, onConfirm }) {
  const [qty, setQty] = useState(1)
  const set = (v) => setQty(Math.max(1, Math.min(999, Math.floor(Number(v) || 0))))

  // O leitor de código de barras manda um Enter logo depois dos números: esse Enter não confirma a quantidade
  const openedAt = useRef(Date.now())
  useEffect(() => {
    function onKey(e) {
      if (e.key === 'Enter') { e.preventDefault(); if (Date.now() - openedAt.current > 350) onConfirm(qty) }
      else if (e.key === 'Escape') { e.preventDefault(); onCancel() }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [qty, onConfirm, onCancel])

  // No PC (leitor de código de barras e teclado): o número já vem selecionado para digitar a quantidade.
  // No tablet não foca, para não abrir o teclado do aparelho.
  const inputRef = useRef(null)
  useEffect(() => {
    if (window.matchMedia?.('(pointer: coarse)').matches) return
    const t = setTimeout(() => { inputRef.current?.focus(); inputRef.current?.select() }, 30)
    return () => clearTimeout(t)
  }, [])

  return (
    <div className="fixed inset-0 z-[55] flex items-center justify-center bg-black/40 p-4 animate-fadeIn" onClick={onCancel}>
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-gray-800 shadow-2xl p-5" onClick={(e) => e.stopPropagation()} role="dialog" aria-label={`Quantidade de ${product.name}`}>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-semibold text-lg text-gray-900 dark:text-white leading-tight">{product.name}</p>
            <p className="text-sm text-gray-500 dark:text-gray-400">{brl(product.price)} cada</p>
          </div>
          <button onClick={onCancel} className="p-1.5 -mr-1.5 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-700" aria-label="Fechar"><FiX size={20} /></button>
        </div>

        <div className="mt-4 grid grid-cols-3 gap-2">
          {QUICK.map((n) => (
            <button key={n} onClick={() => setQty(n)}
              className={`py-3 rounded-xl text-lg font-semibold tabular-nums border-2 ${qty === n ? 'border-green-600 bg-green-50 dark:bg-green-900/30 text-green-800 dark:text-green-200' : 'border-gray-200 dark:border-gray-700 text-gray-800 dark:text-gray-100 hover:border-green-400'}`}>
              {n}
            </button>
          ))}
        </div>

        <div className="mt-4 flex items-center gap-2">
          <button onClick={() => set(qty - 1)} className="w-14 h-14 rounded-xl bg-gray-100 dark:bg-gray-700 flex items-center justify-center" aria-label="Diminuir"><FiMinus size={22} /></button>
          <input
            ref={inputRef}
            inputMode="numeric"
            value={qty}
            onChange={(e) => set(e.target.value.replace(/\D/g, ''))}
            onFocus={(e) => e.target.select()}
            className="flex-1 min-w-0 h-14 rounded-xl border-2 border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-center text-2xl font-bold tabular-nums"
            aria-label="Quantidade"
          />
          <button onClick={() => set(qty + 1)} className="w-14 h-14 rounded-xl bg-gray-100 dark:bg-gray-700 flex items-center justify-center" aria-label="Aumentar"><FiPlus size={22} /></button>
        </div>

        <button onClick={() => onConfirm(qty)} className="mt-4 w-full py-4 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xl font-bold">
          Adicionar {qty} · {brl(product.price * qty)}
        </button>
      </div>
    </div>
  )
}
