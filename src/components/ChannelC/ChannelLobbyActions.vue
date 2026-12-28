<script setup lang="ts">
import { computed } from 'vue'
import HomeBannerSwiper from '@/components/HomeBannerSwiper.vue'
import ChannelClubInviteButton from '@/components/Club/ChannelClubInviteButton.vue'
import LobbyQuickActions from './LobbyQuickActions.vue'
import { useUserInfoStore } from '@/stores/userInfo'
import { useGameStore } from '@/stores/game'
import type { LobbyBanner, RefreshLobbyBanner } from '@/utils/lobbyBannerAssociation'
import type { ChannelCAction } from '@/features/channelC/rewards'
import { isChannelCActionVisible } from '@/features/channelC/activityEntries'
import game from '@/assets/channelC/game-reward.svg'
import notice from '@/assets/channelC/announcement.svg'
import recharge from '@/assets/channelC/recharge-reward.svg'
import invite from '@/assets/channelC/invite-reward.svg'
import support from '@/assets/channelC/support.svg'

const props = defineProps<{
  versionD?: boolean
  banners: LobbyBanner[]
  clubName: string
  refreshBanner: RefreshLobbyBanner
}>()
const emit = defineEmits<{ action: [action: ChannelCAction] }>()
const user = useUserInfoStore()
const gameStore = useGameStore()
const isApiV3 = computed(() => Boolean(props.versionD && gameStore.partnerBottomNavCount === 0))
const activityClub = computed(() => {
  if (!isApiV3.value) return user.channelDefaultClub
  const candidates = [user.currentJoinedClub, user.currentClub, user.channelDefaultClub]
  return (
    candidates.find((club) => club && club.activity_entries) ??
    user.currentJoinedClub ??
    user.currentClub ??
    user.channelDefaultClub
  )
})
const actions: Array<{ key: ChannelCAction; label: string; icon: string }> = [
  { key: 'game', label: 'UIChannelC_GameReward', icon: game },
  { key: 'notice', label: 'UIChannelC_Announcements', icon: notice },
  { key: 'recharge', label: 'UIChannelC_RechargeGift', icon: recharge },
  { key: 'invite', label: 'UIChannelC_InviteGift', icon: invite },
  { key: 'support', label: 'UIChannelC_Support', icon: support },
]

const visibleActions = computed(() =>
  props.versionD && !isApiV3.value
    ? []
    : actions.filter(
        (action) =>
          isChannelCActionVisible(action.key, activityClub.value, {
            ignoreMenuCheck: isApiV3.value,
          }) &&
          !gameStore.isPartnerFeatureHidden(
            action.key === 'support'
              ? 'customer_service'
              : action.key === 'invite'
                ? 'invite'
                : 'activity',
          ),
      ),
)
const showShareInvite = computed(
  () =>
    (!props.versionD || isApiV3.value) &&
    isChannelCActionVisible('share', activityClub.value, { ignoreMenuCheck: isApiV3.value }) &&
    !gameStore.isPartnerFeatureHidden('invite'),
)
const showQuickRow = computed(() => visibleActions.value.length > 0 || showShareInvite.value)
</script>

<template>
  <LobbyQuickActions
    v-if="showQuickRow"
    :actions="visibleActions"
    @action="(action) => { if (action !== 'shop') emit('action', action) }"
  >
    <ChannelClubInviteButton v-if="showShareInvite" class="c-share-invite" />
  </LobbyQuickActions>
  <HomeBannerSwiper
    v-if="!versionD || banners.length > 0"
    :variant="versionD && !isApiV3 ? 'd' : 'c'"
    :show-theme-switch="!showQuickRow && !versionD"
    :banners="banners"
    :alt="clubName || 'Banner'"
    fallback=""
    :refresh="refreshBanner"
  />
</template>

<style scoped lang="scss">
.c-share-invite {
  --club-invite-color: #000c;
  --club-invite-icon-size: 0.872rem;
  align-self: start;
  justify-self: center;
  min-width: 0;
  max-width: 100%;
}
</style>
