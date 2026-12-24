<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { t } from '@/i18n'
import { useTheme } from '@/composables/useTheme'
import { useUserInfoStore } from '@/stores/userInfo'
import { useGameStore } from '@/stores/game'
import { requireRealUser } from '@/session/realUserGate'
import GuestAuthActions from '@/components/GuestAuthActions.vue'
import ChannelCThemeSwitch from './ChannelCThemeSwitch.vue'
import type { LobbyBanner, RefreshLobbyBanner } from '@/utils/lobbyBannerAssociation'
import logo from '@/assets/channelC/logo-party-holdem.png'
import logoTextDark from '@/assets/channelC/logo-party-holdem-text-dark.png'
import search from '@/assets/channelC/search.svg'
import searchDLight from '@/assets/channelD/search-lime-light.svg'
import searchDDark from '@/assets/channelD/search-lime-dark.svg'
import themeMoonD from '@/assets/channelD/theme-moon-lime.svg'
import themeSunD from '@/assets/channelD/theme-sun-lime.svg'
import messageLight from '@/assets/channelC/message.svg'
import messageDark from '@/assets/channelC/message-dark.svg'
import defaultAvatar from '@/assets/images/default_avatar.png'
import defaultBanner from '@/assets/channelC/banner-default.png'
import CasinoPromoBanner from '@/components/CasinoPromoBanner.vue'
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
import type { ChannelCAction } from '@/features/channelC/rewards'
import { isChannelCActionVisible } from '@/features/channelC/activityEntries'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import { useOfficialLobbyBalance } from '@/composables/useOfficialLobbyBalance'
import shopGlass from '@/assets/officialB/shop-glass.webp'
import ChannelClubBalance from '@/components/Club/ChannelClubBalance.vue'
import ChannelClubInviteButton from '@/components/Club/ChannelClubInviteButton.vue'
import inviteShareDark from '@/assets/channelC/invite-share-dark.webp'
import inviteShareLight from '@/assets/channelC/invite-share-light.webp'

const props = defineProps<{
  official?: boolean
  versionD?: boolean
  banners: LobbyBanner[]
  bannerLoaded: boolean
  clubName: string
  refreshBanner: RefreshLobbyBanner
}>()
defineEmits<{ action: [action: ChannelCAction | 'news' | 'shop'] }>()
const { officialLink, isOfficialActivityEnabled, lobbyWallet } = useOfficialWebsite()
const lobbyWalletClubId = computed(() =>
  props.official ? (lobbyWallet.value?.lobby_wallet_club_id ?? 0) : 0,
)
const { balance } = useOfficialLobbyBalance(() => lobbyWalletClubId.value)
const balanceFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const balanceText = computed(() =>
  balance.value === undefined ? '—' : balanceFormatter.format(balance.value / 100),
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
const homeLogo = computed(() =>
  props.official ? officialLink.value?.lobby_icon || '' : user.channelDefaultClub?.home_logo || '',
)
const logoLabel = computed(() =>
  props.official ? officialLink.value?.desktop_name || 'PARTY HOLDEM' : props.clubName,
)
type QuickAction<K> = { key: K; label: string; dark: string; light: string }
const actions: Array<QuickAction<ChannelCAction>> = [
  { key: 'game', label: 'UIChannelC_GameRewardShort', dark: gameDark, light: gameLight },
  { key: 'notice', label: 'UIChannelC_Announcements', dark: noticeDark, light: noticeLight },
  { key: 'recharge', label: 'UIChannelC_RechargeGift', dark: rechargeDark, light: rechargeLight },
  { key: 'invite', label: 'UIChannelC_InviteGift', dark: inviteDark, light: inviteLight },
  { key: 'support', label: 'UIChannelC_Support', dark: supportDark, light: supportLight },
]
const officialActions: Array<QuickAction<ChannelCAction | 'news' | 'shop'>> = [
  { key: 'notice', label: 'UIChannelC_Announcements', dark: noticeDark, light: noticeLight },
  { key: 'shop', label: 'UIHappyShop_ActivityShop', dark: shopGlass, light: shopGlass },
  { key: 'support', label: 'UIChannelC_Support', dark: supportDark, light: supportLight },
]
const visibleActions = computed<Array<QuickAction<ChannelCAction | 'news' | 'shop'>>>(() =>
  props.versionD
    ? []
    : props.official
      ? officialActions.filter(
          (action) => action.key !== 'notice' || isOfficialActivityEnabled.value,
        )
      : actions.filter(
          (action) =>
            isChannelCActionVisible(action.key, user.channelDefaultClub) &&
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
    <div class="c-logo" role="img" :aria-label="homeLogo ? logoLabel : 'PARTY HOLDEM'">
      <img v-if="homeLogo" class="c-logo-cms" :src="homeLogo" alt="" />
      <template v-else-if="isDark">
        <span class="c-logo-mark"><img :src="logo" alt="" /></span>
        <img class="c-logo-text" :src="logoTextDark" alt="" />
      </template>
      <span v-else class="c-logo-full"><img :src="logo" alt="" /></span>
    </div>
    <div class="c-header-actions">
      <ChannelClubBalance v-if="!official" />
      <button
        v-partner-feature="'recharge'"
        v-if="lobbyWalletClubId"
        type="button"
        class="c-lobby-balance"
        @click="openLobbyRecharge"
      >
        <span class="c-lobby-balance__label">
          <span>{{ t('Wallet_BalanceLabel') }}</span>
          <span class="c-lobby-balance__arrow" aria-hidden="true">›</span>
        </span>
        <span class="c-lobby-balance__amount">{{ balanceText }}</span>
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
        v-if="gameStore.isRealUser"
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
        <span class="c-quick-icon"><img :src="isDark ? action.dark : action.light" alt="" /></span>
        <span>{{ t(action.label) }}</span>
      </button>
      <ChannelClubInviteButton
        v-if="showShareInvite"
        class="c-share-invite"
        :icon="isDark ? inviteShareDark : inviteShareLight"
      />
    </div>
    <ChannelCThemeSwitch />
  </div>
  <div
    v-if="!official && (!versionD || banners.length > 0)"
    class="c-banner-wrap"
    :class="{ 'c-banner-wrap--d': versionD }"
  >
    <CasinoPromoBanner
      class="c-banner"
      :banners="banners"
      :fallback-image="versionD ? '' : defaultBanner"
      :loaded="bannerLoaded"
      :refresh="refreshBanner"
    />
    <ChannelCThemeSwitch
      v-if="!showQuickRow && !versionD"
      class="c-banner-theme-switch"
      @pointerdown.stop
      @touchstart.stop
    />
  </div>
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
  display: flex;
  flex: 0 1 4.256rem;
  align-items: center;
  min-width: 0;
  height: 1.231rem;
  margin-left: 0.051rem;
  overflow: hidden;
}
.c-logo-full,
.c-logo-mark {
  position: relative;
  display: block;
  flex: none;
  height: 100%;
  overflow: hidden;

  img {
    position: absolute;
    top: -17.91%;
    height: 133.21%;
    max-width: none;
  }
}
.c-logo-full {
  width: 4.256rem;

  img {
    left: -3.4%;
    width: 103.47%;
  }
}
.c-logo-mark {
  width: 1.333rem;

  img {
    left: -10.84%;
    width: 330.3%;
  }
}
.c-logo-text {
  flex: none;
  width: 2.846rem;
  height: 100%;
  object-fit: cover;
}
.c-logo-cms {
  display: block;
  max-width: 100%;
  height: 100%;
  object-fit: contain;
  object-position: left center;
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
  .c-header-actions { min-width: 0; }
  .c-search, .c-user { flex: none; }
  .c-header-actions .c-lobby-balance {
    display: flex;
    flex: none;
    flex-direction: column;
    align-items: stretch;
    justify-content: center;
    gap: 1px;
    box-sizing: border-box;
    height: 0.923rem;
    margin-right: 0.051rem;
    padding: 0.077rem 0.154rem;
    border: 1px solid #218a82;
    border-radius: 0.205rem;
    background: rgba(20, 26, 33, 0.84);
    color: #fff;
    font: inherit;
    white-space: nowrap;

    @include theme-light-own {
      border-color: #00ffbc;
      background: transparent;
      color: #000;
    }
  }
  .c-lobby-balance__label {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.103rem;
    color: rgba(255, 255, 255, 0.78);
    font-size: 0.256rem;
    font-weight: 500;
    line-height: 0.308rem;

    @include theme-light-own {
      color: rgba(0, 0, 0, 0.78);
    }
  }
  .c-lobby-balance__arrow {
    width: 0.487rem;
    color: #21e1c4;
    font-size: 0.41rem;
    font-weight: 600;
    line-height: 0.308rem;
    text-align: right;
  }
  .c-lobby-balance__amount {
    font-size: 0.308rem;
    font-weight: 600;
    line-height: 1.2;
    text-align: left;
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
  background: rgba(255, 255, 255, 0.12);
  @include theme-light-own {
    background: #fff;
  }

  img {
    width: 0.4615rem;
    height: 0.4615rem;
  }
}
.c-header--version-d {
  .c-header-actions {
    gap: 0.154rem;
  }
  .c-theme-btn,
  .c-search {
    background: #202028;

    img {
      width: 0.462rem;
      height: 0.462rem;
      display: block;
    }

    @include theme-light-own {
      background: #fff;
    }
  }
  .c-header-actions .c-user {
    border-color: #9aff00;
    background: #f3f4f6;
    @include theme-light-own {
      border-color: #487a00;
    }
  }
}
.c-message {
  width: 0.82rem;
  height: 0.82rem;
  background: transparent;

  img {
    width: 100%;
    height: 100%;
  }
}
.c-header-actions .c-user {
  width: 0.923rem;
  height: 0.923rem;
  overflow: hidden;
  border: 1.5px solid #05c297;
  border-radius: 50%;
  background: #f3f4f6;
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
.c-quick-actions :deep(.c-share-invite) {
  --club-invite-color: rgba(255, 255, 255, 0.78);
  --club-invite-icon-size: 0.872rem;
  gap: 0.103rem;
  min-width: 0;
  max-width: none;
  font-size: 0.256rem;
  line-height: 1.4;
  @include theme-light-own {
    --club-invite-color: rgba(0, 0, 0, 0.78);
  }
}
.c-quick-actions button {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.103rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: rgba(255, 255, 255, 0.78);
  font: inherit;
  font-size: 0.256rem;
  line-height: 1.4;
  cursor: pointer;
  min-width: 0;
  @include theme-light-own {
    color: rgba(0, 0, 0, 0.78);
  }
}
.c-quick-actions--official {
  width: 3.795rem;
  gap: 0.359rem;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  button {
    font-weight: 500;
  }
}
.c-quick-actions button > span:last-child {
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
  max-width: 100%;
  overflow: hidden;
  overflow-wrap: anywhere;
  text-align: center;
}
.c-quick-icon {
  display: grid;
  place-items: center;
  width: 0.872rem;
  height: 0.872rem;

  img {
    display: block;
    width: 100%;
    height: 100%;
  }
}
.c-banner-wrap {
  position: relative;
  margin: 0.051rem -0.025rem 0.128rem;
}
.casino-promo-banner-container.c-banner {
  margin: 0;
}
.c-banner-wrap--d {
  margin-bottom: 0.205rem;

  .casino-promo-banner-container.c-banner :deep(.banner-viewport) {
    aspect-ratio: 372 / 236;
    border: 0;
    border-radius: 0.256rem;

    &::after {
      content: '';
      position: absolute;
      inset: 0;
      z-index: 5;
      border: 1px solid #9aff00;
      border-radius: inherit;
      pointer-events: none;
    }
  }
}
.c-banner-theme-switch {
  position: absolute;
  top: 0.16rem;
  right: 0.16rem;
  z-index: 5;
}
@media (min-width: 600px) {
  .casino-promo-banner-container.c-banner :deep(.banner-viewport) {
    max-height: clamp(100px, 9vw, 130px);
  }
}
.c-quick-row--channel .c-theme-switch {
  transform: scale(1.5);
  margin-left: 0.2rem;
}
</style>
