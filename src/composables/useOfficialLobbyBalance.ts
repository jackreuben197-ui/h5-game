import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { postClubUserWalletApi } from '@/api/org'
import { subscribeForegroundSync } from '@/session/foregroundSync'
import { useGameStore } from '@/stores/game'

export function useOfficialLobbyBalance(clubId: () => number) {
  const game = useGameStore()
  const balance = ref<number>()
  const token = computed(() => game.isRealUser && !game.partnerInitializing &&
    (game.loginUserId || !game.shouldSyncIdentity(game.sessionToken))
    ? game.sessionToken : '')
  let revision = 0
  let pending: Promise<void> | undefined
  let queued: Promise<void> | undefined
  let stopForegroundSync: (() => void) | undefined

  function refresh(afterCurrent = false): Promise<void> | undefined {
    const id = clubId()
    if (!id || !token.value) return
    const request = revision
    if (pending) {
      if (!afterCurrent) return pending
      queued ??= pending.then(() => {
        if (request === revision) return refresh()
      })
      return queued
    }
    pending = postClubUserWalletApi({ club_id: id }, {
      authToken: token.value,
      timeout: 10000,
      suppressBusinessToast: true,
      suppressErrorToast: true,
    }).then((response) => {
      if (request !== revision || Number(response.code) !== 0) return
      const gold = response.data?.golds
      if (gold != null && Number.isFinite(Number(gold))) balance.value = Number(gold)
    }).catch(() => {
      // 刷新失败时保留该钱包上一次成功返回的余额。
    }).finally(() => {
      if (request === revision) {
        pending = undefined
        queued = undefined
      }
    })
    return pending
  }

  watch([clubId, token], (_current, _previous, onCleanup) => {
    balance.value = undefined
    pending = undefined
    queued = undefined
    onCleanup(() => { revision += 1 })
    void refresh()
  }, { immediate: true, flush: 'sync' })
  function activate() {
    stopForegroundSync ??= subscribeForegroundSync(({ reason }) =>
      refresh(reason === 'ws-reconnected' || reason === 'online'),
    )
  }
  function deactivate() {
    stopForegroundSync?.()
    stopForegroundSync = undefined
  }
  onMounted(activate)
  onActivated(() => {
    activate()
    void refresh()
  })
  onDeactivated(deactivate)
  onBeforeUnmount(deactivate)

  return { balance, refresh }
}
