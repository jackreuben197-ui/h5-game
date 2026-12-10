import { computed } from 'vue'
import { useAppConfigStore } from '@/stores/appConfig'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { isChannelPackageHost } from '@/utils/channelPackage'

/** 俱乐部链接的成员资料以当前渠道对应的已加入俱乐部为准。 */
export function useChannelClubAccess() {
  const appConfig = useAppConfigStore()
  const game = useGameStore()
  const user = useUserInfoStore()
  const isChannelPackage = computed(() => {
    void appConfig.globalConfig
    return isChannelPackageHost()
  })
  const joinedClub = computed(() => {
    const club = user.currentJoinedClub
    return game.isRealUser && club &&
      Number(club.club_id) === Number(user.channelDefaultClub?.club_id)
      ? club
      : null
  })
  const canManageChannelClub = computed(() =>
    isChannelPackage.value && [1, 2, 3, 4].includes(Number(joinedClub.value?.user_level)),
  )
  const clubBalance = computed(() => {
    const gold = Number(joinedClub.value?.user_gold ?? 0)
    return Number.isFinite(gold) ? gold / 100 : 0
  })

  return { isChannelPackage, joinedClub, canManageChannelClub, clubBalance }
}
