// Only aggregate sizes, never retain keys, values or addresses. No Storage prototype patch.
import { ENABLE_CRASH_DIAGNOSTICS } from './crashDiagnosticsFlag.ts'

export const StoreGroup = {
  Settings: 1, Matches: 2, Persisted: 3, TabGuard: 4, DiskGuard: 5, Rooms: 6, Logs: 7,
} as const
type StoreGroup = typeof StoreGroup[keyof typeof StoreGroup]
type Counter = { attempts: number; bytes: number; maxMs: number; errors: number }
let counters: Map<number, Counter> | undefined
let since = 0

export function resetIO(active: boolean) {
  counters = active ? new Map() : undefined
  since = active ? performance.now() : 0
}

export function countIO(group: number, bytes: number, ms: number, failed = false) {
  if (!counters) return
  const stat = counters.get(group) ?? { attempts: 0, bytes: 0, maxMs: 0, errors: 0 }
  stat.attempts++
  if (failed) stat.errors++
  else stat.bytes += bytes
  stat.maxMs = Math.max(stat.maxMs, Math.round(ms))
  counters.set(group, stat)
}

export function drainIO(emit: (...values: number[]) => void) {
  if (!counters) return
  const now = performance.now()
  const batch = counters
  counters = new Map()
  const duration = Math.max(1, Math.round(now - since))
  since = now
  for (const [group, s] of batch) emit(group, s.attempts, s.bytes, s.maxMs, s.errors, duration)
}

// Serialized Web Storage string size in UTF-16. IDB uses the existing UTF-8 payload accounting.
export function storeString(store: Storage, key: string, value: string, group: StoreGroup) {
  if (!ENABLE_CRASH_DIAGNOSTICS || !counters) return store.setItem(key, value)
  const start = performance.now()
  let failed = true
  try {
    store.setItem(key, value)
    failed = false
  } finally {
    countIO(group, value.length * 2, performance.now() - start, failed)
  }
}
