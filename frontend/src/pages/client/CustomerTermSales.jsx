import { useState, useEffect } from 'react'
import toast from 'react-hot-toast'
import { jsPDF } from 'jspdf'
import { FiEdit2, FiPrinter, FiDownload, FiBarChart2, FiChevronRight } from 'react-icons/fi'
import { LuHandCoins } from 'react-icons/lu'
import api from '../../services/api.js'
import Modal from '../../components/Modal.jsx'

// Tela de Clientes do painel: dados do cliente, vendas a prazo dele (em aberto ou pagas) e os relatórios
// em PDF (no mesmo modelo dos outros relatórios do sistema: prévia, Imprimir e Baixar).

const BRL = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const dateTimeOf = (d) => (d ? new Date(d).toLocaleString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '-')
const dateOf = (d) => (d ? new Date(d).toLocaleDateString('pt-BR') : '-')
const METHODS = { CASH: 'Dinheiro', PIX: 'Pix', DEBIT: 'Débito', CREDIT: 'Crédito' }
export const phoneText = (p) => {
  const d = String(p || '').replace(/\D/g, '')
  if (d.length === 11) return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`
  if (d.length === 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`
  return p || ''
}
export const cpfText = (v) => {
  const d = String(v || '').replace(/\D/g, '')
  if (d.length === 11) return d.replace(/(\d{3})(\d{3})(\d{3})(\d{2})/, '$1.$2.$3-$4')
  if (d.length === 14) return d.replace(/(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})/, '$1.$2.$3/$4-$5')
  return v || ''
}
const STATUS_LABEL = { OPEN: 'Em aberto', PAID: 'Pagas' }

const btnGhost = 'px-5 py-2.5 border border-gray-300 dark:border-gray-600 text-gray-700 dark:text-gray-300 rounded-lg hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors'
const btnGreen = 'px-5 py-2.5 bg-green-600 text-white rounded-lg hover:bg-green-700 transition-colors flex items-center gap-2 disabled:opacity-50'
const btnOutline = 'px-5 py-2.5 border-2 border-green-600 text-green-700 dark:text-green-400 rounded-lg hover:bg-green-50 dark:hover:bg-green-900/30 transition-colors flex items-center gap-2 font-medium'

// ---------------------------------------------------------------------------
// Dados do cliente
// ---------------------------------------------------------------------------
export function CustomerDetailsModal({ customer: c, onClose, onEdit, onTermSales }) {
  if (!c) return null
  const address = [
    [c.street, c.number].filter(Boolean).join(', '),
    c.complement, c.neighborhood,
    [c.city, c.state].filter(Boolean).join('/'),
    c.zipCode && `CEP ${c.zipCode}`,
  ].filter(Boolean).join(' · ')
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="Dados do cliente"
      maxWidth="max-w-2xl"
      footer={
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onClose} className={btnGhost}>Fechar</button>
          <button type="button" onClick={onEdit} className={btnOutline}><FiEdit2 size={16} /> Editar</button>
          <button type="button" onClick={onTermSales} className={btnGreen}><LuHandCoins size={16} /> Vendas a prazo</button>
        </div>
      }
    >
      <div className="space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-xl font-bold text-gray-900 dark:text-white">{c.name}</p>
            <p className="text-sm text-gray-500 dark:text-gray-400">Cliente desde {dateOf(c.createdAt)}</p>
          </div>
          <span className={`shrink-0 px-2 py-1 text-xs rounded-full ${c.active ? 'bg-green-100 text-green-800 dark:bg-green-900/30 dark:text-green-300' : 'bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-300'}`}>
            {c.active ? 'Ativo' : 'Inativo'}
          </span>
        </div>
        <Section title="Contato">
          <Field label="Celular" value={phoneText(c.phone)} />
          <Field label="E-mail" value={c.email} />
          <Field label="CPF" value={cpfText(c.document)} />
          <Field label="Senha do site" value={c.hasPassword ? 'Cadastrada' : 'Ainda não criou'} />
        </Section>
        <Section title="Endereço">
          <div className="col-span-2"><Field label="Endereço" value={address} /></div>
          <div className="col-span-2"><Field label="Ponto de referência" value={c.reference} /></div>
        </Section>
        <Section title="Venda a prazo">
          <Field label="Habilitado individualmente" value={c.termAllowed ? 'Sim' : 'Não'} />
        </Section>
        {c.notes && (
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-1">Observações</p>
            <p className="whitespace-pre-line text-sm text-gray-700 dark:text-gray-200 bg-gray-50 dark:bg-gray-900/40 rounded-lg px-3 py-2">{c.notes}</p>
          </div>
        )}
      </div>
    </Modal>
  )
}

function Section({ title, children }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400 mb-2">{title}</p>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">{children}</dl>
    </div>
  )
}

function Field({ label, value }) {
  return (
    <div className="min-w-0">
      <dt className="text-xs text-gray-400">{label}</dt>
      <dd className="text-sm text-gray-800 dark:text-gray-100 break-words">{value || '-'}</dd>
    </div>
  )
}

// ---------------------------------------------------------------------------
// Vendas a prazo de um cliente (em aberto ou pagas) e o PDF
// ---------------------------------------------------------------------------
export function CustomerTermSalesModal({ customer, onClose }) {
  const [status, setStatus] = useState('OPEN')
  const [list, setList] = useState(null)
  const [pdfUrl, setPdfUrl] = useState(null)

  useEffect(() => {
    setList(null)
    api.get('/pdv/receivables', { params: { customerId: customer.id, status } })
      .then(({ data }) => setList(data))
      .catch(() => { setList([]); toast.error('Erro ao carregar as vendas a prazo') })
  }, [customer.id, status])

  const total = (list || []).reduce((s, r) => s + r.amount, 0)

  async function printPdf() {
    const company = await loadCompany()
    const doc = termSalesPdf({ company, status, groups: [{ customer, items: list }] })
    setPdfUrl(URL.createObjectURL(doc.output('blob')))
  }

  return (
    <>
      <Modal
        isOpen
        onClose={onClose}
        title={`Vendas a prazo · ${customer.name}`}
        maxWidth="max-w-3xl"
        footer={
          <div className="flex flex-wrap justify-end gap-3">
            <button type="button" onClick={onClose} className={btnGhost}>Fechar</button>
            <button type="button" onClick={printPdf} disabled={!list?.length} className={btnGreen}><FiPrinter size={16} /> Imprimir PDF</button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            {Object.entries(STATUS_LABEL).map(([k, l]) => (
              <button key={k} type="button" onClick={() => setStatus(k)}
                className={`px-4 py-2 rounded-full text-sm font-medium ${status === k ? 'bg-green-600 text-white' : 'bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-300 hover:bg-gray-200 dark:hover:bg-gray-600'}`}>
                {l}
              </button>
            ))}
            {list?.length > 0 && <span className="ml-auto text-sm text-gray-600 dark:text-gray-300">{list.length} {list.length === 1 ? 'venda' : 'vendas'} · <b>{BRL(total)}</b></span>}
          </div>
          {list === null && <p className="text-center text-gray-500 py-8">Carregando…</p>}
          {list?.length === 0 && <p className="text-center text-gray-500 py-8">{status === 'OPEN' ? 'Nenhuma venda a prazo em aberto.' : 'Nenhuma venda a prazo paga.'}</p>}
          {list?.length > 0 && (
            <div className="overflow-x-auto rounded-lg border border-gray-200 dark:border-gray-700">
              <table className="w-full text-sm">
                <thead className="bg-gray-50 dark:bg-gray-700 text-xs uppercase text-gray-500 dark:text-gray-400">
                  <tr>
                    <th className="px-4 py-2.5 text-left font-medium">Venda</th>
                    <th className="px-4 py-2.5 text-left font-medium">Data</th>
                    {status === 'PAID' && <th className="px-4 py-2.5 text-left font-medium">Recebida em</th>}
                    {status === 'PAID' && <th className="px-4 py-2.5 text-left font-medium">Forma</th>}
                    <th className="px-4 py-2.5 text-right font-medium">Valor</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-gray-700">
                  {list.map((r) => (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5 text-gray-800 dark:text-gray-100">nº {r.saleNumber}</td>
                      <td className="px-4 py-2.5 text-gray-600 dark:text-gray-300">{dateTimeOf(r.createdAt)}</td>
                      {status === 'PAID' && <td className="px-4 py-2.5 text-gray-600 dark:text-gray-300">{dateTimeOf(r.paidAt)}</td>}
                      {status === 'PAID' && <td className="px-4 py-2.5 text-gray-600 dark:text-gray-300">{METHODS[r.paidMethod] || '-'}</td>}
                      <td className="px-4 py-2.5 text-right font-semibold text-gray-900 dark:text-white tabular-nums">{BRL(r.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-gray-500 dark:text-gray-400">A quitação é feita no PDV, em Financeiro → Contas a receber.</p>
        </div>
      </Modal>
      <PdfPreviewModal url={pdfUrl} title={`Vendas a prazo · ${customer.name}`} fileName={`vendas-a-prazo-${slug(customer.name)}-${status === 'OPEN' ? 'em-aberto' : 'pagas'}.pdf`} onClose={() => { URL.revokeObjectURL(pdfUrl); setPdfUrl(null) }} />
    </>
  )
}

// ---------------------------------------------------------------------------
// Relatórios (botão no topo da tela de Clientes)
// ---------------------------------------------------------------------------
export function CustomerReportsModal({ onClose }) {
  const [busy, setBusy] = useState(false)
  const [pdfUrl, setPdfUrl] = useState(null)

  // Vendas a prazo a receber de todos os clientes: período e total de cada um
  async function termReport() {
    setBusy(true)
    try {
      const [{ data }, company] = await Promise.all([api.get('/pdv/receivables', { params: { status: 'OPEN' } }), loadCompany()])
      if (!data.length) { toast('Nenhuma venda a prazo a receber', { icon: 'ℹ️' }); return }
      const map = new Map()
      for (const r of data) {
        if (!map.has(r.customer.id)) map.set(r.customer.id, { customer: r.customer, items: [] })
        map.get(r.customer.id).items.push(r)
      }
      const groups = [...map.values()].sort((a, b) => a.customer.name.localeCompare(b.customer.name, 'pt-BR'))
      const doc = termSalesPdf({ company, status: 'OPEN', groups, byCustomer: true })
      setPdfUrl(URL.createObjectURL(doc.output('blob')))
    } catch {
      toast.error('Não foi possível gerar o relatório')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <Modal isOpen onClose={onClose} title="Relatórios" maxWidth="max-w-lg"
        footer={<div className="flex justify-end"><button type="button" onClick={onClose} className={btnGhost}>Fechar</button></div>}>
        <div className="space-y-2">
          <button type="button" onClick={termReport} disabled={busy}
            className="w-full flex items-center gap-4 p-4 rounded-xl border-2 border-gray-200 dark:border-gray-700 hover:border-green-500 hover:bg-green-50 dark:hover:bg-green-900/20 text-left disabled:opacity-60">
            <span className="shrink-0 w-11 h-11 rounded-xl bg-green-100 dark:bg-green-900/40 text-green-700 dark:text-green-300 flex items-center justify-center"><LuHandCoins size={22} /></span>
            <span className="flex-1 min-w-0">
              <span className="block font-semibold text-gray-900 dark:text-white">Vendas a prazo</span>
              <span className="block text-sm text-gray-500 dark:text-gray-400">{busy ? 'Gerando o relatório…' : 'Total a receber e período de cada cliente'}</span>
            </span>
            <FiChevronRight className="shrink-0 text-gray-400" />
          </button>
        </div>
      </Modal>
      <PdfPreviewModal url={pdfUrl} title="Vendas a prazo a receber" fileName={`vendas-a-prazo-a-receber-${new Date().toISOString().slice(0, 10)}.pdf`} onClose={() => { URL.revokeObjectURL(pdfUrl); setPdfUrl(null) }} />
    </>
  )
}

// ---------------------------------------------------------------------------
// PDF (modelo dos relatórios do sistema) e prévia
// ---------------------------------------------------------------------------
async function loadCompany() {
  try {
    const { data } = await api.get('/company')
    return data
  } catch {
    return {}
  }
}

const slug = (s) => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase()

// groups: [{ customer, items: [conta a receber] }]
// Individual (um cliente): todas as vendas. Geral (byCustomer): por cliente, só o período e o total.
function termSalesPdf({ company, status, groups, byCustomer = false }) {
  const doc = new jsPDF()
  const companyName = company?.companyName || company?.name || ''
  const statusText = status === 'OPEN' ? 'em aberto (a receber)' : 'pagas'
  const now = new Date()

  const header = (title) => {
    let y = 18
    if (companyName) {
      doc.setFontSize(10)
      doc.setTextColor(100)
      doc.text(companyName, 14, 12)
      if (company?.document) doc.text(`${company.documentType === 'CNPJ' ? 'CNPJ' : 'CPF'}: ${cpfText(company.document)}`, 196, 12, { align: 'right' })
      doc.setTextColor(0)
      y = 22
    }
    doc.setFontSize(16)
    doc.setFont(undefined, 'bold')
    doc.text(title, 14, y)
    doc.setFont(undefined, 'normal')
    doc.setFontSize(9)
    doc.setTextColor(120)
    doc.text(`Vendas a prazo ${statusText} · emitido em ${now.toLocaleString('pt-BR')}`, 14, y + 6)
    doc.setTextColor(0)
    return y + 14
  }

  const tableHeader = (y) => {
    doc.setFontSize(9)
    doc.setFont(undefined, 'bold')
    doc.text('Venda', 14, y)
    doc.text('Data da venda', 40, y)
    if (status === 'PAID') { doc.text('Recebida em', 95, y); doc.text('Forma', 140, y) }
    doc.text('Valor', 196, y, { align: 'right' })
    doc.line(14, y + 2, 196, y + 2)
    doc.setFont(undefined, 'normal')
    return y + 8
  }

  const customerBlock = (g, y) => {
    const c = g.customer
    doc.setFontSize(12)
    doc.setFont(undefined, 'bold')
    doc.text(c.name, 14, y)
    doc.setFont(undefined, 'normal')
    doc.setFontSize(9)
    doc.setTextColor(100)
    const contact = [c.phone && `Celular ${phoneText(c.phone)}`, c.document && `CPF ${cpfText(c.document)}`].filter(Boolean).join('   ·   ')
    if (contact) doc.text(contact, 14, y + 5)
    doc.setTextColor(0)
    y = tableHeader(y + (contact ? 13 : 9))
    let total = 0
    for (const r of g.items) {
      if (y > 275) { doc.addPage(); y = tableHeader(20) }
      doc.text(`nº ${r.saleNumber}`, 14, y)
      doc.text(dateTimeOf(r.createdAt), 40, y)
      if (status === 'PAID') { doc.text(dateTimeOf(r.paidAt), 95, y); doc.text(METHODS[r.paidMethod] || '-', 140, y) }
      doc.text(BRL(r.amount), 196, y, { align: 'right' })
      total += r.amount
      y += 7
    }
    doc.line(14, y - 3, 196, y - 3)
    doc.setFont(undefined, 'bold')
    doc.setFontSize(10)
    doc.text(`${g.items.length} ${g.items.length === 1 ? 'venda' : 'vendas'}`, 14, y + 3)
    doc.text(`Total ${status === 'OPEN' ? 'a receber' : 'recebido'}: ${BRL(total)}`, 196, y + 3, { align: 'right' })
    doc.setFont(undefined, 'normal')
    return y + 12
  }

  if (!byCustomer) {
    let y = header('Vendas a prazo')
    customerBlock(groups[0], y)
    return doc
  }

  // Relatório geral: um cliente por linha, só com o período (primeira e última venda em aberto) e o total
  const periodOf = (items) => {
    const times = items.map((r) => new Date(r.createdAt).getTime())
    const first = new Date(Math.min(...times))
    const last = new Date(Math.max(...times))
    return dateOf(first) === dateOf(last) ? dateOf(first) : `${dateOf(first)} a ${dateOf(last)}`
  }
  const all = groups.flatMap((g) => g.items)
  let y = header('Vendas a prazo a receber')
  doc.setFontSize(9)
  doc.setTextColor(100)
  doc.text(`Período das vendas: ${periodOf(all)}`, 14, y - 4)
  doc.setTextColor(0)
  y += 4
  doc.setFont(undefined, 'bold')
  doc.text('Cliente', 14, y)
  doc.text('Período', 110, y)
  doc.text('Total', 196, y, { align: 'right' })
  doc.line(14, y + 2, 196, y + 2)
  doc.setFont(undefined, 'normal')
  y += 8
  let grand = 0
  for (const g of groups) {
    if (y > 275) { doc.addPage(); y = 20 }
    const t = g.items.reduce((s, r) => s + r.amount, 0)
    grand += t
    doc.text(g.customer.name.substring(0, 50), 14, y)
    doc.text(periodOf(g.items), 110, y)
    doc.text(BRL(t), 196, y, { align: 'right' })
    y += 7
  }
  doc.line(14, y - 3, 196, y - 3)
  doc.setFont(undefined, 'bold')
  doc.setFontSize(11)
  doc.text(`${groups.length} ${groups.length === 1 ? 'cliente' : 'clientes'}`, 14, y + 4)
  doc.text(`Total a receber: ${BRL(grand)}`, 196, y + 4, { align: 'right' })
  doc.setFont(undefined, 'normal')
  return doc
}

function PdfPreviewModal({ url, title, fileName, onClose }) {
  if (!url) return null
  function print() {
    const iframe = document.createElement('iframe')
    iframe.style.display = 'none'
    iframe.src = url
    document.body.appendChild(iframe)
    iframe.onload = () => {
      iframe.contentWindow.print()
      setTimeout(() => document.body.removeChild(iframe), 1000)
    }
  }
  function download() {
    const a = document.createElement('a')
    a.href = url
    a.download = fileName
    a.click()
  }
  return (
    <Modal isOpen onClose={onClose} title={title} maxWidth="max-w-4xl">
      <div className="space-y-4">
        <div className="rounded-lg overflow-hidden border border-gray-200 dark:border-gray-700" style={{ height: '70vh' }}>
          <iframe src={url} width="100%" height="100%" title={title} />
        </div>
        <div className="flex flex-wrap justify-end gap-3">
          <button type="button" onClick={onClose} className={btnGhost}>Fechar</button>
          <button type="button" onClick={download} className={btnOutline}><FiDownload size={16} /> Baixar PDF</button>
          <button type="button" onClick={print} className={btnGreen}><FiPrinter size={16} /> Imprimir</button>
        </div>
      </div>
    </Modal>
  )
}

export const ReportsIcon = FiBarChart2
