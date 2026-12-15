// Only fixed event names and bounded numeric measurements. Never persist logger arguments,
// URLs, packet bodies, exception text or account credentials.
const STORE = 'events'
const MAX_ROWS = 1200
const MAX_AGE = 48 * 60 * 60 * 1000
const MAX_PENDING = 24
let session = ''
let sequence = 0

type EventName = 'boot' | 'table.enter' | 'table.exit' | 'deal' | 'winner' | 'clear'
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
}

let connection: Promise<IDBDatabase> | undefined
function openLog(): Promise<IDBDatabase> {
  if (!connection) {
    connection = new Promise<IDBDatabase>((resolve, reject) => {
      const request = indexedDB.open('h5-table-diagnostics', 1)
      request.onupgradeneeded = () => {
        const store = request.result.createObjectStore(STORE, { keyPath: ['time', 'session', 'seq'] })
        store.createIndex('account', ['owner', 'time'])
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

// Prune in the same transaction as the insert, including across multiple tabs.
async function append(rows: Row[]): Promise<void> {
  const db = await openLog()
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readwrite')
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error)
    const store = tx.objectStore(STORE)
    store.delete(IDBKeyRange.upperBound([Date.now() - MAX_AGE]))
    for (const row of rows) store.put(row)
    const count = store.count()
    count.onsuccess = () => {
      if (count.result <= MAX_ROWS) return
      const oldest = store.openKeyCursor(null, 'prev')
      let advanced = false
      oldest.onsuccess = () => {
        const cursor = oldest.result
        if (!cursor) return
        if (!advanced) {
          advanced = true
          cursor.advance(MAX_ROWS)
        } else {
          store.delete(IDBKeyRange.upperBound(cursor.key))
        }
      }
    }
  })
}

let owner = ''
let pending: Row[] = []
let writing: Promise<void> | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let immediate = false
const lastFault = new Map<EventName, number>()

function flush(): void {
  if (writing || !pending.length) return
  clearTimeout(timer)
  timer = undefined
  immediate = false
  const batch = pending
  pending = []
  writing = append(batch).catch(() => {
    // Unavailable storage or quota failure must never block gameplay.
    connection = undefined
  }).finally(() => {
    writing = undefined
    if (immediate) flush()
  })
}

export function logTableEvent(event: EventName, ...values: number[]): void {
  if (!owner) return
  const time = Date.now()
  if (event === 'error' || event === 'rejection' || event === 'resource' || event === 'ws.error') {
    if (time - (lastFault.get(event) ?? 0) < 2000) return
    lastFault.set(event, time)
  }
  if (pending.length >= MAX_PENDING) pending.shift()
  pending.push({
    owner, time, session, seq: ++sequence, event,
    values: values.slice(0, 9).map(n => Number.isSafeInteger(n) ? n : 0),
  })
  if (event === 'deal' || event === 'winner' || event === 'clear' || event === 'pagehide'
    || event === 'hidden' || event === 'boot' || event === 'error' || event === 'rejection'
    || event === 'mount.failed' || event === 'ws.close' || event === 'sample'
    || event === 'table.enter' || event === 'table.exit' || event === 'contextlost'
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
  if (!owner) return
  session = Math.random().toString(36).slice(2, 12)
  sequence = 0
  const nav = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
  const standalone = window.matchMedia?.('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone
  const os = /(?:iPhone OS |CPU OS |Android )(\d+)[._](\d+)/.exec(navigator.userAgent)
  logTableEvent('boot', Number(Boolean(standalone)), Number(nav?.type === 'reload'),
    screen.width, screen.height, /iPhone|iPad/.test(navigator.userAgent) ? 1 : /Android/.test(navigator.userAgent) ? 2 : 0,
    Number(os?.[1]), Number(os?.[2]), new Date().getTimezoneOffset(),
    typeof __APP_INFO__ === 'undefined' ? 0 : Date.parse(__APP_INFO__.lastBuildTime))
}

async function readRows(userId: string): Promise<Blob> {
  if (!userId || owner !== userId) throw new Error('No diagnostic account')
  await writing
  flush()
  await writing
  const db = await openLog()
  return new Promise<Blob>((resolve, reject) => {
    const tx = db.transaction(STORE, 'readonly')
    const range = IDBKeyRange.bound([userId, Date.now() - MAX_AGE], [userId, Date.now()])
    const request = tx.objectStore(STORE).index('account').openCursor(range)
    const lines: string[] = []
    tx.onabort = () => reject(tx.error)
    request.onsuccess = () => {
      const cursor = request.result
      if (!cursor) return
      const { time, session, seq, event, values } = cursor.value as Row
      lines.push(JSON.stringify({ time, session, seq, event, values }) + '\n')
      cursor.continue()
    }
    tx.oncomplete = () => {
      if (!lines.length || owner !== userId) reject(new Error('No diagnostic data'))
      else resolve(new Blob(lines, { type: 'text/plain' }))
    }
  })
}

export async function diagnosticFile(userId: string): Promise<File> {
  let timeout: ReturnType<typeof setTimeout> | undefined
  const limit = new Promise<never>((_, reject) => {
    timeout = setTimeout(() => reject(new Error('Diagnostic storage timeout')), 8000)
  })
  const log = await Promise.race([readRows(userId), limit]).finally(() => clearTimeout(timeout))
  const name = 'h5-dx-v1-' + Date.now()
  if (typeof CompressionStream === 'undefined') {
    // Same plain text fallback as Unity SendTxt.
    return new File([log], name + '.txt', { type: 'text/plain' })
  }
  const stream = log.stream().pipeThrough(new CompressionStream('gzip'))
  return new File([await new Response(stream).blob()], name + '.gz', { type: 'application/gzip' })
}
