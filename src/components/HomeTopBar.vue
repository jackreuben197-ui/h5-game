<script setup lang="ts">
import { computed, ref } from 'vue'
import OfficialActivityDialog from '@/components/OfficialActivityDialog.vue'
import noticeDark from '@/assets/channelC/announcement-dark.webp'
import noticeLight from '@/assets/channelC/announcement-light.webp'
import { useTheme } from '@/composables/useTheme'
import { t } from '@/i18n'
import { requireRealUser } from '@/session/realUserGate'
import { useGameStore } from '@/stores/game'

const props = withDefaults(defineProps<{ standalone?: boolean; sticky?: boolean; official?: boolean }>(), {
  standalone: false,
  sticky: false,
  official: false,
})

const gameStore = useGameStore()
const { isLight } = useTheme()
const showActivity = ref(false)
const activityIcon = computed(() => (isLight.value ? noticeLight : noticeDark))

function openGuestAuth(mode: 'login' | 'register'): void {
  requireRealUser(undefined, { mode })
}
</script>

<template>
  <div
    class="home-top-bar"
    :class="{
      'home-top-bar--standalone': standalone,
      'home-top-bar--sticky': props.sticky && !gameStore.isRealUser,
    }"
  >
    <button v-if="official" class="home-top-bar__activity" type="button" @click="showActivity = true">
      <img :src="activityIcon" alt="" />
      <span>{{ t('UIChannelC_Announcements') }}</span>
    </button>
    <div v-if="!gameStore.isRealUser" class="home-top-bar__actions">
      <button
        class="home-top-bar__btn home-top-bar__btn--register"
        type="button"
        @click="openGuestAuth('register')"
      >
        {{ t('UILogin_TitleRegister') }}
      </button>
      <button
        class="home-top-bar__btn home-top-bar__btn--login"
        type="button"
        @click="openGuestAuth('login')"
      >
        {{ t('UIClub_Mlist_denglu') }}
      </button>
    </div>
  </div>
  <OfficialActivityDialog v-if="official" v-model:show="showActivity" />
</template>

<style scoped lang="scss">
.home-top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.14rem;
  flex-shrink: 0;
  padding: 0.2rem 0 0;
}

.home-top-bar--standalone {
  position: relative;
  z-index: 2;
  padding: calc(var(--app-content-safe-area-top, env(safe-area-inset-top)) + 0.6rem) 0.4rem 0;
}

.home-top-bar--sticky {
  position: sticky;
  top: 0;
  z-index: 6;
  padding-bottom: 0.24rem;
  background: linear-gradient(180deg, rgba(34, 34, 34, 0.86) 62%, rgba(34, 34, 34, 0) 100%);
  backdrop-filter: blur(8.5px);
  -webkit-backdrop-filter: blur(8.5px);
}

.home-top-bar__actions {
  display: flex;
  gap: 0.14rem;
  flex: 1;
}

.home-top-bar__activity {
  display: flex;
  align-items: center;
  flex: none;
  gap: 0.08rem;
  padding: 0.08rem 0.24rem 0.08rem 0.12rem;
  border: 0.02rem solid rgba(249, 249, 249, 0.15);
  border-radius: 0.56rem;
  background: rgba(128, 128, 128, 0.2);
  backdrop-filter: blur(8.5px);
  -webkit-backdrop-filter: blur(8.5px);
  color: #f9f9f9;
  font-family: 'PingFang SC', sans-serif;
  font-size: 0.3rem;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;

  img {
    width: 0.48rem;
    height: 0.48rem;
  }

  &:active {
    opacity: 0.85;
  }
}

.home-top-bar__btn {
  display: flex;
  align-items: center;
  justify-content: center;
  flex: 1 1 0;
  min-width: 0;
  padding: 0.12rem 0.65rem;
  border: none;
  border-radius: 0.56rem;
  font-family: 'PingFang SC', sans-serif;
  font-size: 0.3rem;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;

  &:active {
    opacity: 0.85;
  }
}

.home-top-bar__btn--register {
  background: rgba(128, 128, 128, 0.2);
  color: #f9f9f9;
  border: 0.02rem solid rgba(249, 249, 249, 0.15);
  backdrop-filter: blur(8.5px);
  -webkit-backdrop-filter: blur(8.5px);
}

.home-top-bar__btn--login {
  background: rgba(250, 43, 75, 0.8);
  color: #f9f9f9;
  border: 0.02rem solid rgba(249, 249, 249, 0.25);
  backdrop-filter: blur(8.5px);
  -webkit-backdrop-filter: blur(8.5px);
}
</style>

<style lang="scss">
:root[data-theme='light'] .home-top-bar--sticky {
  background: linear-gradient(180deg, rgba(249, 249, 249, 0.88) 62%, rgba(249, 249, 249, 0) 100%);
}
</style>
