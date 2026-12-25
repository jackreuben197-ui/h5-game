import { countIO, drainIO, resetIO } from './crashIO'

const M = 2147483647
const limits = {
  'cr.gauge': [M, M, M, M, 611, 5, 6], // images, canvas, live/peak textures, latest prop, active, waiting
  'cr.render': [M, M, M, M, M, M, M, M, M, M],
  'cr.cache': [M, M, M, M, M, M, M, M, M, M],
  'cr.audio': [1, 1, 500, 500, 500, M, M, M, M, M],
  'cr.prop': [611, 3, 6, M, M, 5, 6, M, M, M],
  'cr.queue': [M, M, M, M, M, M, 5, 6, M, M],
  'cr.images': [M, M, M, M, M, M, M, M, M, M],
  'cr.dxio': [10, M, M, 1],
  'cr.assets': [M, M, M, M, M, M],
  'cr.avatar': [1],
}
type Packet = keyof typeof limits
export type CrashEvent = Exclude<Packet, 'cr.gauge' | 'cr.dxio'> | 'cr.heap' | 'cr.io' | 'cr.last'
  | 'cr.quota' | 'cr.window' | 'cr.start' | 'cr.motion'
type Emit = (name: CrashEvent, ...values: number[]) => void
const kib = (n?: number) => Number.isFinite(n) && n! >= 0 ? Math.round(n! / 1024) : -1
const motions = ['dx.deal', 'dx.collect', 'dx.payout', 'dx.special', 'dx.winner', 'dx.cards']

// One owner at a time. Diagnostic traffic never causes a synchronous storage flush.
export function createCrashDiagnostics(emit: Emit, signal: AbortSignal) {
  let active = false, signedIn = false, generation = 0
  let gauge: number[] = [], sampled = 0, used = -1, heapPeak = -1, app = -1
  let nextEstimate = 0, measuring = false, lastFlush = -Infinity
  let history: { at: number; heap: number; texture: number }[] = []
  let detailBudget = 12
  const phases = new Map<number, { start: number; peak: number; end: number; count: number; open: boolean }>()
  const notify = (flush: boolean) => window.dispatchEvent(new CustomEvent('h5:crash-probe', { detail: { flush } }))
  window.addEventListener('dx:crash-ready', e => {
    e.preventDefault()
  }, { signal })
  window.addEventListener('dx:crash', e => {
    if (!signedIn) return
    const detail = (e as CustomEvent).detail
    const key: Packet = detail?.event
    if (typeof key !== 'string' || !Object.prototype.hasOwnProperty.call(limits, key)) return
    const values = detail.values
    const bounds = limits[key]
    if (!Array.isArray(values) || values.length !== bounds.length ||
      !bounds.every((limit, i) => Number.isSafeInteger(values[i]) && values[i] >= 0 && values[i] <= limit)) return
    if (key === 'cr.dxio') {
      if (values[0] >= 8) countIO(values[0], values[1], values[2], !!values[3])
      return
    }
    if (!active) return
    if (key === 'cr.gauge') {
      gauge = values.slice()
      sampled = performance.now()
      for (const p of phases.values()) if (p.open) p.peak = Math.max(p.peak, gauge[2])
      return
    }
    if (key === 'cr.prop' && (values[0] < 600 || !values[1] || detailBudget-- <= 0)) return
    if (key === 'cr.avatar' && detailBudget <= 0) return
    if (key === 'cr.avatar') detailBudget--
    emit(key, ...values)
  }, { signal })

  function estimate(now: number) {
    if (now < nextEstimate || measuring) return
    nextEstimate = now + 300000
    const id = generation
    try {
      void navigator.storage?.estimate?.().then(s => {
        if (id === generation && active) emit('cr.quota', kib(s.usage), kib(s.quota))
      }).catch(() => {})
      const perf = performance as Performance & { measureUserAgentSpecificMemory?: () => Promise<{ bytes: number }> }
      if (!window.crossOriginIsolated || !perf.measureUserAgentSpecificMemory) return
      measuring = true
      void perf.measureUserAgentSpecificMemory().then(s => {
        if (id === generation && active) app = kib(s.bytes)
      }).catch(() => {}).finally(() => { measuring = false })
    } catch { measuring = false }
  }

  function tick(force = false) {
    if (!active) return
    try {
      const now = performance.now()
      const flush = force || now - lastFlush >= 30000
      const mem = (performance as Performance & { memory?: {
        usedJSHeapSize: number; totalJSHeapSize: number; jsHeapSizeLimit: number
      }}).memory
      used = kib(mem?.usedJSHeapSize)
      heapPeak = Math.max(heapPeak, used)
      notify(flush)
      history = history.filter(p => now - p.at <= 120000).slice(-24)
      history.push({ at: now, heap: used, texture: Math.max(gauge[2] ?? -1, gauge[3] ?? -1) })
      if (!document.hidden) estimate(now)
      if (!flush) return
      emit('cr.heap', used, kib(mem?.totalJSHeapSize), kib(mem?.jsHeapSizeLimit), heapPeak, app)
      emit('cr.window', history.length, Math.round(now - history[0].at),
        Math.max(...history.map(p => p.heap)), Math.max(...history.map(p => p.texture)))
      for (const [phase, p] of phases) emit('cr.motion', phase, p.count, p.start, p.peak, p.end)
      phases.clear()
      heapPeak = used
      detailBudget = 12
      lastFlush = now
    } catch { /* No diagnostic failure may interrupt the heartbeat. */ }
  }
  function flushIO() {
    drainIO((...values) => emit('cr.io', ...values))
  }
  function leave() {
    if (active) tick(true)
    flushIO()
    active = false
    generation++
    phases.clear()
    history = []
    gauge = []
    app = heapPeak = used = -1
    lastFlush = -Infinity
    nextEstimate = 0
  }
  signal.addEventListener('abort', () => {
    active = signedIn = false
    generation++
    resetIO(false)
  }, { once: true })
  return {
    account(on: boolean) { signedIn = on; resetIO(on) },
    enter() {
      active = true
      emit('cr.start', 1)
      tick(true)
    },
    tick, leave, flushIO,
    snapshot() {
      // Offset heap by one so the existing nonnegative checkpoint can encode unavailable.
      return active && gauge.length ? [Math.max(0, Math.round(performance.now() - sampled)), used + 1, ...gauge, app + 1] : []
    },
    motion(name: string, values: number[]) {
      const phase = name === 'dx.special' ? values[0] + 6 : motions.indexOf(name) + 1
      if (!active || !phase || !gauge.length) return
      const tex = gauge[2]
      const p = phases.get(phase) ?? { start: tex, peak: tex, end: tex, count: 0, open: false }
      if (name === 'dx.special' ? values[2] === 1 : values[0] === 0) {
        p.count++
        p.open = true
      } else if (name !== 'dx.special' || values[2] >= 4) p.open = false
      p.end = tex
      p.peak = Math.max(tex, p.peak)
      phases.set(phase, p)
    },
  }
}
