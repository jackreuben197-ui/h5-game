import { computed, onActivated, watch } from 'vue'
import { useRoomListStore } from '@/stores/roomList'
import { useCasinoStore } from '@/stores/casino'
import { useMttListStore, useOfficialLobbyMttStore } from '@/stores/mttList'
import { useOfficialLobbyGameStore } from '@/stores/officialLobbyGames'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { useAppConfigStore } from '@/stores/appConfig'
import { usePlatformDiamondVisibility } from '@/composables/usePlatformDiamondVisibility'
import { checkIsShowForClubAndTribe } from '@/utils/roomVisibility'
import { filterVisibleMttRecords } from '@/utils/mttVisibility'
import { useLobbyFeed } from '@/composables/useLobbyFeed'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import { foregroundRequestOptions, shouldRefreshForegroundLists, useForegroundRefresh } from '@/session/foregroundSync'

export function useChannelCFeed(showMatches: () => boolean = () => true) {
  const rooms = useRoomListStore()
  const mtts = useMttListStore()
  const user = useUserInfoStore()
  const game = useGameStore()
  const app = useAppConfigStore()
  const casino = useCasinoStore()
  const diamond = usePlatformDiamondVisibility()
  const officialFeed = useLobbyFeed()
  const { isOfficialVersionB, lobbyWallet, lobbyContent } = useOfficialWebsite()
  const officialLobby = computed(() => (game.isPartnerUser ? null : lobbyContent.value))
  const officialWallet = computed(() => (game.isPartnerUser ? null : lobbyWallet.value))
  const lobbyMtts = useOfficialLobbyMttStore()
  const lobbyScope = computed(() => lobbyMtts.scopeKey(officialLobby.value))
  const scopedMatches = computed(() => lobbyMtts.result?.key === lobbyScope.value ? lobbyMtts.result : undefined)
  const lobbyMatchesLoading = computed(() => Boolean(lobbyScope.value) &&
    !scopedMatches.value && lobbyMtts.loadingKey === lobbyScope.value)
  const lobbyGames = useOfficialLobbyGameStore()
  const lobbyGamesScope = computed(() => lobbyGames.scopeKey(officialWallet.value))
  const scopedGames = computed(() =>
    lobbyGames.result?.key === lobbyGamesScope.value ? lobbyGames.result : undefined)
  const lobbyGamesLoading = computed(() => Boolean(lobbyGamesScope.value) &&
    !scopedGames.value && lobbyGames.loadingKey === lobbyGamesScope.value)
  const refreshLobby = () => { void lobbyMtts.refresh(officialLobby.value) }
  const refreshLobbyGames = () => { void lobbyGames.refresh(officialWallet.value) }
  watch(lobbyScope, refreshLobby, { immediate: true })
  watch(lobbyGamesScope, refreshLobbyGames, { immediate: true })
  onActivated(() => {
    refreshLobby()
    refreshLobbyGames()
  })
  useForegroundRefresh(
    () => officialLobby.value
      ? lobbyMtts.refresh(officialLobby.value, foregroundRequestOptions)
      : mtts.refreshMttList(foregroundRequestOptions),
    (event) => game.isRealUser && (Boolean(officialLobby.value) || showMatches()) &&
      shouldRefreshForegroundLists(event),
  )
  const club = computed(() => (game.isPartnerUser ? user.partnerClub : user.channelDefaultClub))
  const clubId = computed(
    () => Number(game.isPartnerUser ? game.partnerClubId : club.value?.club_id) || 0,
  )
  const tribeId = computed(
    () => Number((club.value as Record<string, unknown> | null)?.tribe_id) || 0,
  )
  const visibleRooms = computed(() => {
    if (officialLobby.value) return scopedMatches.value?.rooms ?? []
    if (!game.isPartnerUser && isOfficialVersionB.value) {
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
    if (officialLobby.value) return scopedMatches.value?.records ?? []
    if (!game.isPartnerUser && isOfficialVersionB.value) return officialFeed.visibleMatches.value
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
  const tournamentSeries = computed(() => officialLobby.value ? scopedMatches.value?.series ?? [] : mtts.seriesList)
  const popularGames = computed(() =>
    (officialWallet.value ? scopedGames.value?.records ?? [] : casino.gameRecords)
      .filter(
        (game) =>
          (game.game_icon || game.game_url_p) &&
          game.game_api_type !== 'cow_boy' &&
          game.game_type !== 'cow_boy',
      )
      .sort((a, b) => Number(b.order_sort || 0) - Number(a.order_sort || 0)),
  )
  return {
    club,
    clubId,
    tribeId,
    visibleRooms,
    visibleMatches,
    tournamentSeries,
    popularGames,
    lobbyMatchesLoading,
    lobbyGames: scopedGames,
    lobbyGamesLoading,
  }
}
