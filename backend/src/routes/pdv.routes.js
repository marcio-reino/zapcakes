import { PdvController } from '../controllers/pdv.controller.js'
import { PurchaseInvoiceController } from '../controllers/purchase-invoice.controller.js'
import { PayableController } from '../controllers/payable.controller.js'

export async function pdvRoutes(app) {
  const controller = new PdvController()
  const invoices = new PurchaseInvoiceController()
  const payables = new PayableController()

  app.addHook('onRequest', app.authenticate)

  app.get('/catalog', controller.catalog)

  // Notas fiscais de entrada (importação só pelo PDV)
  app.get('/invoices', invoices.list)
  app.get('/invoices/options', invoices.options)
  app.post('/invoices/key', invoices.readKey)
  app.post('/invoices/xml', invoices.readXml)
  app.post('/invoices', invoices.create)

  // Contas a pagar (parcelas das notas) e aviso de vencimento
  app.get('/payables/summary', payables.summary)
  app.get('/payables', payables.list)
  app.patch('/payables/:id', payables.update)
  app.post('/payables/:id/pay', payables.pay)
  app.post('/payables/:id/reopen', payables.reopen)
}
