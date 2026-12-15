import { watch } from 'vue'
import { isTableActive } from '@/bridge/channels/uiChannel'
import { useGameStore } from '@/stores/game'
import { pinia } from '@/stores/pinia'
import { setupDiagnosticDelivery } from './diagnosticDelivery'
import { logTableEvent, setDiagnosticAccount, type DxEvent } from './tableDiagnostics'

const errors = ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'DOMException']

// Same-document DX contract. Only allow bounded integer fields for known events.
const limits: Record<DxEvent, number[]> = {
  'dx.deal': [3], 'dx.winner': [3], 'dx.clear': [3], 'dx.release': [1],
  'dx.cards': [4, 3600000], 'dx.payout': [4, 3600000],
  'dx.sample': [4, 65535, 1, 1, 1, 1, 65535, 65535, 65535, 65535],
}

function isDiagnostic(data: unknown): data is { event: DxEvent, values: number[] } {
  if (!data || typeof data !== 'object') return false
  const { event, values } = data as { event?: unknown, values?: unknown }
  if (typeof event !== 'string' || !Object.prototype.hasOwnProperty.call(limits, event)) return false
  const bounds = limits[event as DxEvent]
  return Array.isArray(values) && values.length === bounds.length &&
    bounds.every((max, i) => Number.isSafeInteger(values[i]) && values[i] >= 0 && values[i] <= max)
}

export function setupTableDiagnostics(): () => void {
  const game = useGameStore(pinia)
  const controller = new AbortController()
  const options = { signal: controller.signal, capture: true }
  let interval: ReturnType<typeof setInterval> | undefined
  let started = 0
  let hands = 0
  let expected = 0
  let nextSample = 0
  let marker = ''
  let pageSuspended = false
  const elapsed = () => Math.floor((performance.now() - started) / 1000)

  // Per tab and account. A missing pagehide is evidence of an unclosed session, not proof of OOM.
  function checkpoint(clear = false) {
    if (!marker || (pageSuspended && !clear)) return
    try {
      if (clear) sessionStorage.removeItem(marker)
      else sessionStorage.setItem(marker, JSON.stringify([Date.now(), elapsed(), hands, Number(document.hidden)]))
    } catch { /* Private mode or storage unavailable. */ }
  }

  function consumeMarker(key: string) {
    try {
      const raw = sessionStorage.getItem(key)
      if (!raw) return
      sessionStorage.removeItem(key)
      const previous: unknown = JSON.parse(raw)
      if (!Array.isArray(previous) || previous.length !== 4 ||
        !previous.every(n => Number.isSafeInteger(n) && n >= 0)) return
      const gap = Date.now() - previous[0]
      if (gap >= 0 && gap < 48 * 3600000 && previous[1] <= 604800 && previous[2] <= 100000 && previous[3] <= 1) {
        logTableEvent('table.interrupted', gap, previous[1], previous[2], previous[3])
      }
    } catch { /* Corrupt or unavailable session storage. */ }
  }

  function sample(reason: number) {
    if (!marker || pageSuspended || document.hidden) return
    const canvases = document.getElementsByTagName('canvas')
    let pixels = 0
    for (const canvas of canvases) pixels += canvas.width * canvas.height
    logTableEvent('sample', canvases.length, pixels, document.getElementsByTagName('video').length,
      document.getElementsByTagName('audio').length, document.getElementsByTagName('img').length,
      elapsed(), hands, reason)
    window.dispatchEvent(new Event('h5:table-sample'))
    checkpoint()
  }

  function monitor() {
    clearInterval(interval)
    if (!marker || pageSuspended || document.hidden) return
    expected = performance.now() + 2000
    nextSample = performance.now() + 30000
    interval = setInterval(() => {
      if (document.hidden) return
      const now = performance.now()
      const delay = Math.round(now - expected)
      expected = now + 2000
      if (delay >= 2000) logTableEvent('stall', delay, elapsed(), hands)
      if (now >= nextSample) {
        nextSample = now + 30000
        sample(1)
      }
    }, 2000)
  }

  window.addEventListener('dx:table-diagnostic', e => {
    const data: unknown = (e as CustomEvent).detail
    if (!isDiagnostic(data) || (!marker && data.event !== 'dx.release')) return
    logTableEvent(data.event, ...data.values)
    if (data.event === 'dx.deal' && data.values[0] === 1) {
      hands++
      checkpoint()
    }
    if (data.event === 'dx.clear' && data.values[0] === 1) sample(2)
  }, options)

  const stopTable = watch([() => game.isRealUser ? game.loginUserId : '', isTableActive], ([id, active], old) => {
    if (marker) {
      logTableEvent('table.exit', elapsed(), hands)
      checkpoint(true)
      marker = ''
      clearInterval(interval)
    }
    setDiagnosticAccount(id)
    if (!id) return
    const key = 'h5-table-active:' + id
    if (old?.[0] !== id) consumeMarker(key)
    if (!active) return
    marker = key
    hands = 0
    started = performance.now()
    logTableEvent('table.enter')
    checkpoint()
    sample(0)
    monitor()
  }, { immediate: true, flush: 'sync' })
  const stopDelivery = setupDiagnosticDelivery()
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
  window.addEventListener('pagehide', e => {
    // Chromium may deliver visibilitychange after pagehide during a normal reload.
    pageSuspended = true
    logTableEvent('pagehide', Number(e.persisted))
    checkpoint(true)
    clearInterval(interval)
  }, options)
  window.addEventListener('pageshow', e => {
    pageSuspended = false
    logTableEvent('pageshow', Number(e.persisted))
    if (e.persisted) { checkpoint(); monitor() }
  }, options)
  window.addEventListener('online', () => logTableEvent('online'), options)
  window.addEventListener('offline', () => logTableEvent('offline'), options)
  document.addEventListener('visibilitychange', () => {
    logTableEvent(document.hidden ? 'hidden' : 'visible')
    checkpoint()
    monitor()
  }, options)
  document.addEventListener('webglcontextlost', () => logTableEvent('contextlost'), options)
  document.addEventListener('webglcontextrestored', () => logTableEvent('contextrestored'), options)
  return () => {
    stopDelivery()
    controller.abort()
    checkpoint(true)
    clearInterval(interval)
    stopTable()
    setDiagnosticAccount('')
  }
}
