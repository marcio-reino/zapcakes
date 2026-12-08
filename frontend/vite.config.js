import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// Gera /pdv-sw.js no build com a lista de arquivos do app, para o PDV abrir sem internet.
// Cada build muda a versão: o navegador instala o service worker novo e troca o cache.
function pdvServiceWorker() {
  return {
    name: 'pdv-service-worker',
    apply: 'build',
    generateBundle(_options, bundle) {
      // O motor do leitor por imagem (14 MB) não entra na pré-cópia: é guardado no primeiro uso
      const files = Object.keys(bundle).filter((f) => /\.(js|css|wasm|svg|png|jpe?g|webp|woff2?)$/.test(f) && !f.endsWith('pdv-sw.js') && !/vision_wasm|tasks-vision|vision_bundle/.test(f))
      const extra = ['favicon.png', 'logo.svg', 'pdv-manifest.json', 'pdv-icon-192.png', 'pdv-icon-512.png']
      const template = readFileSync(new URL('./src/pdv-sw.template.js', import.meta.url), 'utf8')
      const source = template
        .replace('__VERSION__', Date.now().toString(36))
        .replace('__PRECACHE__', JSON.stringify([...new Set([...files, ...extra])]))
      this.emitFile({ type: 'asset', fileName: 'pdv-sw.js', source })
    },
  }
}

export default defineConfig({
  plugins: [react(), pdvServiceWorker()],
  server: {
    host: true,
    port: 5173,
    proxy: {
      '/api': {
        target: 'http://localhost:3333',
        changeOrigin: true,
      },
    },
  },
})
