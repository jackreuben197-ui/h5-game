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
import type { ChannelCAction } from '@/features/channelC/rewards'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'

const ChannelClubBalance = defineAsyncComponent(() => import('@/components/Club/ChannelClubBalance.vue'))
const ChannelLobbyActions = defineAsyncComponent(() => import('./ChannelLobbyActions.vue'))
const OfficialLobbyActions = defineAsyncComponent(() => import('./OfficialLobbyActions.vue'))
const OfficialLobbyBalance = defineAsyncComponent(() => import('./OfficialLobbyBalance.vue'))

const props = defineProps<{
  official?: boolean
  versionD?: boolean
  banners: LobbyBanner[]
  bannerLoaded: boolean
  clubName: string
  refreshBanner: RefreshLobbyBanner
}>()
defineEmits<{ action: [action: ChannelCAction]; ready: [] }>()
const { officialLink, lobbyWallet } = useOfficialWebsite()
const lobbyWalletClubId = computed(() =>
  props.official ? (lobbyWallet.value?.lobby_wallet_club_id ?? 0) : 0,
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
const homeLogo = computed(() =>
  props.official ? officialLink.value?.lobby_icon || '' : user.channelDefaultClub?.home_logo || '',
)
const logoLabel = computed(() =>
  props.official ? officialLink.value?.desktop_name || 'PARTY HOLDEM' : props.clubName,
)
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
        'c-header--lobby-wallet': lobbyWalletClubId,
      }"
    >
      <div
        class="c-logo"
        :class="{ 'c-logo--adaptive': !isDark && isApiImmersive }"
        role="img"
        :aria-label="homeLogo ? logoLabel : 'PARTY HOLDEM'"
      >
        <img v-if="homeLogo" class="c-logo-cms" :src="homeLogo" alt="" />
        <template v-else>
          <template v-if="isDark || isApiImmersive">
            <span class="c-logo-mark"><img :src="logo" alt="" /></span>
            <img class="c-logo-text" :src="logoTextDark" alt="" />
          </template>
          <span v-if="!isDark" class="c-logo-full"><img :src="logo" alt="" /></span>
        </template>
      </div>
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
      :banner-loaded="bannerLoaded"
      :club-name="clubName"
      :refresh-banner="refreshBanner"
      @vue:mounted="$emit('ready')"
      @action="$emit('action', $event)"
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
}
.c-header--api-v3 {
  gap: 0.12rem;
  .c-logo {
    width: auto;
    max-width: 2.4rem;
    min-width: 1.2rem;
    flex: 0 1 2.4rem;
  }
  .c-logo-mark {
    width: 0.766rem;
    height: 0.707rem;
  }
  .c-logo-text {
    width: 1.634rem;
    height: 0.707rem;
  }
  .c-logo-full {
    width: 2.4rem;
    height: 0.694rem;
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
    background: rgba(255, 255, 255, 0.09);
    box-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.22);

    img {
      width: 0.462rem;
      height: 0.462rem;
      display: block;
    }

    @include theme-light-own {
      background: rgba(255, 255, 255, 0.86);
      box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.07);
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
.c-logo--adaptive {
  .c-logo-mark,
  .c-logo-text {
    display: none;
  }
}
@media (max-width: 599px) {
  .c-header-shell--immersive {
    position: relative;

    .c-header {
      position: absolute;
      top: 0;
      right: 0;
      left: 0;
      z-index: 4;
      pointer-events: none;
    }

    .c-logo,
    .c-header-actions {
      pointer-events: auto;
    }

    .c-header.c-header--version-d .c-header-actions :deep(.club-balance),
    .c-header.c-header--version-d .c-header-actions .c-theme-btn,
    .c-header.c-header--version-d .c-header-actions .c-search {
      background: rgba(12, 13, 18, 0.7);
      box-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.22);
      -webkit-backdrop-filter: blur(0.25rem);
      backdrop-filter: blur(0.25rem);
    }

    .c-header.c-header--version-d .c-header-actions :deep(.club-balance) {
      align-items: center;
      height: 0.82rem;
      padding: 0 0.22rem;
      border-radius: 0.18rem;
    }

    .c-header.c-header--version-d .c-header-actions :deep(.club-balance__label) {
      color: rgba(255, 255, 255, 0.88);
    }

    .c-header.c-header--version-d .c-header-actions :deep(.club-balance__amount) {
      color: #9aff00;
    }

    .c-logo--adaptive {
      .c-logo-mark,
      .c-logo-text {
        display: block;
      }

      .c-logo-full {
        display: none;
      }
    }

    .c-theme-btn img {
      @include theme-light-own {
        content: url('@/assets/channelD/theme-moon-lime-bright.svg');
      }
    }

    .c-search img {
      @include theme-light-own {
        content: url('@/assets/channelD/search-lime-dark.svg');
      }
    }
  }
}
</style>
