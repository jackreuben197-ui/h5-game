import { computed, onActivated, ref, watch } from 'vue'
import { postClubUserWalletApi } from '@/api/org'
import { useGameStore } from '@/stores/game'

export function useOfficialLobbyBalance(clubId: () => number) {
  const game = useGameStore()
  const balance = ref<number>()
  const token = computed(() => game.isRealUser && !game.shouldSyncIdentity(game.sessionToken)
    ? game.sessionToken : '')
  let revision = 0
  let pending = false

  async function refresh() {
    const id = clubId()
    if (!id || !token.value || pending) return
    const request = ++revision
    pending = true
    try {
      const response = await postClubUserWalletApi({ club_id: id }, {
        suppressBusinessToast: true,
        suppressErrorToast: true,
      })
      if (request !== revision || Number(response.code) !== 0) return
      const gold = response.data?.golds
      if (gold != null && Number.isFinite(Number(gold))) balance.value = Number(gold)
    } catch {
      // 刷新失败时保留该钱包上一次成功返回的余额。
    } finally {
      if (request === revision) pending = false
    }
  }

  watch([clubId, token], (_current, _previous, onCleanup) => {
    balance.value = undefined
    pending = false
    onCleanup(() => { revision += 1 })
    void refresh()
  }, { immediate: true, flush: 'sync' })
  onActivated(() => { void refresh() })

  return { balance, refresh }
}
