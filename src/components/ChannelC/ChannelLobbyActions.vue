<script setup lang="ts">
import { computed } from 'vue'
import CasinoPromoBanner from '@/components/CasinoPromoBanner.vue'
import ChannelClubInviteButton from '@/components/Club/ChannelClubInviteButton.vue'
import ChannelCThemeSwitch from './ChannelCThemeSwitch.vue'
import LobbyQuickActions from './LobbyQuickActions.vue'
import { useTheme } from '@/composables/useTheme'
import { useUserInfoStore } from '@/stores/userInfo'
import { useGameStore } from '@/stores/game'
import type { LobbyBanner, RefreshLobbyBanner } from '@/utils/lobbyBannerAssociation'
import type { ChannelCAction } from '@/features/channelC/rewards'
import { isChannelCActionVisible } from '@/features/channelC/activityEntries'
import gameDark from '@/assets/channelC/game-reward-dark.webp'
import gameLight from '@/assets/channelC/game-reward-light.webp'
import noticeDark from '@/assets/channelC/announcement-dark.webp'
import noticeLight from '@/assets/channelC/announcement-light.webp'
import rechargeDark from '@/assets/channelC/recharge-reward-dark.webp'
import rechargeLight from '@/assets/channelC/recharge-reward-light.webp'
import inviteDark from '@/assets/channelC/invite-reward-dark.webp'
import inviteLight from '@/assets/channelC/invite-reward-light.webp'
import supportDark from '@/assets/channelC/support-dark.webp'
import supportLight from '@/assets/channelC/support-light.webp'
import inviteShareDark from '@/assets/channelC/invite-share-dark.webp'
import inviteShareLight from '@/assets/channelC/invite-share-light.webp'

const props = defineProps<{
  versionD?: boolean
  banners: LobbyBanner[]
  bannerLoaded: boolean
  clubName: string
  refreshBanner: RefreshLobbyBanner
}>()
const emit = defineEmits<{ action: [action: ChannelCAction] }>()
const { isDark } = useTheme()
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
const actions: Array<{ key: ChannelCAction; label: string; dark: string; light: string }> = [
  { key: 'game', label: 'UIChannelC_GameRewardShort', dark: gameDark, light: gameLight },
  { key: 'notice', label: 'UIChannelC_Announcements', dark: noticeDark, light: noticeLight },
  { key: 'recharge', label: 'UIChannelC_RechargeGift', dark: rechargeDark, light: rechargeLight },
  { key: 'invite', label: 'UIChannelC_InviteGift', dark: inviteDark, light: inviteLight },
  { key: 'support', label: 'UIChannelC_Support', dark: supportDark, light: supportLight },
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
const showBanner = computed(
  () => props.banners.length > 0 || (!props.versionD && !props.bannerLoaded),
)
const showThemeSwitch = computed(() => !showQuickRow.value && !props.versionD)
</script>

<template>
  <LobbyQuickActions
    v-if="showQuickRow"
    :actions="visibleActions"
    :hide-theme-switch="isApiV3"
    @action="
      (action) => {
        if (action !== 'shop') emit('action', action)
      }
    "
  >
    <ChannelClubInviteButton
      v-if="showShareInvite"
      class="c-share-invite"
      :icon="isDark ? inviteShareDark : inviteShareLight"
    />
  </LobbyQuickActions>
  <div
    v-if="showBanner"
    class="c-banner-wrap"
    :class="{ 'c-banner-wrap--borderless': versionD, 'c-banner-wrap--d': versionD && !isApiV3 }"
  >
    <CasinoPromoBanner
      class="c-banner"
      :banners="banners"
      fallback-image=""
      :loaded="bannerLoaded"
      :immersive="versionD && !isApiV3"
      :refresh="refreshBanner"
    />
    <ChannelCThemeSwitch
      v-if="showThemeSwitch"
      class="c-banner-theme-switch"
      @pointerdown.stop
      @touchstart.stop
    />
  </div>
  <div v-else-if="showThemeSwitch" class="c-theme-row">
    <ChannelCThemeSwitch />
  </div>
</template>

<style scoped lang="scss">
.c-banner-wrap {
  position: relative;
  margin: 0.051rem -0.025rem 0.128rem;
}
.casino-promo-banner-container.c-banner {
  margin: 0;
}
.c-banner-wrap--borderless .casino-promo-banner-container.c-banner :deep(.banner-viewport) {
  border: 0;
}
.c-banner-wrap--d {
  --banner-ratio: 372 / 236;
  --banner-img-ratio: 372 / 69;
  margin-bottom: 0.205rem;

  .casino-promo-banner-container.c-banner :deep(.banner-viewport) {
    border-radius: 0.256rem;
  }
}
.c-banner-theme-switch {
  position: absolute;
  top: 0.16rem;
  right: 0.16rem;
  z-index: 5;
}
@media (max-width: 599px) {
  .c-banner-wrap--d {
    margin: 0 calc(var(--c-page-gutter, 0.256rem) * -1) 0.05rem;

    .casino-promo-banner-container.c-banner :deep(.banner-viewport) {
      border-radius: 0;
    }
  }
}
@media (min-width: 600px) {
  .casino-promo-banner-container.c-banner :deep(.banner-viewport) {
    max-height: clamp(100px, 9vw, 130px);
  }
}
.c-theme-row {
  display: flex;
  justify-content: flex-end;
  padding: 0.128rem 0;
}
</style>
