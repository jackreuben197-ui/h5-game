import { logTableEvent, MAX_AGE } from './tableDiagnostics'

// Markers hold only numeric counters. The document nonce prevents one tab from
// erasing another tab's live checkpoint. Keep both legacy formats readable.
const nonce = Math.floor(Math.random() * 0x7fffffff) + 1
const prefix = 'h5-table-guard:'
const tabKey = (id: string) => 'h5-table-active:' + id
const diskKey = (id: string, n: number) => prefix + id + ':' + n

function numbers(raw: string | null): number[] | undefined {
  if (!raw || raw.length > 300) return
  try {
    const a = JSON.parse(raw)
    if (Array.isArray(a) && a.every(n => Number.isSafeInteger(n) && n >= 0)) return a
  } catch { /* Unreadable marker. */ }
}

const withNonce = (a: number[]) => a.length === 12 || a.length === 22

export function saveCheckpoint(id: string, counters?: number[]) {
  const raw = counters && JSON.stringify([Date.now(), ...counters, nonce])
  try {
    if (raw) sessionStorage.setItem(tabKey(id), raw)
    else sessionStorage.removeItem(tabKey(id))
  } catch { /* Storage is optional. */ }
  try {
    if (raw) localStorage.setItem(diskKey(id, nonce), raw)
    else localStorage.removeItem(diskKey(id, nonce))
  } catch { /* Keep the tab marker if local storage is unavailable. */ }
}

function recordRestart(id: string, reason: number) {
  try {
    const key = 'h5-table-restarts:' + id
    const [last = 0, count = 0] = numbers(localStorage.getItem(key)) ?? []
    const gap = Date.now() - last
    const total = gap >= 0 && gap <= 300000 ? Math.min(100, count + 1) : 1
    localStorage.setItem(key, JSON.stringify([Date.now(), total]))
    logTableEvent('restart', reason, total, total === 1 ? 0 : gap)
  } catch { /* No persistent storage. */ }
}

export function recoverTable(id: string, checking: (value: boolean) => void): () => void {
  let found = false
  function report(a: number[], sameTab: boolean) {
    const gap = Date.now() - a[0]
    if ((a.length !== 4 && !withNonce(a)) || gap < 0 || gap >= MAX_AGE ||
      a[1] > 604800 || a[2] > 100000 || a[3] > 1) return
    if (withNonce(a)) logTableEvent('table.last', ...a.slice(1, 11))
    if (a.length === 22) logTableEvent('table.context', ...a.slice(11, 21))
    if (sameTab || !a[3]) {
      logTableEvent(sameTab ? 'table.interrupted' : 'table.orphan', gap, a[1], a[2], a[3])
      if (!a[3]) recordRestart(id, sameTab ? 1 : 2)
    }
    found = true
  }
  try {
    const a = numbers(sessionStorage.getItem(tabKey(id)))
    sessionStorage.removeItem(tabKey(id))
    if (a) {
      report(a, true)
      if (withNonce(a)) localStorage.removeItem(diskKey(id, a[a.length - 1]))
    }
  } catch { /* A new process may lose tab storage. */ }

  // With no tab continuity this is only a weak signal. Wait for other tabs
  // to refresh their own markers before reporting the most recent stale one.
  let candidate: { key: string, raw: string, data: number[] } | undefined
  try {
    for (let i = localStorage.length - 1; i >= 0; i--) {
      const key = localStorage.key(i)
      if (!key?.startsWith(prefix)) continue
      const raw = localStorage.getItem(key)
      const a = numbers(raw)
      if (!a || !withNonce(a) || Date.now() - a[0] >= MAX_AGE) {
        localStorage.removeItem(key)
        continue
      }
      const other = a[a.length - 1]
      if (!raw || key !== diskKey(id, other) || other === nonce || a[3]) continue
      if (!candidate || a[0] > candidate.data[0]) candidate = { key, raw, data: a }
    }
  } catch { /* No persistent storage. */ }
  const navigation = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined
  if (!found && !candidate && navigation?.type === 'reload') recordRestart(id, 0)
  if (found || !candidate) return () => {}
  const prior = candidate
  // Do not let a due daily upload consume the preceding session before classification.
  checking(true)
  const timer = setTimeout(() => {
    try {
      if (localStorage.getItem(prior.key) !== prior.raw) return
      localStorage.removeItem(prior.key)
      report(prior.data, false)
    } catch { /* Another document may already have consumed it. */ }
    finally { checking(false) }
  }, 16000)
  return () => { clearTimeout(timer); checking(false) }
}
