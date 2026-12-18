import { runStorage, type StorageTask } from './diagnosticStorage'

self.onmessage = async ({ data }: MessageEvent<{ id: number, task: StorageTask }>) => {
  const { id, task } = data
  try {
    self.postMessage({ id, result: await runStorage(task) })
  } catch {
    self.postMessage({ id, failed: true })
  }
}
