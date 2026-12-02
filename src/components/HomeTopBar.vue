<script setup lang="ts">
import GuestAuthActions from '@/components/GuestAuthActions.vue'
import { ref } from 'vue'
import OfficialActivityDialog from '@/components/OfficialActivityDialog.vue'
import { t } from '@/i18n'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'

const showActivity = ref(false)
const { isOfficialActivityEnabled } = useOfficialWebsite()

withDefaults(defineProps<{ standalone?: boolean; official?: boolean }>(), {
  standalone: false,
  official: false,
})
</script>

<template>
  <div class="home-top-bar" :class="{ 'home-top-bar--standalone': standalone }">
    <span class="home-top-bar__logo">POKER</span>
    <button v-if="official && isOfficialActivityEnabled" class="activity-entry" type="button" @click="showActivity = true">
      <img src="@/assets/channelC/announcement.svg" alt="" />
      {{ t('UIChannelC_Announcements') }}
    </button>
    <GuestAuthActions />
  </div>
  <OfficialActivityDialog v-model:show="showActivity" />
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.activity-entry {
  display: flex;
  align-items: center;
  gap: 0.1rem;
  padding: 0.1rem;
  border: 0;
  background: transparent;
  color: var(--c-text, #fff);
  font-size: 0.32rem;
  cursor: pointer;
  img { width: 0.6rem; height: 0.6rem; }
}

.home-top-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  padding: 0.2rem 0 0;
}

.home-top-bar--standalone {
  position: relative;
  z-index: 2;
  padding: calc(var(--app-content-safe-area-top, env(safe-area-inset-top)) + 0.6rem) 0.4rem 0;
}

.home-top-bar__logo {
  color: #fff;
  font-family: 'HONOR Sans CN', sans-serif;
  font-size: 0.54rem;
  font-weight: 900;
  letter-spacing: 0.05rem;
  text-shadow:
    0.5px 0 0 currentColor,
    -0.5px 0 0 currentColor,
    0 0.5px 0 currentColor,
    0 -0.5px 0 currentColor;

  @include theme-light {
    color: #000;
  }
}
</style>
