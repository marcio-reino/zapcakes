import { useState, useEffect, useRef, useMemo } from 'react'
import toast from 'react-hot-toast'
import {
  FiX, FiShield, FiSmartphone, FiFileText, FiUpload, FiEye, FiEyeOff, FiCheckCircle, FiAlertTriangle, FiLock, FiTrash2, FiDownload, FiPrinter,
  FiUsers, FiSearch,
} from 'react-icons/fi'
import api from '../../services/api.js'
import { usePasswordConfirm } from './PdvPasswordConfirm.jsx'
import { phoneMask, cpfMask } from './PdvTermPayment.jsx'
import {
  readPrinterPrefs, savePrinterPrefs, readReceiptSettings, saveReceiptSettings, receiptLines, printSale, sampleSale, isAndroid, isWindows,
  qrBlockCanvas, PRINT_QUALITY, loadReceiptFont,
} from './pdvPrinter.js'

// Central de configurações do PDV: menu lateral (mesmo estilo do painel) + conteúdo de cada seção.
// `soon` = item visível mas desativado, com o aviso ao lado.
// Certificado A1 desativado por enquanto (o download das notas usa o serviço por chave); o código continua pronto.
const SECTIONS = [
  { id: 'certificate', label: 'Certificado digital', icon: FiShield, soon: 'desativado' },
  { id: 'app', label: 'Aplicativo', icon: FiSmartphone },
  { id: 'printer', label: 'Impressora e cupom', icon: FiPrinter },
  { id: 'customers', label: 'Clientes', icon: FiUsers },
  { id: 'nfce', label: 'Cupom fiscal (NFC-e)', icon: FiFileText, soon: 'em breve' },
]
const FIRST_SECTION = SECTIONS.find((s) => !s.soon).id

const fmtDoc = (d) => {
  const s = String(d || '')
  if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  return s
}
const dateBr = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '')

export function SettingsModal({ onClose, app, dark, onToggleTheme, onInstall, vkEnabled, onToggleVk, scale, scales, onScale, kbPref, onKbPref }) {
  const [section, setSection] = useState(FIRST_SECTION)

  useEffect(() => {
    function onKey(e) { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  return (
    <div className="fixed inset-0 z-50 flex items-stretch md:items-center justify-center bg-black/50 animate-fadeIn">
      <div className="w-full h-[100dvh] md:h-[85vh] md:max-w-5xl md:mx-6 bg-white dark:bg-gray-900 md:rounded-2xl shadow-2xl overflow-hidden flex flex-col md:flex-row" role="dialog" aria-label="Configurações">
        {/* Menu lateral no mesmo estilo do menu do PDV (no celular vira uma faixa no topo) */}
        <aside className="shrink-0 md:w-60 bg-white dark:bg-gray-800 border-b md:border-b-0 md:border-r border-gray-200 dark:border-gray-700 flex md:flex-col">
          <nav className="flex md:flex-col py-1 md:py-4 overflow-x-auto md:overflow-visible flex-1 text-base md:text-sm text-gray-800 dark:text-gray-100" aria-label="Seções das configurações">
            {SECTIONS.map(({ id, label, icon: Icon, soon }) => {
              const active = section === id
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => !soon && setSection(id)}
                  disabled={soon}
                  aria-current={active ? 'page' : undefined}
                  className={`shrink-0 w-auto md:w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-100 dark:hover:bg-gray-700 ${
                    active ? 'bg-gray-100 dark:bg-gray-700 font-semibold' : ''
                  } disabled:opacity-50 disabled:cursor-not-allowed disabled:hover:bg-transparent`}
                >
                  <Icon size={18} className={active ? 'text-green-700 dark:text-green-400' : 'text-gray-500'} />
                  <span className="flex-1 whitespace-nowrap">{label}</span>
                  {soon && <kbd className="ml-auto shrink-0 whitespace-nowrap text-xs text-gray-400 font-normal">{soon}</kbd>}
                </button>
              )
            })}
          </nav>
        </aside>

        {/* Conteúdo */}
        <main className="flex-1 min-h-0 flex flex-col">
          <header className="shrink-0 flex items-start justify-between gap-4 px-5 md:px-8 pt-5 md:pt-7 pb-3">
            <h1 className="text-3xl md:text-4xl font-bold text-gray-900 dark:text-white">Configurações</h1>
            <button onClick={onClose} className="p-2 -mr-2 rounded-lg text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Fechar configurações"><FiX size={26} /></button>
          </header>
          <div className="flex-1 min-h-0 overflow-y-auto px-5 md:px-8 pb-8">
            {section === 'certificate' && <CertificateSection />}
            {section === 'printer' && <PrinterSection />}
            {section === 'customers' && <CustomersSection />}
            {section === 'app' && <AppSection app={app} dark={dark} onToggleTheme={onToggleTheme} onInstall={onInstall} vkEnabled={vkEnabled} onToggleVk={onToggleVk} scale={scale} scales={scales} onScale={onScale} kbPref={kbPref} onKbPref={onKbPref} />}
          </div>
        </main>
      </div>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Certificado digital
// ---------------------------------------------------------------------------
function CertificateSection() {
  const [cert, setCert] = useState(undefined) // undefined = carregando, null = nenhum
  const [replacing, setReplacing] = useState(false)

  useEffect(() => {
    api.get('/company/certificate')
      .then(({ data }) => setCert(data.certificate))
      .catch(() => { setCert(null); toast.error('Não foi possível carregar o certificado') })
  }, [])

  async function remove() {
    if (!window.confirm('Remover o certificado digital? A emissão de cupom fiscal e a busca de notas na SEFAZ deixam de funcionar até cadastrar outro.')) return
    try {
      await api.delete('/company/certificate')
      setCert(null)
      toast.success('Certificado removido')
    } catch {
      toast.error('Não foi possível remover')
    }
  }

  return (
    <section className="space-y-6 max-w-2xl">
      <div>
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Certificado digital</h2>
        <p className="mt-1 text-base md:text-sm text-gray-600 dark:text-gray-300">Certificado A1 da empresa (arquivo .pfx ou .p12, com senha).</p>
      </div>

      {cert === undefined && <p className="text-gray-500">Carregando…</p>}

      {cert && !replacing && <CertificateCard cert={cert} onReplace={() => setReplacing(true)} onRemove={remove} />}

      {(cert === null || replacing) && (
        <CertificateForm
          replacing={!!cert}
          onCancel={cert ? () => setReplacing(false) : null}
          onSaved={(c) => { setCert(c); setReplacing(false) }}
        />
      )}

      <p className="flex items-start gap-2 text-sm md:text-xs text-gray-500 dark:text-gray-400">
        <FiLock className="mt-0.5 shrink-0" />
        O arquivo e a senha ficam guardados criptografados no servidor e são usados só para os documentos fiscais da sua empresa. A senha não aparece de novo depois de salva.
      </p>
    </section>
  )
}

function CertificateCard({ cert, onReplace, onRemove }) {
  const tone = cert.status === 'EXPIRED'
    ? { box: 'border-red-300 dark:border-red-800', chip: 'bg-red-100 text-red-700 dark:bg-red-900/40 dark:text-red-300', icon: FiAlertTriangle, text: `Vencido em ${dateBr(cert.validTo)}` }
    : cert.status === 'EXPIRING'
      ? { box: 'border-amber-300 dark:border-amber-800', chip: 'bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300', icon: FiAlertTriangle, text: `Vence em ${cert.days} ${cert.days === 1 ? 'dia' : 'dias'} (${dateBr(cert.validTo)})` }
      : { box: 'border-gray-200 dark:border-gray-700', chip: 'bg-green-100 text-green-700 dark:bg-green-900/40 dark:text-green-300', icon: FiCheckCircle, text: `Válido até ${dateBr(cert.validTo)}` }
  const Icon = tone.icon
  return (
    <div className={`rounded-xl border-2 ${tone.box} p-4 md:p-5 space-y-3`}>
      <div className="flex items-start gap-3">
        <span className="shrink-0 w-11 h-11 rounded-xl bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-400 flex items-center justify-center"><FiShield size={22} /></span>
        <div className="min-w-0">
          <p className="text-lg font-bold text-gray-900 dark:text-white break-words">{cert.subjectName}</p>
          {cert.document && <p className="text-base md:text-sm text-gray-600 dark:text-gray-300 tabular-nums">{cert.document.length === 14 ? 'CNPJ' : 'CPF'} {fmtDoc(cert.document)}</p>}
          {cert.issuerName && <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Emitido por {cert.issuerName}</p>}
        </div>
      </div>
      <span className={`inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-sm font-semibold ${tone.chip}`}><Icon size={14} /> {tone.text}</span>
      {cert.documentMismatch && (
        <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300">
          <FiAlertTriangle className="mt-0.5 shrink-0" /> O CNPJ do certificado é diferente do CNPJ cadastrado em Empresa. Confira se é o certificado certo.
        </p>
      )}
      <div className="flex flex-col sm:flex-row gap-2 pt-1">
        <button onClick={onReplace} className="flex items-center justify-center gap-2 px-4 py-3 md:py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white font-semibold">
          <FiUpload size={18} /> Substituir certificado
        </button>
        <button onClick={onRemove} className="flex items-center justify-center gap-2 px-4 py-3 md:py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-200 hover:text-red-600">
          <FiTrash2 size={18} /> Remover
        </button>
      </div>
    </div>
  )
}

function CertificateForm({ replacing, onCancel, onSaved }) {
  const [file, setFile] = useState(null)
  const [password, setPassword] = useState('')
  const [show, setShow] = useState(false)
  const [saving, setSaving] = useState(false)
  const fileRef = useRef(null)

  function pick(f) {
    if (!f) return
    if (!/\.(pfx|p12)$/i.test(f.name)) { toast.error('Escolha o arquivo .pfx ou .p12 do certificado A1'); return }
    if (f.size > 200 * 1024) { toast.error('Arquivo grande demais para um certificado A1'); return }
    setFile(f)
  }

  async function submit(e) {
    e.preventDefault()
    if (!file) return toast.error('Escolha o arquivo do certificado')
    if (!password) return toast.error('Informe a senha do certificado')
    setSaving(true)
    try {
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result).replace(/^data:[^,]*,/, ''))
        reader.onerror = reject
        reader.readAsDataURL(file)
      })
      const { data } = await api.put('/company/certificate', { file: base64, password, fileName: file.name })
      setPassword('')
      toast.success('Certificado cadastrado')
      onSaved(data.certificate)
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível cadastrar o certificado')
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="rounded-xl border-2 border-gray-200 dark:border-gray-700 p-4 md:p-5 space-y-4">
      <p className="text-lg font-bold text-gray-900 dark:text-white">{replacing ? 'Novo certificado' : 'Cadastrar certificado'}</p>

      <div>
        <span className="block text-base lg:text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Arquivo do certificado</span>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); pick(e.dataTransfer.files?.[0]) }}
          className="w-full flex flex-col items-center justify-center gap-1 px-4 py-6 rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600 hover:border-green-600 text-gray-600 dark:text-gray-300"
        >
          <FiUpload size={24} />
          {file ? <span className="font-semibold text-gray-900 dark:text-white break-all">{file.name}</span> : <span>Escolha ou arraste o arquivo <b>.pfx</b> ou <b>.p12</b></span>}
        </button>
        <input ref={fileRef} type="file" accept=".pfx,.p12,application/x-pkcs12" className="hidden" onChange={(e) => pick(e.target.files?.[0])} />
      </div>

      <div>
        <label htmlFor="cert-password" className="block text-base lg:text-sm font-medium text-gray-700 dark:text-gray-300 mb-1">Senha do certificado</label>
        <div className="relative">
          <input
            id="cert-password"
            type={show ? 'text' : 'password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            autoComplete="off"
            className="w-full pl-4 pr-12 py-3 md:py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-base md:text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-600"
            placeholder="Senha que veio com o certificado"
          />
          <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-2 top-1/2 -translate-y-1/2 p-2 text-gray-500" aria-label={show ? 'Esconder senha' : 'Mostrar senha'}>
            {show ? <FiEyeOff size={18} /> : <FiEye size={18} />}
          </button>
        </div>
      </div>

      <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
        {onCancel && <button type="button" onClick={onCancel} className="px-4 py-3 md:py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 font-medium">Cancelar</button>}
        <button type="submit" disabled={saving} className="px-6 py-3 md:py-2.5 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">
          {saving ? 'Conferindo o certificado…' : replacing ? 'Salvar novo certificado' : 'Cadastrar certificado'}
        </button>
      </div>
    </form>
  )
}

// ---------------------------------------------------------------------------
// Aplicativo (instalar e tema)
// ---------------------------------------------------------------------------
function AppSection({ app, dark, onToggleTheme, onInstall, vkEnabled, onToggleVk, scale = 100, scales = [], onScale, kbPref = 'auto', onKbPref }) {
  return (
    <section className="space-y-6 max-w-2xl">
      <div>
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Aplicativo</h2>
        <p className="mt-1 text-base md:text-sm text-gray-600 dark:text-gray-300">Como o PDV aparece neste aparelho.</p>
      </div>
      <div className="rounded-xl border-2 border-gray-200 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-700">
        <div className="flex items-center justify-between gap-4 p-4 md:p-5">
          <div>
            <p className="font-semibold text-gray-900 dark:text-white">Instalar o PDV</p>
            <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Abre direto no caixa, em tela cheia, e funciona sem internet.</p>
          </div>
          {app?.installed
            ? <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-green-700 dark:text-green-400"><FiCheckCircle /> Instalado</span>
            : <button onClick={onInstall} className="shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-green-600 hover:bg-green-700 text-white font-semibold"><FiDownload size={18} /> Instalar</button>}
        </div>
        <div className="flex items-center justify-between gap-4 p-4 md:p-5">
          <div>
            <p className="font-semibold text-gray-900 dark:text-white">Tema escuro</p>
            <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Menos brilho no balcão à noite.</p>
          </div>
          <button type="button" role="switch" aria-checked={dark} aria-label="Tema escuro" onClick={onToggleTheme}
            className={`relative shrink-0 w-12 h-7 rounded-full transition-colors ${dark ? 'bg-green-600' : 'bg-gray-300 dark:bg-gray-600'}`}>
            <span className={`absolute top-0.5 left-0.5 w-6 h-6 bg-white rounded-full shadow transition-transform ${dark ? 'translate-x-5' : ''}`} />
          </button>
        </div>
        {scales.length > 0 && (
          <div className="p-4 md:p-5">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="font-semibold text-gray-900 dark:text-white">Tamanho da tela</p>
                <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Aumenta letras, botões e cards do PDV. Útil em tablet grande. Vale só para este aparelho.</p>
              </div>
              <span className="shrink-0 text-lg font-bold tabular-nums text-gray-900 dark:text-white">{scale}%</span>
            </div>
            <div className="mt-3 grid grid-cols-3 sm:grid-cols-6 gap-2" role="radiogroup" aria-label="Tamanho da tela">
              {scales.map((s) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={scale === s}
                  onClick={() => onScale(s)}
                  className={`py-2.5 rounded-lg border-2 font-semibold tabular-nums ${scale === s ? 'border-green-600 bg-green-50 dark:bg-green-900/30 text-green-800 dark:text-green-200' : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-green-400'}`}
                >
                  {s}%{s === 100 && <span className="block text-[10px] font-normal opacity-70 leading-none">padrão</span>}
                </button>
              ))}
            </div>
          </div>
        )}
        <div className="flex items-center justify-between gap-4 p-4 md:p-5">
          <div>
            <p className="font-semibold text-gray-900 dark:text-white">Teclado virtual</p>
            <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">
              Para tablet: ao tocar na busca, abre o teclado do PDV (padrão brasileiro) logo abaixo do campo, no lugar do teclado do aparelho. Vale só para este aparelho.
            </p>
          </div>
          <button type="button" role="switch" aria-checked={!!vkEnabled} aria-label="Teclado virtual" onClick={onToggleVk}
            className={`relative shrink-0 w-12 h-7 rounded-full transition-colors ${vkEnabled ? 'bg-green-600' : 'bg-gray-300 dark:bg-gray-600'}`}>
            <span className={`absolute top-0.5 left-0.5 w-6 h-6 bg-white rounded-full shadow transition-transform ${vkEnabled ? 'translate-x-5' : ''}`} />
          </button>
        </div>
        <div className="p-4 md:p-5">
          <p className="font-semibold text-gray-900 dark:text-white">Barra de atalhos do teclado</p>
          <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">
            F2 Buscar, F9 Remover último item, F10 Cobrar e Esc Limpar, no rodapé. Só faz sentido com teclado físico. Vale só para este aparelho.
          </p>
          <div className="mt-3 grid grid-cols-3 gap-2" role="radiogroup" aria-label="Barra de atalhos do teclado">
            {[['auto', 'Automático', 'com teclado físico'], ['on', 'Mostrar', 'sempre'], ['off', 'Esconder', 'nunca']].map(([v, label, hint]) => (
              <button key={v} type="button" role="radio" aria-checked={kbPref === v} onClick={() => onKbPref?.(v)}
                className={`py-2.5 rounded-lg border-2 font-semibold ${kbPref === v ? 'border-green-600 bg-green-50 dark:bg-green-900/30 text-green-800 dark:text-green-200' : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200 hover:border-green-400'}`}>
                {label}
                <span className="block text-[11px] font-normal opacity-70 leading-tight">{hint}</span>
              </button>
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Impressora (deste aparelho) e textos do cupom (da conta)
// ---------------------------------------------------------------------------
const WIDTHS = [[48, '80 mm'], [32, '58 mm']]
// Driver de impressão (app Android): o APK fica em frontend/public/downloads, servido pelo próprio ZapCakes
// Drivers de impressão: app Android (APK) e programa para Windows (EXE), servidos pelo próprio ZapCakes
const PRINT_DRIVERS = [
  { id: 'android', label: 'Android', file: 'zapcakes-print.apk', url: '/downloads/zapcakes-print.apk', version: '1.1.7' },
  { id: 'windows', label: 'Windows', file: 'ZapCakesPrint.exe', url: '/downloads/ZapCakesPrint.exe', version: '1.2.0' },
]

function Switch({ checked, onChange, label }) {
  return (
    <button type="button" role="switch" aria-checked={checked} aria-label={label} onClick={() => onChange(!checked)}
      className={`relative shrink-0 w-12 h-7 rounded-full transition-colors ${checked ? 'bg-green-600' : 'bg-gray-300 dark:bg-gray-600'}`}>
      <span className={`absolute top-0.5 left-0.5 w-6 h-6 bg-white rounded-full shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
    </button>
  )
}

// QR Code da loja com o texto ao lado, igual ao que sai no papel (mesma imagem mandada à impressora)
// Tom da prévia em cada qualidade de impressão (imitando a térmica mais clara)
const PREVIEW_TONE = { normal: { text: 'text-black', img: '' }, eco: { text: 'text-gray-600', img: 'opacity-75' }, max: { text: 'text-gray-400', img: 'opacity-50' } }

function QrPreview({ qr, width, quality }) {
  const [fontOk, setFontOk] = useState(false)
  useEffect(() => { loadReceiptFont().then(setFontOk) }, [])
  const src = useMemo(() => {
    try { return qrBlockCanvas(qr, width, quality).toDataURL() } catch { return null }
  }, [qr.url, qr.text, width, quality, fontOk])
  if (!src) return null
  return <img src={src} alt="QR Code da loja online" style={{ width: `${width}ch`, imageRendering: 'pixelated' }} className={`block ${PREVIEW_TONE[quality]?.img || ''}`} />
}

function PrinterSection() {
  const [prefs, setPrefs] = useState(readPrinterPrefs)
  const [form, setForm] = useState(null) // { companyName, receiptHeader, receiptFooter: [3], qrEnabled, qrText, storeUrl, storeActive }
  const [saved, setSaved] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    api.get('/pdv/settings')
      .then(({ data }) => { setForm(data); setSaved(data); saveReceiptSettings(data) })
      .catch(() => {
        const local = readReceiptSettings()
        setForm(local)
        setSaved(local)
        toast.error('Sem conexão: mostrando os textos guardados neste aparelho')
      })
  }, [])

  const update = (patch) => {
    const next = { ...prefs, ...patch }
    setPrefs(next)
    savePrinterPrefs(next)
  }
  const setFooter = (i, v) => setForm((f) => ({ ...f, receiptFooter: f.receiptFooter.map((x, j) => (j === i ? v : x)) }))
  const dirty = form && saved && (form.receiptHeader !== saved.receiptHeader || form.receiptFooter.some((x, i) => x !== saved.receiptFooter[i])
    || !!form.qrEnabled !== !!saved.qrEnabled || (form.qrText || '') !== (saved.qrText || '')
    || !!form.orderShowPrices !== !!saved.orderShowPrices || (form.orderQrEnabled !== false) !== (saved.orderQrEnabled !== false))

  async function save() {
    setSaving(true)
    try {
      const { data } = await api.put('/pdv/settings', {
        receiptHeader: form.receiptHeader, receiptFooter: form.receiptFooter, qrEnabled: !!form.qrEnabled, qrText: form.qrText || '',
        orderShowPrices: !!form.orderShowPrices, orderQrEnabled: form.orderQrEnabled !== false,
      })
      setForm(data)
      setSaved(data)
      saveReceiptSettings(data)
      toast.success('Cupom salvo')
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível salvar')
    } finally {
      setSaving(false)
    }
  }

  function test() {
    const err = printSale(sampleSale(), { prefs, settings: form || readReceiptSettings() })
    if (err) toast.error(err)
    else toast.success('Cupom de teste enviado ao ZapCakes Print')
  }

  const input = 'w-full px-4 py-3 md:py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-base md:text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-600'
  const label = 'block text-base lg:text-sm font-medium text-gray-700 dark:text-gray-300 mb-1'
  const preview = form ? receiptLines(sampleSale(), form, prefs.width) : []

  return (
    <section className="space-y-8 max-w-4xl">
      <div>
        <h2 className="text-2xl font-bold text-gray-900 dark:text-white">Impressora e cupom</h2>
        <p className="mt-1 text-base md:text-sm text-gray-600 dark:text-gray-300">Cupom da venda na impressora térmica. Não é documento fiscal.</p>
      </div>

      {/* Neste aparelho */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">Neste aparelho</h3>
        <div className="rounded-xl border-2 border-gray-200 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-700">
          <div className="flex items-center justify-between gap-4 p-4 md:p-5">
            <div>
              <p className="font-semibold text-gray-900 dark:text-white">Imprimir o cupom ao finalizar a venda</p>
              <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Desligado, o cupom só sai pelo botão "Imprimir cupom" no fim da venda ou na movimentação do caixa.</p>
            </div>
            <Switch checked={prefs.auto} onChange={(v) => update({ auto: v })} label="Imprimir o cupom ao finalizar a venda" />
          </div>
          <div className="p-4 md:p-5 space-y-2">
            <div className="space-y-3">
              <div>
                <p className="font-semibold text-gray-900 dark:text-white">Driver ZapCakes Print</p>
                <p className="mt-1 text-sm md:text-xs text-gray-600 dark:text-gray-300">O cupom sai direto na impressora térmica da rede, configurada pelo driver ZapCakes Print.</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {PRINT_DRIVERS.map((d) => {
                  const mine = d.id === (isWindows() ? 'windows' : isAndroid() ? 'android' : '')
                  return (
                    <a key={d.id} href={d.url} download={d.file}
                      className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-lg font-semibold ${mine ? 'bg-green-600 hover:bg-green-700 text-white' : 'bg-gray-100 hover:bg-gray-200 text-gray-800 dark:bg-gray-700 dark:hover:bg-gray-600 dark:text-gray-100'}`}>
                      <FiDownload size={18} /> Baixar para {d.label} <span className="font-normal text-xs opacity-80">v{d.version}</span>
                    </a>
                  )
                })}
              </div>
            </div>
            {!isAndroid() && !isWindows() && (
              <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300"><FiAlertTriangle className="mt-0.5 shrink-0" /> O driver ZapCakes Print funciona em Android e Windows.</p>
            )}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 p-4 md:p-5">
            <div>
              <p className="font-semibold text-gray-900 dark:text-white">Largura do papel</p>
              <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">A maioria das térmicas de balcão usa 80 mm.</p>
            </div>
            <div className="flex gap-2" role="radiogroup" aria-label="Largura do papel">
              {WIDTHS.map(([w, text]) => (
                <button key={w} type="button" role="radio" aria-checked={prefs.width === w} onClick={() => update({ width: w })}
                  className={`px-4 py-2.5 rounded-lg border-2 font-semibold ${prefs.width === w ? 'border-green-600 bg-green-50 dark:bg-green-900/30 text-green-800 dark:text-green-200' : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'}`}>
                  {text}
                </button>
              ))}
            </div>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-4 p-4 md:p-5">
            <div>
              <p className="font-semibold text-gray-900 dark:text-white">Qualidade da impressão</p>
              <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Nos modos econômicos as letras saem mais claras (só parte dos pontos é impressa) e a impressora aquece menos. O tamanho do cupom não muda. No Windows, precisa do driver 1.1.0 ou mais novo.</p>
            </div>
            <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="Qualidade da impressão">
              {Object.entries(PRINT_QUALITY).map(([id, q]) => (
                <button key={id} type="button" role="radio" aria-checked={prefs.quality === id} onClick={() => update({ quality: id })}
                  className={`px-4 py-2.5 rounded-lg border-2 font-semibold ${prefs.quality === id ? 'border-green-600 bg-green-50 dark:bg-green-900/30 text-green-800 dark:text-green-200' : 'border-gray-200 dark:border-gray-700 text-gray-700 dark:text-gray-200'}`}>
                  {q.label}
                </button>
              ))}
            </div>
          </div>
          <div className="flex items-center justify-between gap-4 p-4 md:p-5">
            <p className="text-sm text-gray-600 dark:text-gray-300">Confira se a impressora está ligada e configurada.</p>
            <button type="button" onClick={test} className="shrink-0 flex items-center gap-2 px-4 py-2.5 rounded-lg bg-gray-900 dark:bg-gray-100 dark:text-gray-900 text-white font-semibold">
              <FiPrinter /> Imprimir teste
            </button>
          </div>
        </div>
      </div>

      {/* Textos do cupom */}
      <div className="space-y-3">
        <h3 className="text-sm font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">Cupom · todos os aparelhos</h3>
        {!form ? <p className="text-gray-500">Carregando…</p> : (
          <div className="grid lg:grid-cols-[1fr_auto] gap-6 items-start">
            <div className="space-y-4">
              <div>
                <span className={label}>Cabeçalho</span>
                <p className="px-4 py-3 md:py-2.5 rounded-lg bg-gray-100 dark:bg-gray-800 font-bold text-gray-900 dark:text-white">{form.companyName || 'Nome da empresa'}</p>
                <p className="mt-1 text-sm md:text-xs text-gray-500 dark:text-gray-400">É sempre o nome da empresa (cadastro da Empresa no painel).</p>
              </div>
              <div>
                <label htmlFor="rc-header" className={label}>Linha abaixo do nome</label>
                <input id="rc-header" value={form.receiptHeader} onChange={(e) => setForm({ ...form, receiptHeader: e.target.value })} maxLength={48} className={input} placeholder="Ex.: Rua das Flores, 123 · (21) 99999-0000" />
              </div>
              {[0, 1, 2].map((i) => (
                <div key={i}>
                  <label htmlFor={`rc-footer-${i}`} className={label}>Rodapé · linha {i + 1}</label>
                  <input id={`rc-footer-${i}`} value={form.receiptFooter[i]} onChange={(e) => setFooter(i, e.target.value)} maxLength={48} className={input}
                    placeholder={['Ex.: Obrigado pela preferência!', 'Ex.: Encomendas pelo WhatsApp (21) 99999-0000', 'Ex.: Siga @minhaconfeitaria'][i]} />
                </div>
              ))}
              {/* QR Code da loja online no rodapé */}
              <div className="rounded-xl border-2 border-gray-200 dark:border-gray-700 p-4 md:p-5 space-y-3">
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-semibold text-gray-900 dark:text-white">QR Code da loja online no rodapé</p>
                    <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400 break-all">
                      {form.storeUrl ? `Leva a ${form.storeUrl}` : 'A loja online ainda não tem endereço.'}
                    </p>
                  </div>
                  <Switch checked={!!form.qrEnabled} onChange={(v) => setForm({ ...form, qrEnabled: v })} label="QR Code da loja online no rodapé" />
                </div>
                {!form.storeUrl && (
                  <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300"><FiAlertTriangle className="mt-0.5 shrink-0" />
                    <span>Defina o endereço em <a href="/client/store-site" target="_blank" rel="noreferrer" className="underline font-semibold">Loja online</a> no painel. Sem ele o QR Code não sai no cupom.</span>
                  </p>
                )}
                {form.storeUrl && !form.storeActive && form.qrEnabled && (
                  <p className="flex items-start gap-2 text-sm text-amber-700 dark:text-amber-300"><FiAlertTriangle className="mt-0.5 shrink-0" />
                    <span>A loja online está desativada: quem ler o QR Code não vai conseguir pedir. Ative em <a href="/client/store-site" target="_blank" rel="noreferrer" className="underline font-semibold">Loja online</a>.</span>
                  </p>
                )}
                {form.qrEnabled && (
                  <div>
                    <label htmlFor="rc-qr-text" className={label}>Texto ao lado do QR Code</label>
                    <input id="rc-qr-text" value={form.qrText || ''} onChange={(e) => setForm({ ...form, qrText: e.target.value })} maxLength={90} className={input}
                      placeholder="Ex.: Faça seu pedido pela nossa loja online!" />
                    <p className="mt-1 text-sm md:text-xs text-gray-500 dark:text-gray-400">Até 90 caracteres. Em branco, o QR Code sai sozinho, no centro.</p>
                  </div>
                )}
              </div>
              {/* Pedidos da confeitaria (site, WhatsApp, painel) na movimentação do caixa e na ficha impressa */}
              <div className="rounded-xl border-2 border-violet-200 dark:border-violet-800 p-4 md:p-5 space-y-4">
                <div>
                  <p className="font-semibold text-gray-900 dark:text-white">Pedidos da confeitaria</p>
                  <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Ficha impressa pela Movimentação do caixa e página aberta pelo QR Code.</p>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">Mostrar os valores</p>
                    <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Vale para a ficha impressa e a página aberta pelo QR Code. Desligado, saem sem preços, só com o que foi pedido. No PDV os valores aparecem sempre.</p>
                  </div>
                  <Switch checked={!!form.orderShowPrices} onChange={(v) => setForm({ ...form, orderShowPrices: v })} label="Mostrar os valores nos pedidos da confeitaria" />
                </div>
                <div className="flex items-center justify-between gap-4">
                  <div>
                    <p className="font-medium text-gray-900 dark:text-white">QR Code com os dados do pedido</p>
                    <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">Sai no fim da ficha. Lido pela câmera do celular, abre a página do pedido, com fotos e temas, por um link com código único.</p>
                  </div>
                  <Switch checked={form.orderQrEnabled !== false} onChange={(v) => setForm({ ...form, orderQrEnabled: v })} label="QR Code com os dados do pedido" />
                </div>
              </div>
              <div className="flex justify-end">
                <button type="button" onClick={save} disabled={saving || !dirty} className="px-6 py-3 md:py-2.5 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">
                  {saving ? 'Salvando…' : 'Salvar cupom'}
                </button>
              </div>
            </div>

            {/* Prévia do cupom */}
            <div className="justify-self-center">
              <p className="text-sm font-medium text-gray-500 dark:text-gray-400 mb-1">Prévia</p>
              <div className={`bg-white shadow-md ring-1 ring-black/10 rounded-sm px-3 py-4 font-mono whitespace-pre text-[11px] leading-snug ${PREVIEW_TONE[prefs.quality]?.text || 'text-black'}`} aria-label="Prévia do cupom">
                {preview.map((l, i) => (l.qr ? <QrPreview key={i} qr={l.qr} width={prefs.width} quality={prefs.quality} /> : (
                  <div key={i} className={`${l.align === 'center' ? 'text-center' : ''} ${l.bold && PRINT_QUALITY[prefs.quality]?.bold !== false ? 'font-bold' : ''} ${l.big ? 'text-[15px]' : ''} ${l.small ? 'text-[9px]' : ''}`}>{l.text || ' '}</div>
                )))}
              </div>
            </div>
          </div>
        )}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------------------
// Clientes: venda a prazo para todos ou só para os clientes habilitados
// (mudar pede a senha de acesso, como editar caixas e operadores)
// ---------------------------------------------------------------------------
function CustomersSection() {
  const [data, setData] = useState(null) // { allCustomers, customers: [habilitados] }
  const [query, setQuery] = useState('')
  const [results, setResults] = useState(null)
  const [passwordEl, askPassword] = usePasswordConfirm()

  const load = () => api.get('/pdv/term-settings')
    .then(({ data: d }) => setData(d))
    .catch(() => { setData((d) => d || { allCustomers: true, customers: [] }); toast.error('Não foi possível carregar os clientes') })
  useEffect(() => { load() }, [])

  // Busca de clientes para habilitar
  useEffect(() => {
    const q = query.trim()
    if (q.length < 2) { setResults(null); return undefined }
    const t = setTimeout(() => {
      api.get('/pdv/customers/search', { params: { q } })
        .then(({ data: d }) => setResults(d.customers || []))
        .catch(() => setResults([]))
    }, 300)
    return () => clearTimeout(t)
  }, [query])

  async function setAll(v) {
    const ok = await askPassword({
      title: v ? 'Vender a prazo para todos' : 'Vender a prazo só para alguns clientes',
      description: v ? 'Qualquer cliente cadastrado poderá comprar a prazo.' : 'Só os clientes habilitados aqui poderão comprar a prazo.',
      action: (password) => api.put('/pdv/term-settings', { allCustomers: v, password }),
    })
    if (ok) { toast.success('Venda a prazo atualizada'); load() }
  }

  async function setAllowed(c, allowed) {
    const ok = await askPassword({
      title: allowed ? `Habilitar ${c.name}` : `Tirar ${c.name}`,
      description: allowed ? 'O cliente poderá comprar a prazo no PDV.' : 'O cliente não poderá mais comprar a prazo. As contas que ele já tem continuam em Contas a receber.',
      danger: !allowed,
      action: (password) => api.put(`/pdv/customers/${c.id}/term`, { allowed, password }),
    })
    if (ok) {
      toast.success(allowed ? `${c.name} habilitado para venda a prazo` : `${c.name} tirado da venda a prazo`)
      setResults((r) => (Array.isArray(r) ? r.map((x) => (x.id === c.id ? { ...x, termAllowed: allowed } : x)) : r))
      load()
    }
  }

  const contactOf = (c) => [c.phone && phoneMask(c.phone), c.document && `CPF ${cpfMask(c.document)}`].filter(Boolean).join(' · ') || 'Sem celular e CPF'
  const input = 'w-full pl-10 pr-4 py-3 md:py-2.5 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-800 text-base md:text-sm text-gray-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-green-600'

  if (!data) return <p className="text-gray-500">Carregando…</p>

  return (
    <section className="space-y-6">
      {passwordEl}
      <div className="space-y-3">
        <h3 className="text-sm font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">Venda a prazo · todos os aparelhos</h3>
        <div className="rounded-xl border-2 border-gray-200 dark:border-gray-700 p-4 md:p-5 flex items-center justify-between gap-4">
          <div>
            <p className="font-semibold text-gray-900 dark:text-white">Vender a prazo para todos os clientes</p>
            <p className="text-sm md:text-xs text-gray-500 dark:text-gray-400">
              {data.allCustomers ? 'Qualquer cliente cadastrado pode comprar a prazo. Desligue para escolher só alguns.' : 'Desligado: só os clientes habilitados abaixo podem comprar a prazo.'}
            </p>
          </div>
          <Switch checked={!!data.allCustomers} onChange={setAll} label="Vender a prazo para todos os clientes" />
        </div>
      </div>

      {!data.allCustomers && (
        <div className="space-y-4">
          <div>
            <h3 className="text-sm font-bold uppercase tracking-wide text-gray-500 dark:text-gray-400">Habilitar alguns clientes</h3>
            <div className="mt-2 relative">
              <FiSearch className="absolute left-3.5 top-1/2 -translate-y-1/2 text-gray-400" size={16} />
              <input value={query} onChange={(e) => setQuery(e.target.value)} className={input} placeholder="Buscar cliente por nome, CPF ou celular" aria-label="Buscar cliente para habilitar" />
            </div>
            {Array.isArray(results) && (
              <div className="mt-2 rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700 max-h-64 overflow-y-auto">
                {results.length === 0 && <p className="p-3 text-sm text-gray-500">Nenhum cliente encontrado.</p>}
                {results.map((c) => (
                  <div key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                    <span className="flex-1 min-w-0">
                      <span className="block font-medium text-gray-900 dark:text-white truncate">{c.name}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400 tabular-nums">{contactOf(c)}</span>
                    </span>
                    {c.termAllowed
                      ? <span className="text-xs font-semibold text-green-700 dark:text-green-400">Habilitado</span>
                      : <button type="button" onClick={() => setAllowed(c, true)} className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-semibold">Habilitar</button>}
                  </div>
                ))}
              </div>
            )}
          </div>

          <div>
            <p className="text-sm font-semibold text-gray-700 dark:text-gray-200 mb-2">Clientes habilitados ({data.customers.length})</p>
            {data.customers.length === 0 ? (
              <p className="text-sm text-gray-500 rounded-xl border-2 border-dashed border-gray-200 dark:border-gray-700 p-4">Nenhum cliente habilitado ainda. Busque acima e toque em Habilitar.</p>
            ) : (
              <div className="rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-100 dark:divide-gray-700">
                {data.customers.map((c) => (
                  <div key={c.id} className="flex items-center gap-3 px-3 py-2.5">
                    <span className="flex-1 min-w-0">
                      <span className="block font-medium text-gray-900 dark:text-white truncate">{c.name}</span>
                      <span className="block text-xs text-gray-500 dark:text-gray-400 tabular-nums">{contactOf(c)}</span>
                    </span>
                    <button type="button" onClick={() => setAllowed(c, false)} title={`Tirar ${c.name} da venda a prazo`} aria-label={`Tirar ${c.name} da venda a prazo`}
                      className="p-2.5 rounded-lg text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/30">
                      <FiTrash2 size={18} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  )
}
