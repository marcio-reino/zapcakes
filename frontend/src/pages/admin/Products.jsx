import { useState, useEffect } from 'react'
import api from '../../services/api.js'
import toast from 'react-hot-toast'
import { FiPlus, FiEdit2, FiTrash2, FiSearch, FiFileText, FiImage, FiPaperclip, FiBookOpen, FiPackage, FiCamera } from 'react-icons/fi'
import { LuScanBarcode } from 'react-icons/lu'
import Modal from '../../components/Modal.jsx'
import ConfirmModal from '../../components/ConfirmModal.jsx'
import ImageUpload from '../../components/ImageUpload.jsx'
import AdditionalsModal from '../../components/AdditionalsModal.jsx'
import EventBadge from '../../components/EventBadge.jsx'
import { CameraOverlay } from '../pdv/PdvCamera.jsx'

const BRL = (value) => Number(value).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const fmtCode = (id) => String(id).padStart(5, '0')

function formatBRL(value) {
  const num = String(value).replace(/\D/g, '')
  const cents = (Number(num) / 100).toFixed(2)
  return Number(cents).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}

function parseBRL(formatted) {
  const num = String(formatted).replace(/\./g, '').replace(',', '.')
  return parseFloat(num) || 0
}

function parseUnitQty(unit) {
  if (!unit) return 1
  const match = unit.match(/^(\d+(?:[.,]\d+)?)/)
  return match ? parseFloat(match[1].replace(',', '.')) : 1
}

function calcRecipeCost(recipe) {
  if (!recipe) return null
  const materialCost = (recipe.items || []).reduce((sum, i) => {
    const baseQty = parseUnitQty(i.material?.unit)
    return sum + (Number(i.quantity) / baseQty) * Number(i.material?.basePrice || 0)
  }, 0)
  return materialCost
}

const EMPTY_FORM = {
  name: '', description: '', price: '', categoryId: '', image: null, minOrder: 1, maxOrder: 500,
  allowInspirationImages: false, inspirationInstruction: '', maxInspirationImages: 3, recipeId: '', eventId: '',
  // PDV
  pdvVisible: true, soldBy: 'UNIT', barcode: '', scaleCode: '', costPrice: '', stock: '', minStock: '',
  // Fiscal (para a emissão de cupom no futuro)
  ncm: '', cest: '', cfop: '', fiscalOrigin: '', taxSituation: '', commercialUnit: '',
}

const FISCAL_ORIGINS = [
  [0, '0 - Nacional'],
  [1, '1 - Estrangeira (importação direta)'],
  [2, '2 - Estrangeira (mercado interno)'],
  [3, '3 - Nacional, importado 40% a 70%'],
  [4, '4 - Nacional, processo produtivo básico'],
  [5, '5 - Nacional, importado até 40%'],
  [6, '6 - Estrangeira sem similar (importação direta)'],
  [7, '7 - Estrangeira sem similar (mercado interno)'],
  [8, '8 - Nacional, importado acima de 70%'],
]

function PdvSwitch({ checked, onChange, label }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      title={label}
      onClick={onChange}
      className={`relative shrink-0 w-11 h-6 rounded-full transition-colors ${checked ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}
    >
      <span className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
    </button>
  )
}

const decimalText = (v) => (v === null || v === undefined ? '' : String(Number(v)).replace('.', ','))

export default function AdminProducts() {
  const [products, setProducts] = useState([])
  const [categories, setCategories] = useState([])
  const [recipes, setRecipes] = useState([])
  const [additionals, setAdditionals] = useState([])
  const [selectedAdditionals, setSelectedAdditionals] = useState([])
  const [showAdditionalsModal, setShowAdditionalsModal] = useState(false)
  const [addonSearch, setAddonSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [showModal, setShowModal] = useState(false)
  const [form, setForm] = useState(EMPTY_FORM)
  const [editingId, setEditingId] = useState(null)
  const [formTab, setFormTab] = useState('descricao')
  const [saving, setSaving] = useState(false)
  const [deleteId, setDeleteId] = useState(null)
  const [search, setSearch] = useState('')
  const [filterCategory, setFilterCategory] = useState('')
  const [events, setEvents] = useState([])
  const [filterEvent, setFilterEvent] = useState('')
  const [scanning, setScanning] = useState(false)

  useEffect(() => {
    loadData()
  }, [])

  async function loadData() {
    try {
      const [prodRes, catRes, recRes, addRes, evRes] = await Promise.all([
        api.get('/products'),
        api.get('/categories'),
        api.get('/recipes'),
        api.get('/additionals'),
        api.get('/catalog-events').catch(() => ({ data: [] })),
      ])
      setProducts(prodRes.data)
      setCategories(catRes.data)
      setRecipes(recRes.data.filter((r) => r.active))
      setAdditionals(addRes.data)
      setEvents(evRes.data)
    } catch {
      toast.error('Erro ao carregar dados')
    } finally {
      setLoading(false)
    }
  }

  async function reloadAdditionals() {
    try {
      const res = await api.get('/additionals')
      setAdditionals(res.data)
    } catch { /* silencioso */ }
  }

  function toggleAdditional(id) {
    setSelectedAdditionals((prev) => {
      if (prev.includes(id)) return prev.filter((x) => x !== id)
      return [...prev, id]
    })
  }

  function openNew() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setSelectedAdditionals([])
    setFormTab('descricao')
    setShowModal(true)
  }

  function startEdit(product) {
    setForm({
      name: product.name,
      description: product.description || '',
      price: Number(product.price).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
      categoryId: product.categoryId,
      image: product.imageUrl || null,
      minOrder: product.minOrder || 1,
      maxOrder: product.maxOrder || 500,
      allowInspirationImages: product.allowInspirationImages || false,
      inspirationInstruction: product.inspirationInstruction || '',
      maxInspirationImages: product.maxInspirationImages || 3,
      recipeId: product.recipeId ? String(product.recipeId) : '',
      eventId: product.eventId ? String(product.eventId) : '',
      pdvVisible: product.pdvVisible !== false,
      soldBy: product.soldBy || 'UNIT',
      barcode: product.barcode || '',
      scaleCode: product.scaleCode || '',
      costPrice: product.costPrice !== null && product.costPrice !== undefined
        ? Number(product.costPrice).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
        : '',
      stock: decimalText(product.stock),
      minStock: decimalText(product.minStock),
      ncm: product.ncm || '',
      cest: product.cest || '',
      cfop: product.cfop || '',
      fiscalOrigin: product.fiscalOrigin ?? '',
      taxSituation: product.taxSituation || '',
      commercialUnit: product.commercialUnit || '',
    })
    setSelectedAdditionals(Array.isArray(product.additionals) ? product.additionals.map((a) => a.id) : [])
    setEditingId(product.id)
    setShowModal(true)
  }

  function closeModal() {
    setEditingId(null)
    setForm(EMPTY_FORM)
    setSelectedAdditionals([])
    setAddonSearch('')
    setFormTab('descricao')
    setShowModal(false)
  }

  async function uploadImage(blob) {
    const formData = new FormData()
    formData.append('file', blob, 'product.webp')
    const res = await api.post('/uploads?folder=produtos', formData, {
      headers: { 'Content-Type': 'multipart/form-data' },
    })
    return res.data.url
  }

  async function handleSubmit(e) {
    e.preventDefault()
    if (!form.categoryId) {
      return toast.error('Selecione uma categoria')
    }
    setSaving(true)
    try {
      let imageUrl = null

      if (form.image instanceof Blob) {
        imageUrl = await uploadImage(form.image)
      } else if (typeof form.image === 'string') {
        imageUrl = form.image
      }

      const payload = {
        name: form.name,
        description: form.description,
        price: parseBRL(form.price),
        categoryId: Number(form.categoryId),
        imageUrl,
        minOrder: Number(form.minOrder) || 1,
        maxOrder: Number(form.maxOrder) || 500,
        allowInspirationImages: form.allowInspirationImages,
        inspirationInstruction: form.inspirationInstruction || null,
        maxInspirationImages: Number(form.maxInspirationImages) || 3,
        recipeId: form.recipeId ? Number(form.recipeId) : null,
        eventId: form.eventId ? Number(form.eventId) : null,
        additionalIds: selectedAdditionals,
        pdvVisible: form.pdvVisible,
        soldBy: form.soldBy,
        barcode: form.barcode.trim(),
        scaleCode: form.soldBy === 'KG' ? form.scaleCode.trim() : '',
        costPrice: form.costPrice ? parseBRL(form.costPrice) : '',
        stock: String(form.stock).trim().replace(',', '.'),
        minStock: String(form.minStock).trim().replace(',', '.'),
        ncm: form.ncm,
        cest: form.cest,
        cfop: form.cfop,
        fiscalOrigin: form.fiscalOrigin,
        taxSituation: form.taxSituation,
        commercialUnit: form.commercialUnit,
      }

      if (editingId) {
        await api.put(`/products/${editingId}`, payload)
        toast.success('Produto atualizado!')
        closeModal()
      } else {
        await api.post('/products', payload)
        toast.success('Produto criado!')
        // Mantém o catálogo escolhido para facilitar cadastrar vários itens da mesma data
        setForm({ ...EMPTY_FORM, eventId: form.eventId })
        setSelectedAdditionals([])
        setFormTab('descricao')
      }
      loadData()
    } catch (err) {
      toast.error(err.response?.data?.error || 'Erro ao salvar produto')
    } finally {
      setSaving(false)
    }
  }

  // Interruptor "Mostrar no PDV" direto na lista
  async function togglePdv(product) {
    const next = product.pdvVisible === false
    setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, pdvVisible: next } : p)))
    try {
      await api.put(`/products/${product.id}`, { pdvVisible: next })
      toast.success(next ? 'Produto aparece no PDV' : 'Produto oculto no PDV')
    } catch (err) {
      setProducts((prev) => prev.map((p) => (p.id === product.id ? { ...p, pdvVisible: !next } : p)))
      toast.error(err.response?.data?.error || 'Erro ao alterar o PDV')
    }
  }

  async function handleDelete() {
    try {
      await api.delete(`/products/${deleteId}`)
      toast.success('Produto removido!')
      setDeleteId(null)
      loadData()
    } catch {
      toast.error('Erro ao remover produto')
    }
  }

  if (loading) return <p className="dark:text-gray-300">Carregando...</p>

  const inputClass = 'w-full px-4 py-2.5 border border-gray-300 dark:border-gray-600 rounded-lg focus:ring-2 focus:ring-green-500 focus:border-transparent outline-none dark:bg-gray-700 dark:text-white'
  const labelClass = 'block text-sm font-medium text-gray-700 dark:text-gray-300 mb-1'

  return (
    <div>
      <div className="flex justify-between items-center mb-6">
        <h1 className="text-2xl font-bold text-gray-800 dark:text-white">Produtos</h1>
        <div className="flex gap-2">
          <button
            onClick={() => setShowAdditionalsModal(true)}
            className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 flex items-center gap-2"
          >
            <FiPackage size={18} /> Adicionais
          </button>
          <button
            onClick={openNew}
            className="bg-green-600 text-white px-4 py-2 rounded-lg hover:bg-green-700 flex items-center gap-2"
          >
            <FiPlus size={18} /> Novo Produto
          </button>
        </div>
      </div>

      <div className="flex flex-col md:flex-row gap-4 mb-6">
        <div className="relative flex-1">
          <FiSearch size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Pesquisar por nome do produto..."
            className="w-full pl-11 pr-4 py-3 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-transparent outline-none text-base md:text-sm text-gray-900 dark:text-white placeholder-gray-400"
          />
        </div>
        <select
          value={filterCategory}
          onChange={(e) => setFilterCategory(e.target.value)}
          className="px-4 py-3 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-transparent outline-none text-base md:text-sm text-gray-900 dark:text-white"
        >
          <option value="">Todas as categorias</option>
          {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        {events.length > 0 && (
          <select
            value={filterEvent}
            onChange={(e) => setFilterEvent(e.target.value)}
            className="px-4 py-3 bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-xl focus:ring-2 focus:ring-green-500 focus:border-transparent outline-none text-base md:text-sm text-gray-900 dark:text-white"
          >
            <option value="">Todos os catálogos</option>
            <option value="none">Catálogo principal</option>
            {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
          </select>
        )}
      </div>

      <Modal
        isOpen={showModal}
        onClose={closeModal}
        title={editingId ? 'Editar Produto' : 'Novo Produto'}
        maxWidth="max-w-lg"
        footer={
          <div className="flex justify-end gap-3">
            <button type="button" onClick={closeModal} className="px-5 py-2.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors">
              Cancelar
            </button>
            <button type="submit" form="product-form" disabled={saving} className="px-5 py-2.5 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors flex items-center gap-2 disabled:opacity-50 disabled:cursor-not-allowed">
              {saving ? 'Salvando...' : editingId ? <><FiEdit2 size={16} /> Atualizar</> : <><FiPlus size={16} /> Criar</>}
            </button>
          </div>
        }
      >
        {/* Abas */}
        <div className="flex border-b border-gray-200 dark:border-gray-600 mb-5 -mt-2 overflow-x-auto">
          {[
            { key: 'descricao', label: 'Descrição', icon: <FiFileText size={15} /> },
            { key: 'imagem', label: 'Imagem', icon: <FiImage size={15} /> },
            { key: 'anexos', label: 'Anexos', icon: <FiPaperclip size={15} /> },
            { key: 'pdv', label: 'PDV', icon: <LuScanBarcode size={15} /> },
          ].map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setFormTab(tab.key)}
              className={`flex items-center gap-1.5 px-4 py-2.5 text-sm font-medium border-b-2 transition-colors ${
                formTab === tab.key
                  ? 'border-green-500 text-green-600 dark:text-green-400'
                  : 'border-transparent text-gray-500 dark:text-gray-400 hover:text-gray-700 dark:hover:text-gray-300'
              }`}
            >
              {tab.icon} {tab.label}
            </button>
          ))}
        </div>

        <form id="product-form" onSubmit={handleSubmit} className="space-y-4">
          {/* Aba Descrição */}
          {formTab === 'descricao' && (
            <>
              <div>
                <label className={labelClass}>Nome</label>
                <input type="text" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={inputClass} placeholder="Nome do produto" required />
              </div>
              <div>
                <label className={labelClass}>Categoria</label>
                <select value={form.categoryId} onChange={(e) => setForm({ ...form, categoryId: e.target.value })} className={inputClass} required>
                  <option value="">Selecione a categoria</option>
                  {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </div>
              {events.length > 0 && (
                <div>
                  <label className={labelClass}>Catálogo</label>
                  <select value={form.eventId} onChange={(e) => setForm({ ...form, eventId: e.target.value })} className={inputClass}>
                    <option value="">Catálogo principal</option>
                    {events.map((ev) => <option key={ev.id} value={ev.id}>{ev.name}</option>)}
                  </select>
                  <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Produtos de uma data comemorativa aparecem só no link desse catálogo</p>
                </div>
              )}
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <label className={labelClass}>Preço</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 text-sm">R$</span>
                    <input type="text" inputMode="numeric" value={form.price} onChange={(e) => setForm({ ...form, price: formatBRL(e.target.value) })} className={`${inputClass} pl-10`} placeholder="0,00" required />
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Pedido mínimo</label>
                  <input type="number" min="1" max="10000" value={form.minOrder} onChange={(e) => setForm({ ...form, minOrder: Math.min(10000, Math.max(1, Number(e.target.value) || 1)) })} className={inputClass} />
                </div>
                <div>
                  <label className={labelClass}>Pedido máximo</label>
                  <input type="number" min="1" max="10000" value={form.maxOrder} onChange={(e) => setForm({ ...form, maxOrder: Math.min(10000, Math.max(1, Number(e.target.value) || 1)) })} className={inputClass} />
                </div>
              </div>
              <div>
                <label className={labelClass}>Receita de Produção + Serviço</label>
                <select value={form.recipeId} onChange={(e) => setForm({ ...form, recipeId: e.target.value })} className={inputClass}>
                  <option value="">Nenhuma receita vinculada</option>
                  {recipes.map((r) => (
                    <option key={r.id} value={r.id}>{r.name}</option>
                  ))}
                </select>
                <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Vincule uma receita para calcular custo de produção e margem de lucro</p>
              </div>
              <div>
                <label className={labelClass}>Descrição</label>
                <textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className={inputClass} rows={3} placeholder="Descrição do produto" />
              </div>
            </>
          )}

          {/* Aba PDV */}
          {formTab === 'pdv' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Mostrar no PDV</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Desligado, o produto continua na loja e no catálogo, mas não aparece no caixa</p>
                </div>
                <PdvSwitch checked={form.pdvVisible} onChange={() => setForm({ ...form, pdvVisible: !form.pdvVisible })} label="Mostrar no PDV" />
              </div>

              <div>
                <label className={labelClass}>Vendido por</label>
                <div className="grid grid-cols-2 gap-2">
                  {[['UNIT', 'Unidade'], ['KG', 'Quilo (kg)']].map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      onClick={() => setForm({ ...form, soldBy: value })}
                      className={`py-2.5 rounded-lg border text-sm font-medium ${form.soldBy === value ? 'border-green-600 bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300' : 'border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300'}`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                {form.soldBy === 'KG' && <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">O preço do produto passa a ser o preço do quilo</p>}
              </div>

              <div className={`grid gap-4 ${form.soldBy === 'KG' ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'}`}>
                <div>
                  <label className={labelClass}>Código de barras</label>
                  <div className="flex gap-2">
                    <input type="text" value={form.barcode} onChange={(e) => setForm({ ...form, barcode: e.target.value })} className={inputClass} placeholder="Bipe ou digite (EAN)" maxLength={50} />
                    <button type="button" onClick={() => setScanning(true)} title="Ler pela câmera" className="shrink-0 px-3 rounded-lg bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600">
                      <FiCamera size={18} />
                    </button>
                  </div>
                </div>
                {form.soldBy === 'KG' && (
                  <div>
                    <label className={labelClass}>Código na balança</label>
                    <input type="text" inputMode="numeric" value={form.scaleCode} onChange={(e) => setForm({ ...form, scaleCode: e.target.value.replace(/\D/g, '').slice(0, 6) })} className={inputClass} placeholder="Ex.: 1" />
                    <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">O mesmo código cadastrado na balança que imprime a etiqueta</p>
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className={labelClass}>Preço de custo</label>
                  <div className="relative">
                    <span className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-500 dark:text-gray-400 text-sm">R$</span>
                    <input type="text" inputMode="numeric" value={form.costPrice} onChange={(e) => setForm({ ...form, costPrice: e.target.value ? formatBRL(e.target.value) : '' })} className={`${inputClass} pl-10`} placeholder="Opcional" />
                  </div>
                </div>
                <div>
                  <label className={labelClass}>Estoque {form.soldBy === 'KG' ? '(kg)' : ''}</label>
                  <input type="text" inputMode="decimal" value={form.stock} onChange={(e) => setForm({ ...form, stock: e.target.value.replace(/[^\d,.-]/g, '') })} className={inputClass} placeholder="Vazio = não controla" />
                </div>
                <div>
                  <label className={labelClass}>Estoque mínimo</label>
                  <input type="text" inputMode="decimal" value={form.minStock} onChange={(e) => setForm({ ...form, minStock: e.target.value.replace(/[^\d,.]/g, '') })} className={inputClass} placeholder="Avisa para repor" />
                </div>
              </div>

              <details className="rounded-lg border border-gray-200 dark:border-gray-700" open={!!(form.ncm || form.cfop || form.cest)}>
                <summary className="cursor-pointer select-none px-4 py-3 text-sm font-medium text-gray-700 dark:text-gray-300">
                  Dados fiscais <span className="font-normal text-gray-400">(opcional, para o cupom fiscal no futuro)</span>
                </summary>
                <div className="px-4 pb-4 grid grid-cols-2 gap-3">
                  <div>
                    <label className={labelClass}>NCM</label>
                    <input type="text" inputMode="numeric" value={form.ncm} onChange={(e) => setForm({ ...form, ncm: e.target.value.replace(/\D/g, '').slice(0, 8) })} className={inputClass} placeholder="8 dígitos" />
                  </div>
                  <div>
                    <label className={labelClass}>CEST</label>
                    <input type="text" inputMode="numeric" value={form.cest} onChange={(e) => setForm({ ...form, cest: e.target.value.replace(/\D/g, '').slice(0, 7) })} className={inputClass} placeholder="7 dígitos" />
                  </div>
                  <div>
                    <label className={labelClass}>CFOP</label>
                    <input type="text" inputMode="numeric" value={form.cfop} onChange={(e) => setForm({ ...form, cfop: e.target.value.replace(/\D/g, '').slice(0, 4) })} className={inputClass} placeholder="Ex.: 5102" />
                  </div>
                  <div>
                    <label className={labelClass}>CST / CSOSN</label>
                    <input type="text" inputMode="numeric" value={form.taxSituation} onChange={(e) => setForm({ ...form, taxSituation: e.target.value.replace(/\D/g, '').slice(0, 3) })} className={inputClass} placeholder="Ex.: 102" />
                  </div>
                  <div>
                    <label className={labelClass}>Origem</label>
                    <select value={form.fiscalOrigin} onChange={(e) => setForm({ ...form, fiscalOrigin: e.target.value })} className={inputClass}>
                      <option value="">Não informada</option>
                      {FISCAL_ORIGINS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Unidade comercial</label>
                    <input type="text" value={form.commercialUnit} onChange={(e) => setForm({ ...form, commercialUnit: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) })} className={inputClass} placeholder={form.soldBy === 'KG' ? 'KG' : 'UN'} />
                  </div>
                </div>
              </details>
            </div>
          )}

          {/* Aba Imagem */}
          {formTab === 'imagem' && (
            <div>
              <label className={labelClass}>Imagem do Produto</label>
              <ImageUpload value={form.image} onChange={(img) => setForm({ ...form, image: img })} />
            </div>
          )}

          {/* Aba Anexos */}
          {formTab === 'anexos' && (
            <div className="space-y-5">
              <div className="flex items-center justify-between">
                <div>
                  <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Imagens de inspiração</p>
                  <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Permitir que o cliente envie imagens de referência ao pedir este produto</p>
                </div>
                <div
                  onClick={() => setForm({ ...form, allowInspirationImages: !form.allowInspirationImages })}
                  className={`relative w-11 h-6 rounded-full cursor-pointer transition-colors ${form.allowInspirationImages ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`}
                >
                  <div className={`absolute top-0.5 left-0.5 w-5 h-5 bg-white rounded-full shadow transition-transform ${form.allowInspirationImages ? 'translate-x-5' : ''}`} />
                </div>
              </div>

              {form.allowInspirationImages && (
                <>
                  <div>
                    <label className={labelClass}>Máximo de imagens</label>
                    <select value={form.maxInspirationImages} onChange={(e) => setForm({ ...form, maxInspirationImages: Number(e.target.value) })} className={inputClass}>
                      <option value={1}>1 imagem</option>
                      <option value={2}>2 imagens</option>
                      <option value={3}>3 imagens</option>
                    </select>
                  </div>
                  <div>
                    <label className={labelClass}>Instruções para o cliente</label>
                    <textarea
                      value={form.inspirationInstruction}
                      onChange={(e) => setForm({ ...form, inspirationInstruction: e.target.value })}
                      className={inputClass}
                      rows={3}
                      placeholder="Ex: Envie fotos do modelo de bolo desejado, decoração ou tema da festa..."
                    />
                    <p className="text-xs text-gray-400 dark:text-gray-500 mt-1">Essa instrução será exibida ao cliente pelo agente IA durante o pedido</p>
                  </div>
                </>
              )}

              <div className="border-t border-gray-200 dark:border-gray-600 pt-5">
                <div className="flex items-center justify-between mb-2">
                  <div>
                    <p className="text-sm font-medium text-gray-700 dark:text-gray-300">Adicionais deste produto</p>
                    <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">
                      Selecione os adicionais que o cliente pode incluir ao comprar
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowAdditionalsModal(true)}
                    className="text-xs px-2.5 py-1 bg-gray-100 dark:bg-gray-700 text-gray-600 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg"
                  >
                    Gerenciar
                  </button>
                </div>

                {additionals.filter((a) => a.active).length === 0 && (
                  <p className="text-xs text-gray-400 italic py-2">Nenhum adicional cadastrado. Clique em "Gerenciar" para criar.</p>
                )}

                {additionals.filter((a) => a.active).length > 0 && (
                  <div className="relative mb-2">
                    <FiSearch size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-gray-400" />
                    <input
                      type="text"
                      value={addonSearch}
                      onChange={(e) => setAddonSearch(e.target.value)}
                      placeholder="Buscar adicional pela descrição..."
                      className="w-full pl-9 pr-3 py-2 text-sm rounded-lg border border-gray-200 dark:border-gray-600 bg-white dark:bg-gray-700/30 text-gray-800 dark:text-gray-200 placeholder-gray-400 outline-none focus:border-green-500 focus:ring-1 focus:ring-green-500"
                    />
                  </div>
                )}

                <div className="space-y-1.5 max-h-64 overflow-y-auto pr-1 border border-gray-200 dark:border-gray-700 rounded-lg p-2">
                  {(() => {
                    const q = addonSearch.trim().toLowerCase()
                    const list = additionals
                      .filter((a) => a.active)
                      .filter((a) => !q || a.description.toLowerCase().includes(q))
                    if (list.length === 0) {
                      return <p className="text-xs text-gray-400 italic py-2 text-center">Nenhum adicional encontrado para "{addonSearch}".</p>
                    }
                    return list.map((a) => {
                    const checked = selectedAdditionals.includes(a.id)
                    return (
                      <label
                        key={a.id}
                        className={`flex items-center gap-3 p-2 rounded-lg border cursor-pointer transition-colors ${
                          checked
                            ? 'bg-green-50 border-green-300 dark:bg-green-900/20 dark:border-green-700'
                            : 'bg-white dark:bg-gray-700/30 border-gray-200 dark:border-gray-700 hover:bg-gray-50 dark:hover:bg-gray-700'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleAdditional(a.id)}
                          className="w-4 h-4 text-green-600 rounded"
                        />
                        {a.imageUrl ? (
                          <img src={a.imageUrl} alt={a.description} className="w-10 h-10 rounded object-cover" />
                        ) : (
                          <div className="w-10 h-10 rounded bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-400">
                            <FiPackage size={16} />
                          </div>
                        )}
                        <span className="flex-1 text-sm text-gray-800 dark:text-gray-200 truncate">{a.description}</span>
                        <span className="text-sm font-medium text-green-600 dark:text-green-400">
                          {Number(a.price).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}
                        </span>
                      </label>
                    )
                    })
                  })()}
                </div>

              </div>
            </div>
          )}

        </form>
      </Modal>

      {scanning && (
        <CameraOverlay
          onClose={() => setScanning(false)}
          onDetect={(code) => { setScanning(false); setForm((f) => ({ ...f, barcode: code })); toast.success('Código lido') }}
        />
      )}

      <ConfirmModal
        isOpen={!!deleteId}
        onClose={() => setDeleteId(null)}
        onConfirm={handleDelete}
        title="Remover Produto"
        message="Tem certeza que deseja remover este produto? Esta ação não pode ser desfeita."
        confirmText="Remover"
      />

      <AdditionalsModal
        isOpen={showAdditionalsModal}
        onClose={() => setShowAdditionalsModal(false)}
        onChange={reloadAdditionals}
      />

      {/* Mobile: Cards */}
      <div className="md:hidden space-y-3">
        {products.filter((p) => {
          if (search.trim() && !(p.name || '').toLowerCase().includes(search.toLowerCase())) return false
          if (filterCategory && p.categoryId !== Number(filterCategory)) return false
          if (filterEvent === 'none' && p.eventId) return false
          if (filterEvent && filterEvent !== 'none' && p.eventId !== Number(filterEvent)) return false
          return true
        }).map((p) => (
          <div key={p.id} className="bg-white dark:bg-gray-800 rounded-xl shadow-sm p-4">
            <div className="flex items-start gap-3">
              {p.imageUrl ? (
                <img src={p.imageUrl} alt={p.name} className="w-16 h-16 rounded-lg object-cover shrink-0" />
              ) : (
                <div className="w-16 h-16 rounded-lg bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-400 text-sm shrink-0">Sem</div>
              )}
              <div className="flex-1 min-w-0">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-xs text-gray-400 dark:text-gray-500">Cód. {fmtCode(p.id)}</p>
                    <h3 className="text-lg font-semibold text-gray-900 dark:text-white">{p.name}</h3>
                    <p className="text-base text-gray-500 dark:text-gray-400">{p.category?.name}</p>
                    {p.event && <EventBadge name={p.event.name} />}
                  </div>
                  <span className={`shrink-0 ml-2 px-2 py-0.5 text-xs rounded-full ${p.active ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300' : 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'}`}>
                    {p.active ? 'Ativo' : 'Inativo'}
                  </span>
                </div>
                <p className="text-lg font-semibold text-gray-900 dark:text-white mt-1">{Number(p.price).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}{p.soldBy === 'KG' ? <span className="text-sm font-normal text-gray-500">/kg</span> : null}</p>
              </div>
            </div>
            <div className="flex items-center justify-between gap-2 mt-3">
              <label className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-300">
                <PdvSwitch checked={p.pdvVisible !== false} onChange={() => togglePdv(p)} label="Mostrar no PDV" />
                PDV
              </label>
              <div className="flex gap-2">
              <button onClick={() => startEdit(p)} className="p-3 bg-gray-100 text-gray-500 hover:bg-gray-200 dark:bg-gray-700 dark:text-gray-400 dark:hover:bg-gray-600 rounded-lg transition-colors">
                <FiEdit2 size={20} />
              </button>
              <button onClick={() => setDeleteId(p.id)} className="p-3 bg-gray-100 text-gray-500 hover:bg-red-100 hover:text-red-600 dark:bg-gray-700 dark:text-gray-400 dark:hover:bg-red-900/30 dark:hover:text-red-400 rounded-lg transition-colors">
                <FiTrash2 size={20} />
              </button>
              </div>
            </div>
          </div>
        ))}
        {products.filter((p) => {
          if (search.trim() && !(p.name || '').toLowerCase().includes(search.toLowerCase())) return false
          if (filterCategory && p.categoryId !== Number(filterCategory)) return false
          if (filterEvent === 'none' && p.eventId) return false
          if (filterEvent && filterEvent !== 'none' && p.eventId !== Number(filterEvent)) return false
          return true
        }).length === 0 && (
          <div className="bg-white dark:bg-gray-800 rounded-xl shadow-sm px-6 py-8 text-center text-gray-400">Nenhum produto encontrado</div>
        )}
      </div>

      {/* Desktop: Table */}
      <div className="hidden md:block bg-white dark:bg-gray-800 rounded-xl shadow-sm overflow-hidden">
        <table className="w-full">
          <thead className="bg-gray-50 dark:bg-gray-700">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Cód.</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Imagem</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Nome</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Categoria</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Preço</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Lucro</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Status</th>
              <th className="px-6 py-3 text-center text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">PDV</th>
              <th className="px-6 py-3 text-right text-xs font-medium text-gray-500 dark:text-gray-400 uppercase">Ações</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-200 dark:divide-gray-700">
            {products.filter((p) => {
              if (search.trim() && !(p.name || '').toLowerCase().includes(search.toLowerCase())) return false
              if (filterCategory && p.categoryId !== Number(filterCategory)) return false
              if (filterEvent === 'none' && p.eventId) return false
              if (filterEvent && filterEvent !== 'none' && p.eventId !== Number(filterEvent)) return false
              return true
            }).map((p) => (
              <tr key={p.id}>
                <td className="px-6 py-4 text-sm text-gray-400 dark:text-gray-500">{fmtCode(p.id)}</td>
                <td className="px-6 py-4">
                  {p.imageUrl ? (
                    <img src={p.imageUrl} alt={p.name} className="w-10 h-10 rounded-lg object-cover" />
                  ) : (
                    <div className="w-10 h-10 rounded-lg bg-gray-100 dark:bg-gray-700 flex items-center justify-center text-gray-400 text-xs">Sem</div>
                  )}
                </td>
                <td className="px-6 py-4 text-sm text-gray-900 dark:text-white">
                  {p.name}
                  {p.event && <div><EventBadge name={p.event.name} /></div>}
                </td>
                <td className="px-6 py-4 text-sm text-gray-500 dark:text-gray-400">{p.category?.name}</td>
                <td className="px-6 py-4 text-sm text-gray-900 dark:text-white whitespace-nowrap">{Number(p.price).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}{p.soldBy === 'KG' ? <span className="text-gray-500">/kg</span> : null}</td>
                <td className="px-6 py-4 text-sm text-right font-medium">
                  {(() => {
                    const cost = calcRecipeCost(p.recipe)
                    if (cost === null) return <span className="text-gray-400">-</span>
                    const profit = Number(p.price) - cost
                    return (
                      <span className={profit >= 0 ? 'text-green-600 dark:text-green-400' : 'text-red-600 dark:text-red-400'}>
                        {BRL(profit)}
                      </span>
                    )
                  })()}
                </td>
                <td className="px-6 py-4">
                  <span className={`px-2 py-1 text-xs rounded-full ${p.active ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300' : 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'}`}>
                    {p.active ? 'Ativo' : 'Inativo'}
                  </span>
                </td>
                <td className="px-6 py-4 text-center">
                  <PdvSwitch checked={p.pdvVisible !== false} onChange={() => togglePdv(p)} label="Mostrar no PDV" />
                </td>
                <td className="px-6 py-4">
                  <div className="flex justify-end gap-2">
                    <button onClick={() => startEdit(p)} className="flex items-center gap-1.5 px-3 py-1.5 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600 rounded-lg transition-colors text-sm">
                      <FiEdit2 size={15} /> Editar
                    </button>
                    <button onClick={() => setDeleteId(p.id)} className="p-2 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-900/30 dark:hover:text-red-400 rounded-lg transition-colors">
                      <FiTrash2 size={15} />
                    </button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  )
}
