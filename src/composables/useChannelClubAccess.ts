import { computed } from 'vue'
import { useAppConfigStore } from '@/stores/appConfig'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { isChannelPackageHost } from '@/utils/channelPackage'

/** 俱乐部链接的成员资料以当前渠道对应的已加入俱乐部为准；合作方会话优先匹配商户俱乐部。 */
export function useChannelClubAccess() {
  const appConfig = useAppConfigStore()
  const game = useGameStore()
  const user = useUserInfoStore()
  const isChannelPackage = computed(() => {
    void appConfig.globalConfig
    return isChannelPackageHost()
  })
  const joinedClub = computed(() => {
    if (!game.isRealUser) return null
    if (game.isPartnerUser && Number(game.partnerClubId) > 0) {
      const targetId = Number(game.partnerClubId)
      const matched =
        (Number(user.currentJoinedClub?.club_id) === targetId ? user.currentJoinedClub : null) ||
        (Array.isArray(user.clubList)
          ? user.clubList.find((item) => Number(item.club_id) === targetId)
          : null) ||
        (Number(user.currentClub?.club_id) === targetId ? user.currentClub : null)
      if (matched) return matched
    }
    const club = user.currentJoinedClub
    return club && Number(club.club_id) === Number(user.channelDefaultClub?.club_id)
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
