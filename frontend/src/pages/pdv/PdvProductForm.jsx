import { useState, useRef, useEffect } from 'react'
import toast from 'react-hot-toast'
import { FiCamera, FiPlus } from 'react-icons/fi'
import api from '../../services/api.js'
import { PdvModal } from './PdvModals.jsx'
import { CameraOverlay } from './PdvCamera.jsx'
import { isValidGtin } from './pdvUtils.js'
import { VisionPhotos } from './PdvVisionPhotos.jsx'

const NEW_CATEGORY = '__new__'

// Preço digitado como numa maquininha: "850" → "8,50"
function moneyMask(raw) {
  const digits = String(raw).replace(/\D/g, '').replace(/^0+/, '')
  if (!digits) return ''
  return (Number(digits) / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
}
const moneyValue = (masked) => Number(String(masked).replace(/\./g, '').replace(',', '.')) || 0
const moneyText = (v) => (v === null || v === undefined || v === '' ? '' : Number(v).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }))
// Estoque: aceita vírgula e até 3 casas (produto por quilo)
const qtyMask = (raw) => String(raw).replace(/[^\d,]/g, '').replace(/,(?=.*,)/g, '').replace(/(,\d{3})\d+$/, '$1')
const qtyText = (v) => (v === null || v === undefined ? '' : String(Number(v)).replace('.', ','))
const qtyValue = (t) => (String(t).trim() === '' ? '' : Number(String(t).replace(',', '.')))

// Cadastro de produto direto do PDV (novo ou edição). O produto é o mesmo do cadastro do painel (Produtos).
// Produto novo já vem com "Mostrar no PDV" ligado.
export function PdvProductForm({ categories, initialBarcode = '', product = null, onClose, onSaved }) {
  const editing = !!product
  const [form, setForm] = useState(() => (editing ? {
    name: product.name, categoryId: String(product.categoryId ?? product.category?.id ?? ''), newCategory: '',
    price: moneyText(product.price), soldBy: product.soldBy || 'UNIT', barcode: product.barcode || '', scaleCode: product.scaleCode || '',
    costPrice: moneyText(product.costPrice), stock: qtyText(product.stock), minStock: qtyText(product.minStock),
    pdvVisible: product.pdvVisible !== false, active: product.active !== false,
  } : {
    name: '', categoryId: categories[0] ? String(categories[0].id) : NEW_CATEGORY, newCategory: '',
    price: '', soldBy: 'UNIT', barcode: initialBarcode, scaleCode: '', costPrice: '', stock: '', minStock: '',
    pdvVisible: true, active: true,
  }))
  const [saving, setSaving] = useState(false)
  const [scanning, setScanning] = useState(false)
  const [pendingPhotos, setPendingPhotos] = useState([]) // fotos de reconhecimento de produto novo (sobem ao cadastrar)
  const nameRef = useRef(null)

  useEffect(() => { setTimeout(() => nameRef.current?.focus(), 50) }, [])

  const set = (patch) => setForm((f) => ({ ...f, ...patch }))
  const barcode = form.barcode.trim()
  const barcodeError = /^\d+$/.test(barcode) && [8, 12, 13, 14].includes(barcode.length) && !isValidGtin(barcode)
    ? 'Código inválido: confira o último dígito'
    : ''

  async function submit(e) {
    e?.preventDefault()
    if (saving) return
    if (!form.name.trim()) return toast.error('Informe o nome do produto')
    if (moneyValue(form.price) <= 0) return toast.error('Informe o preço')
    if (form.categoryId === NEW_CATEGORY && !form.newCategory.trim()) return toast.error('Informe o nome da categoria')
    if (barcodeError) return toast.error(barcodeError)

    setSaving(true)
    try {
      let categoryId = Number(form.categoryId)
      if (form.categoryId === NEW_CATEGORY) {
        const { data } = await api.post('/categories', { name: form.newCategory.trim() })
        categoryId = data.id
      }
      const body = {
        name: form.name.trim(),
        categoryId,
        price: moneyValue(form.price),
        soldBy: form.soldBy,
        barcode,
        scaleCode: form.soldBy === 'KG' ? form.scaleCode : '',
        costPrice: form.costPrice ? moneyValue(form.costPrice) : '',
        stock: qtyValue(form.stock),
        minStock: qtyValue(form.minStock),
        pdvVisible: form.pdvVisible,
        ...(editing ? { active: form.active } : {}),
      }
      const { data: saved } = editing
        ? await api.put(`/products/${product.id}`, body)
        : await api.post('/products', body)
      toast.success(editing ? 'Produto atualizado' : 'Produto cadastrado')
      // Produto novo: envia as fotos de reconhecimento tiradas antes de cadastrar
      if (!editing && pendingPhotos.length) {
        let failed = 0
        for (const ph of pendingPhotos) {
          try { await api.post(`/pdv/products/${saved.id}/vision`, { image: ph.dataUrl, embedding: ph.embedding }) } catch { failed++ }
        }
        if (failed) toast.error(`${failed} foto(s) de reconhecimento não foram enviadas. Edite o produto para tentar de novo.`)
      }
      onSaved({ ...saved, price: Number(saved.price) })
    } catch (err) {
      toast.error(err.response?.data?.error || 'Erro ao salvar o produto')
    } finally {
      setSaving(false)
    }
  }

  const input = 'w-full px-4 py-3 rounded-xl border border-gray-300 dark:border-gray-600 bg-white dark:bg-gray-900 text-base focus:outline-none focus:ring-2 focus:ring-green-600'
  const label = 'block text-sm font-medium text-gray-600 dark:text-gray-300 mb-1'

  return (
    <>
      <PdvModal
        title={editing ? 'Editar produto' : 'Cadastrar produto'}
        onClose={() => { if (!scanning) onClose() }}
        footer={
          <div className="flex justify-end gap-3">
            <button type="button" onClick={onClose} className="px-5 py-3 rounded-xl border border-gray-300 dark:border-gray-600 font-medium">Cancelar</button>
            <button type="submit" form="pdv-product-form" disabled={saving} className="px-6 py-3 rounded-xl bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white font-semibold">
              {saving ? 'Salvando…' : editing ? 'Salvar' : 'Cadastrar'}
            </button>
          </div>
        }
      >
        <form id="pdv-product-form" onSubmit={submit} className="space-y-4">
          <div>
            <label className={label} htmlFor="pdv-p-name">Nome</label>
            <input id="pdv-p-name" ref={nameRef} value={form.name} onChange={(e) => set({ name: e.target.value })} className={input} placeholder="Ex.: Refrigerante lata 350ml" maxLength={191} />
          </div>

          <div>
            <label className={label} htmlFor="pdv-p-cat">Categoria</label>
            <select id="pdv-p-cat" value={form.categoryId} onChange={(e) => set({ categoryId: e.target.value })} className={input}>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              <option value={NEW_CATEGORY}>+ Nova categoria</option>
            </select>
            {form.categoryId === NEW_CATEGORY && (
              <input value={form.newCategory} onChange={(e) => set({ newCategory: e.target.value })} className={`${input} mt-2`} placeholder="Nome da nova categoria" maxLength={191} />
            )}
          </div>

          <div>
            <span className={label}>Vendido por</span>
            <div className="grid grid-cols-2 gap-2">
              {[['UNIT', 'Unidade'], ['KG', 'Quilo (kg)']].map(([value, text]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => set({ soldBy: value })}
                  className={`py-3 rounded-xl border-2 font-medium ${form.soldBy === value ? 'border-green-600 bg-green-50 text-green-700 dark:bg-green-900/30 dark:text-green-300' : 'border-gray-200 dark:border-gray-700'}`}
                >
                  {text}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label} htmlFor="pdv-p-price">{form.soldBy === 'KG' ? 'Preço do quilo' : 'Preço'}</label>
              <input id="pdv-p-price" inputMode="numeric" value={form.price} onChange={(e) => set({ price: moneyMask(e.target.value) })} className={input} placeholder="0,00" />
            </div>
            <div>
              <label className={label} htmlFor="pdv-p-cost">Custo <span className="font-normal text-gray-400">(opcional)</span></label>
              <input id="pdv-p-cost" inputMode="numeric" value={form.costPrice} onChange={(e) => set({ costPrice: moneyMask(e.target.value) })} className={input} placeholder="0,00" />
            </div>
          </div>

          <div>
            <label className={label} htmlFor="pdv-p-barcode">Código de barras <span className="font-normal text-gray-400">(opcional)</span></label>
            <div className="flex gap-2">
              <input id="pdv-p-barcode" value={form.barcode} onChange={(e) => set({ barcode: e.target.value })} onKeyDown={(e) => { if (e.key === 'Enter') e.preventDefault() }} className={`${input} ${barcodeError ? 'border-red-500' : ''}`} placeholder="Bipe ou digite" maxLength={50} />
              <button type="button" onClick={() => setScanning(true)} className="shrink-0 px-4 rounded-xl bg-gray-900 dark:bg-gray-700 text-white" title="Ler pela câmera">
                <FiCamera size={20} />
              </button>
            </div>
            {barcodeError && <p className="text-sm text-red-600 mt-1">{barcodeError}</p>}
          </div>

          {form.soldBy === 'KG' && (
            <div>
              <label className={label} htmlFor="pdv-p-scale">Código na balança <span className="font-normal text-gray-400">(para ler a etiqueta)</span></label>
              <input id="pdv-p-scale" inputMode="numeric" value={form.scaleCode} onChange={(e) => set({ scaleCode: e.target.value.replace(/\D/g, '').slice(0, 6) })} className={input} placeholder="Ex.: 1" />
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className={label} htmlFor="pdv-p-stock">Estoque <span className="font-normal text-gray-400">({form.soldBy === 'KG' ? 'kg' : 'un'})</span></label>
              <input id="pdv-p-stock" inputMode="decimal" value={form.stock} onChange={(e) => set({ stock: qtyMask(e.target.value) })} className={input} placeholder="—" />
            </div>
            <div>
              <label className={label} htmlFor="pdv-p-min">Estoque mínimo</label>
              <input id="pdv-p-min" inputMode="decimal" value={form.minStock} onChange={(e) => set({ minStock: qtyMask(e.target.value) })} className={input} placeholder="—" />
            </div>
          </div>

          <div className="rounded-xl border border-gray-200 dark:border-gray-700 divide-y divide-gray-200 dark:divide-gray-700">
            <Toggle label="Mostrar no PDV" hint="Aparece na tela de vendas do caixa" checked={form.pdvVisible} onChange={(v) => set({ pdvVisible: v })} />
            {editing && <Toggle label="Produto ativo" hint="Desligado, some do PDV e da loja" checked={form.active} onChange={(v) => set({ active: v })} />}
          </div>

          <VisionPhotos productId={editing ? product.id : null} pending={pendingPhotos} onPending={setPendingPhotos} />

          <p className="text-xs text-gray-500 dark:text-gray-400 flex items-start gap-1.5">
            <FiPlus className="mt-0.5 shrink-0" /> É o mesmo cadastro de Produtos do painel. Foto, descrição e dados fiscais podem ser completados lá.
          </p>
          <button type="submit" className="hidden" />
        </form>
      </PdvModal>

      {scanning && (
        <CameraOverlay
          onClose={() => setScanning(false)}
          onDetect={(code) => { setScanning(false); set({ barcode: code }) }}
        />
      )}
    </>
  )
}

function Toggle({ label, hint, checked, onChange }) {
  return (
    <label className="flex items-center justify-between gap-3 px-4 py-3 cursor-pointer">
      <span>
        <span className="block font-medium">{label}</span>
        <span className="block text-xs text-gray-500 dark:text-gray-400">{hint}</span>
      </span>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative shrink-0 w-11 h-6 rounded-full transition-colors ${checked ? 'bg-green-600' : 'bg-gray-300 dark:bg-gray-600'}`}
      >
        <span className={`absolute top-0.5 left-0.5 w-5 h-5 rounded-full bg-white shadow transition-transform ${checked ? 'translate-x-5' : ''}`} />
      </button>
    </label>
  )
}
