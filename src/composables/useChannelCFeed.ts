import { computed, onActivated, watch } from 'vue'
import { useRoomListStore } from '@/stores/roomList'
import { useMttListStore, useOfficialLobbyMttStore } from '@/stores/mttList'
import { useUserInfoStore } from '@/stores/userInfo'
import { useAppConfigStore } from '@/stores/appConfig'
import { usePlatformDiamondVisibility } from '@/composables/usePlatformDiamondVisibility'
import { checkIsShowForClubAndTribe } from '@/utils/roomVisibility'
import { filterVisibleMttRecords } from '@/utils/mttVisibility'
import { useLobbyFeed } from '@/composables/useLobbyFeed'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'

export function useChannelCFeed() {
  const rooms = useRoomListStore()
  const mtts = useMttListStore()
  const user = useUserInfoStore()
  const app = useAppConfigStore()
  const diamond = usePlatformDiamondVisibility()
  const officialFeed = useLobbyFeed()
  const { isOfficialVersionB, lobbyWallet } = useOfficialWebsite()
  const lobbyMtts = useOfficialLobbyMttStore()
  const lobbyTribeId = computed(() => lobbyWallet.value?.lobby_wallet_tribe_id ?? 0)
  const lobbyScope = computed(() => lobbyMtts.scopeKey(lobbyTribeId.value))
  const scopedMatches = computed(() => lobbyMtts.result?.key === lobbyScope.value ? lobbyMtts.result : undefined)
  const lobbyMatchesLoading = computed(() => !scopedMatches.value && lobbyMtts.loadingKey === lobbyScope.value)
  watch(lobbyScope, () => { void lobbyMtts.refresh(lobbyTribeId.value) }, { immediate: true })
  onActivated(() => { void lobbyMtts.refresh(lobbyTribeId.value) })
  const club = computed(() => user.channelDefaultClub)
  const clubId = computed(() => Number(club.value?.club_id) || 0)
  const tribeId = computed(
    () => Number((club.value as Record<string, unknown> | null)?.tribe_id) || 0,
  )
  const visibleRooms = computed(() => {
    if (lobbyWallet.value) return []
    if (isOfficialVersionB.value) {
      return officialFeed.visibleRooms.value.filter((room) => Number(room.game_type) < 5)
    }
    if (!clubId.value) return []
    return rooms.records.filter(
      (room) =>
        Number(room.game_type) < 5 &&
        checkIsShowForClubAndTribe(room, clubId.value, tribeId.value, true, diamond.value),
    )
  })
  const visibleMatches = computed(() => {
    if (lobbyWallet.value) return scopedMatches.value?.records ?? []
    if (isOfficialVersionB.value) return officialFeed.visibleMatches.value
    if (!clubId.value) return []
    return filterVisibleMttRecords(
      mtts.records,
      mtts.mttIdMetaMap,
      clubId.value,
      tribeId.value,
      app.clubDisplayPlatformMtt,
      diamond.value,
    )
  })
  const tournamentSeries = computed(() => lobbyWallet.value ? scopedMatches.value?.series ?? [] : mtts.seriesList)
  return { club, clubId, tribeId, visibleRooms, visibleMatches, tournamentSeries, lobbyMatchesLoading }
}
