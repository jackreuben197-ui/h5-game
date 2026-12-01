import { computed } from 'vue'
import { useRoomListStore } from '@/stores/roomList'
import { useCasinoStore } from '@/stores/casino'
import { useMttListStore } from '@/stores/mttList'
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
  const casino = useCasinoStore()
  const diamond = usePlatformDiamondVisibility()
  const officialFeed = useLobbyFeed()
  const { isOfficialVersionB } = useOfficialWebsite()
  const club = computed(() => user.channelDefaultClub)
  const clubId = computed(() => Number(club.value?.club_id) || 0)
  const tribeId = computed(
    () => Number((club.value as Record<string, unknown> | null)?.tribe_id) || 0,
  )
  const visibleRooms = computed(() => {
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
  const tournamentSeries = computed(() => mtts.seriesList)
  const popularGames = computed(() =>
    casino.gameRecords
      .filter(
        (game) =>
          (game.game_icon || game.game_url_p) &&
          game.game_api_type !== 'cow_boy' &&
          game.game_type !== 'cow_boy',
      )
      .sort((a, b) => Number(b.order_sort || 0) - Number(a.order_sort || 0)),
  )
  return { club, clubId, tribeId, visibleRooms, visibleMatches, tournamentSeries, popularGames }
}
