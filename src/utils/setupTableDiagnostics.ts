import { watch } from 'vue'
import { isTableActive } from '@/bridge/channels/uiChannel'
import { useGameStore } from '@/stores/game'
import { pinia } from '@/stores/pinia'
import { logTableEvent, setDiagnosticAccount } from './tableDiagnostics'

const errors = ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'DOMException']

function sample(): void {
  if (!isTableActive.value || document.hidden) return
  // Counts only. Don't read any pixels, media streams or DOM text.
  const canvases = document.getElementsByTagName('canvas')
  let pixels = 0
  for (const canvas of canvases) pixels += canvas.width * canvas.height
  logTableEvent('sample', canvases.length, pixels, document.getElementsByTagName('video').length,
    document.getElementsByTagName('audio').length, document.getElementsByTagName('img').length)
}

export function setupTableDiagnostics(): () => void {
  const game = useGameStore(pinia)
  const stopAccount = watch(() => game.isRealUser ? game.loginUserId : '', setDiagnosticAccount,
    { immediate: true, flush: 'sync' })
  let interval: ReturnType<typeof setInterval> | undefined
  const stopTable = watch(isTableActive, active => {
    logTableEvent(active ? 'table.enter' : 'table.exit')
    clearInterval(interval)
    if (active) {
      sample()
      interval = setInterval(sample, 60000)
    }
  }, { flush: 'sync' })
  const controller = new AbortController()
  const options = { signal: controller.signal, capture: true }
  window.addEventListener('error', (event: Event) => {
    if (event instanceof ErrorEvent) {
      logTableEvent('error', errors.indexOf(event.error?.name), event.lineno, event.colno)
    } else {
      logTableEvent('resource', ['IMG', 'SCRIPT', 'LINK', 'AUDIO', 'VIDEO'].indexOf(
        event.target instanceof Element ? event.target.tagName : ''))
    }
  }, options)
  window.addEventListener('unhandledrejection', e => {
    logTableEvent('rejection', errors.indexOf(e.reason?.name))
  }, options)
  window.addEventListener('pagehide', e => logTableEvent('pagehide', Number(e.persisted)), options)
  window.addEventListener('pageshow', e => logTableEvent('pageshow', Number(e.persisted)), options)
  window.addEventListener('online', () => logTableEvent('online'), options)
  window.addEventListener('offline', () => logTableEvent('offline'), options)
  document.addEventListener('visibilitychange', () => {
    logTableEvent(document.hidden ? 'hidden' : 'visible')
  }, options)
  document.addEventListener('webglcontextlost', () => logTableEvent('contextlost'), options)
  document.addEventListener('webglcontextrestored', () => logTableEvent('contextrestored'), options)
  return () => {
    controller.abort()
    clearInterval(interval)
    stopTable()
    stopAccount()
    setDiagnosticAccount('')
  }
}
