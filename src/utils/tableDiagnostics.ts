import { runDiagnosticTask } from './diagnosticWriter'
import { countIO, StoreGroup } from './crashIO'
import type { CrashEvent } from './crashDiagnostics'
import { storageStats, takeStorageStats } from './lobbyStorage'
import type { LogSnapshot } from './diagnosticStorage'
export { DAY, MAX_AGE, updateDelivery, type Delivery, type LogSnapshot } from './diagnosticStorage'

// Fixed events and numeric measurements, with validated network and build labels. Never persist logger arguments,
// URLs, packet bodies, exception text or account credentials.
const MAX_PENDING = 100
let session = ''
let sequence = 0

export type DxEvent = 'dx.deal' | 'dx.winner' | 'dx.clear' | 'dx.cards' | 'dx.payout' | 'dx.sample' | 'dx.release'
  | 'dx.mode' | 'dx.special' | 'dx.panels' | 'dx.entry' | 'dx.leave' | 'dx.leaveStep' | 'dx.link'
  | 'dx.perf' | 'dx.countdown' | 'dx.input' | 'dx.inputTrail' | 'dx.recovery'
  | 'dx.resources' | 'dx.scene' | 'dx.board' | 'dx.bet' | 'dx.fold' | 'dx.collect'
  | 'dx.cancel' | 'dx.asset' | 'dx.load' | 'dx.sound' | 'dx.build'
type NetworkEvent = 'net.host' | 'api.sample' | 'api.issue' | 'ws.rtt' | 'ws.backlog' | 'ws.connect' | 'ws.high' | 'net.action' | 'net.render' | 'ui.pause'
type EventName = CrashEvent | DxEvent | NetworkEvent | 'stall' | 'table.interrupted' | 'boot' | 'table.enter' | 'table.exit' | 'deal' | 'winner' | 'clear'
  | 'table.context' | 'table.depart' | 'page.view'
  | 'scene.start' | 'scene.step' | 'scene.failed' | 'scene.script' | 'scene.bridge' | 'scene.blocked'
  | 'screen.fault' | 'screen.persistent' | 'screen.recovered' | 'screen.sample' | 'table.orphan' | 'table.last' | 'restart'
  | 'storage.sample' | 'storage.logs' | 'ws.sample' | 'ws.slow' | 'log.health' | 'dom.sample' | 'stack' | 'table.request'
  | 'ws.open' | 'ws.close' | 'ws.error' | 'ws.retry' | 'ws.restored' | 'ws.failed'
  | 'visible' | 'hidden' | 'pagehide' | 'pageshow' | 'offline' | 'online' | 'sample'
  | 'error' | 'rejection' | 'resource' | 'contextlost' | 'contextrestored' | 'mount.failed'

export type Row = {
  owner: string
  time: number
  session: string
  seq: number
  event: EventName
  values: number[]
  host?: string
  route?: string
  asset?: string
}

let owner = ''
// Startup may finish before configReady restores the first real account.
// Never queue other events, nor carry measurements across sign-out.
const earlyScene: Pick<Row, 'event' | 'values' | 'time' | 'asset'>[] = []
let pending: Row[] = []
let writing: Promise<void> | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let immediate = false
const lastFault = new Map<EventName, number>()
let failedRows = 0, droppedRows = 0, slowestWrite = 0, peakQueue = 0

export function logHealth(sampleMs: number, checkpointMs: number) {
  logTableEvent('log.health', failedRows, droppedRows, slowestWrite, peakQueue, sampleMs, checkpointMs)
  slowestWrite = peakQueue = 0
}

export function sampleStorage(inTable: boolean) {
  const m = takeStorageStats()
  if (!owner || !(m.notifications || m.batches || m.matches || m.deferred || m.failures || inTable)) return
  logTableEvent('storage.sample', Number(inTable), m.notifications, m.batches, m.rooms, m.bytes,
    m.maxMs, m.matches, m.failures, m.deferred)
  logTableEvent('storage.logs', Number(inTable), m.logBatches, m.logRows, m.logBytes, m.logMs, m.fallback)
}

function flush(): void {
  if (writing || !pending.length) return
  clearTimeout(timer)
  timer = undefined
  immediate = false
  const batch = pending
  pending = []
  const start = performance.now()
  const account = owner
  writing = runDiagnosticTask({ kind: 'append', rows: batch, now: Date.now() }).then(result => {
    if (account !== owner || result.kind !== 'append') return
    storageStats.logBatches++
    storageStats.logRows += batch.length
    storageStats.logBytes += result.bytes
    countIO(StoreGroup.Logs, result.bytes, performance.now() - start)
    storageStats.logMs = Math.max(storageStats.logMs, Math.round(performance.now() - start))
  }).catch(() => {
    if (account === owner) {
      failedRows += batch.filter(row => row.owner === account).length
      countIO(StoreGroup.Logs, 0, performance.now() - start, true)
    }
    // Unavailable storage or quota failure must never block gameplay.
  }).finally(() => {
    if (account === owner) slowestWrite = Math.max(slowestWrite, Math.round(performance.now() - start))
    writing = undefined
    if (immediate) flush()
  })
}

export function logTableEvent(event: EventName, ...values: number[]): void {
  appendEvent(event, values)
}

export function logNetworkEvent(event: NetworkEvent, values: number[], host?: string, route?: string) {
  if (host && !/^(?=.{1,253}$)[a-z0-9.-]+$|^\[[a-f0-9:]{2,45}\]$/.test(host)) return
  if (route && !/^\/(?:[a-zA-Z0-9_/-]|:id){1,112}$/.test(route)) return
  appendEvent(event, values, host, route)
}

function urgent(event: EventName, values: number[]) {
  if (event === 'dx.countdown') return true
  if (event === 'dx.deal' || event === 'dx.winner' || event === 'dx.clear')
    return values[0] === 1 || values[0] === 3
  return ['pagehide', 'hidden', 'boot', 'error', 'rejection', 'mount.failed', 'ws.close', 'ws.error',
    'scene.failed', 'scene.blocked', 'table.enter', 'table.exit', 'contextlost', 'dx.asset',
    'stall', 'table.interrupted', 'screen.fault', 'screen.persistent', 'ws.failed', 'table.orphan', 'table.last'].includes(event)
}

export function logSceneScript(asset: string, ...values: number[]) {
  if (/^(?:chunks\/)?[\w.-]{1,100}\.m?js$/.test(asset))
    appendEvent('scene.script', values, undefined, undefined, Date.now(), asset)
}

function appendEvent(event: EventName, values: number[], host?: string, route?: string, time = Date.now(), asset?: string) {
  if (!owner) {
    if (!session && event.startsWith('scene.') && earlyScene.length < 12)
      earlyScene.push({ event, values, time, asset })
    return
  }
  // A single stall may skip the same countdown on the avatar and the action button.
  if (['error', 'rejection', 'resource', 'ws.error', 'stack', 'dx.asset', 'ws.slow', 'dx.countdown'].includes(event)) {
    if (time - (lastFault.get(event) ?? 0) < 2000) return
    lastFault.set(event, time)
  }
  if (pending.length >= MAX_PENDING) {
    const index = pending.findIndex(row => !urgent(row.event, row.values))
    if (index < 0 && !urgent(event, values)) { droppedRows++; return }
    if (pending.splice(Math.max(index, 0), 1)[0]?.owner === owner) droppedRows++
  }
  peakQueue = Math.max(peakQueue, pending.length + 1)
  pending.push({
    owner, time, session, seq: ++sequence, event,
    ...(host && { host }), ...(route && { route }), ...(asset && { asset }),
    values: values.slice(0, event === 'api.sample' ? 12 : 10).map(n => Number.isSafeInteger(n) ? n : 0),
  })
  if (urgent(event, values) || pending.length >= MAX_PENDING) {
    immediate = true
    flush()
  } else if (!timer) {
    timer = setTimeout(() => { immediate = true; flush() }, 10000)
  }
}

export function setDiagnosticAccount(userId: string): void {
  if (owner === userId) return
  flush()
  takeStorageStats()
  owner = userId
  lastFault.clear()
  failedRows = droppedRows = slowestWrite = peakQueue = 0
  if (!owner) return
  session = Math.random().toString(36).slice(2, 12)
  sequence = 0
  for (const row of earlyScene.splice(0)) appendEvent(row.event, row.values, undefined, undefined, row.time, row.asset)
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone
  const os = /(?:iPhone OS |CPU OS |Android )(\d+)[._](\d+)/.exec(navigator.userAgent)
  logTableEvent('boot', Number(Boolean(standalone)), Number(nav?.type === 'reload'),
    screen.width, screen.height, /iPhone|iPad/.test(navigator.userAgent) ? 1 : /Android/.test(navigator.userAgent) ? 2 : 0,
    Number(os?.[1]), Number(os?.[2]), new Date().getTimezoneOffset(),
    typeof __APP_INFO__ === 'undefined' ? 0 : Date.parse(__APP_INFO__.lastBuildTime))
}

export async function flushDiagnostics() {
  await writing
  flush()
  await writing
}

export async function diagnosticFile(userId: string, snapshot: LogSnapshot = { lastTime: 0, sequences: {} }, signal?: AbortSignal): Promise<File> {
  if (!userId || owner !== userId) throw new Error('No diagnostic account')
  window.dispatchEvent(new Event('h5:diagnostic-snapshot'))
  let expired = false
  const cancelled = () => expired || !!signal?.aborted || userId !== owner
  const prepare = async () => {
    await flushDiagnostics()
    if (cancelled()) throw new Error('Diagnostic export cancelled')
    const result = await runDiagnosticTask({ kind: 'export', userId, now: Date.now() }, cancelled)
    if (cancelled() || result.kind !== 'export') throw new Error('Diagnostic export cancelled')
    Object.assign(snapshot, result.snapshot)
    return result.file
  }
  let timeout: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => {
      expired = true
      reject(new Error('Diagnostic storage timeout'))
    }, 8000)
  })
  return Promise.race([prepare(), limit]).finally(() => clearTimeout(timeout))
}
