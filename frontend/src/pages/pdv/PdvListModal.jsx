import { FiX, FiSearch, FiRefreshCw } from 'react-icons/fi'

// Molde padrão dos modais de lista do PDV (Produtos, Pedidos da confeitaria e os próximos):
// título grande com resumo, busca com ↑ ↓ e Enter, filtros em pílulas, lista (tabela no PC, cartões no tablet
// e no celular) e rodapé com as ações. Todo modal de lista do PDV usa este molde, para ficarem idênticos.
//
// search: { ref, value, onChange(texto), onKeyDown, placeholder, label }
// filters: [[id, rótulo]]; filter: id marcado; onFilter(id)
// listRef: vai na área da lista (a navegação pelo teclado rola até o item marcado)
// onRefresh: botão de atualizar (só o ícone) no topo, ao lado do Fechar; refreshing gira o ícone; refreshTitle é a dica
export function PdvListModal({ title, subtitle, notice, onClose, onRefresh, refreshing = false, refreshTitle = 'Atualizar', search, filters, filter, onFilter, listRef, footer, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-stretch md:items-center justify-center bg-black/50 animate-fadeIn">
      <div className="w-full h-[100dvh] md:h-[88vh] md:max-w-6xl md:mx-6 bg-white dark:bg-gray-900 md:rounded-2xl shadow-2xl overflow-hidden flex flex-col" role="dialog" aria-label={title}>
        {/* Cabeçalho */}
        <div className="shrink-0 px-4 md:px-8 pt-4 md:pt-7 pb-3 md:pb-4 border-b border-gray-200 dark:border-gray-700">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">{title}</h2>
              <p className="text-sm text-gray-500 dark:text-gray-400 mt-1">{subtitle}</p>
              {notice}
            </div>
            <div className="flex items-center gap-1 -mr-2">
              {onRefresh && (
                <button onClick={onRefresh} disabled={refreshing} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800 disabled:opacity-60" title={refreshTitle} aria-label={refreshTitle}>
                  <FiRefreshCw size={22} className={refreshing ? 'animate-spin' : ''} />
                </button>
              )}
              <button onClick={onClose} className="p-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Fechar"><FiX size={24} /></button>
            </div>
          </div>

          {search && (
            <div className="mt-4">
              <div className="relative">
                <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={18} />
                <input
                  ref={search.ref}
                  autoFocus
                  value={search.value}
                  onChange={(e) => search.onChange(e.target.value)}
                  onKeyDown={search.onKeyDown}
                  placeholder={search.placeholder}
                  className="w-full pl-11 pr-4 py-3 rounded-xl border-2 border-green-600 bg-white dark:bg-gray-800 text-base focus:outline-none focus:ring-4 focus:ring-green-600/20"
                  aria-label={search.label}
                />
              </div>
            </div>
          )}

          {filters?.length > 0 && (
            <div className="mt-3 flex items-center gap-2 overflow-x-auto pb-1 -mx-1 px-1">
              {filters.map(([id, label]) => (
                <button
                  key={id}
                  onClick={() => onFilter(id)}
                  className={`shrink-0 px-3.5 py-1.5 rounded-full text-sm font-medium ${filter === id ? 'bg-green-600 text-white' : 'bg-gray-100 dark:bg-gray-800 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-700'}`}
                >
                  {label}
                </button>
              ))}
              {search?.onKeyDown && <span className="hidden lg:inline ml-auto shrink-0 text-xs text-gray-500 dark:text-gray-400">Use <b>↑ ↓</b> para escolher e <b>Enter</b> para abrir</span>}
            </div>
          )}
        </div>

        {/* Lista */}
        <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto bg-gray-50 dark:bg-gray-900">
          {children}
        </div>

        {/* Rodapé: ações */}
        {footer && (
          <div className="shrink-0 flex gap-2 md:gap-3 justify-end px-4 md:px-8 py-3 md:py-4 border-t border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900">
            {footer}
          </div>
        )}
      </div>
    </div>
  )
}

// Botão secundário do rodapé (ex.: "Atualizar produtos") e principal (ex.: "Novo produto")
export const listFooterSecondary = 'flex-1 md:flex-none flex items-center justify-center gap-2 px-5 py-3 rounded-xl border-2 border-gray-300 dark:border-gray-600 hover:bg-gray-100 dark:hover:bg-gray-800 font-semibold text-gray-700 dark:text-gray-200 disabled:opacity-60'
export const listFooterPrimary = 'flex-1 md:flex-none flex items-center justify-center gap-2 px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold'

// Estilo da linha da tabela (PC) e do cartão (tablet/celular), com o item marcado pelo teclado
export const listRowClass = (active) => `cursor-pointer scroll-mt-12 ${active ? 'bg-green-50 dark:bg-green-900/30 shadow-[inset_4px_0_0_#16a34a]' : 'hover:bg-green-50/60 dark:hover:bg-gray-700/60'}`
export const listCardClass = (active) => `text-left rounded-xl bg-white dark:bg-gray-800 shadow-sm p-4 border-2 ${active ? 'border-green-600' : 'border-transparent'}`
export const listTableClass = 'hidden lg:table w-full text-sm'
export const listTheadClass = 'sticky top-0 z-10 bg-white dark:bg-gray-800 text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400 shadow-sm'
export const listTbodyClass = 'divide-y divide-gray-200 dark:divide-gray-700 bg-white dark:bg-gray-800'
export const listCardsClass = 'lg:hidden p-3 md:p-4 grid grid-cols-1 md:grid-cols-2 gap-3'

// Campo dos cartões (rótulo em cima, valor embaixo)
export function ListInfo({ label, value, warn }) {
  return (
    <div className="min-w-0">
      <dt className="text-gray-400">{label}</dt>
      <dd className={`truncate ${warn ? 'font-semibold text-amber-600 dark:text-amber-400' : 'text-gray-700 dark:text-gray-200'}`}>{value}</dd>
    </div>
  )
}
