<script setup lang="ts">
import { ref } from 'vue'
import MainBottomTab from './MainBottomTab.vue'
import { useMainTabSwipe } from '@/composables/useMainTabSwipe'

const content = ref<HTMLElement | null>(null)
const preview = ref<HTMLElement | null>(null)
const menu = ref<InstanceType<typeof MainBottomTab> | null>(null)
const swipe = useMainTabSwipe(content, preview, menu)
</script>

<template>
  <div class="standalone-tab-page">
    <div ref="preview" class="preview" hidden inert aria-hidden="true"></div>
    <div ref="content" class="page" @touchstart.passive="swipe.start" @touchmove="swipe.move"
      @touchend="swipe.end" @touchcancel="swipe.cancel" @click.capture="swipe.guardClick">
      <slot />
    </div>
    <MainBottomTab ref="menu" />
  </div>
</template>

<style scoped>
.standalone-tab-page { position: relative; height: 100%; overflow-x: clip; }
.page { position: relative; height: 100%; touch-action: pan-y; }
.preview { position: absolute; inset: 0; overflow: hidden; pointer-events: none; }
.preview :deep(.main-swipe-label) { padding: calc(env(safe-area-inset-top) + 1rem) 5%; }
</style>
