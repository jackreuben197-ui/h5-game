// A single outstanding job per cache. No payloads, tokens or IDs in telemetry.
type Job = 'rooms' | 'matches' | 'membership' | 'sort'
const pending = new Map<Job, () => void>()
let paused = false
export function lobbyPaused() { return paused }
export function deferLobbyJob(key: Job, job: () => void) {
  if (!paused) return false
  pending.set(key, job)
  return true
}
export function cancelLobbyJob(key: Job) { pending.delete(key) }
export function pauseLobbyStorage(next: boolean) {
  if (paused === next) return
  paused = next
  if (next) return
  const jobs = [...pending.values()]
  pending.clear()
  // Finish the bridge transition before resuming; every job rechecks scope and pause state.
  for (const job of jobs) queueMicrotask(job)
}

function empty() {
  return { notifications: 0, batches: 0, rooms: 0, bytes: 0, maxMs: 0, matches: 0, failures: 0,
    deferred: 0, logBatches: 0, logRows: 0, logBytes: 0, logMs: 0, fallback: 0 }
}
export let storageStats = empty()
export function takeStorageStats() {
  const previous = storageStats
  storageStats = empty()
  return previous
}
