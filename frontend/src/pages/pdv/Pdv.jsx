import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import toast from 'react-hot-toast'
import {
  FiCamera, FiMoreVertical, FiTrash2, FiMinus, FiPlus, FiCloud, FiCloudOff, FiRefreshCw,
  FiArrowUpCircle, FiArrowDownCircle, FiDollarSign, FiList, FiDownload, FiSettings, FiLock, FiSearch, FiFileText,
  FiChevronDown, FiChevronLeft, FiCalendar,
} from 'react-icons/fi'
import { LuScanBarcode, LuScale, LuPackagePlus, LuPackage, LuFileInput, LuTruck, LuCake, LuHandCoins } from 'react-icons/lu'
import { useTheme } from '../../contexts/ThemeContext.jsx'
import { useAuth } from '../../contexts/AuthContext.jsx'
import api from '../../services/api.js'
import logo from '../../assets/logo.svg'
import { PAYMENT_METHODS, brl, kg, round2, parseScaleLabel, categoryColor, matchesName } from './pdvUtils.js'
import { PaymentModal, WeightModal, CashMoveModal, METHOD_ICONS } from './PdvModals.jsx'
import { CameraOverlay } from './PdvCamera.jsx'
import { buildIndex } from './pdvVision.js'
import { printSale, printOrder, readPrinterPrefs, saveReceiptSettings } from './pdvPrinter.js'
import { setCacheUser, refreshOfflineCopies } from './pdvCache.js'
import { OpenCashScreen, CloseCashScreen } from './PdvCashScreens.jsx'
import { PdvProductForm } from './PdvProductForm.jsx'
import { PdvInvoiceImport } from './PdvInvoiceImport.jsx'
import { PayablesBadge, PayablesPanel, usePayablesSummary, usePayablesDailyAlert } from './PdvPayables.jsx'
import { SalesPanel } from './PdvSalesPanel.jsx'
import { ReceivablesPanel } from './PdvReceivables.jsx'
import { ConfectioneryOrdersModal, PulseDot, useOrdersAlert } from './PdvConfectioneryOrders.jsx'
import { usePdvSync } from './pdvOffline.js'
import { useInstallApp } from './pdvInstall.js'
import { InstallHelpModal } from './PdvInstallHelp.jsx'
import { SettingsModal } from './PdvSettings.jsx'
import { ProductsModal } from './PdvProducts.jsx'
import { LogsModal } from './PdvLogs.jsx'
import { SuppliersModal } from './PdvSuppliers.jsx'
import { OrderCustomerModal } from './PdvOrderCustomer.jsx'
import { CategoryProductsModal, QuantityPicker } from './PdvCategoryProducts.jsx'
import { RegistersModal } from './PdvRegisters.jsx'
import { VirtualKeyboard } from './PdvKeyboard.jsx'

const VK_KEY = 'pdv.vkeyboard'
const readVk = () => { try { return localStorage.getItem(VK_KEY) === '1' } catch { return false } }

// Escala da tela do PDV (Configurações → Aplicativo), por aparelho: aumenta letras, botões e cards juntos
export const PDV_SCALES = [90, 100, 110, 120, 130, 140]
const SCALE_KEY = 'pdv.scale'
const readScale = () => {
  try {
    const v = Number(localStorage.getItem(SCALE_KEY))
    if (!v) return 100
    // Tamanho guardado que saiu da lista (ex.: 80% ou 115% de antes): vai para o mais próximo
    return PDV_SCALES.reduce((best, s) => (Math.abs(s - v) < Math.abs(best - v) ? s : best), 100)
  } catch { return 100 }
}

// PDV (versão PC). Os produtos vêm do cadastro de Produtos do painel (ativos e com "Mostrar no PDV").
// Caixa (abertura, sangria/suprimento, fechamento) e vendas são gravados no servidor.

// Versão do PDV mostrada no fim do menu principal
const PDV_VERSION = '1.0.5'

// Id da venda gerado no PDV: reenviar a mesma venda não duplica
const newClientId = () => (window.crypto?.randomUUID
  ? window.crypto.randomUUID()
  : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`)

let keySeq = 0
const newKey = () => ++keySeq

function itemFrom(product, qty, total) {
  return {
    key: newKey(), productId: product.id, name: product.name, soldBy: product.soldBy, price: product.price, qty,
    total: total ?? round2(product.price * qty),
    code: product.barcode || (product.scaleCode && `Balança ${product.scaleCode}`),
  }
}

// Catálogo do PDV: produtos + categorias. Guarda uma cópia no aparelho para abrir rápido
// (e já prepara o funcionamento sem internet da Fase 5).
function usePdvCatalog(userId) {
  const cacheKey = `pdv.catalog.${userId}`
  const [catalog, setCatalog] = useState(() => {
    try { return JSON.parse(localStorage.getItem(cacheKey)) || null } catch { return null }
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(false)

  const reload = useCallback(async () => {
    try {
      const { data } = await api.get('/pdv/catalog')
      setCatalog(data)
      setError(false)
      try { localStorage.setItem(cacheKey, JSON.stringify(data)) } catch { /* sem armazenamento */ }
      return data
    } catch {
      setError(true)
      return null
    } finally {
      setLoading(false)
    }
  }, [cacheKey])

  useEffect(() => { reload() }, [reload])

  return {
    products: catalog?.products || [],
    categories: catalog?.categories || [],
    hasData: !!catalog,
    loading,
    error,
    reload,
  }
}

export default function Pdv() {
  const { dark, toggleTheme } = useTheme()
  const { user } = useAuth()
  const { products, categories, hasData, loading, error, reload } = usePdvCatalog(user?.id)
  const { summary: payables, reload: reloadPayables } = usePayablesSummary()
  const ordersAlert = useOrdersAlert(user?.id) // bolinha vermelha de pedido da confeitaria novo
  const app = useInstallApp()

  // Instalar como app: janela do navegador (Chrome/Edge) ou passo a passo (iPhone e outros)
  async function installApp() {
    setMenuOpen(false)
    const result = await app.install()
    if (result === null) setModal({ type: 'install' })
    else if (result) toast.success('PDV instalado. Procure o ícone “PDV” no aparelho.')
  }
  const [session, setSession] = useState(undefined) // undefined = carregando, null = nenhum caixa aberto
  const [sessionError, setSessionError] = useState(false)
  const [closing, setClosing] = useState(false)
  const [online, setOnline] = useState(() => navigator.onLine)
  const screen = session === undefined ? 'loading' : session === null ? 'open' : closing ? 'close' : 'sale'

  const sessionKey = `pdv.session.${user?.id}`
  // Caixa deste aparelho (cada aparelho trabalha em um caixa; vários caixas podem estar abertos)
  const registerKey = `pdv.register.${user?.id}`
  const readRegister = useCallback(() => { try { return Number(localStorage.getItem(registerKey)) || null } catch { return null } }, [registerKey])
  const saveRegister = useCallback((id) => { try { if (id) localStorage.setItem(registerKey, String(id)) } catch { /* sem armazenamento */ } }, [registerKey])
  const loadSession = useCallback(async () => {
    try {
      const registerId = readRegister()
      const { data } = await api.get('/pdv/session/current', { params: registerId ? { registerId } : {} })
      setSession(data.session)
      setSessionError(false)
      if (data.session?.register?.id) saveRegister(data.session.register.id)
      try { localStorage.setItem(sessionKey, JSON.stringify(data.session)) } catch { /* sem armazenamento */ }
      return data.session
    } catch (err) {
      // Sem internet: segue com o último caixa conhecido neste aparelho
      if (!err.response) {
        try {
          const cached = JSON.parse(localStorage.getItem(sessionKey))
          if (cached) { setSession(cached); return cached }
        } catch { /* nada guardado */ }
      }
      setSessionError(true)
      return undefined
    }
  }, [sessionKey, readRegister, saveRegister])

  // Cópias para usar sem internet (Caixas, Movimentação do caixa e os últimos 20 registros do Log):
  // baixadas ao abrir, a cada 5 minutos e quando a internet volta
  setCacheUser(user?.id)
  const sessionIdForCache = session?.id
  useEffect(() => {
    const refresh = () => { if (navigator.onLine) refreshOfflineCopies(sessionIdForCache) }
    refresh()
    const timer = setInterval(refresh, 5 * 60 * 1000)
    window.addEventListener('online', refresh)
    return () => { clearInterval(timer); window.removeEventListener('online', refresh) }
  }, [sessionIdForCache])

  // O servidor grava no Log do PDV quem fez cada operação: manda o caixa aberto deste aparelho
  const sessionIdForLog = session?.id
  useEffect(() => {
    if (sessionIdForLog) api.defaults.headers.common['X-Pdv-Session'] = String(sessionIdForLog)
    else delete api.defaults.headers.common['X-Pdv-Session']
    return () => { delete api.defaults.headers.common['X-Pdv-Session'] }
  }, [sessionIdForLog])

  // Fila de vendas sem internet
  const sync = usePdvSync(user?.id, (payload) => api.post('/pdv/sales', payload), (sent) => {
    toast.success(`${sent} ${sent === 1 ? 'venda enviada' : 'vendas enviadas'} ao servidor`)
    refreshOfflineCopies(sessionIdForCache) // o Log e a movimentação já trazem as vendas enviadas
  })

  // App instalável e abrindo sem internet (só no PDV)
  useEffect(() => {
    if (!document.querySelector('link[rel="manifest"]')) {
      const link = document.createElement('link')
      link.rel = 'manifest'
      link.href = '/pdv-manifest.json'
      document.head.appendChild(link)
    }
    if (import.meta.env.PROD && 'serviceWorker' in navigator) {
      navigator.serviceWorker.register('/pdv-sw.js', { scope: '/pdv' }).catch(() => {})
    }
  }, [])
  useEffect(() => { loadSession() }, [loadSession])
  useEffect(() => {
    const on = () => setOnline(true)
    const off = () => setOnline(false)
    window.addEventListener('online', on)
    window.addEventListener('offline', off)
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off) }
  }, [])
  const [cart, setCart] = useState([])
  const [lastKey, setLastKey] = useState(null)
  const [query, setQuery] = useState('')
  const [menuOpen, setMenuOpen] = useState(false)
  const [financeOpen, setFinanceOpen] = useState(false) // submenu Financeiro do menu do caixa
  const [regVersion, setRegVersion] = useState(0) // recarrega a lista de caixas da abertura depois de mexer em Caixas
  const [financePos, setFinancePos] = useState(null) // posição do submenu ao lado (PC/tablet); null = dentro do menu
  const financeBtnRef = useRef(null)
  const wideMenu = () => window.matchMedia('(min-width: 768px)').matches
  function toggleFinance(force) {
    const open = force ?? !financeOpen
    if (open && wideMenu() && financeBtnRef.current) {
      // Submenu encostado à esquerda do menu, na altura do item Financeiro
      const btn = financeBtnRef.current.getBoundingClientRect()
      const panel = financeBtnRef.current.parentElement.getBoundingClientRect()
      setFinancePos({ top: Math.max(8, btn.top - 8), right: Math.max(8, window.innerWidth - panel.left + 6) })
    } else {
      setFinancePos(null)
    }
    setFinanceOpen(open)
  }
  useEffect(() => { if (!menuOpen) { setFinanceOpen(false); setFinancePos(null) } }, [menuOpen])
  const [modal, setModal] = useState(null) // { type: 'payment' | 'weight' | 'cash' | 'product', ... }
  // Câmera fica aberta lendo até ser fechada; enquanto uma janela (quantidade, peso...) está aberta, ela pausa e some
  const [cameraOpen, setCameraOpen] = useState(false)
  const [notFound, setNotFound] = useState('') // código bipado que não está cadastrado
  const [orderMode, setOrderMode] = useState(false) // "Pedido para a confeitaria" nesta venda
  // Teclado virtual (opção deste aparelho, em Configurações): substitui o teclado do tablet no campo de busca
  const [vkEnabled, setVkEnabled] = useState(readVk)
  const [vkOpen, setVkOpen] = useState(false)
  const toggleVk = useCallback(() => {
    setVkEnabled((v) => {
      try { localStorage.setItem(VK_KEY, v ? '0' : '1') } catch { /* sem armazenamento */ }
      return !v
    })
  }, [])
  // Barra de atalhos (F2, F9, F10, Esc): só com teclado físico. Automático = PC com mouse, ou tablet depois que
  // alguém usar um teclado de verdade (leitor de código de barras e teclado da tela não contam). Por aparelho.
  const [kbPref, setKbPref] = useState(() => { try { return localStorage.getItem('pdv.shortcuts') || 'auto' } catch { return 'auto' } })
  const [kbSeen, setKbSeen] = useState(() => {
    try { if (localStorage.getItem('pdv.keyboardSeen') === '1') return true } catch { /* sem armazenamento */ }
    return window.matchMedia?.('(hover: hover) and (pointer: fine)').matches || false
  })
  useEffect(() => {
    if (kbSeen) return undefined
    function onKey(e) {
      if (e.isComposing || e.keyCode === 229 || !e.key || e.key === 'Unidentified') return // teclado da tela
      if (/^[0-9]$/.test(e.key) || e.key === 'Enter' || e.key === 'Shift') return // leitor de código de barras
      if (/^(F\d{1,2}|Escape|Tab|Arrow\w+|Backspace|Delete|[a-zA-Z])$/.test(e.key)) {
        setKbSeen(true)
        try { localStorage.setItem('pdv.keyboardSeen', '1') } catch { /* sem armazenamento */ }
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => window.removeEventListener('keydown', onKey, true)
  }, [kbSeen])
  const changeKbPref = (v) => {
    setKbPref(v)
    try { localStorage.setItem('pdv.shortcuts', v) } catch { /* sem armazenamento */ }
  }
  const showShortcuts = kbPref === 'on' || (kbPref === 'auto' && kbSeen)

  // Escala: o tamanho base do texto (rem) muda só enquanto o PDV está aberto; tudo cresce junto
  const [scale, setScaleState] = useState(readScale)
  const setScale = useCallback((v) => {
    setScaleState(v)
    try { localStorage.setItem(SCALE_KEY, String(v)) } catch { /* sem armazenamento */ }
  }, [])
  useEffect(() => {
    const root = document.documentElement
    root.style.fontSize = scale === 100 ? '' : `${scale}%`
    return () => { root.style.fontSize = '' }
  }, [scale])
  const [now, setNow] = useState(new Date())
  const openPayables = useCallback(() => { toast.dismiss(); setModal({ type: 'payables' }) }, [])
  usePayablesDailyAlert(payables, user?.id, openPayables)
  const scanRef = useRef(null)

  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30000)
    return () => clearInterval(t)
  }, [])

  // Categorias que têm produto no PDV, na ordem do cadastro (a cor segue essa ordem)
  const gridCategories = useMemo(
    () => categories.filter((c) => products.some((p) => p.categoryId === c.id)),
    [categories, products],
  )

  const subtotal = round2(cart.reduce((s, i) => s + i.total, 0))
  const volumes = cart.reduce((s, i) => s + (i.soldBy === 'KG' ? 1 : i.qty), 0)
  const lastItem = cart.find((i) => i.key === lastKey) || cart[cart.length - 1]

  // Tela de toque (celular/tablet): não força o foco no campo, senão o teclado da tela abre a cada item
  const touch = useMemo(() => typeof window !== 'undefined' && window.matchMedia?.('(pointer: coarse)').matches, [])
  const [mobileView, setMobileView] = useState('products') // celular: 'products' | 'cart'
  const focusScan = useCallback(() => { if (!touch) setTimeout(() => scanRef.current?.focus(), 0) }, [touch])

  const addItem = useCallback((product, qty = 1, total) => {
    setCart((prev) => {
      // Mesmo produto por unidade soma na mesma linha
      if (product.soldBy !== 'KG' && total === undefined) {
        const existing = prev.find((i) => i.productId === product.id && i.soldBy !== 'KG')
        if (existing) {
          setLastKey(existing.key)
          return prev.map((i) => (i.key === existing.key ? { ...i, qty: i.qty + qty, total: round2(i.price * (i.qty + qty)) } : i))
        }
      }
      const item = itemFrom(product, qty, total)
      setLastKey(item.key)
      return [...prev, item]
    })
  }, [])

  // Produto escolhido na lista da busca (toque ou ↑↓ + Enter): por quilo pede o peso; por unidade abre a quantidade
  const pickProduct = useCallback((product) => {
    setQuery('')
    setNotFound('')
    if (product.soldBy === 'KG') setModal({ type: 'weight', product })
    else setModal({ type: 'qty', product })
  }, [])

  // Leitor por imagem na câmera: fotos dos produtos do PDV e o que fazer com o produto reconhecido
  const productsRef = useRef(products)
  productsRef.current = products
  const cameraVision = useMemo(() => ({
    load: async () => {
      const { data } = await api.get('/pdv/vision/index')
      return buildIndex(data, productsRef.current)
    },
    onPick: (product) => pickProduct(product),
  }), [pickProduct])

  // Leitura do campo: código de barras, etiqueta da balança, "3*código" ou nome
  const handleCode = useCallback((raw) => {
    const text = raw.trim()
    if (!text) return
    let qty = 1
    let code = text
    const mult = text.match(/^(\d+)\s*[*xX]\s*(.+)$/)
    if (mult) { qty = Number(mult[1]); code = mult[2].trim() }

    // Produto achado pelo código: por quilo pede o peso; por unidade abre a quantidade
    // (com "3*código" a quantidade já veio digitada e entra direto)
    const found = (product) => {
      setNotFound('')
      setQuery('')
      if (product.soldBy === 'KG') setModal({ type: 'weight', product })
      else if (mult) addItem(product, qty)
      else setModal({ type: 'qty', product })
    }

    const byBarcode = products.find((p) => p.barcode && p.barcode === code)
    if (byBarcode) { found(byBarcode); return }

    const label = parseScaleLabel(code, products)
    if (label) { setNotFound(''); addItem(label.product, label.weight, label.total); setQuery(''); return }

    // NCM (8 números): só quando aponta para um produto; vários produtos costumam ter o mesmo NCM
    if (/^\d{8}$/.test(code)) {
      const byNcm = products.filter((p) => p.ncm === code)
      if (byNcm.length === 1) { found(byNcm[0]); return }
      if (byNcm.length > 1) { toast.error(`${byNcm.length} produtos com o NCM ${code}. Use o código de barras ou o nome.`); return }
    }

    const byName = products.filter((p) => matchesName(p.name, code))
    if (byName.length === 1) { pickProduct(byName[0]); return }
    if (byName.length > 1) { toast.error('Mais de um produto encontrado. Escolha na lista.'); return }

    // Código (só números/letras sem espaço) que não está no cadastro: oferece cadastrar
    if (/^[0-9A-Za-z.\-]{3,50}$/.test(code)) setNotFound(code)
    else toast.error('Produto não encontrado')
  }, [products, addItem, pickProduct])

  // Depois de cadastrar pelo PDV: recarrega o catálogo e, se veio de um código não encontrado, já lança o item
  async function handleProductSaved(product, fromNotFound) {
    setModal(null)
    setNotFound('')
    setQuery('')
    await reload()
    if (fromNotFound && product.active !== false) {
      if (product.soldBy === 'KG') setModal({ type: 'weight', product })
      else { addItem(product); focusScan() }
    } else {
      focusScan()
    }
  }

  function changeQty(key, delta) {
    setCart((prev) => prev.flatMap((i) => {
      if (i.key !== key) return [i]
      const qty = i.qty + delta
      return qty <= 0 ? [] : [{ ...i, qty, total: round2(i.price * qty) }]
    }))
  }

  function removeItem(key) {
    setCart((prev) => prev.filter((i) => i.key !== key))
  }

  function openPayment(method = 'CASH') {
    if (cart.length === 0) return toast.error('Adicione produtos antes de cobrar')
    setVkOpen(false)
    // Pedido para a confeitaria: primeiro identifica o cliente pelo celular
    if (orderMode) {
      if (!navigator.onLine) return toast.error('Sem internet: o pedido para a confeitaria precisa de conexão. Desligue a opção para vender só no caixa.')
      setModal({ type: 'orderCustomer', method })
      return
    }
    setModal({ type: 'payment', method, clientId: newClientId() })
  }

  // Cupom: textos da conta (guardados no aparelho para imprimir sem internet)
  useEffect(() => {
    api.get('/pdv/settings').then(({ data }) => saveReceiptSettings(data)).catch(() => { /* fica o que está guardado */ })
  }, [])
  const lastReceiptRef = useRef(null)
  // Pedido da confeitaria: sai sem os valores
  function printConfectioneryOrder(order) {
    try {
      const err = printOrder(order)
      if (err) toast.error(err)
    } catch {
      toast.error('Não foi possível imprimir o pedido')
    }
  }
  function printReceipt(sale) {
    if (!sale) return
    try {
      const err = printSale(sale)
      if (err) toast.error(err)
    } catch {
      toast.error('Não foi possível imprimir o cupom')
    }
  }
  // Cupom de uma venda já gravada (movimentação do caixa)
  function receiptFromSaved(s, registerName, operatorName) {
    return {
      number: s.number, soldAt: s.soldAt, registerName, operatorName,
      items: s.items.map((i) => ({ name: i.name, qty: i.quantity, soldBy: i.soldBy, price: i.unitPrice, total: i.total })),
      subtotal: s.subtotal, discount: s.discount, total: s.total, payments: s.payments, change: s.change,
      customerDocument: s.customerDocument, order: s.order ? { number: s.order.number, customerName: s.order.customerName } : null,
      termCustomer: s.termCustomer ? { name: s.termCustomer.name } : null,
    }
  }

  // Grava a venda no servidor (chamado pela janela de pagamento)
  async function submitSale({ payments, discount, customerDocument, termCustomer }) {
    const order = modal.order
    const payload = {
      clientId: modal.clientId,
      sessionId: session.id,
      soldAt: new Date().toISOString(),
      items: cart.map((i) => ({ productId: i.productId, quantity: i.qty, unitPrice: i.price, total: i.total })),
      discount,
      payments,
      customerDocument,
      ...(termCustomer ? { termCustomerId: termCustomer.id } : {}), // a prazo: conta a receber deste cliente
      ...(order ? { order: { customerId: order.customer.id, pickupDate: order.pickupDate, pickupTime: order.pickupTime, notes: order.notes } } : {}),
    }
    const total = round2(cart.reduce((t, i) => t + i.total, 0) - discount)
    const keepOffline = () => {
      try {
        sync.enqueue(payload, { total, items: cart.length, payments: payments.map((p) => p.method) })
      } catch {
        toast.error('Sem internet e sem espaço no aparelho para guardar a venda')
        throw new Error('fila cheia')
      }
      return { offline: true, pendingOrder: !!order }
    }
    // Cupom da venda (impresso sozinho se estiver ligado nas Configurações; senão pelo botão "Imprimir cupom")
    const subtotal = round2(cart.reduce((t, i) => t + i.total, 0))
    const paid = round2(payments.reduce((t, p) => t + p.amount, 0))
    const receipt = (result) => {
      lastReceiptRef.current = {
        number: result?.number, soldAt: payload.soldAt, offline: !!result?.offline,
        registerName: session.register?.name, operatorName: session.operatorName,
        items: cart.map((i) => ({ name: i.name, qty: i.qty, soldBy: i.soldBy, price: i.price, total: i.total })),
        subtotal, discount, total, payments, change: round2(Math.max(0, paid - total)), customerDocument,
        order: result?.order ? { number: result.order.number, customerName: result.order.customerName } : null,
        termCustomer: termCustomer ? { name: termCustomer.name } : null,
      }
      if (readPrinterPrefs().auto) printReceipt(lastReceiptRef.current)
      return result
    }
    if (!navigator.onLine) return receipt(keepOffline())
    try {
      const { data } = await api.post('/pdv/sales', payload)
      // Pedido feito agora neste caixa já foi visto aqui: não acende a bolinha de pedido novo
      // (só quando não há outro pedido novo esperando, para não apagar o aviso dele)
      if (data.order?.id && !ordersAlert.hasNew) ordersAlert.markSeen(data.order.id)
      return receipt(data)
    } catch (err) {
      if (!err.response || err.response.status >= 500) return receipt(keepOffline()) // sem resposta: guarda e envia depois
      toast.error(err.response.data?.error || 'Não foi possível gravar a venda')
      if (err.response.status === 409) loadSession()
      throw err
    }
  }

  function finishSale() {
    setModal(null)
    setCart([])
    setLastKey(null)
    setQuery('')
    setOrderMode(false) // cada venda decide se vira pedido
    focusScan()
  }

  // Teclas do teclado virtual: mesmo efeito de digitar no campo
  function vkEnter() {
    if (suggestions.length) pickProduct(suggestions[activeIdx] || suggestions[0])
    else handleCode(query)
  }

  async function openCash(openingAmount, operatorId, registerId) {
    try {
      const { data } = await api.post('/pdv/session/open', { openingAmount, ...(operatorId ? { operatorId } : {}), ...(registerId ? { registerId } : {}) })
      saveRegister(data.session?.register?.id || registerId)
      setSession(data.session)
      setCart([])
      toast.success('Caixa aberto')
      focusScan()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível abrir o caixa')
      if (err.response?.status === 409) loadSession()
    }
  }

  async function registerCashMove({ type, amount, reason }) {
    try {
      await api.post(`/pdv/session/${session.id}/movements`, { type, amount, reason })
      closeModal()
      toast.success(`${type === 'SANGRIA' ? 'Sangria' : 'Suprimento'} de ${brl(amount)} registrado`)
    } catch (err) {
      toast.error(err.response?.data?.error || 'Não foi possível registrar')
    }
  }

  function closeModal() {
    setModal(null)
    focusScan()
  }

  // Leitor USB/Bluetooth com o campo sem foco (comum no tablet): junta as teclas digitadas
  // em sequência rápida e lança o código no Enter, como se tivesse sido bipado no campo
  const scanBuffer = useRef({ text: '', at: 0 })

  // Atalhos de teclado
  useEffect(() => {
    if (screen !== 'sale' || modal) return
    function onKey(e) {
      const typing = ['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)
      if (!typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const buf = scanBuffer.current
        const now = Date.now()
        if (now - buf.at > 300) buf.text = ''
        buf.at = now
        if (e.key.length === 1) { buf.text += e.key; return }
        if (e.key === 'Enter' && buf.text.length >= 3) {
          e.preventDefault()
          const code = buf.text
          buf.text = ''
          handleCode(code)
          return
        }
      }
      if (e.key === 'F2') { e.preventDefault(); scanRef.current?.focus() }
      // F4: com um código não encontrado na tela, cadastra ele; senão abre o cadastro de produtos
      else if (e.key === 'F4') { e.preventDefault(); setModal(notFound ? { type: 'product', barcode: notFound, fromNotFound: true } : { type: 'products' }) }
      else if (e.key === 'F6') { e.preventDefault(); setModal({ type: 'invoice' }) }
      else if (e.key === 'F7') { e.preventDefault(); setCameraOpen(true) }
      else if (e.key === 'F8') { e.preventDefault(); setModal({ type: 'cash', initialType: 'SANGRIA' }) }
      else if (e.key === 'F9') { e.preventDefault(); if (lastItem) removeItem(lastItem.key) }
      else if (e.key === 'F10') { e.preventDefault(); openPayment() }
      else if (e.key === 'Escape') { setQuery(''); setNotFound('') }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  // Digitando na busca (ou no teclado virtual): quando os números completam um código de barras
  // cadastrado, ou um NCM de 8 dígitos de um produto só, o produto entra sem precisar de Enter
  useEffect(() => {
    const q = query.trim()
    if (!/^\d{8,14}$/.test(q)) return
    const byBarcode = [8, 12, 13, 14].includes(q.length) && products.some((p) => p.barcode === q)
    const byNcm = q.length === 8 && products.filter((p) => p.ncm === q).length === 1
    if (byBarcode || byNcm) handleCode(q)
  }, [query]) // eslint-disable-line react-hooks/exhaustive-deps

  const suggestions = useMemo(() => {
    const q = query.trim().toLowerCase()
    if (q.length < 2 || /^\d+$/.test(q) || /^\d+\s*[*xX]/.test(q)) return []
    return products.filter((p) => matchesName(p.name, q)).slice(0, 8)
  }, [query, products])

  // Item marcado na lista de sugestões (setas ↑ ↓ + Enter)
  const [activeIdx, setActiveIdx] = useState(0)
  useEffect(() => { setActiveIdx(0) }, [query])

  function handleScanKeyDown(e) {
    if (suggestions.length === 0) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      setActiveIdx((i) => (i + 1) % suggestions.length)
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      setActiveIdx((i) => (i - 1 + suggestions.length) % suggestions.length)
    } else if (e.key === 'Enter') {
      e.preventDefault()
      pickProduct(suggestions[activeIdx] || suggestions[0])
    }
  }

  // Produto tocado na janela de uma categoria: por unidade entra na hora (a janela fica aberta para lançar mais);
  // por quilo pede o peso e depois volta para a mesma categoria
  function pickFromCategory(product, categoryId) {
    if (product.soldBy === 'KG') setModal({ type: 'weight', product, returnTo: { type: 'category', categoryId } })
    else addItem(product)
  }

  return (
    <div className="h-[100dvh] flex flex-col bg-gray-100 dark:bg-gray-900 text-gray-900 dark:text-gray-100 overflow-hidden">

      {/* Cabeçalho */}
      <header className="shrink-0 flex items-center gap-2 md:gap-4 bg-green-700 dark:bg-gray-800 text-white px-3 md:px-5 h-14">
        <img src={logo} alt="ZapCakes" className="h-6 md:h-7 brightness-0 invert dark:brightness-100 dark:invert-0" />
        <span className="text-xs font-bold tracking-wider bg-white/15 rounded px-2 py-0.5">PDV</span>
        <div className="hidden md:flex flex-col leading-tight pl-4 border-l border-white/20 min-w-0">
          <span className="text-sm font-semibold">{session?.register?.name || 'Caixa'}</span>
          <span className="text-xs text-green-200 dark:text-gray-400 truncate">
            Operador: {session?.operatorName || user?.name || '—'}
            {session && ` · aberto às ${new Date(session.openedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`}
          </span>
        </div>
        <div className="flex-1" />
        {/* Pedidos da confeitaria (site, WhatsApp, painel): bolinha vermelha pulsando com pedido novo ainda não visto */}
        <button
          onClick={() => setModal({ type: 'orders', seenId: ordersAlert.seenId })}
          className="relative p-2 rounded-lg hover:bg-white/10"
          title={ordersAlert.hasNew ? 'Pedidos da confeitaria · pedido novo' : 'Pedidos da confeitaria'}
          aria-label={ordersAlert.hasNew ? 'Pedidos da confeitaria, há pedido novo' : 'Pedidos da confeitaria'}
        >
          <LuCake size={21} />
          {ordersAlert.hasNew && <PulseDot className="absolute top-1 right-1" />}
        </button>
        {!app.installed && (
          <button onClick={installApp} className="p-2 rounded-lg hover:bg-white/10" title="Instalar o PDV como app" aria-label="Instalar o PDV como app">
            <FiDownload size={20} />
          </button>
        )}
        <PayablesBadge summary={payables} onClick={openPayables} />
        <SyncStatus online={online} pending={sync.pending} failed={sync.failed} syncing={sync.syncing} onSync={() => { sync.syncNow(); loadSession(); reload() }} />
        <span className="hidden sm:inline text-lg font-semibold tabular-nums">
          {now.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
        </span>
        <div className="relative">
          <button onClick={() => setMenuOpen((v) => !v)} className="p-2 -mr-2 rounded-lg hover:bg-white/10" aria-label="Menu do caixa">
            <FiMoreVertical size={22} />
          </button>
          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <div className="absolute right-0 top-12 z-40 w-72 md:w-64 max-h-[calc(100dvh-4rem)] overflow-y-auto rounded-xl bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 shadow-2xl border border-gray-200 dark:border-gray-700 py-2 text-base md:text-sm">
                {session && (
                  <div className="md:hidden px-4 pt-1 pb-3 mb-1 border-b border-gray-200 dark:border-gray-700 text-sm">
                    <p className="font-semibold">{session.register?.name}</p>
                    <p className="text-gray-500 dark:text-gray-400">{session.operatorName} · aberto às {new Date(session.openedAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</p>
                  </div>
                )}
                <MenuItem icon={FiArrowUpCircle} label="Sangria" hint="F8" onClick={() => { setMenuOpen(false); setModal({ type: 'cash', initialType: 'SANGRIA' }) }} />
                <MenuItem icon={FiArrowDownCircle} label="Suprimento" onClick={() => { setMenuOpen(false); setModal({ type: 'cash', initialType: 'SUPRIMENTO' }) }} />
                <MenuItem icon={FiList} label="Caixas" onClick={() => { setMenuOpen(false); setModal({ type: 'registers' }) }} />
                <MenuItem icon={FiLock} label="Fechar caixa" onClick={() => { setMenuOpen(false); if (session) setClosing(true) }} />
                <MenuItem icon={FiFileText} label="Log" onClick={() => { setMenuOpen(false); setModal({ type: 'logs' }) }} />
                <hr className="my-2 border-gray-200 dark:border-gray-700" />
                <MenuItem icon={LuPackage} label="Produtos" hint="F4" onClick={() => { setMenuOpen(false); setModal({ type: 'products' }) }} />
                <MenuItem icon={LuTruck} label="Fornecedores" onClick={() => { setMenuOpen(false); setModal({ type: 'suppliers' }) }} />
                {/* Financeiro: no PC e no tablet abre um submenu ao lado esquerdo (mesmo estilo do menu);
                    no celular, sem espaço ao lado, abre dentro do próprio menu */}
                <button
                  ref={financeBtnRef}
                  onClick={() => toggleFinance()}
                  onMouseEnter={() => { if (wideMenu()) toggleFinance(true) }}
                  aria-expanded={financeOpen}
                  aria-haspopup="menu"
                  className={`w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-100 dark:hover:bg-gray-700 ${financeOpen ? 'bg-gray-100 dark:bg-gray-700' : ''}`}
                >
                  <FiDollarSign size={18} className="text-gray-500" />
                  <span className="flex-1">Financeiro</span>
                  {(payables?.overdue?.count || 0) + (payables?.dueToday?.count || 0) > 0 && (
                    <span className="w-2 h-2 rounded-full bg-red-500" title="Há contas vencidas ou vencendo hoje" aria-label="Há contas vencidas ou vencendo hoje" />
                  )}
                  <FiChevronLeft size={16} className="hidden md:block text-gray-400" />
                  <FiChevronDown size={16} className={`md:hidden text-gray-400 transition-transform ${financeOpen ? 'rotate-180' : ''}`} />
                </button>
                {financeOpen && !financePos && (
                  <div className="ml-6 border-l border-gray-200 dark:border-gray-700">
                    <MenuItem icon={FiCalendar} label="Contas a pagar" onClick={() => { setMenuOpen(false); openPayables() }} />
                    <MenuItem icon={LuHandCoins} label="Contas a receber" onClick={() => { setMenuOpen(false); setModal({ type: 'receivables' }) }} />
                    <MenuItem icon={LuFileInput} label="Importar nota fiscal" hint="F6" onClick={() => { setMenuOpen(false); setModal({ type: 'invoice' }) }} />
                  </div>
                )}
                <MenuItem icon={FiSettings} label="Configurações" onClick={() => { setMenuOpen(false); setModal({ type: 'settings' }) }} />
                {/* Nome e versão do app */}
                <div className="mt-1 pt-3 pb-1.5 px-4 border-t border-gray-200 dark:border-gray-700 text-left select-none">
                  <p className="font-semibold">PDV</p>
                  <p className="text-sm">Versão {PDV_VERSION}</p>
                </div>
              </div>
              {financeOpen && financePos && (
                <div
                  role="menu"
                  aria-label="Financeiro"
                  style={{ top: financePos.top, right: financePos.right }}
                  className="fixed z-40 w-64 rounded-xl bg-white dark:bg-gray-800 text-gray-800 dark:text-gray-100 shadow-2xl border border-gray-200 dark:border-gray-700 py-2 text-sm animate-fadeIn"
                >
                  <MenuItem icon={FiCalendar} label="Contas a pagar" onClick={() => { setMenuOpen(false); openPayables() }} />
                  <MenuItem icon={LuHandCoins} label="Contas a receber" onClick={() => { setMenuOpen(false); setModal({ type: 'receivables' }) }} />
                  <MenuItem icon={LuFileInput} label="Importar nota fiscal" hint="F6" onClick={() => { setMenuOpen(false); setModal({ type: 'invoice' }) }} />
                </div>
              )}
            </>
          )}
        </div>
      </header>

      {screen === 'loading' && (
        <div className="flex-1 flex flex-col items-center justify-center gap-3 text-gray-500">
          {sessionError ? (
            <>
              <p>Não foi possível falar com o servidor.</p>
              <button onClick={loadSession} className="px-5 py-2.5 rounded-xl bg-green-600 text-white font-semibold">Tentar de novo</button>
            </>
          ) : <p>Carregando o caixa…</p>}
        </div>
      )}
      {screen === 'open' && <OpenCashScreen key={regVersion} operatorName={user?.name} onOpen={openCash} initialRegisterId={readRegister()} />}
      {screen === 'close' && (
        <CloseCashScreen
          sessionId={session.id}
          pendingSales={sync.pending + sync.failed}
          onSync={sync.syncNow}
          onBack={() => setClosing(false)}
          onClosed={() => { setClosing(false); setSession(null); setCart([]); setLastKey(null) }}
        />
      )}

      {screen === 'sale' && (
        <div className="flex-1 min-h-0 flex flex-col md:grid md:grid-cols-[minmax(0,1fr)_320px] lg:grid-cols-[minmax(0,1fr)_400px] xl:grid-cols-[minmax(0,1fr)_440px]">
          {/* ---------------- Coluna principal ---------------- */}
          <section className="flex-1 md:flex-none min-h-0 flex flex-col">
            {/* Campo do leitor */}
            <div className="shrink-0 px-3 md:px-5 pt-3 md:pt-5 pb-2 md:pb-3">
              <form onSubmit={(e) => { e.preventDefault(); handleCode(query) }} className="flex gap-2 md:gap-3">
                <div className="relative flex-1 min-w-0">
                  <LuScanBarcode className="absolute left-3 md:left-4 top-1/2 -translate-y-1/2 text-green-700 dark:text-green-400" size={24} />
                  <input
                    ref={scanRef}
                    autoFocus={!touch}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    onKeyDown={handleScanKeyDown}
                    // Teclado virtual ligado: o teclado do aparelho não abre ("none") e o do PDV aparece embaixo
                    inputMode={vkEnabled ? 'none' : undefined}
                    onFocus={() => { if (vkEnabled) setVkOpen(true) }}
                    onClick={() => { if (vkEnabled) setVkOpen(true) }}
                    onBlur={() => setVkOpen(false)}
                    role="combobox"
                    aria-expanded={suggestions.length > 0}
                    aria-controls="pdv-suggestions"
                    aria-activedescendant={suggestions.length ? `pdv-sug-${suggestions[activeIdx]?.id}` : undefined}
                    placeholder={touch ? 'Código de barras ou nome do produto' : 'Bipe o código de barras ou digite o nome do produto'}
                    enterKeyHint="search"
                    className="w-full pl-11 md:pl-14 pr-3 md:pr-4 py-3 md:py-4 rounded-xl border-2 border-green-600 bg-white dark:bg-gray-800 text-base md:text-lg shadow-sm focus:outline-none focus:ring-4 focus:ring-green-600/20"
                  />
                  {/* Com o teclado virtual aberto, a lista continua aqui e passa por trás do teclado (z-20 < z-30) */}
                  {suggestions.length > 0 && (
                    <div id="pdv-suggestions" role="listbox" className="absolute z-20 left-0 right-0 top-full mt-1 rounded-xl bg-white dark:bg-gray-800 shadow-2xl border border-gray-200 dark:border-gray-700 overflow-hidden">
                      {suggestions.map((p, idx) => (
                        <button
                          key={p.id}
                          id={`pdv-sug-${p.id}`}
                          type="button"
                          role="option"
                          aria-selected={idx === activeIdx}
                          tabIndex={-1}
                          onMouseDown={(e) => e.preventDefault()}
                          onMouseEnter={() => setActiveIdx(idx)}
                          onClick={() => pickProduct(p)}
                          className={`w-full flex items-center justify-between px-5 py-3 text-left border-l-4 ${
                            idx === activeIdx
                              ? 'bg-green-100 dark:bg-green-900/50 border-green-600'
                              : 'border-transparent'
                          }`}
                        >
                          <span className="flex items-center gap-2">
                            <FiSearch className="text-gray-400" size={14} />
                            {p.name}
                            {p.soldBy === 'KG' && <LuScale className="text-gray-400" size={14} />}
                          </span>
                          <span className="text-sm text-gray-500 dark:text-gray-400">{brl(p.price)}{p.soldBy === 'KG' ? '/kg' : ''}</span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setCameraOpen(true)}
                  className="shrink-0 flex items-center justify-center px-4 md:px-5 rounded-xl bg-gray-900 dark:bg-gray-700 text-white hover:bg-black"
                  title="Ler pela câmera (F7)"
                  aria-label="Ler pela câmera"
                >
                  <FiCamera size={22} />
                </button>
              </form>
              {notFound ? (
                <div role="alert" className="mt-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3 rounded-xl bg-amber-100 dark:bg-amber-900/40 text-amber-900 dark:text-amber-100 px-4 py-2.5">
                  <span className="text-sm">Código <b className="tabular-nums break-all">{notFound}</b> não está cadastrado.</span>
                  <span className="flex items-center gap-2 shrink-0">
                    <button type="button" onClick={() => setModal({ type: 'product', barcode: notFound, fromNotFound: true })} className="flex-1 sm:flex-none flex items-center justify-center gap-1.5 px-3 py-2.5 sm:py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-semibold">
                      <LuPackagePlus size={16} /> Cadastrar este produto <kbd className="hidden lg:inline text-xs opacity-75">F4</kbd>
                    </button>
                    <button type="button" onClick={() => { setNotFound(''); setQuery(''); focusScan() }} className="px-3 py-2.5 sm:py-1.5 text-sm hover:underline">Ignorar</button>
                  </span>
                </div>
              ) : null}
              {/* Pedido para a confeitaria: a venda também vira um pedido em Pedidos (e em "Meus pedidos" no site) */}
              <label className={`mt-2 inline-flex items-center gap-3 rounded-xl px-3 py-2 cursor-pointer select-none transition-colors ${orderMode ? 'bg-pink-100 dark:bg-pink-900/40 text-pink-900 dark:text-pink-100' : 'text-gray-700 dark:text-gray-300 hover:bg-gray-200/60 dark:hover:bg-gray-800'}`}>
                <button
                  type="button"
                  role="switch"
                  aria-checked={orderMode}
                  onClick={() => setOrderMode((v) => !v)}
                  className={`relative shrink-0 w-11 h-6 rounded-full transition-colors ${orderMode ? 'bg-pink-600' : 'bg-gray-300 dark:bg-gray-600'}`}
                >
                  <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${orderMode ? 'translate-x-5' : ''}`} />
                </button>
                <span className="text-sm font-semibold">Pedido para a confeitaria</span>
                {orderMode && <span className="hidden sm:inline text-xs opacity-80">o cliente é identificado pelo celular ao cobrar</span>}
              </label>
            </div>

            {/* Celular: alterna entre os produtos e os itens da venda */}
            <div className="md:hidden shrink-0 grid grid-cols-2 gap-1 mx-3 mb-2 p-1 rounded-xl bg-gray-200 dark:bg-gray-800" role="tablist">
              {[['products', 'Produtos'], ['cart', `Venda${cart.length ? ` · ${cart.length} ${cart.length === 1 ? 'item' : 'itens'}` : ''}`]].map(([v, label]) => (
                <button key={v} type="button" role="tab" aria-selected={mobileView === v} onClick={() => setMobileView(v)}
                  className={`py-2.5 rounded-lg text-sm font-semibold ${mobileView === v ? 'bg-white dark:bg-gray-700 text-green-700 dark:text-green-400 shadow-sm' : 'text-gray-600 dark:text-gray-300'}`}>
                  {label}
                </button>
              ))}
            </div>

            {/* Itens da venda */}
            <CartTable cart={cart} lastKey={lastKey} onQty={changeQty} onRemove={removeItem} visibleOnMobile={mobileView === 'cart'}
              onWeight={(i) => setModal({ type: 'weight', product: { id: i.productId, name: i.name, price: i.price, soldBy: 'KG' }, itemKey: i.key })} />

            {/* Produtos sem código (pão, café, salgados): cards das categorias; o toque abre os produtos da categoria */}
            <div className={`${mobileView === 'products' ? 'flex' : 'hidden'} md:flex flex-col flex-1 md:flex-none min-h-0 mx-3 md:mx-5 mb-3 rounded-2xl bg-white dark:bg-gray-800 shadow-sm`}>
              <div className="flex-1 md:flex-none content-start grid grid-cols-2 sm:grid-cols-3 md:grid-cols-3 lg:grid-cols-5 xl:grid-cols-6 gap-2 p-3 md:max-h-[40vh] lg:max-h-[188px] lg:[@media(max-height:820px)]:max-h-[126px] overflow-y-auto">
                {gridCategories.map((c, idx) => {
                  const count = products.filter((p) => p.categoryId === c.id).length
                  return (
                    <button
                      key={c.id}
                      onClick={() => setModal({ type: 'category', categoryId: c.id })}
                      className={`text-left rounded-xl border border-gray-200 dark:border-gray-700 border-l-4 ${categoryColor(idx)} px-3 py-3 lg:py-2.5 min-h-[4rem] lg:min-h-0 hover:bg-green-50 dark:hover:bg-gray-700 hover:border-green-400 active:bg-green-100 dark:active:bg-gray-600`}
                    >
                      <span className="block text-base lg:text-sm font-semibold leading-tight line-clamp-2 lg:truncate">{c.name}</span>
                      <span className="block text-sm lg:text-xs text-gray-500 dark:text-gray-400 mt-1 lg:mt-0.5">{count} {count === 1 ? 'produto' : 'produtos'}</span>
                    </button>
                  )
                })}
                {gridCategories.length === 0 && (
                  <div className="col-span-full py-4 text-center text-sm text-gray-500 dark:text-gray-400">
                    {loading && !hasData ? 'Carregando produtos…' : error && !hasData ? 'Não foi possível carregar os produtos.' : (
                      <>Nenhum produto no PDV. <button type="button" onClick={() => setModal({ type: 'product', barcode: '' })} className="font-semibold text-green-700 dark:text-green-400 underline">Cadastre um produto</button> ou ligue “Mostrar no PDV” em Produtos, no painel.</>
                    )}
                  </div>
                )}
              </div>
            </div>

            {/* Teclado virtual: no pé da coluna, logo acima da barra de atalhos (no tablet, acima do rodapé) */}
            {vkEnabled && vkOpen && (
              <div className="relative h-0 shrink-0">
                <VirtualKeyboard
                  className="absolute z-30 bottom-2 left-3 right-3 md:left-5 md:right-5"
                  onKey={(ch) => { setQuery((q) => q + ch); setNotFound('') }}
                  onBackspace={() => setQuery((q) => q.slice(0, -1))}
                  onEnter={vkEnter}
                  onClose={() => { setVkOpen(false); scanRef.current?.blur() }}
                />
              </div>
            )}

            {/* Atalhos: só com teclado físico (PC ou tablet com teclado) */}
            {showShortcuts && (
            <div className="hidden md:flex shrink-0 flex-wrap gap-x-6 gap-y-1 px-5 py-2.5 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 text-xs text-gray-600 dark:text-gray-400">
              <Shortcut k="F2" label="Buscar" />
              <Shortcut k="F9" label="Remover último item" />
              <Shortcut k="F10" label="Cobrar" />
              <Shortcut k="Esc" label="Limpar" />
            </div>
            )}
          </section>

          {/* ---------------- Painel lateral ---------------- */}
          {/* Em telas baixas (notebook) fica mais compacto e, se ainda faltar altura, rola */}
          <aside className="hidden md:flex min-h-0 flex-col overflow-y-auto bg-white dark:bg-gray-800 border-l border-gray-200 dark:border-gray-700">
            {/* Último item lançado */}
            <div className="p-4 lg:p-6 [@media(max-height:760px)]:lg:p-4 border-b border-gray-200 dark:border-gray-700">
              <p className="text-xs uppercase tracking-wide text-gray-500 dark:text-gray-400">Último item</p>
              {lastItem ? (
                <>
                  <p className="mt-1 text-xl lg:text-2xl font-semibold truncate">{lastItem.name}</p>
                  <p className="text-sm lg:text-base text-gray-600 dark:text-gray-300">
                    {lastItem.soldBy === 'KG' ? kg(lastItem.qty) : `${lastItem.qty} un`} × {brl(lastItem.price)}{lastItem.soldBy === 'KG' ? '/kg' : ''}
                  </p>
                  <p className="text-3xl lg:text-4xl [@media(max-height:760px)]:lg:text-3xl font-bold text-green-700 dark:text-green-400 mt-2 [@media(max-height:760px)]:mt-1 tabular-nums">{brl(lastItem.total)}</p>
                </>
              ) : (
                <p className="mt-1 text-gray-400">Nenhum item lançado</p>
              )}
            </div>

            <div className="flex-1" />

            {/* Totais e cobrança */}
            <div className="p-4 lg:p-6 space-y-3 lg:space-y-4 [@media(max-height:760px)]:lg:p-4 [@media(max-height:760px)]:lg:space-y-2.5">
              <div className="space-y-1.5 [@media(max-height:760px)]:space-y-0.5 text-sm text-gray-600 dark:text-gray-400">
                <div className="flex justify-between"><span>Itens</span><span>{cart.length}</span></div>
                <div className="flex justify-between"><span>Volumes</span><span>{volumes}</span></div>
              </div>
              <div className="flex items-end justify-between gap-2 pt-3 border-t border-gray-200 dark:border-gray-700">
                <span className="text-lg lg:text-xl font-medium text-gray-700 dark:text-gray-300">Total</span>
                <span className="text-4xl lg:text-5xl [@media(max-height:760px)]:lg:text-4xl font-bold tabular-nums">{brl(subtotal)}</span>
              </div>
              <div className="grid grid-cols-2 gap-2">
                {PAYMENT_METHODS.map((m) => {
                  const Icon = METHOD_ICONS[m.id]
                  return (
                    <button
                      key={m.id}
                      onClick={() => openPayment(m.id)}
                      className="flex items-center justify-center gap-2 py-3 [@media(max-height:760px)]:py-2 rounded-xl border-2 border-gray-200 dark:border-gray-700 hover:border-green-600 hover:bg-green-50 dark:hover:bg-gray-700 font-medium"
                    >
                      <Icon size={20} className="text-gray-500 dark:text-gray-400" /> {m.short}
                    </button>
                  )
                })}
              </div>
              <button
                onClick={() => openPayment()}
                disabled={cart.length === 0}
                className="w-full py-4 [@media(max-height:760px)]:py-3 rounded-xl bg-green-600 hover:bg-green-700 disabled:bg-gray-300 dark:disabled:bg-gray-700 text-white text-2xl font-bold"
              >
                Cobrar <span className="hidden lg:inline text-sm font-medium opacity-75">(F10)</span>
              </button>
              <button
                onClick={() => setCart([])}
                disabled={cart.length === 0}
                className="w-full py-4 [@media(max-height:760px)]:py-3 rounded-xl bg-gray-100 hover:bg-gray-200 dark:bg-gray-700 dark:hover:bg-gray-600 text-2xl font-bold text-gray-600 dark:text-gray-200 hover:text-red-600 dark:hover:text-red-400 disabled:opacity-40 disabled:hover:bg-gray-100 disabled:hover:text-gray-600"
              >
                Cancelar venda
              </button>
            </div>
          </aside>

          {/* Celular: total e cobrança sempre à vista */}
          <div className="md:hidden shrink-0 bg-white dark:bg-gray-800 border-t border-gray-200 dark:border-gray-700 px-3 pt-2 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(0,0,0,0.06)]">
            {lastItem && (
              <p className="text-sm text-gray-500 dark:text-gray-400 truncate mb-1">
                Último: <b className="text-gray-800 dark:text-gray-100">{lastItem.name}</b> · {brl(lastItem.total)}
              </p>
            )}
            <div className="flex items-center gap-3">
              <div className="min-w-0">
                <p className="text-sm text-gray-500 dark:text-gray-400">{cart.length} {cart.length === 1 ? 'item' : 'itens'}</p>
                <p className="text-2xl font-bold tabular-nums leading-tight">{brl(subtotal)}</p>
              </div>
              <button
                onClick={() => openPayment()}
                disabled={cart.length === 0}
                className="flex-1 py-3.5 rounded-xl bg-green-600 hover:bg-green-700 disabled:bg-gray-300 dark:disabled:bg-gray-700 text-white text-xl font-bold"
              >
                Cobrar
              </button>
            </div>
          </div>
        </div>
      )}

      {modal?.type === 'qty' && (
        <QuantityPicker
          product={modal.product}
          onCancel={closeModal}
          onConfirm={(q) => { addItem(modal.product, q); closeModal() }}
        />
      )}
      {modal?.type === 'orderCustomer' && (
        <OrderCustomerModal
          onClose={closeModal}
          onConfirm={(order) => setModal({ type: 'payment', method: modal.method, clientId: newClientId(), order })}
        />
      )}
      {modal?.type === 'payment' && (
        <PaymentModal subtotal={subtotal} initialMethod={modal.method} onClose={closeModal} onSubmit={submitSale} onFinish={finishSale} onPrint={readPrinterPrefs().auto ? null : () => printReceipt(lastReceiptRef.current)} />
      )}
      {modal?.type === 'weight' && (
        <WeightModal
          product={modal.product}
          onClose={() => (modal.returnTo ? setModal(modal.returnTo) : closeModal())}
          onConfirm={(w) => {
            if (modal.itemKey) {
              setCart((prev) => prev.map((i) => (i.key === modal.itemKey ? { ...i, qty: w, total: round2(i.price * w) } : i)))
              setLastKey(modal.itemKey)
            } else {
              addItem(modal.product, w)
            }
            if (modal.returnTo) setModal(modal.returnTo)
            else closeModal()
          }}
        />
      )}
      {modal?.type === 'category' && (() => {
        const cat = gridCategories.find((c) => c.id === modal.categoryId)
        const list = products.filter((p) => p.categoryId === modal.categoryId)
        const inCart = (p) => cart.filter((i) => i.productId === p.id).reduce((s, i) => s + (i.soldBy === 'KG' ? 1 : i.qty), 0)
        return (
          <CategoryProductsModal
            category={cat}
            products={list}
            color={categoryColor(gridCategories.findIndex((c) => c.id === modal.categoryId))}
            inCart={inCart}
            cartCount={cart.length}
            subtotal={subtotal}
            onAdd={(p, q) => addItem(p, q)}
            onWeigh={(p) => pickFromCategory(p, modal.categoryId)}
            onClose={closeModal}
            onOrderSaved={reload}
            categories={gridCategories.map((c, idx) => ({ ...c, color: categoryColor(idx), count: products.filter((p) => p.categoryId === c.id).length }))}
            onPickCategory={(id) => setModal({ type: 'category', categoryId: id })}
          />
        )
      })()}
      {modal?.type === 'cash' && (
        <CashMoveModal
          initialType={modal.initialType}
          onClose={closeModal}
          onConfirm={registerCashMove}
        />
      )}
      {modal?.type === 'product' && (
        <PdvProductForm
          categories={categories}
          initialBarcode={modal.barcode || ''}
          onClose={closeModal}
          onSaved={(product) => handleProductSaved(product, !!modal.fromNotFound)}
        />
      )}
      {modal?.type === 'products' && (
        <ProductsModal categories={categories} onClose={closeModal} onChanged={reload} onRefreshCatalog={reload} />
      )}
      {modal?.type === 'suppliers' && <SuppliersModal onClose={closeModal} />}
      {modal?.type === 'logs' && <LogsModal onClose={closeModal} pending={sync.queue} session={session} />}
      {modal?.type === 'invoice' && (
        <PdvInvoiceImport onClose={closeModal} onPosted={() => { reload(); reloadPayables() }} />
      )}
      {modal?.type === 'install' && <InstallHelpModal platform={app.platform} onClose={closeModal} />}
      {modal?.type === 'settings' && (
        <SettingsModal app={app} dark={dark} onToggleTheme={toggleTheme} onClose={closeModal} vkEnabled={vkEnabled} onToggleVk={toggleVk} kbPref={kbPref} onKbPref={changeKbPref}
          scale={scale} scales={PDV_SCALES} onScale={setScale}
          onInstall={async () => { const r = await app.install(); if (r === null) setModal({ type: 'install' }); else if (r) toast.success('PDV instalado') }} />
      )}
      {modal?.type === 'sales' && (modal.sessionId || session) && (() => {
        // Vendas de um caixa: o deste aparelho (com as vendas guardadas sem internet) ou outro da lista de Caixas
        const sid = modal.sessionId || session.id
        const mine = sid === session?.id
        return (
          <SalesPanel
            sessionId={sid}
            title={modal.title}
            onPrint={(sale) => printReceipt(receiptFromSaved(sale, modal.title || session?.register?.name, mine ? session?.operatorName : null))}            queue={mine ? sync.queue : []}
            onDiscard={sync.discard}
            onClose={() => (modal.back ? setModal(modal.back) : closeModal())}
          />
        )
      })()}
      {modal?.type === 'orders' && (
        <ConfectioneryOrdersModal seenId={modal.seenId} onSeen={ordersAlert.markSeen} onPrint={printConfectioneryOrder} onClose={closeModal} />
      )}
      {modal?.type === 'registers' && (
        <RegistersModal
          currentRegisterId={session?.register?.id || readRegister()}
          onClose={() => { setRegVersion((v) => v + 1); closeModal() }}
          onOpenSales={(r) => setModal({ type: 'sales', sessionId: r.lastSession.id, title: r.name, back: { type: 'registers' } })}
        />
      )}
      {modal?.type === 'receivables' && (
        <ReceivablesPanel session={session} onClose={closeModal} />
      )}
      {modal?.type === 'payables' && (
        <PayablesPanel onClose={closeModal} onChanged={reloadPayables} />
      )}
      {cameraOpen && (
        <CameraOverlay
          continuous
          paused={!!modal}
          vision={cameraVision}
          onClose={() => { setCameraOpen(false); focusScan() }}
          onDetect={(code) => {
            // Lança como o leitor USB e continua lendo; se não achar, o código fica no campo para conferir
            setQuery(code)
            handleCode(code)
          }}
        />
      )}
    </div>
  )
}

// ---------------------------------------------------------------------------

function SyncStatus({ online, pending, failed = 0, syncing, onSync }) {
  return (
    <button
      onClick={onSync}
      className={`flex items-center gap-1.5 md:gap-2 rounded-full px-2.5 md:px-3 py-1.5 text-xs font-medium ${failed > 0 ? 'bg-red-500 text-white' : online ? 'bg-white/15 text-white hover:bg-white/25' : 'bg-amber-400 text-amber-950'}`}
      title={online
        ? (pending ? 'Enviar agora as vendas guardadas no aparelho' : 'Atualizar caixa e produtos')
        : 'Sem internet: as vendas ficam guardadas neste aparelho e são enviadas quando a conexão voltar'}
    >
      {online ? <FiCloud size={14} /> : <FiCloudOff size={14} />}
      <span className="hidden md:inline">{online ? 'Online' : 'Offline'}</span>
      {pending > 0 && (
        <span className="flex items-center gap-1">
          <span className="hidden md:inline">·</span> {pending} <span className="hidden md:inline">{pending === 1 ? 'venda a enviar' : 'vendas a enviar'}</span>
          {online && <FiRefreshCw size={12} className={syncing ? 'animate-spin' : ''} />}
        </span>
      )}
      {failed > 0 && <span>· {failed} <span className="hidden md:inline">com erro</span><span className="md:hidden">!</span></span>}
    </button>
  )
}

function MenuItem({ icon: Icon, label, hint, onClick }) {
  return (
    <button onClick={onClick} className="w-full flex items-center gap-3 px-4 py-2.5 text-left hover:bg-gray-100 dark:hover:bg-gray-700">
      <Icon size={18} className="text-gray-500" />
      <span className="flex-1">{label}</span>
      {hint && <kbd className="text-xs text-gray-400">{hint}</kbd>}
    </button>
  )
}

function Shortcut({ k, label }) {
  return (
    <span className="flex items-center gap-1.5">
      <kbd className="px-1.5 py-0.5 rounded border border-gray-300 dark:border-gray-600 bg-gray-50 dark:bg-gray-900 font-mono text-[11px]">{k}</kbd>
      {label}
    </span>
  )
}

function QtyControl({ item, onQty, onWeight }) {
  if (item.soldBy === 'KG') {
    return (
      <button onClick={() => onWeight(item)} className="px-3 py-1.5 rounded-lg bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 text-sm tabular-nums" title="Alterar peso">
        {kg(item.qty)}
      </button>
    )
  }
  return (
    <div className="flex items-center gap-1">
      <button onClick={() => onQty(item.key, -1)} className="w-10 h-10 lg:w-8 lg:h-8 rounded-lg bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 flex items-center justify-center" aria-label="Diminuir"><FiMinus size={15} /></button>
      <span className="w-9 text-center font-semibold tabular-nums">{item.qty}</span>
      <button onClick={() => onQty(item.key, 1)} className="w-10 h-10 lg:w-8 lg:h-8 rounded-lg bg-gray-100 dark:bg-gray-700 hover:bg-gray-200 dark:hover:bg-gray-600 flex items-center justify-center" aria-label="Aumentar"><FiPlus size={15} /></button>
    </div>
  )
}

function CartTable({ cart, lastKey, onQty, onRemove, onWeight, visibleOnMobile }) {
  const endRef = useRef(null)
  useEffect(() => { endRef.current?.scrollIntoView({ block: 'nearest' }) }, [cart.length])
  const show = visibleOnMobile ? 'flex' : 'hidden'

  if (cart.length === 0) {
    return (
      <div className={`${show} md:flex flex-1 min-h-0 mx-3 md:mx-5 mb-3 rounded-2xl bg-white dark:bg-gray-800 shadow-sm flex-col items-center justify-center gap-3 text-gray-400 p-6 text-center`}>
        <LuScanBarcode size={56} />
        <p className="text-xl">Bipe o primeiro produto</p>
        <p className="text-sm">ou escolha um produto sem código {visibleOnMobile ? 'na aba Produtos' : 'abaixo'}</p>
      </div>
    )
  }

  return (
    <div className={`${show} md:block flex-col flex-1 min-h-0 mx-3 md:mx-5 mb-3 rounded-2xl bg-white dark:bg-gray-800 shadow-sm overflow-y-auto`}>
      {/* Celular e tablet: cartões */}
      <ul className="lg:hidden divide-y divide-gray-100 dark:divide-gray-700">
        {cart.map((item) => (
          <li key={item.key} className={`p-3 ${item.key === lastKey ? 'bg-green-100 dark:bg-green-900/40' : ''}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="font-medium text-base leading-tight">{item.name}</p>
                <p className="text-sm text-gray-500 dark:text-gray-400 tabular-nums">{brl(item.price)}{item.soldBy === 'KG' ? '/kg' : ' cada'}</p>
              </div>
              <p className="text-lg font-bold tabular-nums shrink-0">{brl(item.total)}</p>
            </div>
            <div className="mt-2 flex items-center justify-between">
              <QtyControl item={item} onQty={onQty} onWeight={onWeight} />
              <button onClick={() => onRemove(item.key)} className="flex items-center gap-1.5 px-3 py-2 text-sm text-gray-500 hover:text-red-600" aria-label={`Remover ${item.name}`}><FiTrash2 size={16} /> Remover</button>
            </div>
          </li>
        ))}
      </ul>

      {/* PC: tabela */}
      <table className="hidden lg:table w-full text-sm">
        <thead className="sticky top-0 z-10 bg-gray-50 dark:bg-gray-900 text-gray-500 dark:text-gray-400 text-xs uppercase tracking-wide">
          <tr>
            <th className="text-left font-medium px-5 py-3 w-14">#</th>
            <th className="text-left font-medium px-4 py-3">Produto</th>
            <th className="text-center font-medium px-4 py-3 w-40">Qtd</th>
            <th className="text-right font-medium px-4 py-3 w-32">Unitário</th>
            <th className="text-right font-medium px-4 py-3 w-32">Total</th>
            <th className="w-14" />
          </tr>
        </thead>
        <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
          {cart.map((item, idx) => (
            <tr key={item.key} className={item.key === lastKey ? 'bg-green-100 dark:bg-green-900/40' : ''}>
              <td className="px-5 py-3 text-gray-400 tabular-nums">{String(idx + 1).padStart(2, '0')}</td>
              <td className="px-4 py-3">
                <p className="font-medium text-base">{item.name}</p>
                {item.code && <p className="text-xs text-gray-400 tabular-nums">{item.code}</p>}
              </td>
              <td className="px-4 py-3"><div className="flex justify-center"><QtyControl item={item} onQty={onQty} onWeight={onWeight} /></div></td>
              <td className="px-4 py-3 text-right text-gray-600 dark:text-gray-300 tabular-nums">{brl(item.price)}{item.soldBy === 'KG' ? '/kg' : ''}</td>
              <td className="px-4 py-3 text-right font-semibold text-base tabular-nums">{brl(item.total)}</td>
              <td className="px-3 py-3 text-right">
                <button onClick={() => onRemove(item.key)} className="p-2 text-gray-400 hover:text-red-600" aria-label="Remover item"><FiTrash2 size={16} /></button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div ref={endRef} />
    </div>
  )
}
