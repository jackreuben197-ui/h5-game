import type { Row } from './tableDiagnostics'
const STORE = 'events'
const MAX_ROWS = 20000
export const DAY = 24 * 60 * 60 * 1000
export const MAX_AGE = DAY * 2
const PAGE = 256
const DELIVERY = 'delivery'
const priority = { interrupted: 4, orphan: 3, render: 2, network: 1 }
type AlertKind = keyof typeof priority

function classify(row: Row): AlertKind | undefined {
  if (row.event === 'screen.persistent') return 'render'
  if (row.event === 'ws.failed' && [1, 2].includes(row.values[0])) return 'network'
  if (row.values[3] !== 0) return
  if (row.event === 'table.interrupted') return 'interrupted'
  if (row.event === 'table.orphan') return 'orphan'
}
export interface LogSnapshot {
  lastTime: number
  sequences: Record<string, number>
}
export interface Delivery {
  dailyAt: number
  // Only a fresh account can advance its first daily deadline. Older records
  // lack an attempt timestamp, so always respect their existing deadline.
  firstWindow?: boolean
  alert?: Pick<Row, 'time' | 'session' | 'seq'> & { kind?: AlertKind }
  recovered?: Array<[number, number]>
  localRetryAt?: number
  protectedWindow?: { time: number, from: number }
  lease?: { id: string, until: number }
  // Legacy persisted fields, retired on the next scheduler check.
  incident?: { time: number, from: number }
  cooldown?: number
  retryAt?: number
  pending?: { url: string, snapshot: LogSnapshot, incidentTime?: number }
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
      request.onerror = () => { connection = undefined; reject(request.error) }
      request.onblocked = () => { connection = undefined; reject(new Error('Diagnostic storage blocked')) }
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
      const state: Delivery = read.result ?? { dailyAt: Date.now() + DAY, firstWindow: true }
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
let nextCleanup = 0
async function append(rows: Row[], now: number): Promise<void> {
  const db = await openLog()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction([STORE, DELIVERY], 'readwrite')
    const cleanup = now >= nextCleanup || rows.some(row => row.event === 'boot')
    tx.oncomplete = () => {
      if (cleanup) nextCleanup = now + 10 * 60000
      resolve()
    }
    tx.onabort = () => reject(tx.error)
    const store = tx.objectStore(STORE)
    if (cleanup) store.delete(IDBKeyRange.upperBound([now - MAX_AGE]))
    const updates = new Map<string, Row[]>()
    for (const row of rows) {
      store.put(row)
      if (row.event !== 'boot' && !classify(row)) continue
      const group = updates.get(row.owner) ?? []
      group.push(row)
      updates.set(row.owner, group)
    }
    // A boot and a recovered checkpoint can be flushed in one batch. Merge
    // them before writing so a late boot lookup cannot overwrite the alert.
    for (const [owner, events] of updates) {
      const states = tx.objectStore(DELIVERY)
      const request = states.get(owner)
      const save = (state: Delivery) => {
        for (const row of events) {
          const kind = classify(row)
          if (!kind) continue
          const prior = state.alert
          if (prior?.kind && prior.time >= now - MAX_AGE &&
            (priority[prior.kind] > priority[kind] || (prior.kind === kind && prior.time > row.time))) continue
          const lastCheckpoint = kind === 'orphan' || kind === 'interrupted' ? row.time - row.values[0] : row.time
          state.protectedWindow = { time: row.time, from: lastCheckpoint - 15 * 60000 }
          state.alert = { time: row.time, session: row.session, seq: row.seq, kind }
        }
        states.put(state, owner)
      }
      request.onsuccess = () => {
        if (request.result) return save(request.result)
        const oldest = store.index('account').getKey(IDBKeyRange.bound([owner, now - MAX_AGE], [owner, now]))
        oldest.onsuccess = () => {
          const first = oldest.result as [number, string, number] | undefined
          save({ dailyAt: (first?.[0] ?? now) + DAY, firstWindow: true })
        }
      }
    }
    const count = store.count()
    count.onsuccess = () => {
      if (count.result > MAX_ROWS) prune(store, count.result - MAX_ROWS)
    }
  })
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

async function readRows(userId: string, now: number, snapshot: LogSnapshot, cancelled: () => boolean): Promise<Blob> {
  const db = await openLog()
  return new Promise<Blob>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const index = tx.objectStore(STORE).index('ordered')
    const parts: Blob[] = []
    const read = (start: IDBValidKey[], exclusive = false) => {
      if (cancelled()) { tx.abort(); return }
      const request = index.getAll(IDBKeyRange.bound(start, [userId, now, []], exclusive), PAGE)
      request.onsuccess = () => {
        const batch: Row[] = request.result
        if (!batch.length) return
        const lines = batch.map(({ time, session, seq, event, values, host, route, asset }) => {
          snapshot.sequences[session] = Math.max(snapshot.sequences[session] ?? 0, seq)
          return JSON.stringify({ time, session, seq, event, values, host, route, asset }) + '\n'
        })
        parts.push(new Blob([lines.join('')]))
        const last = batch[batch.length - 1]
        snapshot.lastTime = last.time
        if (batch.length === PAGE) read([userId, last.time, last.session, last.seq], true)
      }
    }
    tx.onabort = () => reject(tx.error ?? new Error('Log read cancelled'))
    tx.oncomplete = () => {
      if (!parts.length || cancelled()) reject(new Error('No diagnostic data'))
      else resolve(new Blob(parts, { type: 'text/plain' }))
    }
    read([userId, now - MAX_AGE])
  })
}

// Use the caller's clock for both retention and the export cutoff, even across worker startup.
export type StorageTask = { kind: 'append', rows: Row[], now: number } | { kind: 'export', userId: string, now: number }

export async function runStorage(task: StorageTask, cancelled: () => boolean = () => false) {
  if (task.kind === 'append') {
    await append(task.rows, task.now)
    const bytes = new TextEncoder().encode(JSON.stringify(task.rows)).length
    return { kind: 'append' as const, bytes }
  }
  const snapshot: LogSnapshot = { lastTime: 0, sequences: {} }
  const log = await readRows(task.userId, task.now, snapshot, cancelled)
  if (cancelled()) throw new Error('Diagnostic export cancelled')
  const name = 'h5-dx-v1-' + task.now
  const file = typeof CompressionStream === 'undefined'
    ? new File([log], name + '.txt', { type: 'text/plain' })
    : new File([await new Response(log.stream().pipeThrough(new CompressionStream('gzip'))).blob()],
      name + '.gz', { type: 'application/gzip' })
  return { kind: 'export' as const, file, snapshot }
}
