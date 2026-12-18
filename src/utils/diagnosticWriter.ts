import { runStorage, type StorageTask } from './diagnosticStorage'
import { storageStats } from './lobbyStorage'

type Result = Awaited<ReturnType<typeof runStorage>>
let worker: Worker | undefined
let disabled = false
let serial = 0
const requests = new Map<number, (result?: Result) => void>()

function disableWorker() {
  disabled = true
  worker?.terminate()
  worker = undefined
  for (const finish of requests.values()) finish()
}

// The caller keeps each batch until the transaction completes. If worker startup,
// storage or messaging fails, replay with identical primary keys on the main thread.
export async function runDiagnosticTask(task: StorageTask, cancelled: () => boolean = () => false): Promise<Result> {
  // Respect the document's storage restrictions even if a worker has its own IDB getter.
  if (!globalThis.indexedDB) throw new Error('Diagnostic storage unavailable')
  if (!disabled && typeof Worker !== 'undefined') {
    try {
      if (!worker) {
        worker = new Worker(new URL('./diagnosticWorker.ts', import.meta.url), { type: 'module' })
        worker.onerror = event => { event.preventDefault(); disableWorker() }
        worker.onmessageerror = disableWorker
        worker.onmessage = ({ data }) => {
          if (data.failed) disableWorker()
          else requests.get(data.id)?.(data.result)
        }
      }
      const result = await new Promise<Result | undefined>((resolve) => {
        const id = ++serial
        const timer = setTimeout(disableWorker, task.kind === 'append' ? 3000 : 6000)
        requests.set(id, value => {
          clearTimeout(timer)
          requests.delete(id)
          resolve(value)
        })
        try { worker!.postMessage({ id, task }) } catch { disableWorker() }
      })
      if (result) return result
    } catch {
      disableWorker()
    }
  }
  if (cancelled()) throw new Error('Diagnostic task cancelled')
  storageStats.fallback++
  return runStorage(task, cancelled)
}
