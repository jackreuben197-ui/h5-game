<script lang="ts">
// 同一套海报跨页面切换时记住当前轮播下标，避免切页后从第 1 张重新播放。
const sharedSwipeIndexes = new Map<string, number>()
</script>

<script setup lang="ts">
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import type { SwipeInstance } from 'vant'
import ThemeQuickSwitch from '@/components/ThemeQuickSwitch.vue'
import LobbyBannerImage from '@/components/LobbyBannerImage.vue'
import type { LobbyBanner, RefreshLobbyBanner } from '@/utils/lobbyBannerAssociation'
import defaultBanner from '@/assets/images/home_header_1.png'

const props = withDefaults(
  defineProps<{
    banners: LobbyBanner[]
    refresh: RefreshLobbyBanner
    variant?: 'ab' | 'c' | 'd'
    showThemeSwitch?: boolean
    alt?: string
    fallback?: string
  }>(),
  { variant: 'ab', showThemeSwitch: true, alt: 'Banner', fallback: defaultBanner },
)

const compact = computed(() => props.variant === 'c')
const apiLarge = computed(() => props.variant === 'd')
const containerClass = computed(() =>
  apiLarge.value
    ? 'home-banner--api-d'
    : compact.value
      ? 'home-banner--compact'
      : 'home-banner',
)
const imageClass = computed(() =>
  apiLarge.value
    ? 'home-banner__img--api-d'
    : compact.value
      ? 'home-banner__img--compact'
      : 'home-banner__img',
)
const singleImage = computed(() => props.banners[0]?.imageUrl || props.fallback)
const bannersSignature = computed(() =>
  props.banners.map((item) => `${item.id}:${item.imageUrl}`).join('|'),
)
function readSyncedIndex(signature: string, length: number): number {
  if (length <= 1 || !signature) return 0
  const saved = sharedSwipeIndexes.get(signature) ?? 0
  return saved >= 0 && saved < length ? saved : 0
}
const containerRef = ref<HTMLElement | null>(null)
const swipe = ref<SwipeInstance>()
const activeIndex = ref(readSyncedIndex(bannersSignature.value, props.banners.length))
const isViewActive = ref(true)
const isDocumentVisible = ref(
  typeof document === 'undefined' ? true : document.visibilityState !== 'hidden',
)
const isInViewport = ref(true)
const isPlaybackVisible = computed(
  () => isViewActive.value && isDocumentVisible.value && isInViewport.value,
)
const mouseDrag = ref<{ id: number; x: number; y: number } | null>(null)
const suppressClick = ref(false)
let intersectionObserver: IntersectionObserver | null = null

function handleVisibilityChange() {
  isDocumentVisible.value = document.visibilityState !== 'hidden'
}

function handleSwipeChange(index: number) {
  activeIndex.value = index
  if (bannersSignature.value) {
    sharedSwipeIndexes.set(bannersSignature.value, index)
  }
}

onMounted(() => {
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', handleVisibilityChange)
  }
  if (typeof IntersectionObserver !== 'undefined' && containerRef.value) {
    intersectionObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0]
        if (entry) isInViewport.value = entry.isIntersecting
      },
      { threshold: 0.01 },
    )
    intersectionObserver.observe(containerRef.value)
  }
})

onActivated(() => {
  isViewActive.value = true
  const synced = readSyncedIndex(bannersSignature.value, props.banners.length)
  if (synced !== activeIndex.value) {
    activeIndex.value = synced
    swipe.value?.swipeTo(synced, { immediate: true })
  }
})

onDeactivated(() => {
  isViewActive.value = false
})

onBeforeUnmount(() => {
  if (typeof document !== 'undefined') {
    document.removeEventListener('visibilitychange', handleVisibilityChange)
  }
  intersectionObserver?.disconnect()
  intersectionObserver = null
})

watch(
  () => props.banners,
  (list) => {
    mouseDrag.value = null
    const synced = readSyncedIndex(bannersSignature.value, list.length)
    activeIndex.value = synced
    if (list.length > 1) {
      swipe.value?.swipeTo(synced, { immediate: true })
    }
  },
)

function startMouseDrag(event: PointerEvent) {
  if (event.pointerType !== 'mouse' || event.button !== 0) return
  const target = event.target as Element
  suppressClick.value = false
  mouseDrag.value = { id: event.pointerId, x: event.clientX, y: event.clientY }
  // 让短按保留原点击目标，拖到 Banner 外也能收到松手事件。
  target.setPointerCapture(event.pointerId)
}

function trackMouseDrag(event: PointerEvent) {
  const start = mouseDrag.value
  if (!start || start.id !== event.pointerId) return
  if (Math.max(Math.abs(event.clientX - start.x), Math.abs(event.clientY - start.y)) >= 8) {
    suppressClick.value = true
  }
}

function endMouseDrag(event: PointerEvent) {
  const start = mouseDrag.value
  if (!start || start.id !== event.pointerId) return
  mouseDrag.value = null
  if (event.type !== 'pointerup') return
  const dx = event.clientX - start.x
  const dy = event.clientY - start.y
  if (Math.abs(dx) < 24 || Math.abs(dx) <= Math.abs(dy)) return
  suppressClick.value = true
  if (dx < 0) swipe.value?.next()
  else swipe.value?.prev()
}

function guardBannerClick(event: MouseEvent) {
  if (!suppressClick.value || event.detail === 0) return
  event.preventDefault()
  event.stopPropagation()
}
</script>

<template>
  <div ref="containerRef" :class="containerClass" data-banner-swipe="1">
    <van-swipe
      v-if="banners.length > 1"
      ref="swipe"
      class="home-banner__swipe"
      loop
      lazy-render
      touchable
      :initial-swipe="activeIndex"
      :autoplay="mouseDrag || !isPlaybackVisible ? 0 : 3000"
      @change="handleSwipeChange"
      @touchstart.capture="suppressClick = false"
      @drag-start="suppressClick = true"
      @pointerdown="startMouseDrag"
      @pointermove="trackMouseDrag"
      @pointerup="endMouseDrag"
      @lostpointercapture="endMouseDrag"
      @click.capture="guardBannerClick"
    >
      <van-swipe-item
        v-for="(banner, index) in banners"
        :key="banner.id > 0 ? `banner-${banner.id}` : index"
      >
        <LobbyBannerImage
          :class="imageClass"
          :src="banner.imageUrl"
          :banner="banner"
          :refresh="refresh"
          :alt="alt"
          :fallback="fallback"
          :active="isPlaybackVisible && activeIndex === index"
        />
      </van-swipe-item>
      <template #indicator="{ active, total }">
        <div class="home-banner__dots">
          <span
            v-for="i in total"
            :key="i"
            class="home-banner__dot"
            :class="{ 'is-active': i - 1 === active }"
          ></span>
        </div>
      </template>
    </van-swipe>
    <LobbyBannerImage
      v-else-if="singleImage"
      :class="imageClass"
      :src="singleImage"
      :banner="banners[0]"
      :refresh="refresh"
      :alt="alt"
      :fallback="fallback"
      :active="isPlaybackVisible"
    />
    <ThemeQuickSwitch
      v-if="showThemeSwitch"
      class="home-banner__theme-switch"
      @pointerdown.stop
      @touchstart.stop
    />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.home-banner,
.home-banner--compact,
.home-banner--api-d {
  position: relative;
  width: 100%;
  overflow: hidden;
}

.home-banner {
  height: 3.68rem;
  border-radius: 0.8rem;
  background: #f5f5f5;
}

.home-banner--compact {
  aspect-ratio: 372 / 69;
  margin: 0.2rem 0 0.25rem;
  border-radius: 0.282rem;
}

.home-banner--api-d {
  aspect-ratio: 372 / 177;
  margin: 0.1rem 0 0.205rem;
  border-radius: 0.256rem;

  // 三项和四项底栏共用这个画幅，单图和轮播都填满同一个容器。
  > .home-banner__swipe,
  > .home-banner__img--api-d {
    position: absolute;
    inset: 0;
  }
}

.home-banner__swipe {
  width: 100%;
  height: 100%;
  touch-action: pan-y;
}

.home-banner__img,
.home-banner__img--compact,
.home-banner__img--api-d {
  width: 100%;
  height: 100%;
}

.home-banner__img {
  border-radius: 0.8rem;
}

.home-banner__img--compact {
  border-radius: 0.282rem;

  :deep(.lobby-banner-image__art) {
    border: 1px solid #69beff;
    @include version-d {
      border-color: transparent;
    }
  }
}

.home-banner__img--api-d {
  border-radius: 0.256rem;

  :deep(.lobby-banner-image__art) {
    border: 1px solid #7455d8;
    @include theme-dark {
      border-color: rgba(188, 164, 255, 0.45);
    }
  }
}

.home-banner__theme-switch {
  position: absolute;
  top: 0.35rem;
  right: 0.3rem;
  z-index: 3;
  transform: scale(2);
  transform-origin: top right;
}

.home-banner--compact .home-banner__theme-switch {
  top: 0.16rem;
  right: 0.16rem;
  transform: scale(1.5);
}

.home-banner__dots {
  position: absolute;
  bottom: 0.16rem;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 0.12rem;
}

.home-banner__dot {
  width: 0.16rem;
  height: 0.16rem;
  aspect-ratio: 1/1;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.51);

  &.is-active {
    background: #00ff8f;
  }
}
</style>
