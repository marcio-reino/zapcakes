import { CompanyController } from '../controllers/company.controller.js'
import { CertificateController } from '../controllers/certificate.controller.js'

export async function companyRoutes(app) {
  const controller = new CompanyController()
  const certificate = new CertificateController()

  app.addHook('onRequest', app.authenticate)

  app.get('/system-phone', controller.getSystemPhone)
  app.get('/', controller.get)
  app.put('/', controller.update)
  app.get('/store', controller.getStoreSettings)
  app.put('/store', controller.updateStoreSettings)
  app.get('/payments', controller.payments)
  app.get('/pending-payment', controller.pendingPayment)
  app.put('/payments/:id/proof', controller.attachProof)
  app.put('/payments/month/:referenceMonth/proof', controller.attachProofByMonth)
  // Certificado digital A1 (arquivo e senha guardados criptografados)
  app.get('/certificate', certificate.get)
  app.put('/certificate', certificate.save)
  app.delete('/certificate', certificate.remove)
  app.get('/delivery-zones', controller.listDeliveryZones)
  app.post('/delivery-zones', controller.createDeliveryZone)
  app.put('/delivery-zones/:id', controller.updateDeliveryZone)
  app.delete('/delivery-zones/:id', controller.deleteDeliveryZone)
}
