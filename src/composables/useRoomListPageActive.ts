import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { postOrgClubUserPageActiveApi } from '@/api/org'
import { useRoomListStore } from '@/stores/roomList'
import { useGameStore } from '@/stores/game'
import { foregroundRequestOptions, shouldRefreshForegroundLists, useForegroundRefresh } from '@/session/foregroundSync'

// 服务端超过 5 分钟未续期就停止实时推送，预留 1 分钟应对计时及网络延迟。
const RENEW_INTERVAL_MS = 4 * 60 * 1000
const RETRY_INTERVAL_MS = 10 * 1000

/** 仅在真实用户正在查看牌桌列表时续期，兼容 KeepAlive、主屏幕恢复及 Cocos 显隐。 */
export function useRoomListPageActive(enabled: () => boolean = () => true): void {
  const game = useGameStore()
  const rooms = useRoomListStore()
  const active = ref(false)
  const visible = ref(document.visibilityState !== 'hidden')
  const h5Visible = ref(window.__H5_VISIBLE__ !== false)
  let timer: ReturnType<typeof setTimeout> | undefined
  let generation = 0

  function stop() {
    generation += 1
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }

  async function renew(current: number): Promise<void> {
    let delay = RETRY_INTERVAL_MS
    try {
      const response = await postOrgClubUserPageActiveApi()
      if (Number(response.code) === 0) delay = RENEW_INTERVAL_MS
    } catch (error) {
      console.warn('[room-list] renew page active failed:', error)
    }
    // 离页、切后台或换号后，旧请求不能重新启动续期。
    if (current !== generation) return
    timer = setTimeout(() => { void renew(current) }, delay)
  }

  function restart() {
    stop()
    if (!active.value || !visible.value || !h5Visible.value || !enabled() || !game.isRealUser) return
    void renew(generation)
  }

  useForegroundRefresh((event) => {
    if (event.reason === 'ws-reconnected' || event.reason === 'online') restart()
    return rooms.bootstrapRoomList(foregroundRequestOptions)
  }, (event) => active.value && enabled() && game.isRealUser && shouldRefreshForegroundLists(event),
  )

  watch(
    () => active.value && visible.value && h5Visible.value && enabled() && game.isRealUser
      ? JSON.stringify([game.loginUserId, game.sessionToken])
      : '',
    restart,
    { flush: 'sync' },
  )

  function onVisibilityChange() {
    visible.value = document.visibilityState !== 'hidden'
  }
  function onPageHide() {
    visible.value = false
  }
  function onPageShow() {
    // pageshow 也覆盖从往返缓存恢复、未伴随 visibilitychange 的情况。
    if (visible.value === (document.visibilityState !== 'hidden')) restart()
    else onVisibilityChange()
  }
  function onH5VisibilityChange(event: Event) {
    h5Visible.value = (event as CustomEvent<{ visible?: boolean }>).detail?.visible !== false
  }
  function activate() {
    visible.value = document.visibilityState !== 'hidden'
    h5Visible.value = window.__H5_VISIBLE__ !== false
    active.value = true
  }
  onMounted(() => {
    document.addEventListener('visibilitychange', onVisibilityChange)
    window.addEventListener('pagehide', onPageHide)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('h5:visibility-change', onH5VisibilityChange)
    activate()
  })
  onActivated(activate)
  onDeactivated(() => { active.value = false })
  onBeforeUnmount(() => {
    active.value = false
    stop()
    document.removeEventListener('visibilitychange', onVisibilityChange)
    window.removeEventListener('pagehide', onPageHide)
    window.removeEventListener('pageshow', onPageShow)
    window.removeEventListener('h5:visibility-change', onH5VisibilityChange)
  })
}
