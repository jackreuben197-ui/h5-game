<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { getLocale, t } from '@/i18n'
import { useTheme } from '@/composables/useTheme'
import { useUserInfoStore } from '@/stores/userInfo'
import { useGameStore } from '@/stores/game'
import { requireRealUser } from '@/session/realUserGate'
import GuestAuthActions from '@/components/GuestAuthActions.vue'
import ThemeQuickSwitch from '@/components/ThemeQuickSwitch.vue'
import HomeBannerSwiper from '@/components/HomeBannerSwiper.vue'
import type { LobbyBanner, RefreshLobbyBanner } from '@/utils/lobbyBannerAssociation'
import defaultLogo from '@/assets/channelC/logo.png'
import search from '@/assets/channelC/search.svg'
import searchDLight from '@/assets/channelD/search-light.svg'
import searchDDark from '@/assets/channelD/search-dark.svg'
import themeMoonD from '@/assets/channelD/theme-moon.svg'
import themeSunD from '@/assets/channelD/theme-sun.svg'
import messageLight from '@/assets/channelC/message.svg'
import messageDark from '@/assets/channelC/message-dark.svg'
import defaultAvatar from '@/assets/images/default_avatar.png'
import defaultBanner from '@/assets/images/home_header_1.png'
import game from '@/assets/channelC/game-reward.svg'
import notice from '@/assets/channelC/announcement.svg'
import recharge from '@/assets/channelC/recharge-reward.svg'
import invite from '@/assets/channelC/invite-reward.svg'
import support from '@/assets/channelC/support.svg'
import type { ChannelCAction } from '@/features/channelC/rewards'
import { isChannelCActionVisible } from '@/features/channelC/activityEntries'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import { useOfficialLobbyBalance } from '@/composables/useOfficialLobbyBalance'
import { useWebAppBranding } from '@/composables/useWebAppBranding'
import { formatUC } from '@/utils/roomVisibility'
import shop from '@/assets/officialB/shop.svg'
import ChannelClubBalance from '@/components/Club/ChannelClubBalance.vue'
import ChannelClubInviteButton from '@/components/Club/ChannelClubInviteButton.vue'

const props = defineProps<{
  official?: boolean
  versionD?: boolean
  banners: LobbyBanner[]
  clubName: string
  refreshBanner: RefreshLobbyBanner
}>()
defineEmits<{ action: [action: ChannelCAction | 'news' | 'shop'] }>()
const { officialLink, isOfficialActivityEnabled, lobbyWallet } = useOfficialWebsite()
const lobbyWalletClubId = computed(() =>
  props.official ? (lobbyWallet.value?.lobby_wallet_club_id ?? 0) : 0,
)
const { balance } = useOfficialLobbyBalance(() => lobbyWalletClubId.value)
const balanceText = computed(() => {
  const locale = getLocale()
  const separator = locale === 'cn' || locale === 'zh' ? '：' : ': '
  return (
    t('Wallet_BalanceLabel') +
    separator +
    (balance.value === undefined ? '—' : formatUC(balance.value))
  )
})
const { branding } = useWebAppBranding()
const logo = computed(() =>
  props.official
    ? officialLink.value?.lobby_icon || branding.value.iconUrl
    : user.channelDefaultClub?.home_logo || branding.value.iconUrl,
)
const router = useRouter()
const { isDark, setModeAnimated } = useTheme()
const targetThemeLabel = computed(() =>
  isDark.value ? t('UIComponent_Text9') : t('UIComponent_Text10'),
)
function toggleTheme() {
  setModeAnimated(isDark.value ? 'light' : 'dark')
}
const user = useUserInfoStore()
const gameStore = useGameStore()
const avatar = computed(() => user.userInfo?.user?.avatar || defaultAvatar)
const actions: Array<{ key: ChannelCAction; label: string; icon: string }> = [
  { key: 'game', label: 'UIChannelC_GameReward', icon: game },
  { key: 'notice', label: 'UIChannelC_Announcements', icon: notice },
  { key: 'recharge', label: 'UIChannelC_RechargeGift', icon: recharge },
  { key: 'invite', label: 'UIChannelC_InviteGift', icon: invite },
  { key: 'support', label: 'UIChannelC_Support', icon: support },
]
const officialActions: Array<{
  key: ChannelCAction | 'news' | 'shop'
  label: string
  icon: string
}> = [
  { key: 'notice', label: 'UIChannelC_Announcements', icon: notice },
  { key: 'shop', label: 'UIHappyShop_ActivityShop', icon: shop },
  { key: 'support', label: 'UIChannelC_Support', icon: support },
]
const visibleActions = computed(() =>
  props.versionD
    ? []
    : props.official
      ? officialActions.filter((action) => action.key !== 'notice' || isOfficialActivityEnabled.value)
      : actions.filter((action) =>
          isChannelCActionVisible(action.key, user.channelDefaultClub) &&
          !gameStore.isPartnerFeatureHidden(
            action.key === 'support' ? 'customer_service' : action.key === 'invite' ? 'invite' : 'activity',
          ),
        ),
)

const showShareInvite = computed(() =>
  !props.versionD &&
  !props.official &&
  isChannelCActionVisible('share', user.channelDefaultClub) &&
  !gameStore.isPartnerFeatureHidden('invite'),
)

const showQuickRow = computed(() =>
  Boolean(props.official || visibleActions.value.length || showShareInvite.value),
)

function openAccount(path: string) {
  if (requireRealUser(() => openAccount(path))) void router.push(path)
}

function openLobbyRecharge() {
  const clubId = lobbyWalletClubId.value
  if (!clubId || !requireRealUser(openLobbyRecharge)) return
  void router.push({ name: 'wallet', query: { clubId: String(clubId), from: 'official-lobby' } })
}
</script>

<template>
  <header
    class="c-header"
    :class="{
      'c-header--channel': !official,
      'c-header--version-d': versionD,
      'c-header--lobby-wallet': lobbyWalletClubId,
    }"
  >
    <img
      class="c-logo"
      :src="logo"
      :alt="branding.label"
      @error="($event.target as HTMLImageElement).src = defaultLogo"
    />
    <div class="c-header-actions">
      <ChannelClubBalance v-if="!official" />
      <button
        v-partner-feature="'recharge'"
        v-if="lobbyWalletClubId"
        type="button"
        class="c-lobby-balance"
        @click="openLobbyRecharge"
      >
        <span>{{ balanceText }}</span>
        <van-icon name="arrow" aria-hidden="true" />
      </button>
      <GuestAuthActions class="c-auth-actions" />
      <button
        v-if="versionD"
        type="button"
        class="c-theme-btn"
        :aria-label="
          t('UIComponent_Text8') + targetThemeLabel + t('UIGameplaySetting_DesktopSetting_Theme')
        "
        :title="
          t('UIComponent_Text8') + targetThemeLabel + t('UIGameplaySetting_DesktopSetting_Theme')
        "
        @click="toggleTheme"
      >
        <img :src="isDark ? themeSunD : themeMoonD" alt="" />
      </button>
      <button
        type="button"
        class="c-search"
        :aria-label="t('search')"
        @click="router.push('/channel/search')"
      >
        <img :src="versionD ? (isDark ? searchDDark : searchDLight) : search" alt="" />
      </button>
      <button
        v-if="gameStore.isRealUser && !official && !versionD"
        type="button"
        class="c-message"
        :aria-label="t('UIMine_MsgSystemContent')"
        @click="openAccount('/message')"
      >
        <img :src="isDark ? messageDark : messageLight" alt="" />
      </button>
      <button
        v-if="gameStore.isRealUser"
        type="button"
        class="c-user"
        :aria-label="t('UIMine_UserInfoSetting_title')"
        v-partner-feature="'account_modify'"
        @click="openAccount('/mine/profile/edit')"
      >
        <img
          :src="avatar"
          alt=""
          @error="($event.target as HTMLImageElement).src = defaultAvatar"
        />
      </button>
    </div>
  </header>
  <div
    v-if="showQuickRow"
    class="c-quick-row"
    :class="{ 'c-quick-row--channel': !official }"
  >
    <div class="c-quick-actions" :class="{ 'c-quick-actions--official': official }">
      <button
        v-for="action in visibleActions"
        v-partner-feature="
          action.key === 'support'
            ? 'customer_service'
            : action.key === 'invite'
              ? 'invite'
              : action.key === 'shop'
                ? 'shop'
                : 'activity'
        "
        :key="action.key"
        type="button"
        @click="$emit('action', action.key)"
      >
        <span class="c-quick-icon"><img :src="action.icon" alt="" /></span>
        <span>{{ t(action.label) }}</span>
      </button>
      <ChannelClubInviteButton v-if="showShareInvite" class="c-share-invite" />
    </div>
    <ThemeQuickSwitch class="c-theme-switch" />
  </div>
  <HomeBannerSwiper
    v-if="!official && (!versionD || banners.length > 0)"
    :variant="versionD ? 'd' : 'c'"
    :show-theme-switch="!showQuickRow && !versionD"
    :banners="banners"
    :alt="clubName || 'Banner'"
    :fallback="versionD ? '' : defaultBanner"
    :refresh="refreshBanner"
  />
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.c-header {
  height: 1.333rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.c-logo {
  width: 3.795rem;
  min-width: 0;
  height: 1.436rem;
  margin-top: 0.02rem;
  margin-left: 0.1rem;
  object-fit: contain;
}
.c-header-actions {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  gap: 0.256rem;
}
.c-header--channel {
  .c-logo {
    width: 3rem;
  }
  .c-header-actions {
    gap: 0.14rem;
  }
}
.c-header--lobby-wallet {
  .c-logo {
    width: 2.6rem;
    flex: 0 1 2.6rem;
  }
  .c-header-actions {
    min-width: 0;
    flex: 1;
    gap: 0.16rem;
  }
  .c-search,
  .c-user {
    flex: none;
  }
  .c-header-actions .c-lobby-balance {
    display: flex;
    flex: 1;
    justify-content: space-between;
    gap: 0.12rem;
    min-width: 0;
    padding: 0.13rem 0.23rem;
    border-radius: 1rem;
    color: #fff;
    background: #0007;
    font: inherit;
    font-size: 0.36rem;
    white-space: nowrap;

    span {
      flex: 1;
      overflow: hidden;
      text-overflow: ellipsis;
      text-align: center;
    }
  }
}
.c-auth-actions {
  --guest-auth-button-height: 0.82rem;
  --guest-auth-button-padding: 0 0.4rem;
}
.c-header-actions button {
  display: grid;
  place-items: center;
  padding: 0;
  border: 0;
  border-radius: 0.18rem;
  cursor: pointer;
}
.c-search,
.c-theme-btn {
  width: 0.82rem;
  height: 0.82rem;
  background: #00000029;
  @include theme-light {
    background: #fff;
  }
}
.c-header--version-d {
  .c-header-actions {
    gap: 0.154rem;
  }
  .c-theme-btn,
  .c-search {
    background: linear-gradient(118deg, rgb(96, 83, 117) 0%, rgb(59, 52, 78) 100%);
    box-shadow:
      0 2px 2px rgba(56, 32, 80, 0.18),
      inset 0 0.8px 1px rgba(255, 255, 255, 0.35);

    img {
      width: 0.462rem;
      height: 0.462rem;
      display: block;
    }

    @include theme-light {
      background: linear-gradient(118deg, rgb(250, 248, 255) 0%, rgb(234, 228, 252) 100%);
    }
  }
  .c-header-actions .c-user {
    border-color: #e3ebf6;
    background: #f3f4f6;
    @include theme-light {
      border-color: #394353;
    }
  }
}
.c-message {
  background: transparent;
}
.c-header-actions .c-user {
  width: 0.923rem;
  height: 0.923rem;
  overflow: hidden;
  border: 1.5px solid #69beff;
  border-radius: 50%;
  background: #00000029;
  @include theme-light {
    background: #fff;
  }
}
.c-user img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}
.c-quick-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 1.59rem;
  gap: 0.2rem;
}
.c-quick-actions {
  display: grid;
  width: 6.7rem;
  min-width: 0;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 0.14rem;
  margin-top: 0.15rem;
}
.c-quick-actions:not(.c-quick-actions--official) {
  flex: 1;
  width: auto;
  grid-template-columns: none;
  grid-auto-flow: column;
  grid-auto-columns: minmax(0, 1.2rem);
  justify-content: start;
  gap: 0.04rem;
}
.c-share-invite {
  --club-invite-color: #000c;
  --club-invite-icon-size: 0.872rem;
  align-self: start;
  justify-self: center;
  min-width: 0;
  max-width: 100%;
}
.c-quick-actions button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.1rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: #000c;
  font: inherit;
  font-size: 0.256rem;
  line-height: 1.4;
  cursor: pointer;
  min-width: 0;
}
.c-quick-actions--official {
  width: 4.41rem;
  gap: 0.36rem;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  button {
    color: #fff;
    font-size: 0.282rem;
    font-weight: 500;
    @include theme-light {
      color: #000c;
    }
  }
}
.c-quick-actions button > span:last-child {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  max-width: 100%;
  height: 0.6rem;
  overflow: hidden;
  overflow-wrap: anywhere;
  text-align: center;
}
.c-quick-icon {
  display: grid;
  place-items: center;
  width: 0.872rem;
  height: 0.872rem;
}
.c-theme-switch {
  transform: scale(1.85);
  transform-origin: right center;
  margin: 0 0.05rem 0 0.4rem;
}
.c-quick-row--channel .c-theme-switch {
  transform: scale(1.5);
  margin-left: 0.2rem;
}
</style>
