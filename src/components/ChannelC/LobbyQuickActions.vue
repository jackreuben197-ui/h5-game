<script setup lang="ts">
import { t } from '@/i18n'
import { useTheme } from '@/composables/useTheme'
import ChannelCThemeSwitch from './ChannelCThemeSwitch.vue'
import type { ChannelCAction } from '@/features/channelC/rewards'

type LobbyAction = ChannelCAction | 'shop'

defineProps<{
  official?: boolean
  hideThemeSwitch?: boolean
  actions: readonly { key: LobbyAction; label: string; dark: string; light: string }[]
}>()
defineEmits<{ action: [action: LobbyAction] }>()
const { isDark } = useTheme()
</script>

<template>
  <div class="c-quick-row" :class="{ 'c-quick-row--channel': !official }">
    <div class="c-quick-actions" :class="{ 'c-quick-actions--official': official }">
      <button
        v-for="action in actions"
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
      <slot />
    </div>
    <ChannelCThemeSwitch v-if="!hideThemeSwitch" />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.c-quick-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 1.59rem;
  gap: 0.2rem;
}
.c-quick-actions {
  display: grid;
  align-items: start;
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
  justify-content: flex-start;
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
  flex-shrink: 0;
  width: 0.872rem;
  height: 0.872rem;

  img {
    display: block;
    width: 100%;
    height: 100%;
  }
}
.c-quick-row--channel .c-theme-switch {
  transform: scale(1.5);
  margin-left: 0.2rem;
}
</style>
