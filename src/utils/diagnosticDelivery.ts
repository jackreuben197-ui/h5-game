import { computed, ref, watch } from 'vue'
import { isTableActive, isTableRequested } from '@/bridge/channels/uiChannel'
import { useGameStore } from '@/stores/game'
import { pinia } from '@/stores/pinia'
import { postOssUploadLogApi } from '@/api/oss'
import { postMiscReportFeedbackQuestIonApi } from '@/api/misc'
import { DAY, diagnosticFile, flushDiagnostics, MAX_AGE, updateDelivery, type Delivery } from './tableDiagnostics'

const RETRY = 5 * 60000
const COOLDOWN = 30 * 60000
function nextDue(state: Delivery): number {
  if (state.pending && state.pending.snapshot.lastTime < Date.now() - MAX_AGE) delete state.pending
  if (state.incident && state.incident.time < Date.now() - MAX_AGE) delete state.incident
  // A failed second step already has a file, so resume it before taking another snapshot.
  const due = state.pending ? 0 : state.incident ? state.cooldown ?? 0 : state.dailyAt
  return Math.max(due, state.retryAt ?? 0, state.lease?.until ?? 0)
}

async function deliver(id: string, token: string, signal: AbortSignal): Promise<number> {
  const assertCurrent = () => {
    if (signal.aborted) throw new Error('Diagnostic delivery cancelled')
  }
  await flushDiagnostics()
  assertCurrent()
  const leaseId = Math.random().toString(36).slice(2)
  const claim = await updateDelivery(id, state => {
    const due = nextDue(state)
    if (due > Date.now()) return { due }
    state.lease = { id: leaseId, until: Date.now() + 120000 }
    return { due: 0, incidentTime: state.incident?.time ?? 0, pending: state.pending }
  })
  if (!('incidentTime' in claim)) return claim.due
  const assertLease = (state: Delivery) => {
    if (state.lease?.id !== leaseId) throw new Error('Diagnostic lease expired')
  }
  const options = {
    signal, authToken: token, timeout: 8000, suppressAuthRedirect: true,
    suppressBusinessToast: true, suppressErrorToast: true,
  }
  try {
    assertCurrent()
    let batch = claim.pending
    if (!batch) {
      const snapshot = { lastTime: 0, sequences: {} }
      const file = await diagnosticFile(id, snapshot, signal)
      assertCurrent()
      const form = new FormData()
      form.append('file', file)
      const upload = await postOssUploadLogApi(form, options)
      if (upload.code !== 0 || typeof upload.data !== 'string' || !upload.data.trim()) {
        throw new Error('Diagnostic upload failed')
      }
      const pending = { url: upload.data.trim(), snapshot, incidentTime: claim.incidentTime ?? 0 }
      await updateDelivery(id, state => {
        assertLease(state)
        state.pending = pending
      })
      batch = pending
    }
    assertCurrent()
    const { url, incidentTime, snapshot } = batch
    const title = incidentTime ? 'H5游戏日志(异常中断)' : 'H5游戏日志(每日)'
    const report = await postMiscReportFeedbackQuestIonApi({
      title, log_url: url, description: title,
    }, options)
    if (report.code !== 0) throw new Error('Diagnostic report failed')
    return await updateDelivery(id, state => {
      assertLease(state)
      if (incidentTime) {
        state.cooldown = Date.now() + COOLDOWN
        if (state.incident?.time === incidentTime) delete state.incident
      }
      // Both automatic paths include all retained events for this account.
      state.dailyAt = Date.now() + DAY
      delete state.pending
      delete state.lease
      delete state.retryAt
      return nextDue(state)
    }, snapshot)
  } catch {
    return updateDelivery(id, state => {
      assertLease(state)
      delete state.lease
      if (!signal.aborted) state.retryAt = Date.now() + RETRY
      return nextDue(state)
    })
  }
}

// One timer only while a confirmed real account is in a visible, online lobby.
export function setupDiagnosticDelivery(recovering: () => boolean = () => false): () => void {
  const game = useGameStore(pinia)
  const listeners = new AbortController()
  const options = { signal: listeners.signal }
  const foreground = ref(!document.hidden)
  const online = ref(navigator.onLine !== false)
  const eligible = computed(() => game.isRealUser && !!game.loginUserId &&
    !game.shouldSyncIdentity(game.sessionToken) && foreground.value && online.value &&
    !isTableActive.value && !isTableRequested.value && !recovering())
  window.addEventListener('online', () => { online.value = true }, options)
  window.addEventListener('offline', () => { online.value = false }, options)
  window.addEventListener('pagehide', () => { foreground.value = false }, options)
  const visibility = () => { foreground.value = !document.hidden }
  document.addEventListener('visibilitychange', visibility, options)
  window.addEventListener('pageshow', visibility, options)
  const stop = watch([eligible, () => game.loginUserId, () => game.sessionToken], ([ready, id, token], _, cleanup) => {
    if (!ready) return
    const run = new AbortController()
    const check = async () => {
      if (run.signal.aborted) return
      const due = await deliver(id, token, run.signal).catch(() => Date.now() + RETRY)
      if (!run.signal.aborted) timer = setTimeout(check, Math.max(5000, Math.min(DAY, due - Date.now())))
    }
    let timer = setTimeout(check, 5000)
    cleanup(() => { clearTimeout(timer); run.abort() })
  }, { immediate: true, flush: 'sync' })
  return () => { stop(); listeners.abort() }
}
