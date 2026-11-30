import { useState, useEffect } from 'react'

// Instalação do PDV como app (PWA).
// O Chrome/Edge avisa que dá para instalar com o evento "beforeinstallprompt", que pode chegar antes
// da tela do PDV abrir: por isso ele é guardado aqui, assim que o módulo carrega.
let deferredPrompt = null
const listeners = new Set()
const notify = () => listeners.forEach((fn) => fn())

if (typeof window !== 'undefined') {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault() // mostra a instalação só quando a pessoa pedir pelo menu
    deferredPrompt = e
    notify()
  })
  window.addEventListener('appinstalled', () => {
    deferredPrompt = null
    notify()
  })
}

const isStandalone = () => typeof window !== 'undefined'
  && (window.matchMedia?.('(display-mode: standalone)').matches || window.navigator.standalone === true)

export function detectPlatform() {
  const ua = typeof navigator !== 'undefined' ? navigator.userAgent : ''
  if (/iPhone|iPad|iPod/i.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios'
  if (/Android/i.test(ua)) return 'android'
  return 'desktop'
}

export function useInstallApp() {
  const [, setTick] = useState(0)
  const [installed, setInstalled] = useState(isStandalone)

  useEffect(() => {
    const update = () => { setTick((t) => t + 1); setInstalled(isStandalone()) }
    listeners.add(update)
    window.addEventListener('appinstalled', update)
    return () => { listeners.delete(update); window.removeEventListener('appinstalled', update) }
  }, [])

  // true = instalou; false = desistiu; null = o navegador não oferece a janela (mostrar o passo a passo)
  async function install() {
    if (!deferredPrompt) return null
    const prompt = deferredPrompt
    deferredPrompt = null
    prompt.prompt()
    const { outcome } = await prompt.userChoice
    notify()
    return outcome === 'accepted'
  }

  return { installed, canPrompt: !!deferredPrompt, install, platform: detectPlatform() }
}
