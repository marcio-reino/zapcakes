import { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import axios from 'axios'
import { FiTruck, FiCalendar, FiMessageSquare, FiUser } from 'react-icons/fi'
import { LuCake } from 'react-icons/lu'
import logo from '../assets/logo.svg'
import PhotoViewer from '../components/PhotoViewer.jsx'

// Página pública do pedido da confeitaria, aberta pelo QR Code da ficha impressa no PDV.
// O link leva o código único do pedido (UUID); não precisa de login. Os valores só aparecem se a confeitaria
// ligou "Mostrar os valores" nas configurações do PDV.
const API = import.meta.env.VITE_API_URL || '/api'
const brl = (v) => Number(v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
const STATUS = {
  PENDING: ['Pendente', 'bg-yellow-100 text-yellow-800'],
  RESERVATION: ['Reserva', 'bg-amber-100 text-amber-800'],
  CONFIRMED: ['Confirmado', 'bg-blue-100 text-blue-800'],
  PREPARING: ['Preparando', 'bg-violet-100 text-violet-800'],
  READY: ['Pronto', 'bg-green-100 text-green-800'],
  DELIVERED: ['Entregue', 'bg-gray-200 text-gray-800'],
  CANCELLED: ['Cancelado', 'bg-red-100 text-red-800'],
}

export default function PublicOrder() {
  const { publicId } = useParams()
  const [data, setData] = useState(null)
  const [error, setError] = useState('')
  const [photo, setPhoto] = useState(null) // índice da foto aberta em tela cheia

  useEffect(() => {
    // axios direto: a página é pública e não deve mandar o login de quem estiver no aparelho
    axios.get(`${API}/public/orders/${encodeURIComponent(publicId)}`)
      .then(({ data }) => setData(data))
      .catch((err) => {
        const st = err.response?.status
        setError(st === 404 ? 'Pedido não encontrado. Confira se o QR Code está inteiro.'
          : st === 410 || st === 429 ? err.response.data?.error || 'Não foi possível abrir o pedido.'
          : 'Não foi possível carregar o pedido. Tente de novo.')
      })
  }, [publicId])

  useEffect(() => {
    const meta = document.createElement('meta')
    meta.name = 'robots'
    meta.content = 'noindex'
    document.head.appendChild(meta)
    return () => meta.remove()
  }, [])

  useEffect(() => {
    if (data) document.title = `Pedido #${String(data.order.number).padStart(5, '0')} · ${data.company.name || 'ZapCakes'}`
  }, [data])

  if (error || !data) {
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center gap-4 bg-gray-50 px-6 text-center text-gray-600">
        <img src={logo} alt="ZapCakes" className="h-8" />
        <p>{error || 'Carregando o pedido…'}</p>
      </div>
    )
  }

  const { company, order: o } = data
  const prices = o.total !== undefined && o.total !== null
  const [statusLabel, statusTone] = STATUS[o.status] || [o.status, 'bg-gray-100 text-gray-800']
  const created = new Date(o.createdAt)
  const pics = o.items.flatMap((it) => it.attachments || [])

  return (
    <div className="min-h-[100dvh] bg-gray-50 text-gray-900">
      <header className="bg-violet-700 text-white">
        <div className="max-w-2xl mx-auto px-5 py-5 flex items-center gap-4">
          {company.logoUrl
            ? <img src={company.logoUrl} alt="" referrerPolicy="no-referrer" className="h-12 w-12 rounded-full object-cover bg-white" />
            : <span className="h-12 w-12 rounded-full bg-white/15 flex items-center justify-center"><LuCake size={24} /></span>}
          <div className="min-w-0">
            <p className="text-sm text-violet-200 truncate">{company.name}</p>
            <h1 className="text-2xl font-bold">Pedido #{String(o.number).padStart(5, '0')}</h1>
          </div>
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-5 py-6 space-y-4">
        <section className="rounded-2xl bg-white shadow-sm p-5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <span className={`text-sm font-semibold px-3 py-1 rounded-full ${statusTone}`}>{statusLabel}</span>
            <span className="text-sm text-gray-500">Feito em {created.toLocaleDateString('pt-BR')} às {created.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
          </div>
          <p className="flex items-center gap-2 pt-2 text-lg font-semibold"><FiUser className="text-violet-600" /> {o.customerName}</p>
          {o.deliveryType && (
            <p className="flex items-start gap-2 text-gray-700">
              <FiTruck className="mt-1 shrink-0 text-violet-600" />
              <span>{o.deliveryType === 'ENTREGA' ? 'Entrega' : 'Retirada na loja'}{o.deliveryType === 'ENTREGA' && o.deliveryAddress ? ` · ${o.deliveryAddress}` : ''}</span>
            </p>
          )}
          {o.estimatedDeliveryDate && <p className="flex items-center gap-2 text-gray-700"><FiCalendar className="text-violet-600" /> Previsão: <b>{o.estimatedDeliveryDate}</b></p>}
        </section>

        <section className="rounded-2xl bg-white shadow-sm p-5">
          <h2 className="text-sm font-bold uppercase tracking-wide text-gray-500 mb-3">Itens</h2>
          <ul className="divide-y divide-gray-100">
            {o.items.map((it) => (
              <li key={it.id} className="py-4 first:pt-0 last:pb-0">
                <p className="flex justify-between gap-3 text-lg font-semibold">
                  <span>{it.quantity}× {it.name}</span>
                  {prices && it.total !== undefined && <span className="tabular-nums">{brl(it.total)}</span>}
                </p>
                {it.additionals?.length > 0 && (
                  <ul className="mt-1 pl-3 border-l-2 border-violet-200 text-gray-600">
                    {it.additionals.map((a) => <li key={a.id}>+ {a.description}{a.quantity > 1 ? ` (${a.quantity}×)` : ''}</li>)}
                  </ul>
                )}
                {it.attachments?.length > 0 && (
                  <div className="mt-3">
                    <p className="text-sm font-semibold text-violet-700 mb-2">Fotos de inspiração e temas</p>
                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                      {it.attachments.map((a) => (
                        <button type="button" key={a.id} onClick={() => setPhoto(pics.findIndex((p) => p.id === a.id))} className="block text-left" title="Ver a foto">
                          <img src={a.imageUrl} alt={a.description || 'Foto de inspiração'} loading="lazy" referrerPolicy="no-referrer" className="w-full aspect-square rounded-xl object-cover border-2 border-violet-200" />
                          {a.description && <span className="mt-1 block text-sm leading-snug text-gray-700">{a.description}</span>}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
          {prices && (
            <div className="mt-4 pt-4 border-t border-gray-100 space-y-1 text-right">
              {o.deliveryFee > 0 && <p className="text-gray-600">Taxa de entrega {brl(o.deliveryFee)}</p>}
              {o.reservation > 0 && o.reservation < o.total && <p className="text-gray-600">Sinal {brl(o.reservation)} · falta {brl(o.total - o.reservation)}</p>}
              <p className="text-xl font-bold">Total {brl(o.total)}</p>
            </div>
          )}
        </section>

        {o.notes && (
          <section className="rounded-2xl bg-white shadow-sm p-5">
            <h2 className="flex items-center gap-2 text-sm font-bold uppercase tracking-wide text-gray-500 mb-2"><FiMessageSquare /> Observações</h2>
            <p className="whitespace-pre-line text-gray-800">{o.notes}</p>
          </section>
        )}

        {photo !== null && <PhotoViewer photos={pics} index={photo} onIndex={setPhoto} onClose={() => setPhoto(null)} />}
        <p className="flex items-center justify-center gap-2 pt-2 text-xs text-gray-400">
          Pedido gerado pelo <img src={logo} alt="ZapCakes" className="h-4 opacity-60" />
        </p>
      </main>
    </div>
  )
}
