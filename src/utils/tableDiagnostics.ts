// Fixed events and numeric measurements, with validated network labels only. Never persist logger arguments,
// URLs, packet bodies, exception text or account credentials.
const STORE = 'events'
const MAX_ROWS = 20000
export const DAY = 24 * 60 * 60 * 1000
export const MAX_AGE = DAY * 2
const PAGE = 256
const DELIVERY = 'delivery'
export interface LogSnapshot {
  lastTime: number
  sequences: Record<string, number>
}
export interface Delivery {
  dailyAt: number
  // Only used by local capacity pruning. Never schedules a delivery.
  protectedWindow?: { time: number, from: number }
  // Legacy persisted fields, retired on the next scheduler check.
  incident?: { time: number, from: number }
  cooldown?: number
  retryAt?: number
  lease?: { id: string, until: number }
  pending?: { url: string, snapshot: LogSnapshot, incidentTime?: number }
}
const MAX_PENDING = 24
let session = ''
let sequence = 0

export type DxEvent = 'dx.deal' | 'dx.winner' | 'dx.clear' | 'dx.cards' | 'dx.payout' | 'dx.sample' | 'dx.release'
  | 'dx.resources' | 'dx.scene' | 'dx.board' | 'dx.bet' | 'dx.fold' | 'dx.collect'
  | 'dx.cancel' | 'dx.asset' | 'dx.load' | 'dx.sound' | 'dx.build'
type NetworkEvent = 'net.host' | 'api.sample' | 'api.issue' | 'ws.rtt' | 'ws.backlog' | 'ws.connect' | 'ws.high' | 'net.action' | 'net.render' | 'ui.pause'
type EventName = DxEvent | NetworkEvent | 'stall' | 'table.interrupted' | 'boot' | 'table.enter' | 'table.exit' | 'deal' | 'winner' | 'clear'
  | 'scene.start' | 'scene.step' | 'scene.failed' | 'scene.bridge' | 'scene.blocked'
  | 'screen.fault' | 'screen.recovered' | 'screen.sample' | 'table.orphan' | 'table.last' | 'restart'
  | 'ws.sample' | 'ws.slow' | 'log.health' | 'dom.sample' | 'stack' | 'table.request'
  | 'ws.open' | 'ws.close' | 'ws.error' | 'ws.retry' | 'ws.restored' | 'ws.failed'
  | 'visible' | 'hidden' | 'pagehide' | 'pageshow' | 'offline' | 'online' | 'sample'
  | 'error' | 'rejection' | 'resource' | 'contextlost' | 'contextrestored' | 'mount.failed'

type Row = {
  owner: string
  time: number
  session: string
  seq: number
  event: EventName
  values: number[]
  host?: string
  route?: string
}

let connection: Promise<IDBDatabase> | undefined
function openLog(): Promise<IDBDatabase> {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('h5-table-diagnostics', 2)
      request.onupgradeneeded = e => {
        const db = request.result
        const store = e.oldVersion === 0
          ? db.createObjectStore(STORE, { keyPath: ['time', 'session', 'seq'] })
          : request.transaction!.objectStore(STORE)
        if (e.oldVersion === 0) store.createIndex('account', ['owner', 'time'])
        store.createIndex('ordered', ['owner', 'time', 'session', 'seq'])
        db.createObjectStore(DELIVERY)
      }
      request.onerror = () => reject(request.error)
      request.onblocked = () => reject(new Error('Diagnostic storage blocked'))
      request.onsuccess = () => {
        const db = request.result
        db.onclose = () => { connection = undefined }
        db.onversionchange = () => { db.close(); connection = undefined }
        resolve(db)
      }
    })
  }
  return connection
}

// Serialize delivery state across tabs. The lease and acknowledged rows change atomically.
export async function updateDelivery<T>(id: string, edit: (state: Delivery) => T, confirmed?: LogSnapshot): Promise<T> {
  const db = await openLog()
  return new Promise((resolve, reject) => {
    const tx = db.transaction(confirmed ? [DELIVERY, STORE] : DELIVERY, 'readwrite')
    const states = tx.objectStore(DELIVERY)
    const read = states.get(id)
    let result: T
    tx.oncomplete = () => resolve(result)
    tx.onabort = () => reject(tx.error ?? new Error('Log delivery aborted'))
    read.onsuccess = () => {
      const state: Delivery = read.result ?? { dailyAt: Date.now() + DAY }
      try {
        result = edit(state)
        states.put(state, id)
        if (confirmed) deleteSnapshot(tx.objectStore(STORE), id, confirmed)
      } catch { tx.abort() }
    }
  })
}

// Protect recent pre-interruption rows during capacity pruning, never beyond the age/count cap.
function prune(store: IDBObjectStore, overflow: number) {
  const states = store.transaction.objectStore(DELIVERY)
  const cache = new Map<string, Delivery['protectedWindow']>()
  const request = store.openCursor()
  const required = overflow
  let deleted = 0
  request.onsuccess = () => {
    const cursor = request.result
    if (!cursor) {
      if (deleted < required) {
        overflow = required - deleted
        const oldest = store.openKeyCursor()
        oldest.onsuccess = () => {
          const row = oldest.result
          if (!row || overflow <= 0) return
          store.delete(row.primaryKey)
          if (--overflow > 0) row.continue()
        }
      }
      return
    }
    const row: Row = cursor.value
    const step = () => {
      const incident = cache.get(row.owner)
      if (incident && row.time >= incident.from && row.time <= incident.time) {
        // Amortize scanning a protected window without discarding extra protected rows.
        overflow = Math.max(overflow, 128 - deleted)
      } else {
        cursor.delete()
        deleted++
        overflow--
      }
      if (overflow > 0) cursor.continue()
    }
    if (cache.has(row.owner)) return step()
    const state = states.get(row.owner)
    state.onsuccess = () => { cache.set(row.owner, state.result?.protectedWindow ?? state.result?.incident); step() }
  }
}

// Prune in the same transaction as the insert, including across multiple tabs.
async function append(rows: Row[]): Promise<void> {
  const db = await openLog()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE, DELIVERY], 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    const store = tx.objectStore(STORE)
    store.delete(IDBKeyRange.upperBound([Date.now() - MAX_AGE]))
    for (const row of rows) {
      store.put(row)
      if (!['table.interrupted', 'table.orphan', 'screen.fault', 'boot'].includes(row.event)) continue
      const states = tx.objectStore(DELIVERY)
      const request = states.get(row.owner)
      request.onsuccess = () => {
        if (row.event === 'boot') {
          // Upgrade existing 48h logs without restarting their daily delivery window.
          if (!request.result) {
            const oldest = store.index('account').getKey(IDBKeyRange.bound([row.owner, row.time - MAX_AGE], [row.owner, row.time]))
            oldest.onsuccess = () => {
              const first = oldest.result as [number, string, number] | undefined
              states.put({ dailyAt: (first?.[0] ?? row.time) + DAY }, row.owner)
            }
          }
          return
        }
        const state: Delivery = request.result ?? { dailyAt: row.time + DAY }
        const lastCheckpoint = row.event === 'screen.fault' ? row.time : row.time - row.values[0]
        state.protectedWindow = { time: row.time, from: lastCheckpoint - 15 * 60000 }
        states.put(state, row.owner)
      }
    }
    const count = store.count()
    count.onsuccess = () => {
      if (count.result > MAX_ROWS) prune(store, count.result - MAX_ROWS)
    }
  })
}

let owner = ''
// Startup may finish before configReady restores the first real account.
// Never queue other events, nor carry measurements across sign-out.
const earlyScene: Pick<Row, 'event' | 'values' | 'time'>[] = []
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

function flush(): void {
  if (writing || !pending.length) return
  clearTimeout(timer)
  timer = undefined
  immediate = false
  const batch = pending
  pending = []
  const start = performance.now()
  const account = owner
  writing = append(batch).catch(() => {
    if (account === owner) failedRows += batch.filter(row => row.owner === account).length
    // Unavailable storage or quota failure must never block gameplay.
    connection = undefined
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

function appendEvent(event: EventName, values: number[], host?: string, route?: string, time = Date.now()) {
  if (!owner) {
    if (!session && event.startsWith('scene.') && earlyScene.length < 12)
      earlyScene.push({ event, values, time })
    return
  }
  if (['error', 'rejection', 'resource', 'ws.error', 'stack', 'dx.asset', 'ws.slow'].includes(event)) {
    if (time - (lastFault.get(event) ?? 0) < 2000) return
    lastFault.set(event, time)
  }
  if (pending.length >= MAX_PENDING && pending.shift()?.owner === owner) droppedRows++
  peakQueue = Math.max(peakQueue, pending.length + 1)
  pending.push({
    owner, time, session, seq: ++sequence, event,
    ...(host && { host }), ...(route && { route }),
    values: values.slice(0, event === 'api.sample' ? 12 : 10).map(n => Number.isSafeInteger(n) ? n : 0),
  })
  if (event === 'deal' || event === 'winner' || event === 'clear' || event === 'pagehide'
    || event === 'hidden' || event === 'boot' || event === 'error' || event === 'rejection'
    || event === 'mount.failed' || event === 'ws.close' || event === 'sample'
    || event === 'scene.failed' || event === 'scene.blocked'
    || event === 'table.enter' || event === 'table.exit' || event === 'contextlost'
    || (event.startsWith('dx.') && !['dx.bet', 'dx.fold', 'dx.sound'].includes(event))
    || event === 'stall' || event === 'table.interrupted'
    || event === 'screen.fault' || event === 'table.orphan' || event === 'table.last'
    || pending.length >= MAX_PENDING) {
    immediate = true
    flush()
  } else if (!timer) {
    timer = setTimeout(() => { immediate = true; flush() }, 1500)
  }
}

export function setDiagnosticAccount(userId: string): void {
  if (owner === userId) return
  owner = userId
  lastFault.clear()
  failedRows = droppedRows = slowestWrite = peakQueue = 0
  if (!owner) return
  session = Math.random().toString(36).slice(2, 12)
  sequence = 0
  for (const row of earlyScene.splice(0)) appendEvent(row.event, row.values, undefined, undefined, row.time)
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone
  const os = /(?:iPhone OS |CPU OS |Android )(\d+)[._](\d+)/.exec(navigator.userAgent)
  logTableEvent('boot', Number(Boolean(standalone)), Number(nav?.type === 'reload'),
    screen.width, screen.height, /iPhone|iPad/.test(navigator.userAgent) ? 1 : /Android/.test(navigator.userAgent) ? 2 : 0,
    Number(os?.[1]), Number(os?.[2]), new Date().getTimezoneOffset(),
    typeof __APP_INFO__ === 'undefined' ? 0 : Date.parse(__APP_INFO__.lastBuildTime))
}

// Use the same transaction for the whole snapshot, but only stringify one page at a time.
function deleteSnapshot(store: IDBObjectStore, id: string, snapshot: LogSnapshot): void {
  const end = [id, snapshot.lastTime, []]
  const remove = (start: IDBValidKey[], exclusive = false) => {
    const keys = store.index('ordered').getAllKeys(IDBKeyRange.bound(start, end, exclusive), PAGE)
    keys.onsuccess = () => {
      const batch = keys.result as [number, string, number][]
      for (const key of batch) {
        if (key[2] <= snapshot.sequences[key[1]]) store.delete(key)
      }
      if (batch.length === PAGE) remove([id, ...batch[batch.length - 1]], true)
    }
  }
  remove([id])
}

export async function flushDiagnostics() {
  await writing
  flush()
  await writing
}

async function readRows(userId: string, snapshot: LogSnapshot, signal?: AbortSignal): Promise<Blob> {
  if (!userId || owner !== userId) throw new Error('No diagnostic account')
  if (typeof window !== 'undefined') window.dispatchEvent(new Event('h5:diagnostic-snapshot'))
  await flushDiagnostics()
  const db = await openLog()
  return new Promise<Blob>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const index = tx.objectStore(STORE).index('ordered')
    const parts: Blob[] = []
    const now = Date.now()
    const read = (start: IDBValidKey[], exclusive = false) => {
      if (signal?.aborted || userId !== owner) { tx.abort(); return }
      const request = index.getAll(IDBKeyRange.bound(start, [userId, now, []], exclusive), PAGE)
      request.onsuccess = () => {
        const batch: Row[] = request.result
        if (!batch.length) return
        const lines = batch.map(({ time, session, seq, event, values, host, route }) => {
          snapshot.sequences[session] = Math.max(snapshot.sequences[session] ?? 0, seq)
          return JSON.stringify({ time, session, seq, event, values, host, route }) + '\n'
        })
        parts.push(new Blob([lines.join('')]))
        const last = batch[batch.length - 1]
        snapshot.lastTime = last.time
        if (batch.length === PAGE) read([userId, last.time, last.session, last.seq], true)
      }
    }
    tx.onabort = () => reject(tx.error ?? new Error('Log read cancelled'))
    tx.oncomplete = () => {
      if (!parts.length || owner !== userId) reject(new Error('No diagnostic data'))
      else resolve(new Blob(parts, { type: 'text/plain' }))
    }
    read([userId, now - MAX_AGE])
  })
}

export async function diagnosticFile(userId: string, snapshot: LogSnapshot = { lastTime: 0, sequences: {} }, signal?: AbortSignal): Promise<File> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error('Diagnostic storage timeout')), 8000)
  })
  const log = await Promise.race([readRows(userId, snapshot, signal), limit]).finally(() => clearTimeout(timeout))
  const name = 'h5-dx-v1-' + Date.now()
  if (typeof CompressionStream === 'undefined') {
    return new File([log], name + '.txt', { type: 'text/plain' })
  }
  const stream = log.stream().pipeThrough(new CompressionStream('gzip'))
  return new File([await new Response(stream).blob()], name + '.gz', { type: 'application/gzip' })
}
