import { ref, watch } from 'vue'
import { ENABLE_CRASH_DIAGNOSTICS } from './crashDiagnosticsFlag'
import { createCrashDiagnostics } from './crashDiagnostics'
import router from '@/router'
import { pageCode, TableContext } from './tableContext'
import { isTableActive, isTableRequested } from '@/bridge/channels/uiChannel'
import { useGameStore } from '@/stores/game'
import { pinia } from '@/stores/pinia'
import { setupDiagnosticDelivery } from './diagnosticDelivery'
import { resolveApiBaseUrl } from './appConfig'
import { setupNetworkDiagnostics, networkContext, flushNetwork } from './networkDiagnostics'
import { recoverTable, saveCheckpoint } from './tableCheckpoint'
import { TableHealth, traffic, faultFrames } from './tableHealth'
import { sampleStorage, logHealth, logTableEvent, setDiagnosticAccount, type DxEvent } from './tableDiagnostics'

const errors = ['Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'DOMException']

// Same-document DX contract. Only allow bounded integer fields for known events.
const limits: Record<DxEvent, number[]> = {
  'dx.mode': [15], 'dx.special': [4, 3, 7, 3600000], 'dx.panels': [131071],
  'dx.entry': [3], 'dx.leave': [8, 255], 'dx.link': [2],
  // Menu leave step and prompt kind. Only dx.leave changes the recorded departure reason.
  'dx.leaveStep': [5, 6],
  // Local attempt number, kind, stages, hit class, UI bits, outcome, elapsed, RTT, suppressed.
  'dx.input': [2147483647, 11, 32767, 5, 255, 31, 600000, 600000, 65535],
  'dx.inputTrail': [2147483647, 600001, 600001, 600001, 600001, 600001, 600001, 600001],
  'dx.recovery': [4, 3],
  'dx.deal': [3], 'dx.winner': [3], 'dx.clear': [3], 'dx.release': [1],
  'dx.resources': [4, 100000, 2147483647, 100000, 2147483647, 100000, 2147483647, 100000, 2147483647, 100000],
  'dx.scene': [4, 65535, 65535, 65535, 65535, 65535, 65535, 65535, 65535, 65535],
  'dx.board': [4, 3600000], 'dx.bet': [4, 3600000], 'dx.fold': [4, 3600000], 'dx.collect': [4, 3600000],
  'dx.cancel': [6, 10], 'dx.asset': [8, 8], 'dx.load': [3, 3600000], 'dx.sound': [8, 65535],
  'dx.build': [Number.MAX_SAFE_INTEGER],
  'dx.cards': [4, 3600000], 'dx.payout': [4, 3600000],
  'dx.sample': [4, 65535, 1, 1, 1, 1, 65535, 65535, 65535, 65535],
  // Duration, FPS × 10, max frame gap, long task count/max, packet count/max wait, apply/render max, flags.
  'dx.perf': [3600000, 10000, 3600000, 100000, 3600000, 1000000, 3600000, 3600000, 3600000, 7],
  // Previous/current display, elapsed ms, absolute clock drift ms, button, keep-seat, seated.
  'dx.countdown': [86400, 86400, 3600000, 86400000, 1, 1, 1],
}

function isDiagnostic(data: unknown): data is { event: DxEvent, values: number[] } {
  if (!data || typeof data !== 'object') return false
  const { event, values } = data as { event?: unknown, values?: unknown }
  if (typeof event !== 'string' || !Object.prototype.hasOwnProperty.call(limits, event)) return false
  const bounds = limits[event as DxEvent]
  if (!Array.isArray(values) || values.length !== bounds.length ||
    !bounds.every((max, i) => Number.isSafeInteger(values[i]) && values[i] >= 0 && values[i] <= max)) return false
  if (event === 'dx.perf') return values[0] > 0
  if (event === 'dx.input') return values[0] > 0 && values[1] > 0
  if (event === 'dx.inputTrail') return values[0] > 0
  if (event === 'dx.recovery') return values[0] > 0 && (values[0] === 2 ? values[1] > 0 : values[1] <= [0, 1, 3, 0, 2][values[0]])
  if (event === 'dx.special') return values[0] > 0 && values[1] > 0 && values[2] > 0
  if (event === 'dx.entry' || event === 'dx.leave' || event === 'dx.leaveStep' || event === 'dx.link') return values[0] > 0
  if (event === 'dx.countdown') return values[0] > values[1]
  return true
}

export function setupTableDiagnostics(): () => void {
  const game = useGameStore(pinia)
  const controller = new AbortController()
  const crash = ENABLE_CRASH_DIAGNOSTICS ? createCrashDiagnostics(logTableEvent, controller.signal) : undefined
  setupNetworkDiagnostics(controller.signal)
  const options = { signal: controller.signal, capture: true }
  let interval: ReturnType<typeof setInterval> | undefined
  let started = 0
  let hands = 0
  let expected = 0
  let nextSample = 0
  let marker = ''
  let pageSuspended = false
  const elapsed = () => Math.floor((performance.now() - started) / 1000)

  let health = new TableHealth()
  let context = new TableContext(0)
  let lastPage = 0
  const routeCode = () => pageCode(router.currentRoute.value.path)
  function pageChanged() {
    if (pageSuspended || document.hidden) return
    const visible = document.getElementById('app')?.style.display !== 'none'
    const page = visible ? routeCode() : marker ? 14 : isTableRequested.value ? 13 : 0
    if (!page || page === lastPage) return
    logTableEvent('page.view', lastPage, page, Number(!!marker))
    lastPage = page
    if (marker && context.page !== page) {
      context.page = page
      checkpoint()
    }
  }
  const recovering = ref(false)
  let heartbeat: ReturnType<typeof setInterval> | undefined
  let stopRecovery: (() => void) | undefined
  let checkpointMs = 0
  let lastCheckpoint = -Infinity
  let lastPhase = -1
  let lastContext: number[] | undefined
  const storageTimer = setInterval(() => {
    if (!document.hidden && !pageSuspended) {
      sampleStorage(!!marker)
      crash?.flushIO()
    }
  }, 30000)
  window.addEventListener('h5:diagnostic-snapshot', () => {
    sampleStorage(!!marker)
    crash?.tick(true)
    crash?.flushIO()
  }, options)
  function checkpoint(clear = false) {
    if (!marker || (pageSuspended && !clear)) return
    const at = performance.now()
    const snapshot = context.snapshot()
    if (!clear && at - lastCheckpoint < 500 && health.phase === lastPhase &&
      lastContext?.every((value, i) => value === snapshot[i])) return
    lastContext = clear ? undefined : snapshot
    lastCheckpoint = clear ? -Infinity : at
    lastPhase = health.phase
    saveCheckpoint(marker, clear ? undefined : [...health.counters(elapsed(), hands), ...snapshot, ...(crash?.snapshot() ?? [])])
    checkpointMs = Math.max(checkpointMs, Math.round(performance.now() - at))
  }

  function sample(reason: number) {
    if (!marker || pageSuspended || document.hidden) return
    const at = performance.now()
    const canvases = document.getElementsByTagName('canvas')
    let pixels = 0
    for (const canvas of canvases) pixels += canvas.width * canvas.height
    logTableEvent('sample', canvases.length, pixels, document.getElementsByTagName('video').length,
      document.getElementsByTagName('audio').length, document.getElementsByTagName('img').length,
      elapsed(), hands, reason)
    const full = reason !== 4 && (reason !== 2 || hands === 10 || hands === 50 || (hands > 0 && hands % 100 === 0))
    window.dispatchEvent(new CustomEvent('h5:table-sample', { detail: { reason, full } }))
    if (reason !== 4) checkpoint()
    if (full) {
      health.sample()
      logHealth(Math.round(performance.now() - at), checkpointMs)
      checkpointMs = 0
    }
  }

  function monitor() {
    clearInterval(interval)
    clearInterval(heartbeat)
    health.pause()
    if (!marker || pageSuspended || document.hidden) return
    const tick = () => {
      if (!marker || document.hidden || pageSuspended) return
      health.probe()
      crash?.tick()
      checkpoint()
    }
    tick()
    heartbeat = setInterval(tick, 5000)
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

  window.addEventListener('dx:table-update', () => {
    if (marker && !pageSuspended && !document.hidden) traffic.waiting ||= performance.now()
  }, options)
  window.addEventListener('dx:table-render', () => {
    if (marker && !pageSuspended && !document.hidden) health.rendered()
  }, options)
  const phases = ['dx.load', 'dx.deal', 'dx.winner', 'dx.clear', 'dx.release']
  const motions = ['dx.cards', 'dx.board', 'dx.bet', 'dx.fold', 'dx.collect', 'dx.payout']
  window.addEventListener('dx:table-diagnostic', e => {
    const data: unknown = (e as CustomEvent).detail
    if (!isDiagnostic(data)) return
    // The bridge entry request and entry errors precede the gameplay heartbeat.
    if (data.event === 'dx.entry' || (data.event === 'dx.leave' && !marker && isTableRequested.value)) {
      logTableEvent(data.event, ...data.values)
      return
    }
    if (!marker && data.event !== 'dx.release' && data.event !== 'dx.load' && data.event !== 'dx.asset'
      && data.event !== 'dx.build' && !(['dx.scene', 'dx.resources'].includes(data.event) && data.values[0] >= 3)) return
    logTableEvent(data.event, ...data.values)
    crash?.motion(data.event, data.values)
    if (marker && context.update(data.event, data.values)) checkpoint()
    const phase = phases.indexOf(data.event)
    const motion = motions.indexOf(data.event)
    if (motion >= 0) {
      health.motion = motion + 1
      health.status = data.values[0]
    }
    if (phase >= 0) {
      health.phase = (phase + 1) * 10 + data.values[0]
      if (data.event === 'dx.deal' && data.values[0] === 1) hands++
      if ((data.event === 'dx.deal' || data.event === 'dx.winner') && data.values[0] !== 0) checkpoint()
    }
    if (data.event === 'dx.clear' && data.values[0] === 0) sample(4)
    if (data.event === 'dx.clear' && data.values[0] === 1) sample(2)
  }, options)

  const stopTable = watch([() => game.isRealUser ? game.loginUserId : '', isTableActive], ([id, active], old) => {
    sampleStorage(!!marker)
    if (marker) {
      sample(3)
      crash?.leave()
      // A lost connection does not imply a player was kicked or that DX left.
      logTableEvent('table.depart', context.leave || (old?.[0] !== id ? 6 : 0), context.link)
      logTableEvent('table.exit', elapsed(), hands)
      checkpoint(true)
      marker = ''
      monitor()
    }
    flushNetwork()
    // Close the lobby window before table.enter so it cannot be attributed to gameplay.
    if (active || old?.[0] !== id) crash?.flushIO()
    setDiagnosticAccount(id)
    if (old?.[0] !== id) crash?.account(!!id)
    networkContext(old?.[0] !== id, !!id, active, resolveApiBaseUrl())
    if (old?.[0] !== id) {
      lastPage = 0
      stopRecovery?.()
      stopRecovery = id ? recoverTable(id, value => { recovering.value = value }) : undefined
    }
    if (!id) return
    if (!active) { pageChanged(); return }
    marker = id
    context = new TableContext(routeCode())
    health = new TableHealth()
    traffic.reset()
    checkpointMs = 0
    hands = 0
    started = performance.now()
    logTableEvent('table.enter')
    crash?.enter()
    pageChanged()
    checkpoint()
    sample(0)
    monitor()
  }, { immediate: true, flush: 'sync' })
  const stopRoute = watch(router.currentRoute, pageChanged, { flush: 'post' })
  window.addEventListener('h5:visibility-change', pageChanged, options)
  const stopRequest = watch([isTableRequested, isTableActive, () => game.loginUserId], ([wanted, active, id], _, cleanup) => {
    if (!wanted || active || !id) return
    const since = performance.now()
    logTableEvent('table.request', 0, 0)
    let visibleSince = document.hidden ? 0 : since
    let timedOut = false
    const visibility = () => { visibleSince = document.hidden ? 0 : performance.now() }
    document.addEventListener('visibilitychange', visibility)
    const timer = setInterval(() => {
      if (!timedOut && visibleSince && !document.hidden && performance.now() - visibleSince >= 30000) {
        timedOut = true
        logTableEvent('screen.fault', 8, 10, 0, 0, 0, 0)
        logTableEvent('screen.persistent', 8, 10, Math.round(performance.now() - visibleSince))
      }
    }, 5000)
    cleanup(() => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', visibility)
      if (id === game.loginUserId) logTableEvent('table.request', isTableActive.value ? 1 : 2, Math.round(performance.now() - since))
    })
  }, { immediate: true, flush: 'sync' })
  const stopDelivery = setupDiagnosticDelivery(() => recovering.value)
  window.addEventListener('error', (event: Event) => {
    if (event instanceof ErrorEvent) {
      faultFrames(event.error, 1)
      logTableEvent('error', errors.indexOf(event.error?.name), event.lineno, event.colno)
    } else {
      logTableEvent('resource', ['IMG', 'SCRIPT', 'LINK', 'AUDIO', 'VIDEO'].indexOf(
        event.target instanceof Element ? event.target.tagName : ''))
    }
  }, options)
  window.addEventListener('unhandledrejection', e => {
    faultFrames(e.reason, 2)
    logTableEvent('rejection', errors.indexOf(e.reason?.name))
  }, options)
  window.addEventListener('pagehide', e => {
    // Chromium may deliver visibilitychange after pagehide during a normal reload.
    if (marker && !document.hidden) window.dispatchEvent(new Event('h5:diagnostic-snapshot'))
    pageSuspended = true
    logTableEvent('pagehide', Number(e.persisted))
    checkpoint(true)
    monitor()
  }, options)
  window.addEventListener('pageshow', e => {
    pageSuspended = false
    logTableEvent('pageshow', Number(e.persisted))
    pageChanged()
    if (e.persisted) { checkpoint(); monitor() }
  }, options)
  window.addEventListener('online', () => logTableEvent('online'), options)
  window.addEventListener('offline', () => logTableEvent('offline'), options)
  document.addEventListener('visibilitychange', () => {
    // DX's own visibility listener runs later. Include its last sample in the urgent write.
    if (marker && document.hidden && !pageSuspended) window.dispatchEvent(new Event('h5:diagnostic-snapshot'))
    logTableEvent(document.hidden ? 'hidden' : 'visible')
    pageChanged()
    // Never throttle a visibility transition directly after a deal or a panel change.
    lastCheckpoint = -Infinity
    checkpoint()
    monitor()
  }, options)
  document.addEventListener('webglcontextlost', () => logTableEvent('contextlost'), options)
  document.addEventListener('webglcontextrestored', () => logTableEvent('contextrestored'), options)
  return () => {
    clearInterval(storageTimer)
    stopDelivery()
    stopRecovery?.()
    stopRequest()
    stopRoute()
    clearInterval(heartbeat)
    health.pause()
    crash?.leave()
    controller.abort()
    checkpoint(true)
    clearInterval(interval)
    stopTable()
    setDiagnosticAccount('')
  }
}
