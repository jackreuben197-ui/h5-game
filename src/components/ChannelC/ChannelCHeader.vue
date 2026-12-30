<script setup lang="ts">
import { computed, defineAsyncComponent } from 'vue'
import { useRouter } from 'vue-router'
import { t } from '@/i18n'
import { useTheme } from '@/composables/useTheme'
import { useUserInfoStore } from '@/stores/userInfo'
import { useGameStore } from '@/stores/game'
import { requireRealUser } from '@/session/realUserGate'
import GuestAuthActions from '@/components/GuestAuthActions.vue'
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
import type { ChannelCAction } from '@/features/channelC/rewards'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import { useWebAppBranding } from '@/composables/useWebAppBranding'

const ChannelClubBalance = defineAsyncComponent(() => import('@/components/Club/ChannelClubBalance.vue'))
const ChannelLobbyActions = defineAsyncComponent(() => import('./ChannelLobbyActions.vue'))
const OfficialLobbyActions = defineAsyncComponent(() => import('./OfficialLobbyActions.vue'))
const OfficialLobbyBalance = defineAsyncComponent(() => import('./OfficialLobbyBalance.vue'))

const props = defineProps<{
  official?: boolean
  versionD?: boolean
  banners: LobbyBanner[]
  clubName: string
  refreshBanner: RefreshLobbyBanner
}>()
defineEmits<{ action: [action: ChannelCAction]; ready: [] }>()
const { officialLink, lobbyWallet } = useOfficialWebsite()
const lobbyWalletClubId = computed(() =>
  props.official ? (lobbyWallet.value?.lobby_wallet_club_id ?? 0) : 0,
)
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
const isApiV3 = computed(() => Boolean(props.versionD && gameStore.partnerBottomNavCount === 0))
const isApiImmersive = computed(() =>
  Boolean(props.versionD && !isApiV3.value && props.banners.length > 0),
)
const avatar = computed(() => user.userInfo?.user?.avatar || defaultAvatar)
function openAccount(path: string) {
  if (requireRealUser(() => openAccount(path))) void router.push(path)
}

</script>

<template>
  <div class="c-header-shell" :class="{ 'c-header-shell--immersive': isApiImmersive }">
    <header
      class="c-header"
      :class="{
        'c-header--channel': !official,
        'c-header--version-d': versionD,
        'c-header--api-v3': isApiV3,
        'c-header--immersive': isApiImmersive,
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
      <OfficialLobbyBalance v-else-if="lobbyWalletClubId" :club-id="lobbyWalletClubId" />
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
        v-if="gameStore.isRealUser && isApiV3"
        type="button"
        class="c-user"
        :aria-label="t('UIMine_title')"
        @click="openAccount('/mine')"
      >
        <img
          :src="avatar"
          alt=""
          @error="($event.target as HTMLImageElement).src = defaultAvatar"
        />
      </button>
      <button
        v-else-if="gameStore.isRealUser"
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
  <OfficialLobbyActions
    v-if="official"
    @vue:mounted="$emit('ready')"
    @notice="$emit('action', 'notice')"
  />
  <ChannelLobbyActions
    v-else
    :version-d="versionD"
    :banners="banners"
    :club-name="clubName"
    :refresh-banner="refreshBanner"
    @vue:mounted="$emit('ready')"
    @action="$emit('action', $event)"
  />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.c-header-shell--immersive {
  position: relative;
}
.c-header {
  height: 1.333rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.c-header--immersive {
  position: absolute;
  top: 0;
  right: 0;
  left: 0;
  z-index: 4;
  pointer-events: none;

  .c-logo,
  .c-header-actions {
    pointer-events: auto;
  }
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
}
.c-header--api-v3 {
  gap: 0.12rem;
  .c-logo {
    width: auto;
    max-width: 2.4rem;
    min-width: 1.2rem;
    flex: 0 1 2.4rem;
  }
  .c-header-actions {
    min-width: 0;
    flex: 1;
    justify-content: flex-end;
    gap: 0.14rem;
  }
  .c-theme-btn,
  .c-search,
  .c-message,
  .c-user {
    flex: none;
  }
}
.c-auth-actions {
  --guest-auth-button-height: 0.82rem;
  --guest-auth-button-padding: 0 0.4rem;
}
.c-search,
.c-theme-btn,
.c-message,
.c-user {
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
</style>
