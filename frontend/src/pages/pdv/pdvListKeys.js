import { useState, useEffect } from 'react'

// Navegação pelo teclado numa lista filtrada (Produtos, Fornecedores):
// ↑ ↓ marcam o item, Enter abre o registro marcado. Com algo digitado na busca, o primeiro já vem marcado.
// Os itens da lista precisam ter data-idx={índice}; o marcado rola para ficar à vista.
export function useListKeys({ items, onOpen, resetKey, hasQuery, listRef }) {
  const [active, setActive] = useState(-1)

  useEffect(() => { setActive(hasQuery ? 0 : -1) }, [resetKey]) // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (active < 0 || !listRef.current) return
    // A mesma lista pode existir em dois formatos (tabela no PC, cartões no celular): usa o que está à vista
    const el = [...listRef.current.querySelectorAll(`[data-idx="${active}"]`)].find((e) => e.offsetParent !== null)
    el?.scrollIntoView({ block: 'nearest' })
  }, [active, listRef])

  function onKeyDown(e) {
    if (!items.length) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActive((i) => Math.min(items.length - 1, i + 1))
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActive((i) => Math.max(0, i - 1))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      const item = items[active] ?? (items.length === 1 ? items[0] : null)
      if (item) onOpen(item)
    }
  }

  return { active: Math.min(active, items.length - 1), setActive, onKeyDown }
}
