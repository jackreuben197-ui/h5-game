import { logNetworkEvent as write } from './tableDiagnostics'
import { apiLabel } from './networkRoutes'

type Source = 1 | 2 | 3 | 4 // page, H5 HTTP, DX HTTP, WS
type ApiSource = 2 | 3
type Metric = ReturnType<typeof metric>
function metric() {
  return { count: 0, total: 0, max: 0, slow: 0, errors: 0, cancelled: 0, suppressed: 0, over300: 0, severe: 0, extreme: 0 }
}
function add(m: Metric, ms: number) {
  m.count++
  m.total += ms
  m.max = Math.max(m.max, ms)
}
function summary(m: Metric) {
  return [m.count, Math.round(m.total / (m.count || 1)), m.max]
}
const bounded = (n: unknown, max: number) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0 && n <= max
function hostname(url: string) {
  try {
    const parsed = new URL(url, location.href)
    return /^(https?|wss?):$/.test(parsed.protocol) ? parsed.hostname : ''
  } catch { return '' }
}

// No request data, IDs or credentials. Discard measurements crossing account/background boundaries.
let enabled = false, visibleFrom = Infinity, inTable = false
let updateTimer: (() => void) | undefined
const hosts = new Map<Source, string>()
const requests = new WeakMap<object, { start: number, host: string, route: string }>()
const apis = new Map<string, { source: ApiSource, host: string, data: Metric }>()
const lastIssue = new Map<string, number>()
let issueBudget = 20
let actionBudget = 60
let rtts: number[] = [], peak = 0, reconnects = 0, ambiguous = 0, high = 0
let pending = 0, sentAt = -1, connectedAt = -1
let renders = metric(), pauses = metric()
function active(start: number) {
  return enabled && start >= visibleFrom && !document.hidden
}
function setHost(source: Source, host: string, force = false) {
  if (!host || (!force && hosts.get(source) === host)) return
  hosts.set(source, host)
  if (enabled) write('net.host', [source], host)
}
function detail(key: string) {
  const now = performance.now()
  if (issueBudget <= 0 || now - (lastIssue.get(key) ?? -Infinity) < 5000) return false
  issueBudget--
  lastIssue.set(key, now)
  return true
}

export function startH5Request(config: object, base: string, url: string) {
  if (!enabled || document.hidden) return
  try {
    const target = new URL(/^(?:https?:)?\/\//i.test(url) || !base ? url : base.replace(/\/+$/, '') + '/' + url.replace(/^\/+/, ''), location.href)
    const route = apiLabel(target.pathname)
    if (route === '/oss/upload/log' || route === '/misc/report/feedback_question') return
    setHost(2, target.hostname)
    requests.set(config, { start: performance.now(), host: target.hostname, route })
  } catch { /* malformed URLs are handled by Axios */ }
}

export function finishH5Request(config: object | undefined, status: number, result: number) {
  if (!config) return
  const request = requests.get(config)
  requests.delete(config)
  if (request) recordHttp(2, request.host, request.route, request.start, status, result)
}

function recordHttp(source: ApiSource, host: string, route: string, start: number, status: number, result: number) {
  if (!host || !active(start) || !bounded(status, 599)) return
  const ms = Math.round(performance.now() - start)
  if (!bounded(ms, 3600000)) return
  const key = source + ':' + host
  if (!apis.has(key) && apis.size >= 12) return
  // A late response from a previous host must not switch the current line back.
  if (!hosts.has(source)) setHost(source, host)
  const item = apis.get(key) ?? { source, host, data: metric() }
  apis.set(key, item)
  const m = item.data
  if (result === 4) { m.cancelled++; return }
  add(m, ms)
  if (ms > 300) m.over300++
  if (ms >= 800) m.slow++
  if (ms >= 1500) m.severe++
  if (ms > 3000) m.extreme++
  if (result) m.errors++
  if (ms >= 800 || result) {
    if (detail(key + route + result)) write('api.issue', [source, ms, status, result], host, route)
    else m.suppressed++
  }
}

function flushSocket() {
  if (enabled && (rtts.length || peak || reconnects || ambiguous)) {
    rtts.sort((a, b) => a - b)
    const n = rtts.length
    write('ws.rtt', [n, Math.round(rtts.reduce((a,b) => a + b, 0) / (n || 1)), rtts[n - 1] ?? 0,
      rtts[Math.ceil(n * 0.95) - 1] ?? 0, peak, reconnects, ambiguous, high, Number(inTable)], hosts.get(4))
  }
  rtts = []
  peak = reconnects = ambiguous = high = 0
}

export function socketConnecting(url: string) {
  const host = hostname(url)
  if (hosts.get(4) !== host) flushSocket()
  setHost(4, host)
  connectedAt = performance.now()
  pending = 0
  sentAt = -1
}
export function socketOpened(reconnected: boolean, recoveryMs: number) {
  if (!active(connectedAt)) return
  if (reconnected) reconnects++
  write('ws.connect', [Math.round(performance.now() - connectedAt), Number(reconnected), recoveryMs], hosts.get(4))
}
// No sequence number on this wire. Never time a reply while multiple sends are outstanding.
export function heartbeatSent() {
  const now = performance.now()
  pending++
  sentAt = pending === 1 && active(now) ? now : -1
  if (!active(now)) return
  peak = Math.max(peak, pending)
  if (pending >= 2 && detail('backlog')) write('ws.backlog', [pending], hosts.get(4))
}
export function heartbeatReceived() {
  if (!pending) return
  pending--
  if (active(sentAt)) {
    const ms = Math.round(performance.now() - sentAt)
    if (rtts.length < 120) rtts.push(ms)
    if (ms >= 800) {
      high++
      if (detail('rtt')) write('ws.high', [ms], hosts.get(4))
    }
  } else if (active(performance.now())) ambiguous++
  sentAt = -1
}

export function flushNetwork() {
  for (const { source, host, data: m } of apis.values())
    write('api.sample', [source, ...summary(m), m.slow, m.errors, m.cancelled, m.suppressed, Number(inTable),
      m.over300, m.severe, m.extreme], host)
  apis.clear()
  flushSocket()
  if (renders.count) write('net.render', [0, ...summary(renders), renders.slow])
  if (pauses.count) write('ui.pause', [0, ...summary(pauses), pauses.slow, Number(inTable)])
  renders = metric()
  pauses = metric()
}

export function networkContext(accountChanged: boolean, signedIn: boolean, table: boolean, api: string) {
  if (accountChanged) {
    enabled = signedIn
    visibleFrom = enabled && !document.hidden ? performance.now() : Infinity
    lastIssue.clear()
    issueBudget = 20
    actionBudget = 60
    hosts.delete(3)
  }
  inTable = table
  updateTimer?.()
  if (!enabled) return
  const refresh = accountChanged || table
  setHost(1, location.hostname, refresh)
  setHost(2, hostname(api), refresh)
  for (const source of [3, 4] as const) setHost(source, hosts.get(source) ?? '', refresh)
}

function onDx(event: Event) {
  const d = (event as CustomEvent).detail
  if (!enabled || !d || typeof d !== 'object') return
  if (d.kind === 'host' || d.kind === 'api') {
    if (typeof d.host !== 'string' || !d.host || d.host.length > 253 || hostname('https://' + d.host) !== d.host) return
    if (d.kind === 'host') { setHost(3, d.host); return }
    if (typeof d.path !== 'string' || d.path.length > 128 || !bounded(d.status, 599) || !bounded(d.result, 6)) return
    if (typeof d.start === 'number') recordHttp(3, d.host, apiLabel(d.path), d.start, d.status, d.result)
    return
  }
  if (!inTable || !bounded(d.ms, 3600000) || !active(performance.now() - d.ms)) return
  if (d.kind === 'action' && bounded(d.prepare, d.ms) && bounded(d.action, 6) && bounded(d.result, 4)) {
    if (d.result === 0 ? actionBudget > 0 : detail('act' + d.action + ':' + d.result)) {
      if (d.result === 0) actionBudget--
      write('net.action', [d.action, d.prepare, d.ms - d.prepare, d.result], hosts.get(4))
    }
  } else if (d.kind === 'render') {
    add(renders, d.ms)
    if (d.ms >= 300) {
      renders.slow++
      if (detail('render')) write('net.render', [1, d.ms])
    }
  }
}

export function setupNetworkDiagnostics(signal: AbortSignal) {
  const options = { signal }
  let lastTick = performance.now(), frame = 0
  let timer: ReturnType<typeof setInterval> | undefined
  const pause = (kind: number, ms: number) => {
    if (ms < 300) return
    add(pauses, ms)
    if (ms >= 1000) pauses.slow++
    if (detail('pause' + kind + Number(ms >= 1000))) write('ui.pause', [kind, ms, Number(inTable)])
  }
  // One lightweight foreground timer; only ask for a frame inside the table.
  const tick = () => {
    const now = performance.now()
    if (active(lastTick)) {
      pause(1, Math.round(now - lastTick - 250))
      if (inTable && !frame) frame = requestAnimationFrame(() => {
        frame = 0
        if (inTable && active(now)) pause(2, Math.round(performance.now() - now))
      })
    }
    lastTick = now
  }
  updateTimer = () => {
    clearInterval(timer)
    cancelAnimationFrame(frame)
    frame = 0
    lastTick = performance.now()
    if (active(lastTick)) timer = setInterval(tick, 250)
  }
  const visibility = (event: Event) => {
    if (!enabled) return
    const background = document.hidden || event.type === 'pagehide'
    if (background) flushNetwork()
    visibleFrom = background ? Infinity : performance.now()
    updateTimer?.()
  }
  const sample = setInterval(() => {
    flushNetwork()
    lastIssue.clear()
    issueBudget = 20
    actionBudget = 60
  }, 60000)
  window.addEventListener('dx:network', onDx, options)
  window.addEventListener('h5:diagnostic-snapshot', flushNetwork, options)
  document.addEventListener('visibilitychange', visibility, options)
  window.addEventListener('pagehide', visibility, options)
  window.addEventListener('pageshow', visibility, options)
  signal.addEventListener('abort', () => {
    flushNetwork()
    enabled = false
    visibleFrom = Infinity
    clearInterval(sample)
    clearInterval(timer)
    updateTimer = undefined
    cancelAnimationFrame(frame)
    hosts.clear()
  }, { once: true })
}
