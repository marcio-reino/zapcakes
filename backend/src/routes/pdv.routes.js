import { PdvController } from '../controllers/pdv.controller.js'

export async function pdvRoutes(app) {
  const controller = new PdvController()

  app.addHook('onRequest', app.authenticate)

  app.get('/catalog', controller.catalog)
}
