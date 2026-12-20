import { PdvController } from '../controllers/pdv.controller.js'
import { PurchaseInvoiceController } from '../controllers/purchase-invoice.controller.js'
import { PayableController } from '../controllers/payable.controller.js'
import { PdvCashController } from '../controllers/pdv-cash.controller.js'
import { SupplierController } from '../controllers/supplier.controller.js'
import { PdvCustomerController } from '../controllers/pdv-customer.controller.js'
import { PdvOperatorController } from '../controllers/pdv-operator.controller.js'
import { PdvRegisterController } from '../controllers/pdv-register.controller.js'
import { PdvLogController } from '../controllers/pdv-log.controller.js'
import { PdvVisionController } from '../controllers/pdv-vision.controller.js'
import { PdvSettingsController } from '../controllers/pdv-settings.controller.js'
import { PdvReceivableController } from '../controllers/pdv-receivable.controller.js'

export async function pdvRoutes(app) {
  const controller = new PdvController()
  const invoices = new PurchaseInvoiceController()
  const payables = new PayableController()
  const cash = new PdvCashController()
  const suppliers = new SupplierController()
  const customers = new PdvCustomerController()
  const operators = new PdvOperatorController()
  const registers = new PdvRegisterController()
  const logs = new PdvLogController()
  const vision = new PdvVisionController()
  const settings = new PdvSettingsController()
  const receivables = new PdvReceivableController()

  app.addHook('onRequest', app.authenticate)

  app.get('/catalog', controller.catalog)
  app.get('/products', controller.products)
  app.put('/products/order', controller.saveOrder)
  app.get('/products/sales-rank', controller.salesRank)

  // Leitor por imagem (prova de conceito): fotos de referência dos produtos (até 3)
  app.get('/vision/index', vision.index)
  app.get('/products/:id/vision', vision.list)
  app.post('/products/:id/vision', vision.add)
  app.delete('/vision/:id', vision.remove)

  // Configurações do PDV da conta (textos do cupom)
  app.get('/settings', settings.get)
  app.put('/settings', settings.update)

  // Log do PDV (tudo o que foi feito, com data e hora)
  app.get('/logs', logs.list)

  // Caixas (cadastro e situação)
  app.get('/registers', registers.list)
  app.post('/registers', registers.create)
  app.put('/registers/:id', registers.update)

  // Operadores do caixa
  app.get('/operators', operators.list)
  app.post('/operators', operators.create)
  app.put('/operators/:id', operators.update)
  app.delete('/operators/:id', operators.remove)

  // Clientes ("Pedido para a confeitaria")
  app.get('/customers/lookup', customers.lookup)
  app.get('/customers/search', customers.search) // por nome, CPF ou celular (venda a prazo)
  app.put('/customers/:id/term', customers.setTerm) // habilita/tira da venda a prazo (senha de acesso)
  app.get('/term-settings', customers.termSettings)
  app.put('/term-settings', customers.updateTermSettings) // a prazo para todos ou só alguns (senha de acesso)
  app.post('/customers', customers.create)

  // Fornecedores
  app.get('/suppliers', suppliers.list)
  app.post('/suppliers', suppliers.create)
  app.put('/suppliers/:id', suppliers.update)

  // Notas fiscais de entrada (importação só pelo PDV)
  app.get('/invoices', invoices.list)
  app.get('/invoices/options', invoices.options)
  app.post('/invoices/key', invoices.readKey)
  app.post('/invoices/xml', invoices.readXml)
  app.post('/invoices/download', invoices.download)
  app.post('/invoices', invoices.create)

  // Contas a receber (vendas a prazo): lista, total em aberto e quitação no caixa do dia
  app.get('/receivables', receivables.list)
  app.get('/receivables/summary', receivables.summary)
  app.post('/receivables/pay', receivables.pay)
  app.post('/receivables/:id/cancel', receivables.cancel) // só com a senha de acesso

  // Contas a pagar (parcelas das notas) e aviso de vencimento
  app.get('/payables/summary', payables.summary)
  app.get('/payables', payables.list)
  app.patch('/payables/:id', payables.update)
  app.post('/payables/:id/pay', payables.pay)
  app.post('/payables/:id/reopen', payables.reopen)

  // Caixa (abertura, sangria/suprimento, fechamento) e vendas
  app.get('/session/current', cash.current)
  app.post('/session/open', cash.open)
  app.get('/session/:id', cash.summary)
  app.get('/session/:id/sales', cash.sales)
  app.post('/session/:id/movements', cash.addMovement)
  app.post('/session/:id/close', cash.close)
  app.post('/sales', cash.createSale)

  // Pedidos da confeitaria (site, WhatsApp, painel)
  app.get('/orders', cash.orders)
  app.get('/orders/latest', cash.latestOrder)
  app.put('/orders/:id/status', cash.orderStatus)
  app.post('/sales/:id/cancel', cash.cancelSale)
}
