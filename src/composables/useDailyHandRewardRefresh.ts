import { onBeforeUnmount, onMounted, watch } from 'vue'
import { millisecondsUntilNextUtcRewardDay } from '@/features/tribeReward/daily'

/** 弹窗跨 UTC 日或从后台恢复时重新查询，手数与获奖状态始终由服务端返回。 */
export function useDailyHandRewardRefresh(isOpen: () => boolean, refresh: () => void): void {
  let timer: ReturnType<typeof setTimeout> | undefined

  function cancelTimer() {
    if (timer !== undefined) clearTimeout(timer)
    timer = undefined
  }
  function schedule() {
    cancelTimer()
    if (!isOpen()) return
    timer = setTimeout(() => {
      refreshIfVisible()
      schedule()
    }, millisecondsUntilNextUtcRewardDay())
  }
  function refreshIfVisible() {
    if (!isOpen() || document.visibilityState === 'hidden') return
    refresh()
  }
  function resume() {
    refreshIfVisible()
    schedule()
  }
  function onH5VisibilityChange(event: Event) {
    if ((event as CustomEvent<{ visible?: boolean }>).detail?.visible) resume()
  }

  watch(isOpen, schedule)
  onMounted(() => {
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('pageshow', resume)
    window.addEventListener('h5:visibility-change', onH5VisibilityChange)
    schedule()
  })
  onBeforeUnmount(() => {
    cancelTimer()
    document.removeEventListener('visibilitychange', resume)
    window.removeEventListener('pageshow', resume)
    window.removeEventListener('h5:visibility-change', onH5VisibilityChange)
  })
}
