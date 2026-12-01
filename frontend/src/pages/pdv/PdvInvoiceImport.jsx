import { useState, useEffect, useRef } from 'react'
import toast from 'react-hot-toast'
import {
  FiX, FiCamera, FiFileText, FiEdit3, FiCheckCircle, FiAlertTriangle, FiPlus, FiTrash2, FiDownloadCloud, FiArrowLeft, FiLink,
} from 'react-icons/fi'
import { LuScanBarcode } from 'react-icons/lu'
import api from '../../services/api.js'
import DatePicker from '../../components/DatePicker.jsx'
import { CameraOverlay } from './PdvCamera.jsx'
import { brl } from './pdvUtils.js'

// Importação de nota fiscal de entrada (só pelo PDV):
// 1) chave da DANFE + XML (ou itens à mão)  2) destino de cada item  3) datas e parcelas a pagar

const todayYmd = () => {
  const d = new Date()
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
}
const ymdToBr = (ymd) => (ymd ? String(ymd).slice(0, 10).split('-').reverse().join('/') : '')
const fmtDoc = (d) => {
  const s = String(d || '').replace(/\D/g, '')
  if (s.length === 14) return s.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, '$1.$2.$3/$4-$5')
  if (s.length === 11) return s.replace(/^(\d{3})(\d{3})(\d{3})(\d{2})$/, '$1.$2.$3-$4')
  return s
}
const fmtKey = (k) => String(k || '').replace(/(\d{4})(?=\d)/g, '$1 ')
const qtyText = (v) => Number(v || 0).toLocaleString('pt-BR', { maximumFractionDigits: 4 })
const parseNum = (v) => Number(String(v ?? '').replace(/\./g, '').replace(',', '.')) || 0
const parseQty = (v) => Number(String(v ?? '').replace(',', '.')) || 0
function moneyMask(raw) {
  const digits = String(raw).replace(/\D/g, '').replace(/^0+/, '')
  if (!digits) return ''
  return (Number(digits) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
const toMoneyText = (n) => (n > 0 ? Number(n).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '')
const round2 = (v) => Math.round(v * 100) / 100

let rowSeq = 0

function itemState(item, categories) {
  const match = item.match || null
  return {
    row: ++rowSeq,
    itemNumber: item.itemNumber,
    description: item.description || '',
    supplierCode: item.supplierCode || '',
    gtin: item.gtin || '',
    unit: item.unit || 'UN',
    quantity: item.quantity ?? '',
    unitPrice: item.unitPrice ?? '',
    total: item.total ?? 0,
    match,
    target: match?.target || null,
    productId: match?.product?.id ? String(match.product.id) : 'new',
    materialId: match?.material?.id ? String(match.material.id) : 'new',
    newProduct: {
      name: item.suggestion?.name || item.description || '',
      categoryId: categories[0] ? String(categories[0].id) : '',
      price: '',
      soldBy: 'UNIT',
      barcode: item.suggestion?.barcode || '',
    },
    newMaterial: { name: item.suggestion?.name || item.description || '', unit: '' },
    conversionFactor: String(item.conversionFactor || 1).replace('.', ','),
    updateCost: true,
  }
}

const emptyManualItem = (categories) => itemState({ itemNumber: 0, description: '', unit: 'UN', quantity: '', unitPrice: '' }, categories)

export function PdvInvoiceImport({ onClose, onPosted }) {
  const [step, setStep] = useState(1)
  const [options, setOptions] = useState({ products: [], materials: [], categories: [] })
  const [keyInput, setKeyInput] = useState('')
  const [keyInfo, setKeyInfo] = useState(null)
  const [busy, setBusy] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [mode, setMode] = useState(null) // XML | MANUAL
  const [xmlText, setXmlText] = useState('')
  const [nota, setNota] = useState(null) // cabeçalho interpretado do XML
  const [manual, setManual] = useState({ supplierName: '', supplierDocument: '', number: '', series: '', issuedAt: '' })
  const [items, setItems] = useState([])
  const [entryDate, setEntryDate] = useState(todayYmd())
  const [totalInvoice, setTotalInvoice] = useState('')
  const [installments, setInstallments] = useState([])
  const [noInstallments, setNoInstallments] = useState(false)
  const [posted, setPosted] = useState(null)
  const keyRef = useRef(null)
  const fileRef = useRef(null)

  useEffect(() => {
    api.get('/pdv/invoices/options').then((r) => setOptions(r.data)).catch(() => toast.error('Erro ao carregar produtos e insumos'))
    setTimeout(() => keyRef.current?.focus(), 50)
  }, [])

  // ---------------- Etapa 1: chave e XML ----------------
  async function readKey(raw) {
    const digits = String(raw || keyInput).replace(/\D/g, '')
    if (digits.length !== 44) return toast.error('A chave de acesso tem 44 números')
    if (busy || keyInfo?.key === digits) return // o leitor USB digita e aperta Enter: evita ler duas vezes
    setBusy(true)
    try {
      const { data } = await api.post('/pdv/invoices/key', { key: digits })
      setKeyInfo(data)
      setKeyInput(fmtKey(data.key))
      setManual((m) => ({ ...m, supplierDocument: data.document, supplierName: data.supplier?.name || m.supplierName, number: data.number, series: data.series }))
    } catch (err) {
      setKeyInfo(null)
      toast.error(err.response?.data?.error || 'Não foi possível ler a chave')
    } finally {
      setBusy(false)
    }
  }

  // Nota interpretada (do XML anexado ou baixado) → etapa dos itens
  function applyNota(data, text) {
    if (data.duplicate) {
      toast.error(`Esta nota já foi lançada em ${new Date(data.duplicate.entryDate).toLocaleDateString('pt-BR', { timeZone: 'UTC' })}`)
      return
    }
    setXmlText(text)
    setNota(data)
    setMode('XML')
    setItems(data.items.map((i) => itemState(i, options.categories)))
    setTotalInvoice(toMoneyText(data.totalInvoice))
    setInstallments(data.installments.map((p) => ({ number: p.number || '', dueDate: p.dueDate, amount: toMoneyText(p.amount) })))
    setNoInstallments(false)
    if (data.recipientMismatch) toast('Atenção: esta nota foi emitida para outro CNPJ/CPF', { icon: '⚠️' })
    setStep(2)
  }

  async function loadXml(file) {
    if (!file) return
    if (file.size > 5 * 1024 * 1024) return toast.error('Arquivo muito grande para um XML de nota')
    setBusy(true)
    try {
      const text = await file.text()
      const { data } = await api.post('/pdv/invoices/xml', { xml: text, key: keyInfo?.key })
      applyNota(data, text)
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível ler o XML')
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  async function downloadNota() {
    if (!keyInfo?.canDownload || busy) return
    setBusy('download')
    try {
      const { data } = await api.post('/pdv/invoices/download', { key: keyInfo.key }, { timeout: 60000 })
      const { xml, ...nota } = data
      applyNota(nota, xml)
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível baixar a nota. Use o XML ou lance à mão.')
    } finally {
      setBusy(false)
    }
  }

  function startManual() {
    setMode('MANUAL')
    setNota(null)
    setXmlText('')
    setItems([emptyManualItem(options.categories)])
    setInstallments([])
    setStep(2)
  }

  // ---------------- Etapa 2: itens ----------------
  const setItem = (row, patch) => setItems((list) => list.map((i) => (i.row === row ? { ...i, ...patch } : i)))
  const setNested = (row, key, patch) => setItems((list) => list.map((i) => (i.row === row ? { ...i, [key]: { ...i[key], ...patch } } : i)))

  const itemTotal = (i) => (mode === 'XML' ? Number(i.total) : round2(parseQty(i.quantity) * parseNum(i.unitPrice)))
  const productsTotal = round2(items.reduce((s, i) => s + itemTotal(i), 0))

  function itemProblem(i) {
    if (mode === 'MANUAL' && (!i.description.trim() || parseQty(i.quantity) <= 0)) return 'Informe descrição e quantidade'
    if (!i.target) return 'Escolha o destino'
    if (!(parseQty(i.conversionFactor) > 0)) return 'Unidades por embalagem inválidas'
    if (i.target === 'PRODUCT' && i.productId === 'new') {
      if (!i.newProduct.name.trim()) return 'Informe o nome do produto'
      if (!i.newProduct.categoryId) return 'Escolha a categoria'
      if (!(parseNum(i.newProduct.price) > 0)) return 'Informe o preço de venda'
    }
    if (i.target === 'MATERIAL' && i.materialId === 'new' && !i.newMaterial.name.trim()) return 'Informe o nome do insumo'
    return null
  }
  const problems = items.map(itemProblem)
  const pendingCount = problems.filter(Boolean).length

  function goToPayment() {
    if (!items.length) return toast.error('A nota precisa de pelo menos um item')
    if (pendingCount) return toast.error(`Falta completar ${pendingCount} ${pendingCount === 1 ? 'item' : 'itens'}`)
    if (mode === 'MANUAL') {
      if (!totalInvoice) setTotalInvoice(toMoneyText(productsTotal))
      if (!installments.length) setInstallments([{ number: '', dueDate: '', amount: toMoneyText(productsTotal) }])
    } else if (!installments.length && !noInstallments) {
      // A nota não trouxe duplicatas: o vencimento é escolhido aqui
      setInstallments([{ number: '', dueDate: '', amount: totalInvoice || toMoneyText(productsTotal) }])
    }
    setStep(3)
  }

  // ---------------- Etapa 3: datas e pagamento ----------------
  const totalValue = parseNum(totalInvoice) || productsTotal
  const installmentsSum = round2(installments.reduce((s, p) => s + parseNum(p.amount), 0))

  async function post() {
    if (!entryDate) return toast.error('Informe a data de entrada')
    if (!noInstallments) {
      if (!installments.length) return toast.error('Inclua o vencimento ou marque que a nota já está paga')
      if (installments.some((p) => !p.dueDate || !(parseNum(p.amount) > 0))) return toast.error('Cada parcela precisa de vencimento e valor')
    }
    setBusy(true)
    try {
      const payloadItems = items.map((i) => ({
        itemNumber: i.itemNumber,
        target: i.target,
        conversionFactor: parseQty(i.conversionFactor),
        updateCost: i.updateCost,
        ...(i.target === 'PRODUCT' ? (i.productId === 'new'
          ? { newProduct: { ...i.newProduct, categoryId: Number(i.newProduct.categoryId), price: parseNum(i.newProduct.price) } }
          : { productId: Number(i.productId) }) : {}),
        ...(i.target === 'MATERIAL' ? (i.materialId === 'new'
          ? { newMaterial: i.newMaterial }
          : { materialId: Number(i.materialId) }) : {}),
        ...(mode === 'MANUAL' ? {
          description: i.description, supplierCode: i.supplierCode, gtin: i.gtin, unit: i.unit,
          quantity: parseQty(i.quantity), unitPrice: parseNum(i.unitPrice),
        } : {}),
      }))
      const body = {
        source: mode,
        entryDate,
        installments: noInstallments ? [] : installments.map((p) => ({ number: p.number, dueDate: p.dueDate, amount: parseNum(p.amount) })),
        items: payloadItems,
        ...(mode === 'XML' ? { xml: xmlText } : {
          accessKey: keyInfo?.key || null,
          supplier: { name: manual.supplierName, document: manual.supplierDocument },
          number: manual.number, series: manual.series, issuedAt: manual.issuedAt || null,
          totalInvoice: totalValue,
        }),
      }
      const { data } = await api.post('/pdv/invoices', body)
      setPosted(data)
      onPosted?.(data)
    } catch (err) {
      toast.error(err.response?.data?.error || 'Erro ao lançar a nota')
    } finally {
      setBusy(false)
    }
  }

  function requestClose() {
    if (!posted && step > 1 && !window.confirm('Sair sem lançar a nota? O que foi preenchido será perdido.')) return
    onClose()
  }

  const supplierLabel = nota
    ? (nota.supplier.tradeName || nota.supplier.name)
    : (manual.supplierName || keyInfo?.supplier?.name || (keyInfo ? fmtDoc(keyInfo.document) : ''))

  // ---------------- Tela ----------------
  return (
    <div className="fixed inset-0 z-50 flex flex-col bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100 animate-fadeIn">
      <header className="shrink-0 flex items-center gap-3 md:gap-4 bg-green-700 dark:bg-gray-800 text-white px-3 md:px-5 h-14">
        <LuScanBarcode size={22} />
        <h1 className="text-base md:text-lg font-semibold truncate">Importar nota<span className="hidden sm:inline"> fiscal de entrada</span></h1>
        <span className="md:hidden text-sm text-green-100 shrink-0">Etapa {step} de 3</span>
        <ol className="hidden md:flex items-center gap-2 ml-6 text-sm">
          {['Nota', 'Itens', 'Datas e pagamento'].map((label, idx) => (
            <li key={label} className={`flex items-center gap-2 px-3 py-1 rounded-full ${step === idx + 1 ? 'bg-white text-green-800 font-semibold' : step > idx + 1 ? 'bg-white/20' : 'text-green-100/70'}`}>
              <span className="tabular-nums">{idx + 1}</span> {label}
            </li>
          ))}
        </ol>
        <div className="flex-1" />
        {supplierLabel && step > 1 && <span className="hidden lg:inline text-sm text-green-100 truncate max-w-[22rem]">{supplierLabel}</span>}
        <button onClick={requestClose} className="p-2 -mr-2 rounded-lg hover:bg-white/10" aria-label="Fechar importação"><FiX size={22} /></button>
      </header>

      <div className="flex-1 min-h-0 overflow-y-auto">
        {posted ? (
          <PostedScreen posted={posted} items={items} onAnother={() => { setPosted(null); setStep(1); setKeyInfo(null); setKeyInput(''); setItems([]); setNota(null); setMode(null); setInstallments([]); setTimeout(() => keyRef.current?.focus(), 50) }} onClose={onClose} />
        ) : step === 1 ? (
          <div className="max-w-3xl mx-auto p-3 md:p-6 space-y-4 md:space-y-5">
            <section className="rounded-2xl bg-white dark:bg-gray-800 shadow-sm p-4 md:p-6">
              <label htmlFor="pdv-nf-key" className="block font-semibold mb-1">Chave de acesso da nota</label>
              <p className="text-sm text-gray-500 dark:text-gray-400 mb-3">Bipe o código de barras da DANFE com o leitor, leia pela câmera ou digite os 44 números.</p>
              <form onSubmit={(e) => { e.preventDefault(); readKey() }} className="flex flex-col sm:flex-row gap-2 sm:gap-3">
                <input
                  id="pdv-nf-key"
                  ref={keyRef}
                  value={keyInput}
                  onChange={(e) => {
                    // Máscara: só números, no máximo 44, em grupos de 4 separados por espaço
                    const digits = e.target.value.replace(/\D/g, '').slice(0, 44)
                    setKeyInput(fmtKey(digits))
                    if (digits.length === 44) readKey(digits)
                  }}
                  autoComplete="off"
                  inputMode="numeric"
                  placeholder="0000 0000 0000 0000 0000 0000 0000 0000 0000 0000 0000"
                  className="flex-1 min-w-0 px-4 py-3.5 rounded-xl border-2 border-green-600 bg-white dark:bg-gray-900 text-base md:text-lg tabular-nums focus:outline-none focus:ring-4 focus:ring-green-600/20"
                />
                <div className="flex gap-2 sm:contents">
                <button type="button" onClick={() => setScanning(true)} className="flex-1 sm:flex-none shrink-0 flex items-center justify-center px-4 py-3 sm:py-0 rounded-xl bg-gray-900 dark:bg-gray-700 text-white" title="Ler pela câmera" aria-label="Ler pela câmera">
                  <FiCamera size={22} />
                </button>
                <button type="submit" disabled={busy} className="flex-1 sm:flex-none shrink-0 px-5 py-3 sm:py-0 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">Ler</button>
                </div>
              </form>

              {keyInfo && (
                <div className={`mt-4 rounded-xl p-4 ${keyInfo.duplicate ? 'bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800' : 'bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800'}`}>
                  <div className="flex items-start gap-3">
                    {keyInfo.duplicate ? <FiAlertTriangle className="text-red-600 mt-0.5 shrink-0" size={20} /> : <FiCheckCircle className="text-green-600 mt-0.5 shrink-0" size={20} />}
                    <div className="text-sm space-y-1">
                      <p className="font-semibold text-base">
                        {keyInfo.modelName} nº {keyInfo.number} · série {keyInfo.series}
                      </p>
                      <p>Fornecedor: <b>{keyInfo.supplier?.name || 'novo fornecedor'}</b> · {fmtDoc(keyInfo.document)} · {keyInfo.uf}</p>
                      <p>Emitida em {String(keyInfo.month).padStart(2, '0')}/{keyInfo.year}</p>
                      {keyInfo.duplicate && (
                        <p className="text-red-700 dark:text-red-300 font-semibold">
                          Esta nota já foi lançada em {new Date(keyInfo.duplicate.entryDate).toLocaleDateString('pt-BR')}.
                        </p>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </section>

            <section className="grid grid-cols-1 md:grid-cols-3 gap-3 md:gap-4">
              <OptionCard
                icon={FiDownloadCloud}
                title="Baixar a nota"
                text={!keyInfo
                  ? 'Leia a chave da DANFE acima e a nota vem com itens, impostos e vencimentos.'
                  : keyInfo.canDownload
                    ? 'Busca a nota pela chave lida, com itens, impostos e vencimentos.'
                    : keyInfo.model === '55'
                      ? 'O download pela chave não está ativado. Use o XML ou lance à mão.'
                      : 'Só dá para baixar NF-e. Para esta nota, use o XML ou lance à mão.'}
                badge={keyInfo && !keyInfo.canDownload ? 'Indisponível' : null}
                disabled={busy || !keyInfo?.canDownload || !!keyInfo?.duplicate}
                onClick={downloadNota}
              />
              <OptionCard
                icon={FiFileText}
                title="Anexar o XML"
                text="Arquivo .xml que o fornecedor envia por e-mail. Traz itens, impostos e vencimentos."
                disabled={busy || !!keyInfo?.duplicate}
                onClick={() => fileRef.current?.click()}
              />
              <OptionCard
                icon={FiEdit3}
                title="Lançar à mão"
                text="Digite os itens da DANFE. Use quando não tiver o XML."
                disabled={busy || !!keyInfo?.duplicate}
                onClick={startManual}
              />
            </section>
            <input ref={fileRef} type="file" accept=".xml,text/xml,application/xml" className="hidden" onChange={(e) => loadXml(e.target.files?.[0])} />
            {busy && <p className="text-center text-sm text-gray-500">{busy === 'download' ? 'Baixando a nota… pode levar alguns segundos.' : 'Lendo…'}</p>}
          </div>
        ) : step === 2 ? (
          <div className="max-w-6xl mx-auto p-3 md:p-6 space-y-4">
            <NoteHeader mode={mode} nota={nota} keyInfo={keyInfo} manual={manual} setManual={setManual} />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{items.length} {items.length === 1 ? 'item' : 'itens'}</h2>
              <div className="flex items-center gap-2 text-sm">
                <span className="hidden sm:inline text-gray-500">Todos os itens para:</span>
                {[['PRODUCT', 'Produtos'], ['MATERIAL', 'Insumos']].map(([t, l]) => (
                  <button key={t} type="button" onClick={() => setItems((list) => list.map((i) => ({ ...i, target: t })))} className="px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 hover:bg-white dark:hover:bg-gray-800">{l}</button>
                ))}
              </div>
            </div>

            <div className="space-y-3">
              {items.map((i, idx) => (
                <ItemCard
                  key={i.row}
                  item={i}
                  index={idx}
                  mode={mode}
                  problem={problems[idx]}
                  options={options}
                  total={itemTotal(i)}
                  setItem={setItem}
                  setNested={setNested}
                  onRemove={mode === 'MANUAL' && items.length > 1 ? () => setItems((list) => list.filter((x) => x.row !== i.row)) : null}
                />
              ))}
            </div>
            {mode === 'MANUAL' && (
              <button type="button" onClick={() => setItems((list) => [...list, emptyManualItem(options.categories)])} className="flex items-center gap-2 px-4 py-2.5 rounded-xl border-2 border-dashed border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:border-green-600 hover:text-green-700 w-full justify-center">
                <FiPlus /> Adicionar item
              </button>
            )}

            {/* Total logo abaixo dos itens, em destaque */}
            <div className="flex flex-col items-end gap-1 px-1 pt-1 pb-2">
              <span className="text-sm text-gray-500 dark:text-gray-400">Total dos produtos</span>
              <span className="text-3xl md:text-4xl font-bold tabular-nums text-gray-900 dark:text-white">{brl(productsTotal)}</span>
              {mode === 'XML' && parseNum(totalInvoice) > 0 && Math.abs(parseNum(totalInvoice) - productsTotal) >= 0.01 && (
                <span className="text-sm text-gray-500 dark:text-gray-400">
                  Total da nota (com frete, impostos e descontos): <b className="text-gray-700 dark:text-gray-200 tabular-nums">{brl(parseNum(totalInvoice))}</b>
                </span>
              )}
            </div>
          </div>
        ) : (
          <div className="max-w-3xl mx-auto p-3 md:p-6 space-y-4 md:space-y-5">
            <section className="rounded-2xl bg-white dark:bg-gray-800 shadow-sm p-4 md:p-6 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div>
                <span className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Data de emissão</span>
                {mode === 'XML'
                  ? <p className="py-3 text-lg font-semibold">{ymdToBr(nota?.issuedAt) || '—'}</p>
                  : <DatePicker value={manual.issuedAt} onChange={(v) => setManual((m) => ({ ...m, issuedAt: v }))} placeholder="Data de emissão" ariaLabel="Data de emissão" className="w-full !min-w-0 !rounded-xl" />}
              </div>
              <div>
                <label htmlFor="pdv-nf-entry" className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Data de entrada</label>
                <DatePicker id="pdv-nf-entry" value={entryDate} onChange={setEntryDate} placeholder="Data de entrada" className="w-full !min-w-0 !rounded-xl" />
              </div>
              <div>
                <span className="block text-sm text-gray-500 dark:text-gray-400 mb-1">Total da nota</span>
                {mode === 'XML'
                  ? <p className="py-3 text-lg font-semibold">{brl(totalValue)}</p>
                  : <input inputMode="numeric" value={totalInvoice} onChange={(e) => setTotalInvoice(moneyMask(e.target.value))} className="w-full px-3 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-lg" placeholder={toMoneyText(productsTotal)} />}
              </div>
            </section>

            <section className="rounded-2xl bg-white dark:bg-gray-800 shadow-sm p-4 md:p-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-lg font-semibold">Pagamento</h2>
                  <p className="text-sm text-gray-500 dark:text-gray-400">
                    {mode === 'XML' && nota?.installments?.length ? 'Vencimentos que vieram na nota. Pode ajustar.' : 'Escolha a data de pagamento. O PDV avisa quando estiver perto de vencer.'}
                  </p>
                </div>
                <label className="flex items-center gap-2 text-sm cursor-pointer">
                  <input type="checkbox" checked={noInstallments} onChange={(e) => setNoInstallments(e.target.checked)} className="w-4 h-4 accent-green-600" />
                  Nota já paga
                </label>
              </div>

              {!noInstallments && (
                <>
                  <div className="space-y-2">
                    {installments.map((p, idx) => (
                      <div key={idx} className="grid grid-cols-[1.75rem_1fr_1fr_2rem] sm:grid-cols-[3rem_1fr_1fr_2.5rem] items-center gap-2 sm:gap-3">
                        <span className="text-sm text-gray-500 tabular-nums">{idx + 1}ª</span>
                        <DatePicker
                          ariaLabel={`Vencimento da parcela ${idx + 1}`}
                          value={p.dueDate}
                          onChange={(v) => setInstallments((l) => l.map((x, j) => (j === idx ? { ...x, dueDate: v } : x)))}
                          placeholder="Vencimento"
                          className={`w-full !min-w-0 !rounded-xl !py-2.5 ${p.dueDate ? '' : '!border-amber-500'}`}
                        />
                        <div className="relative">
                          <span className="absolute left-3 top-1/2 -translate-y-1/2 text-sm text-gray-500">R$</span>
                          <input inputMode="numeric" aria-label={`Valor da parcela ${idx + 1}`} value={p.amount} onChange={(e) => setInstallments((l) => l.map((x, j) => (j === idx ? { ...x, amount: moneyMask(e.target.value) } : x)))} className="w-full pl-10 pr-3 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900" />
                        </div>
                        <button type="button" onClick={() => setInstallments((l) => l.filter((_, j) => j !== idx))} className="p-2 text-gray-400 hover:text-red-600" aria-label="Remover parcela"><FiTrash2 /></button>
                      </div>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                    <button type="button" onClick={() => setInstallments((l) => [...l, { number: '', dueDate: '', amount: toMoneyText(Math.max(0, round2(totalValue - installmentsSum))) }])} className="flex items-center gap-1.5 text-green-700 dark:text-green-400 font-medium">
                      <FiPlus /> Parcela
                    </button>
                    <span className={Math.abs(installmentsSum - totalValue) > 0.009 ? 'text-amber-600 font-semibold' : 'text-gray-500'}>
                      Parcelas: {brl(installmentsSum)} de {brl(totalValue)}
                      {Math.abs(installmentsSum - totalValue) > 0.009 && ' · a soma não bate com o total'}
                    </span>
                  </div>
                </>
              )}
            </section>

            <Summary items={items} />
          </div>
        )}
      </div>

      {!posted && step > 1 && (
        <footer className="shrink-0 flex items-center justify-between gap-3 px-3 md:px-6 py-3 md:py-4 pb-[max(0.75rem,env(safe-area-inset-bottom))] bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700">
          <button type="button" onClick={() => setStep(step - 1)} className="flex items-center gap-2 px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">
            <FiArrowLeft /> Voltar
          </button>
          {step === 2 ? (
            <div className="flex items-center gap-4">
              {pendingCount > 0 && <span className="hidden sm:inline text-sm text-amber-600 font-medium">{pendingCount} {pendingCount === 1 ? 'item precisa' : 'itens precisam'} de atenção</span>}
              <button type="button" onClick={goToPayment} className="px-8 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold">Continuar</button>
            </div>
          ) : (
            <button type="button" onClick={post} disabled={busy} className="px-8 py-3 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-lg font-bold">
              {busy ? 'Lançando…' : 'Lançar nota'}
            </button>
          )}
        </footer>
      )}

      {scanning && (
        <CameraOverlay
          onClose={() => setScanning(false)}
          onDetect={(code) => { setScanning(false); setKeyInput(code); readKey(code) }}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------

function OptionCard({ icon: Icon, title, text, badge, disabled, onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="text-left rounded-2xl bg-white dark:bg-gray-800 shadow-sm p-5 border-2 border-transparent enabled:hover:border-green-600 disabled:opacity-50 disabled:cursor-not-allowed"
    >
      <div className="flex items-center justify-between">
        <Icon size={26} className="text-green-700 dark:text-green-400" />
        {badge && <span className="text-[11px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full bg-gray-100 dark:bg-gray-700 text-gray-500">{badge}</span>}
      </div>
      <p className="mt-3 font-semibold">{title}</p>
      <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">{text}</p>
    </button>
  )
}

function NoteHeader({ mode, nota, keyInfo, manual, setManual }) {
  if (mode === 'XML' && nota) {
    return (
      <section className="rounded-2xl bg-white dark:bg-gray-800 shadow-sm px-4 md:px-6 py-3 md:py-4 flex flex-wrap gap-x-8 gap-y-1 text-sm">
        <span><span className="text-gray-500">Fornecedor</span> <b>{nota.supplier.name}</b> · {fmtDoc(nota.supplier.document)}</span>
        <span><span className="text-gray-500">Nota</span> <b>{nota.number}</b> · série {nota.series}</span>
        <span><span className="text-gray-500">Emissão</span> <b>{ymdToBr(nota.issuedAt)}</b></span>
        {nota.recipientMismatch && <span className="text-amber-600 font-semibold">Nota emitida para outro CNPJ/CPF</span>}
      </section>
    )
  }
  const input = 'w-full px-3 py-2.5 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-base md:text-sm'
  return (
    <section className="rounded-2xl bg-white dark:bg-gray-800 shadow-sm p-4 md:p-5 grid grid-cols-2 md:grid-cols-[2fr_1.2fr_1fr_0.6fr] gap-3">
      <label className="text-sm col-span-2 md:col-span-1">
        <span className="block text-gray-500 mb-1">Fornecedor</span>
        <input value={manual.supplierName} onChange={(e) => setManual((m) => ({ ...m, supplierName: e.target.value }))} className={input} placeholder="Nome do fornecedor" />
      </label>
      <label className="text-sm">
        <span className="block text-gray-500 mb-1">CNPJ/CPF</span>
        <input value={manual.supplierDocument} onChange={(e) => setManual((m) => ({ ...m, supplierDocument: e.target.value.replace(/\D/g, '').slice(0, 14) }))} className={input} readOnly={!!keyInfo} />
      </label>
      <label className="text-sm">
        <span className="block text-gray-500 mb-1">Nº da nota</span>
        <input value={manual.number} onChange={(e) => setManual((m) => ({ ...m, number: e.target.value.replace(/\D/g, '').slice(0, 9) }))} className={input} readOnly={!!keyInfo} />
      </label>
      <label className="text-sm">
        <span className="block text-gray-500 mb-1">Série</span>
        <input value={manual.series} onChange={(e) => setManual((m) => ({ ...m, series: e.target.value.replace(/\D/g, '').slice(0, 3) }))} className={input} readOnly={!!keyInfo} />
      </label>
    </section>
  )
}

function ItemCard({ item: i, index, mode, problem, options, total, setItem, setNested, onRemove }) {
  const factor = parseQty(i.conversionFactor) || 1
  const qty = parseQty(i.quantity)
  const stockQty = qty * factor
  const unitCost = stockQty > 0 ? total / stockQty : 0
  const input = 'px-3 py-2.5 md:py-2 rounded-lg border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-base md:text-sm min-w-0'
  const linkedProduct = i.productId !== 'new' ? options.products.find((p) => String(p.id) === i.productId) : null
  const stockUnit = i.target === 'PRODUCT' ? ((linkedProduct?.soldBy || i.newProduct.soldBy) === 'KG' ? 'kg' : 'un') : 'un'

  return (
    <article className={`rounded-2xl bg-white dark:bg-gray-800 shadow-sm p-4 border-l-4 ${problem ? 'border-amber-500' : i.target === 'IGNORED' ? 'border-gray-300' : 'border-green-600'}`}>
      {/* Linha 1: o que veio na nota */}
      <div className="flex items-start gap-4">
        <span className="hidden sm:inline text-sm text-gray-400 tabular-nums pt-1 w-6">{String(index + 1).padStart(2, '0')}</span>
        {mode === 'MANUAL' ? (
          <div className="flex-1 min-w-0 grid grid-cols-2 lg:grid-cols-[2.4fr_1fr_1.2fr_0.8fr_0.7fr_1fr] gap-2">
            <input aria-label="Descrição" value={i.description} onChange={(e) => setItem(i.row, { description: e.target.value, newProduct: { ...i.newProduct, name: e.target.value }, newMaterial: { ...i.newMaterial, name: e.target.value } })} className={`${input} col-span-2 lg:col-span-1`} placeholder="Descrição na nota" />
            <input aria-label="Código no fornecedor" value={i.supplierCode} onChange={(e) => setItem(i.row, { supplierCode: e.target.value })} className={input} placeholder="Cód. fornecedor" />
            <input aria-label="Código de barras" value={i.gtin} onChange={(e) => setItem(i.row, { gtin: e.target.value.replace(/\s/g, ''), newProduct: { ...i.newProduct, barcode: e.target.value.replace(/\s/g, '') } })} className={input} placeholder="EAN (opcional)" />
            <input aria-label="Quantidade" inputMode="decimal" value={i.quantity} onChange={(e) => setItem(i.row, { quantity: e.target.value.replace(/[^\d,.]/g, '') })} className={input} placeholder="Qtd" />
            <input aria-label="Unidade" value={i.unit} onChange={(e) => setItem(i.row, { unit: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) })} className={input} placeholder="UN" />
            <input aria-label="Valor unitário" inputMode="numeric" value={i.unitPrice === '' ? '' : (typeof i.unitPrice === 'number' ? toMoneyText(i.unitPrice) : i.unitPrice)} onChange={(e) => setItem(i.row, { unitPrice: moneyMask(e.target.value) })} className={input} placeholder="Valor unit." />
          </div>
        ) : (
          <div className="flex-1 min-w-0">
            <p className="font-semibold truncate">{i.description}</p>
            <p className="text-xs text-gray-500 dark:text-gray-400 tabular-nums">
              {i.supplierCode && <>Cód. fornecedor {i.supplierCode} · </>}
              {i.gtin ? <>EAN {i.gtin}</> : 'Sem código de barras'}
            </p>
          </div>
        )}
        {mode === 'XML' && (
          <div className="text-right text-sm tabular-nums shrink-0">
            <p><b>{qtyText(i.quantity)} {i.unit}</b> × {brl(i.unitPrice)}</p>
            <p className="text-gray-500">{brl(total)}</p>
          </div>
        )}
        {onRemove && <button type="button" onClick={onRemove} className="p-2 text-gray-400 hover:text-red-600" aria-label="Remover item"><FiTrash2 /></button>}
      </div>

      {/* Linha 2: destino e vínculo */}
      <div className="mt-3 sm:pl-10 flex flex-wrap items-start gap-2 md:gap-3">
        <div className="flex rounded-lg border border-gray-300 dark:border-gray-600 overflow-hidden text-sm" role="radiogroup" aria-label="Destino do item">
          {[['PRODUCT', 'Produto (revenda)'], ['MATERIAL', 'Insumo'], ['IGNORED', 'Ignorar']].map(([t, l]) => (
            <button key={t} type="button" role="radio" aria-checked={i.target === t} onClick={() => setItem(i.row, { target: t })}
              className={`px-3 py-2 ${i.target === t ? 'bg-green-600 text-white font-semibold' : 'hover:bg-gray-100 dark:hover:bg-gray-700'}`}>{l}</button>
          ))}
        </div>

        {i.target === 'PRODUCT' && (
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Produto" value={i.productId} onChange={(e) => setItem(i.row, { productId: e.target.value })} className={`${input} w-full sm:w-auto sm:max-w-[18rem]`}>
              <option value="new">+ Criar produto novo</option>
              {options.products.map((p) => <option key={p.id} value={p.id}>{p.name}{p.active ? '' : ' (inativo)'}</option>)}
            </select>
            {i.productId === 'new' && (
              <>
                <input aria-label="Nome do produto novo" value={i.newProduct.name} onChange={(e) => setNested(i.row, 'newProduct', { name: e.target.value })} className={`${input} w-full sm:w-56`} placeholder="Nome no PDV" />
                <select aria-label="Categoria" value={i.newProduct.categoryId} onChange={(e) => setNested(i.row, 'newProduct', { categoryId: e.target.value })} className={input}>
                  <option value="">Categoria…</option>
                  {options.categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
                <div className="relative">
                  <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-gray-500">R$</span>
                  <input aria-label="Preço de venda" inputMode="numeric" value={i.newProduct.price} onChange={(e) => setNested(i.row, 'newProduct', { price: moneyMask(e.target.value) })} className={`${input} w-28 pl-8`} placeholder="Venda" />
                </div>
                <select aria-label="Vendido por" value={i.newProduct.soldBy} onChange={(e) => setNested(i.row, 'newProduct', { soldBy: e.target.value })} className={input}>
                  <option value="UNIT">por unidade</option>
                  <option value="KG">por kg</option>
                </select>
              </>
            )}
          </div>
        )}

        {i.target === 'MATERIAL' && (
          <div className="flex flex-wrap items-center gap-2">
            <select aria-label="Insumo" value={i.materialId} onChange={(e) => setItem(i.row, { materialId: e.target.value })} className={`${input} w-full sm:w-auto sm:max-w-[18rem]`}>
              <option value="new">+ Criar insumo novo</option>
              {options.materials.map((m) => <option key={m.id} value={m.id}>{m.name}{m.unit ? ` (${m.unit})` : ''}</option>)}
            </select>
            {i.materialId === 'new' && (
              <>
                <input aria-label="Nome do insumo novo" value={i.newMaterial.name} onChange={(e) => setNested(i.row, 'newMaterial', { name: e.target.value })} className={`${input} w-full sm:w-56`} placeholder="Nome do insumo" />
                <input aria-label="Unidade do insumo" value={i.newMaterial.unit} onChange={(e) => setNested(i.row, 'newMaterial', { unit: e.target.value })} className={`${input} w-28`} placeholder="Ex.: 5kg" />
              </>
            )}
          </div>
        )}

        {i.target && i.target !== 'IGNORED' && (
          <div className="w-full lg:w-auto lg:ml-auto flex flex-wrap items-center gap-3 text-sm">
            <label className="flex items-center gap-2">
              <span className="text-gray-500">Unid. por {i.unit || 'UN'}</span>
              <input aria-label="Unidades por embalagem" inputMode="decimal" value={i.conversionFactor} onChange={(e) => setItem(i.row, { conversionFactor: e.target.value.replace(/[^\d,.]/g, '') })} className={`${input} w-20 text-right`} />
            </label>
            <span className="text-gray-600 dark:text-gray-300 tabular-nums" title="Quantidade que entra no estoque e custo de cada unidade">
              Estoque <b>+{qtyText(stockQty)} {stockUnit}</b> · custo {brl(unitCost)}
            </span>
          </div>
        )}
      </div>

      <div className="mt-2 sm:pl-10 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
        {i.match && (
          <span className="inline-flex items-center gap-1 text-green-700 dark:text-green-400">
            <FiLink size={12} /> Reconhecido {i.match.by === 'SUPPLIER_CODE' ? 'pelo código do fornecedor' : 'pelo código de barras'}
          </span>
        )}
        {problem && <span className="text-amber-600 font-semibold">{problem}</span>}
        {i.target && i.target !== 'IGNORED' && !(i.target === 'PRODUCT' && i.productId === 'new') && !(i.target === 'MATERIAL' && i.materialId === 'new') && (
          <label className="inline-flex items-center gap-1.5 text-gray-500">
            <input type="checkbox" checked={i.updateCost} onChange={(e) => setItem(i.row, { updateCost: e.target.checked })} className="accent-green-600" />
            Atualizar o custo com o desta nota
          </label>
        )}
      </div>
    </article>
  )
}

function Summary({ items }) {
  const count = (fn) => items.filter(fn).length
  const newProducts = count((i) => i.target === 'PRODUCT' && i.productId === 'new')
  const newMaterials = count((i) => i.target === 'MATERIAL' && i.materialId === 'new')
  return (
    <section className="rounded-2xl bg-white dark:bg-gray-800 shadow-sm p-4 md:p-6 text-sm grid grid-cols-3 gap-4">
      <div><p className="text-gray-500">Produtos de revenda</p><p className="text-2xl font-bold">{count((i) => i.target === 'PRODUCT')}</p>{newProducts > 0 && <p className="text-gray-500">{newProducts} novos</p>}</div>
      <div><p className="text-gray-500">Insumos</p><p className="text-2xl font-bold">{count((i) => i.target === 'MATERIAL')}</p>{newMaterials > 0 && <p className="text-gray-500">{newMaterials} novos</p>}</div>
      <div><p className="text-gray-500">Ignorados</p><p className="text-2xl font-bold">{count((i) => i.target === 'IGNORED')}</p></div>
    </section>
  )
}

function PostedScreen({ posted, items, onAnother, onClose }) {
  const stockItems = items.filter((i) => i.target !== 'IGNORED').length
  return (
    <div className="max-w-xl mx-auto p-10 text-center space-y-5">
      <FiCheckCircle size={64} className="mx-auto text-green-600" />
      <h2 className="text-2xl font-bold">Nota lançada</h2>
      <p className="text-gray-600 dark:text-gray-300">
        {stockItems} {stockItems === 1 ? 'item entrou' : 'itens entraram'} no estoque
        {posted.created?.products ? ` · ${posted.created.products} ${posted.created.products === 1 ? 'produto novo' : 'produtos novos'}` : ''}
        {posted.created?.materials ? ` · ${posted.created.materials} ${posted.created.materials === 1 ? 'insumo novo' : 'insumos novos'}` : ''}.
      </p>
      {posted.installments?.length > 0 ? (
        <div className="rounded-xl bg-white dark:bg-gray-800 shadow-sm p-4 text-left text-sm">
          <p className="font-semibold mb-2">A pagar</p>
          {posted.installments.map((p) => (
            <div key={p.id} className="flex justify-between py-1 tabular-nums">
              <span>Vence {ymdToBr(String(p.dueDate).slice(0, 10))}</span><span>{brl(p.amount)}</span>
            </div>
          ))}
        </div>
      ) : <p className="text-sm text-gray-500">Sem parcelas a pagar.</p>}
      <div className="flex justify-center gap-3">
        <button type="button" onClick={onAnother} className="px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">Importar outra nota</button>
        <button type="button" onClick={onClose} className="px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 text-white font-semibold">Voltar ao caixa</button>
      </div>
    </div>
  )
}
