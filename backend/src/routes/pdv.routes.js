import { PdvController } from '../controllers/pdv.controller.js'
import { PurchaseInvoiceController } from '../controllers/purchase-invoice.controller.js'

export async function pdvRoutes(app) {
  const controller = new PdvController()
  const invoices = new PurchaseInvoiceController()

  app.addHook('onRequest', app.authenticate)

  app.get('/catalog', controller.catalog)

  // Notas fiscais de entrada (importação só pelo PDV)
  app.get('/invoices', invoices.list)
  app.get('/invoices/options', invoices.options)
  app.post('/invoices/key', invoices.readKey)
  app.post('/invoices/xml', invoices.readXml)
  app.post('/invoices', invoices.create)
}
