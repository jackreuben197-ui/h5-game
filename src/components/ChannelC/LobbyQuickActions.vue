<script setup lang="ts">
import { t } from '@/i18n'
import ThemeQuickSwitch from '@/components/ThemeQuickSwitch.vue'
import type { ChannelCAction } from '@/features/channelC/rewards'

type LobbyAction = ChannelCAction | 'shop'

defineProps<{
  official?: boolean
  actions: readonly { key: LobbyAction; label: string; icon: string }[]
}>()
defineEmits<{ action: [action: LobbyAction] }>()
</script>

<template>
  <div
    class="c-quick-row"
    :class="{ 'c-quick-row--channel': !official }"
  >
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
        <span class="c-quick-icon"><img :src="action.icon" alt="" /></span>
        <span>{{ t(action.label) }}</span>
      </button>
      <slot />
    </div>
    <ThemeQuickSwitch class="c-theme-switch" />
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
.c-quick-actions button {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 0.1rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: #fff;
  font: inherit;
  font-size: 0.256rem;
  line-height: 1.4;
  cursor: pointer;
  min-width: 0;
  @include theme-light {
    color: #000c;
  }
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
  flex-shrink: 0;
  width: 0.872rem;
  height: 0.872rem;

  img {
    display: block;
    max-width: 100%;
    max-height: 100%;
    object-fit: contain;
  }
}
.c-quick-actions :deep(.club-invite-button) {
  --club-invite-color: #fff;
  --club-invite-icon-size: 0.872rem;
  --club-invite-gap: 0.1rem;
  --club-invite-font-size: 0.256rem;
  --club-invite-label-height: 0.6rem;
  --club-invite-justify: flex-start;
  align-self: start;
  justify-self: stretch;
  min-width: 0;
  width: 100%;
  max-width: 100%;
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
