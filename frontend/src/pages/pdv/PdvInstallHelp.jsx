import { FiShare, FiPlusSquare, FiMoreVertical, FiDownload, FiCheckCircle } from 'react-icons/fi'
import { PdvModal } from './PdvModals.jsx'

const STEPS = {
  ios: {
    title: 'No iPhone ou iPad (Safari)',
    steps: [
      { icon: FiShare, text: <>Toque em <b>Compartilhar</b> (o quadrado com a seta para cima), na barra do Safari.</> },
      { icon: FiPlusSquare, text: <>Role as opções e toque em <b>Adicionar à Tela de Início</b>.</> },
      { icon: FiCheckCircle, text: <>Confirme em <b>Adicionar</b>. O ícone “PDV” aparece na tela de início.</> },
    ],
    note: 'No iPhone a instalação só funciona pelo Safari.',
  },
  android: {
    title: 'No Android (Chrome)',
    steps: [
      { icon: FiMoreVertical, text: <>Toque no menu <b>⋮</b> do Chrome, no canto de cima.</> },
      { icon: FiDownload, text: <>Toque em <b>Instalar app</b> (ou <b>Adicionar à tela inicial</b>).</> },
      { icon: FiCheckCircle, text: <>Confirme. O ícone “PDV” aparece junto dos outros apps.</> },
    ],
  },
  desktop: {
    title: 'No computador (Chrome ou Edge)',
    steps: [
      { icon: FiDownload, text: <>Clique no ícone de <b>instalar</b> no fim da barra de endereço (um monitor com seta).</> },
      { icon: FiMoreVertical, text: <>Ou abra o menu do navegador e escolha <b>Instalar ZapCakes PDV</b> (no Edge: <b>Aplicativos → Instalar</b>).</> },
      { icon: FiCheckCircle, text: <>O PDV abre em janela própria e ganha atalho na área de trabalho.</> },
    ],
    note: 'O Firefox e o Safari do Mac não instalam apps assim: use o Chrome ou o Edge.',
  },
}

export function InstallHelpModal({ platform, onClose }) {
  const s = STEPS[platform] || STEPS.desktop
  return (
    <PdvModal title="Instalar o PDV como app" onClose={onClose}>
      <div className="space-y-4">
        <p className="text-base md:text-sm text-gray-600 dark:text-gray-300">
          Instalado, o PDV abre direto no caixa, em tela cheia, e funciona sem internet.
        </p>
        <h3 className="font-semibold text-gray-900 dark:text-white">{s.title}</h3>
        <ol className="space-y-3">
          {s.steps.map(({ icon: Icon, text }, i) => (
            <li key={i} className="flex items-start gap-3">
              <span className="shrink-0 w-9 h-9 rounded-full bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400 flex items-center justify-center">
                <Icon size={18} />
              </span>
              <p className="pt-1.5 text-base md:text-sm text-gray-700 dark:text-gray-200">{text}</p>
            </li>
          ))}
        </ol>
        {s.note && <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">{s.note}</p>}
        <button onClick={onClose} className="w-full py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold">Entendi</button>
      </div>
    </PdvModal>
  )
}
