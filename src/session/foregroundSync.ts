import { onActivated, onBeforeUnmount, onDeactivated, onMounted, readonly, ref } from 'vue'
import { subscribeH5WsReconnected } from '@/bridge/ws/wsProxy'
import { createLogger } from '@/utils/logger'

export interface ForegroundSyncEvent {
  reason: 'visibility' | 'pageshow' | 'h5-show' | 'ws-reconnected' | 'online'
  hiddenDurationMs: number
}

const REFRESH_INTERVAL_MS = 3000
const LIST_RECOVERY_AFTER_MS = 5000
const log = createLogger('[foreground-sync]')
const foreground = ref(false)
const listeners = new Set<(event: ForegroundSyncEvent) => void>()
export const h5InForeground = readonly(foreground)
export const foregroundRequestOptions = {
  timeout: 10000,
  suppressBusinessToast: true,
  suppressErrorToast: true,
}

export function shouldRefreshForegroundLists(event: ForegroundSyncEvent): boolean {
  return event.reason === 'ws-reconnected' || event.reason === 'online' ||
    event.hiddenDurationMs >= LIST_RECOVERY_AFTER_MS
}

export function setupForegroundSync(): () => void {
  let pageHidden = document.visibilityState !== 'visible'
  let hiddenAt = pageHidden ? Date.now() : 0
  let h5Visible = window.__H5_VISIBLE__ !== false &&
    !document.documentElement.hasAttribute('data-cocos-active')
  let h5HiddenAt = h5Visible ? 0 : Date.now()

  function updateForeground() {
    foreground.value = !pageHidden && h5Visible
  }

  function notify(reason: ForegroundSyncEvent['reason'], hiddenDurationMs = 0) {
    if (!foreground.value) return
    for (const listener of listeners) listener({ reason, hiddenDurationMs })
  }

  function onPageHide() {
    pageHidden = true
    hiddenAt ||= Date.now()
    updateForeground()
  }

  function onPageShow(event: Event) {
    if (document.visibilityState !== 'visible') return
    pageHidden = false
    const hiddenDurationMs = hiddenAt ? Date.now() - hiddenAt : 0
    hiddenAt = 0
    updateForeground()
    notify(event.type === 'pageshow' ? 'pageshow' : 'visibility', hiddenDurationMs)
  }

  function onVisibilityChange(event: Event) {
    if (document.visibilityState === 'visible') onPageShow(event)
    else onPageHide()
  }

  function onH5VisibilityChange(event: Event) {
    const wasForeground = foreground.value
    h5Visible = (event as CustomEvent<{ visible: boolean }>).detail?.visible === true
    updateForeground()
    if (!h5Visible) {
      h5HiddenAt ||= Date.now()
      return
    }
    const hiddenDurationMs = h5HiddenAt ? Date.now() - h5HiddenAt : 0
    h5HiddenAt = 0
    if (!wasForeground) notify('h5-show', hiddenDurationMs)
  }

  const onOnline = () => notify('online')
  const stopWsListener = subscribeH5WsReconnected(() => notify('ws-reconnected'))
  updateForeground()
  document.addEventListener('visibilitychange', onVisibilityChange)
  window.addEventListener('pagehide', onPageHide)
  window.addEventListener('pageshow', onPageShow)
  window.addEventListener('online', onOnline)
  window.addEventListener('h5:visibility-change', onH5VisibilityChange)
  return () => {
    stopWsListener()
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener('pageshow', onPageShow)
    window.removeEventListener('online', onOnline)
    window.removeEventListener('h5:visibility-change', onH5VisibilityChange)
    foreground.value = false
  }
}

export function subscribeForegroundSync(
  refresh: (event: ForegroundSyncEvent) => void | Promise<unknown>,
  enabled: (event: ForegroundSyncEvent) => boolean = () => true,
): () => void {
  let lastStartedAt = -Infinity
  let running = false
  let retryEvent: ForegroundSyncEvent | undefined
  let timer: number | undefined

  function scheduleRetry() {
    if (!retryEvent || running || timer !== undefined) return
    timer = window.setTimeout(() => {
      timer = undefined
      const event = retryEvent
      retryEvent = undefined
      if (event && foreground.value) listener(event)
    }, Math.max(0, lastStartedAt + REFRESH_INTERVAL_MS - Date.now()))
  }

  const listener = (event: ForegroundSyncEvent) => {
    if (!enabled(event)) return
    if (running || Date.now() - lastStartedAt < REFRESH_INTERVAL_MS) {
      // 网络恢复或新一轮切回可能发生在请求期间，保留一次补拉。
      if (event.reason === 'ws-reconnected' || event.reason === 'online' ||
        event.reason === 'h5-show' || event.hiddenDurationMs > 0) {
        retryEvent = event
        scheduleRetry()
      }
      return
    }
    retryEvent = undefined
    running = true
    lastStartedAt = Date.now()
    void Promise.resolve()
      .then(() => foreground.value && listeners.has(listener) && enabled(event) && refresh(event))
      .catch((error) => log.warn('refresh failed', error))
      .finally(() => {
        running = false
        scheduleRetry()
      })
  }

  listeners.add(listener)
  return () => {
    listeners.delete(listener)
    retryEvent = undefined
    window.clearTimeout(timer)
  }
}

/** 仅在当前组件可用时恢复数据，也适用于 KeepAlive 中的路由。 */
export function useForegroundRefresh(
  refresh: (event: ForegroundSyncEvent) => void | Promise<unknown>,
  enabled?: (event: ForegroundSyncEvent) => boolean,
): void {
  let unsubscribe: (() => void) | undefined
  const activate = () => { unsubscribe ??= subscribeForegroundSync(refresh, enabled) }
  const deactivate = () => {
    unsubscribe?.()
    unsubscribe = undefined
  }
  onMounted(activate)
  onActivated(activate)
  onDeactivated(deactivate)
  onBeforeUnmount(deactivate)
}
