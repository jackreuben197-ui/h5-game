import { computed, ref, watch } from 'vue'
import { isTableActive, isTableRequested } from '@/bridge/channels/uiChannel'
import { useGameStore } from '@/stores/game'
import { pinia } from '@/stores/pinia'
import { postOssUploadLogApi } from '@/api/oss'
import { postMiscReportFeedbackQuestIonApi } from '@/api/misc'
import { DAY, diagnosticFile, flushDiagnostics, MAX_AGE, updateDelivery, type Delivery, type LogSnapshot } from './tableDiagnostics'

const LOCAL_RETRY = 5 * 60000
const titles = {
  interrupted: 'H5游戏日志(异常中断)',
  orphan: 'H5游戏日志(跨窗口残留)',
  network: 'H5游戏日志(网络异常)',
  render: 'H5游戏日志(渲染异常)',
}
function nextDue(state: Delivery): number {
  // Old clients may have transferred a file without confirming it. Preserve
  // its local rows and wait for the shared window before taking a fresh snapshot.
  if (state.incident) {
    state.protectedWindow ??= state.incident
    delete state.incident
  }
  delete state.cooldown
  if (state.pending || state.retryAt) {
    // The previous scheduler saved a retry deadline five minutes after failure.
    const priorAttempt = Math.max(state.pending?.snapshot.lastTime ?? 0, (state.retryAt ?? 0) - 5 * 60000)
    state.dailyAt = Math.max(state.dailyAt, priorAttempt + DAY)
    delete state.firstWindow
    delete state.pending
    delete state.retryAt
  }
  if (state.alert && state.alert.time < Date.now() - MAX_AGE) delete state.alert
  if (state.protectedWindow && state.protectedWindow.time < Date.now() - MAX_AGE) delete state.protectedWindow
  const due = state.firstWindow && state.alert ? 0 : state.dailyAt
  return Math.max(due, state.localRetryAt ?? 0, state.lease?.until ?? 0)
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
    return { due: 0, alert: state.alert }
  })
  if (!('alert' in claim)) return claim.due
  const assertLease = (state: Delivery) => {
    if (state.lease?.id !== leaseId) throw new Error('Diagnostic lease expired')
  }
  const options = {
    signal, authToken: token, timeout: 8000, suppressAuthRedirect: true,
    suppressBusinessToast: true, suppressErrorToast: true,
  }
  try {
    assertCurrent()
    const snapshot: LogSnapshot = { lastTime: 0, sequences: {} }
    const file = await diagnosticFile(id, snapshot, signal)
    assertCurrent()
    const form = new FormData()
    form.append('file', file)
    // Reserve before the first network request, including ambiguous timeouts
    // and tab termination. A second tab must never spend the same quota.
    await updateDelivery(id, state => {
      assertLease(state)
      assertCurrent()
      if (state.alert && state.alert.seq <= snapshot.sequences[state.alert.session]) claim.alert = state.alert
      state.dailyAt = Date.now() + DAY
      delete state.firstWindow
      delete state.localRetryAt
    })
    assertCurrent()
    const upload = await postOssUploadLogApi(form, options)
    if (upload.code !== 0 || typeof upload.data !== 'string' || !upload.data.trim()) {
      throw new Error('Diagnostic upload failed')
    }
    assertCurrent()
    const title = claim.alert ? titles[claim.alert.kind ?? 'interrupted'] : 'H5游戏日志(每日)'
    const report = await postMiscReportFeedbackQuestIonApi({
      title, log_url: upload.data.trim(), description: title,
    }, options)
    if (report.code !== 0) throw new Error('Diagnostic report failed')
    return await updateDelivery(id, state => {
      assertLease(state)
      if (state.protectedWindow && state.protectedWindow.time <= snapshot.lastTime) delete state.protectedWindow
      if (state.alert && state.alert.seq <= snapshot.sequences[state.alert.session]) delete state.alert
      state.dailyAt = Math.max(state.dailyAt, Date.now() + DAY)
      delete state.lease
      return nextDue(state)
    }, snapshot)
  } catch {
    return updateDelivery(id, state => {
      assertLease(state)
      delete state.lease
      if (!signal.aborted && (state.firstWindow || state.dailyAt <= Date.now())) {
        state.localRetryAt = Date.now() + LOCAL_RETRY
      }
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
    let running = false
    let pending = false
    const check = async () => {
      if (run.signal.aborted) return
      running = true
      const due = await deliver(id, token, run.signal).catch(() => Date.now() + LOCAL_RETRY)
      running = false
      if (!run.signal.aborted) timer = setTimeout(check, pending ? 5000 : Math.max(5000, Math.min(DAY, due - Date.now())))
      pending = false
    }
    let timer = setTimeout(check, 5000)
    const wake = () => {
      if (running) { pending = true; return }
      clearTimeout(timer)
      timer = setTimeout(check, 5000)
    }
    window.addEventListener('h5:diagnostic-network-failed', wake)
    cleanup(() => {
      window.removeEventListener('h5:diagnostic-network-failed', wake)
      clearTimeout(timer)
      run.abort()
    })
  }, { immediate: true, flush: 'sync' })
  return () => { stop(); listeners.abort() }
}
