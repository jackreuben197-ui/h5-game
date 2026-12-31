<script lang="ts">
const sharedBannerIndexes = new Map<string, number>()
</script>

<script setup lang="ts">
import { ref, computed, onActivated, onDeactivated, onMounted, onBeforeUnmount, shallowReactive, watch } from 'vue'
import { useMainTabActive } from '@/composables/useMainTabActive'
import LobbyBannerPoster from '@/components/LobbyBannerPoster.vue'
import { useLobbyBannerAction } from '@/composables/useLobbyBannerAction'
import type { LobbyBanner, RefreshLobbyBanner } from '@/utils/lobbyBannerAssociation'
import {
  getCachedBannerMedia,
  isPotentiallyAnimatedBannerUrl,
  loadBannerMedia,
  type BannerMediaEntry,
} from '@/utils/lobbyBannerMediaCache'

const props = withDefaults(
  defineProps<{
    banners: LobbyBanner[]
    fallbackImage: string
    loaded: boolean
    immersive?: boolean
    refresh?: RefreshLobbyBanner
    autoplayDuration?: number
    transitionDuration?: number
  }>(),
  {
    refresh: undefined,
    immersive: false,
    autoplayDuration: 3500,
    transitionDuration: 600,
  },
)

const sourceBanners = computed(() => {
  const seen = new Set<string>()
  return props.banners.filter((banner) => {
    const url = banner.imageUrl?.trim()
    if (!url || seen.has(url)) return false
    seen.add(url)
    return true
  })
})
const imageUrls = computed(() => sourceBanners.value.map((banner) => banner.imageUrl.trim()))

const banners = computed(() => {
  if (sourceBanners.value.length) {
    return sourceBanners.value.map((banner, index) => ({
      id: `${index}-${banner.imageUrl.trim()}`,
      img: banner.imageUrl.trim(),
      banner,
    }))
  }
  return props.loaded
    ? [{ id: `0-${props.fallbackImage}`, img: props.fallbackImage, banner: undefined }]
    : []
})

// 点击关联了比赛模板或海报的 Banner：先刷新配置，再跳转详情或打开海报。
const { busy: actionBusy, posterOpen, posterSrc, closeBanner, openBanner } = useLobbyBannerAction(
  () => props.refresh ?? (async () => undefined),
)
let suppressTap = false

function activeBanner(): LobbyBanner | undefined {
  if (!count.value) return undefined
  const index = ((position.value % count.value) + count.value) % count.value
  return banners.value[index]?.banner
}

function openActiveBanner(): void {
  if (suppressTap || !props.refresh) return
  const banner = activeBanner()
  if (!banner?.association) return
  void openBanner(banner)
}

const count = computed(() => banners.value.length)
const loop = computed(() => count.value > 1)
const COPIES = 3

const slides = computed(() => {
  if (!loop.value) return banners.value.map((b, i) => ({ ...b, key: `${b.id}-${i}` }))
  const out: Array<(typeof banners.value)[number] & { key: string }> = []
  for (let c = 0; c < COPIES; c++) {
    banners.value.forEach((b, i) => out.push({ ...b, key: `${b.id}-${c}-${i}` }))
  }
  return out
})

const signature = computed(() =>
  sourceBanners.value.map((banner) => `${banner.id}:${banner.imageUrl.trim()}`).join('|'),
)
function syncedPosition(): number {
  if (!loop.value) return 0
  const saved = sharedBannerIndexes.get(signature.value) ?? 0
  return count.value + (saved < count.value ? saved : 0)
}

const isTabActive = useMainTabActive()
const isViewActive = ref(true)
const isDocumentVisible = ref(document.visibilityState !== 'hidden')
const isInViewport = ref(true)
const isPlaying = computed(
  () => isTabActive.value && isViewActive.value && isDocumentVisible.value && isInViewport.value,
)
let viewportObserver: IntersectionObserver | undefined

const position = ref(syncedPosition())
const transitionMs = ref(0)
const dragOffset = ref(0)
const isDragging = ref(false)
const isAnimating = ref(false)
const isImageReady = ref(props.loaded)
const progressKey = ref(0)
const viewportRef = ref<HTMLElement | null>(null)
const trackRef = ref<HTMLElement | null>(null)

let autoplayTimer: ReturnType<typeof setTimeout> | null = null
let settleTimer: ReturnType<typeof setTimeout> | null = null

let pointerId: number | null = null
let startX = 0
let startY = 0
let axisLocked: 'x' | 'y' | null = null
let dragStartOffset = 0
let lastMoveX = 0
let lastMoveT = 0
let velocityX = 0

const trackStyle = computed(() => ({
  transform: `translate3d(calc(${-position.value * 100}% + ${dragOffset.value}px), 0, 0)`,
  transitionDuration: `${transitionMs.value}ms`,
}))

function clearTimers() {
  if (autoplayTimer) {
    clearTimeout(autoplayTimer)
    autoplayTimer = null
  }
  if (settleTimer) {
    clearTimeout(settleTimer)
    settleTimer = null
  }
}

function scheduleNext() {
  if (autoplayTimer) clearTimeout(autoplayTimer)
  if (!loop.value || !isImageReady.value || !isPlaying.value) return
  autoplayTimer = setTimeout(() => goTo(position.value + 1), props.autoplayDuration)
}

function normalize(pos: number) {
  let p = pos
  while (p < count.value) p += count.value
  while (p >= 2 * count.value) p -= count.value
  return p
}

function viewportWidth() {
  return viewportRef.value?.clientWidth || 1
}

function goTo(target: number, durationMs = props.transitionDuration) {
  if (!loop.value) return
  const clamped = Math.max(0, Math.min(COPIES * count.value - 1, target))
  isAnimating.value = true
  transitionMs.value = durationMs
  dragOffset.value = 0
  position.value = clamped
  sharedBannerIndexes.set(signature.value, clamped % count.value)
  progressKey.value++

  if (settleTimer) clearTimeout(settleTimer)
  settleTimer = setTimeout(() => {
    transitionMs.value = 0
    position.value = normalize(position.value)
    isAnimating.value = false
    scheduleNext()
  }, durationMs)
}

function currentTrackOffset(): number {
  const el = trackRef.value
  if (!el) return -position.value * viewportWidth() + dragOffset.value
  const transform = getComputedStyle(el).transform
  if (!transform || transform === 'none') return -position.value * viewportWidth() + dragOffset.value
  const matrix = new DOMMatrixReadOnly(transform)
  return Number.isFinite(matrix.m41) ? matrix.m41 : -position.value * viewportWidth()
}

function releasePointer(id: number) {
  const el = viewportRef.value
  if (el && el.hasPointerCapture(id)) {
    el.releasePointerCapture(id)
  }
}

function onPointerDown(e: PointerEvent) {
  if (e.pointerType === 'mouse' && e.button !== 0) return
  suppressTap = false
  if (!loop.value) return
  pointerId = e.pointerId
  startX = e.clientX
  startY = e.clientY
  lastMoveX = e.clientX
  lastMoveT = performance.now()
  velocityX = 0
  axisLocked = null
  isDragging.value = false
  clearTimers()

  if (isAnimating.value) {
    const offset = currentTrackOffset()
    transitionMs.value = 0
    dragOffset.value = offset + position.value * viewportWidth()
    isAnimating.value = false
  }
  dragStartOffset = dragOffset.value
  viewportRef.value?.setPointerCapture(e.pointerId)
}

function onPointerMove(e: PointerEvent) {
  if (pointerId !== e.pointerId) return
  const dx = e.clientX - startX
  const dy = e.clientY - startY

  if (!axisLocked) {
    if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return
    axisLocked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y'
    suppressTap = true
    if (axisLocked === 'y') {
      releasePointer(e.pointerId)
      pointerId = null
      resumeAfterPointer()
      return
    }
    isDragging.value = true
    transitionMs.value = 0
  }

  if (axisLocked === 'x') {
    const now = performance.now()
    const dt = now - lastMoveT
    if (dt >= 8) {
      const instant = (e.clientX - lastMoveX) / dt
      velocityX = velocityX * 0.6 + instant * 0.4
      lastMoveX = e.clientX
      lastMoveT = now
    }
    const width = viewportWidth()
    const maxRight = position.value * width
    const maxLeft = -(COPIES * count.value - 1 - position.value) * width
    dragOffset.value = Math.max(maxLeft, Math.min(maxRight, dragStartOffset + dx))
  }
}

function settleFromOffset() {
  const width = viewportWidth()
  const pos = position.value - dragOffset.value / width
  const stale = performance.now() - lastMoveT > 120
  let target = Math.round(pos)
  if (!stale && Math.abs(velocityX) > 0.35) {
    target = velocityX < 0 ? Math.ceil(pos) : Math.floor(pos)
  }
  const remaining = Math.abs(target - pos) * width
  const duration = Math.max(180, Math.round(props.transitionDuration * Math.min(1, remaining / width)))
  goTo(target, duration)
}

function resumeAfterPointer() {
  if (dragOffset.value !== 0) {
    settleFromOffset()
  } else {
    scheduleNext()
  }
}

function finishDrag(e: PointerEvent) {
  if (pointerId !== e.pointerId) return
  pointerId = null
  releasePointer(e.pointerId)

  if (!isDragging.value) {
    resumeAfterPointer()
    return
  }
  isDragging.value = false
  settleFromOffset()
}

function onPointerCancel(e: PointerEvent) {
  if (pointerId !== e.pointerId) return
  pointerId = null
  if (isDragging.value) {
    isDragging.value = false
    velocityX = 0
    settleFromOffset()
  } else {
    resumeAfterPointer()
  }
}

const mediaEntries = shallowReactive<Record<string, BannerMediaEntry>>({})
const activeUrl = computed(() => slides.value[position.value]?.img ?? '')

watch(
  [imageUrls, activeUrl, isPlaying],
  ([urls, active, playing]) => {
    for (const url of urls) {
      const cached = getCachedBannerMedia(url)
      if (cached) {
        mediaEntries[url] = cached
        continue
      }
      if (isPotentiallyAnimatedBannerUrl(url) && !(playing && url === active)) continue
      void loadBannerMedia(url).then((entry) => {
        mediaEntries[url] = entry
      })
    }
  },
  { immediate: true },
)

function imageSource(url: string, index: number): string | undefined {
  const entry = mediaEntries[url]
  const animated = entry ? entry.animated : isPotentiallyAnimatedBannerUrl(url)
  if (animated && !(isPlaying.value && index === position.value)) {
    return entry?.staticFrameUrl || undefined
  }
  if (entry) return entry.playSrc
  return animated ? undefined : url || undefined
}

function onImageLoad(index: number) {
  if (isImageReady.value || index !== position.value) return
  isImageReady.value = true
  progressKey.value++
  scheduleNext()
}

function useFallbackImage(event: Event) {
  const image = event.target as HTMLImageElement
  if (image.getAttribute('src') === props.fallbackImage) return
  image.src = props.fallbackImage
}

watch(banners, () => {
  closeBanner()
  clearTimers()
  transitionMs.value = 0
  dragOffset.value = 0
  isAnimating.value = false
  position.value = syncedPosition()
  progressKey.value++
  scheduleNext()
})

watch(isPlaying, (playing) => {
  if (!playing) {
    if (autoplayTimer) clearTimeout(autoplayTimer)
    autoplayTimer = null
    return
  }
  if (isDragging.value || isAnimating.value) return
  position.value = syncedPosition()
  progressKey.value++
  scheduleNext()
})

function onVisibilityChange() {
  isDocumentVisible.value = document.visibilityState !== 'hidden'
}

onActivated(() => {
  isViewActive.value = true
})
onDeactivated(() => {
  isViewActive.value = false
})

onMounted(() => {
  document.addEventListener('visibilitychange', onVisibilityChange)
  if (typeof IntersectionObserver !== 'undefined' && viewportRef.value) {
    viewportObserver = new IntersectionObserver(
      ([entry]) => {
        if (entry) isInViewport.value = entry.isIntersecting
      },
      { threshold: 0.01 },
    )
    viewportObserver.observe(viewportRef.value)
  }
  scheduleNext()
})

onBeforeUnmount(() => {
  document.removeEventListener('visibilitychange', onVisibilityChange)
  viewportObserver?.disconnect()
  clearTimers()
})
</script>

<template>
  <div class="casino-promo-banner-container" data-banner-swipe="1">
    <div
      ref="viewportRef"
      class="banner-viewport"
      :class="{ 'is-dragging': isDragging, 'is-static': !loop, 'is-immersive': immersive }"
      @pointerdown="onPointerDown"
      @pointermove="onPointerMove"
      @pointerup="finishDrag"
      @pointercancel="onPointerCancel"
      @lostpointercapture="onPointerCancel"
      @click="openActiveBanner"
    >
      <div ref="trackRef" class="banner-track" :class="{ 'is-ready': isImageReady }" :style="trackStyle">
        <div
          v-for="(slide, index) in slides"
          :key="slide.key"
          class="banner-slide"
          :class="{ 'is-active': index === position }"
        >
          <img
            :src="imageSource(slide.img, index)"
            alt=""
            class="banner-backdrop"
            aria-hidden="true"
            draggable="false"
            @error="useFallbackImage"
          />
          <img
            :src="imageSource(slide.img, index)"
            alt=""
            class="banner-img"
            draggable="false"
            @load="onImageLoad(index)"
            @error="useFallbackImage"
          />
          <van-icon
            v-if="slide.banner?.association"
            class="banner-arrow"
            :class="{ 'is-busy': actionBusy && index === position }"
            name="arrow"
            aria-hidden="true"
          />
        </div>
      </div>

      <div v-if="loop && isImageReady" class="banner-progress-track">
        <div
          :key="progressKey"
          class="banner-progress-bar"
          :class="{ 'is-paused': isDragging || !isPlaying }"
          :style="{
            animationDuration: `${props.autoplayDuration}ms`,
          }"
        ></div>
      </div>
    </div>
    <LobbyBannerPoster :src="posterSrc" :open="posterOpen" @close="closeBanner" />
  </div>
</template>

<style scoped lang="scss">
.casino-promo-banner-container {
  margin: 0.1538rem 0.2308rem 0;
  position: relative;
  user-select: none;
}

.banner-viewport {
  position: relative;
  width: 100%;
  aspect-ratio: var(--banner-ratio, 372 / 144);
  border-radius: 0.2564rem;
  border: 0.5px solid #00ffbc;
  box-sizing: border-box;
  overflow: hidden;
  touch-action: pan-y;
  cursor: grab;

  &.is-dragging {
    cursor: grabbing;
  }

  &.is-static {
    cursor: default;
  }
}

.banner-track {
  display: flex;
  width: 100%;
  height: 100%;
  will-change: transform;
  transition-property: transform;
  transition-timing-function: ease;
}

.banner-slide {
  flex: 0 0 100%;
  width: 100%;
  height: 100%;
  position: relative;
  background: #181b24;
  opacity: 0;
  transition: opacity 0.35s ease-in-out;

  .banner-img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    object-position: center bottom;
    display: block;
    pointer-events: none;
    -webkit-user-drag: none;
  }
}

.banner-backdrop {
  display: none;
}

.banner-arrow {
  position: absolute;
  top: 50%;
  right: clamp(8px, 0.32rem, 22px);
  display: grid;
  width: clamp(22px, 0.6rem, 32px);
  aspect-ratio: 1;
  place-items: center;
  transform: translateY(-50%);
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.28);
  color: rgba(255, 255, 255, 0.76);
  font-size: clamp(14px, 0.38rem, 20px);
  -webkit-text-stroke: 0.7px currentColor;
  text-shadow: 0 1px 4px #0006;
  pointer-events: none;
  z-index: 3;

  &.is-busy {
    opacity: 0.5;
  }
}

@media (min-width: 600px) {
  .banner-slide {
    overflow: hidden;
  }

  .banner-slide .banner-backdrop {
    position: absolute;
    inset: 0;
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    filter: blur(24px);
    transform: scale(1.15);
    pointer-events: none;
  }

  .banner-slide .banner-img {
    position: relative;
    width: auto;
    max-width: 100%;
    aspect-ratio: var(--banner-img-ratio, 372 / 144);
    margin: 0 auto;
  }
}

:root[data-theme='light'] .banner-viewport {
  border-width: 1px;
}

.banner-track.is-ready .banner-slide {
  opacity: 1;
}

// ── Glowing Bottom Progress Bar ──
.banner-progress-track {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2.5px;
  background: rgba(255, 255, 255, 0.15);
  overflow: hidden;
  z-index: 4;
}

.banner-progress-bar {
  height: 100%;
  width: 0%;
  background: linear-gradient(90deg, #60a5fa, #c084fc, #f472b6);
  box-shadow: 0 0 6px rgba(192, 132, 252, 0.85);
  animation-name: progressFill;
  animation-timing-function: linear;
  animation-fill-mode: forwards;

  &.is-paused {
    animation-play-state: paused;
  }
}

@media (max-width: 599px) {
  .banner-viewport.is-immersive {
    --banner-fade: linear-gradient(
      to bottom,
      #000 0%,
      rgba(0, 0, 0, 1) 80%,
      rgba(0, 0, 0, 0.997) 82%,
      rgba(0, 0, 0, 0.977) 84%,
      rgba(0, 0, 0, 0.928) 86%,
      rgba(0, 0, 0, 0.84) 88%,
      rgba(0, 0, 0, 0.713) 90%,
      rgba(0, 0, 0, 0.553) 92%,
      rgba(0, 0, 0, 0.373) 94%,
      rgba(0, 0, 0, 0.197) 96%,
      rgba(0, 0, 0, 0.058) 98%,
      rgba(0, 0, 0, 0) 100%
    );

    .banner-slide {
      -webkit-mask-image: var(--banner-fade);
      mask-image: var(--banner-fade);
    }

    .banner-progress-track {
      right: 40%;
      bottom: 8%;
      left: 40%;
      border-radius: 2px;
      background: rgba(128, 128, 128, 0.35);
    }
  }
}

@keyframes progressFill {
  0% {
    width: 0%;
  }
  100% {
    width: 100%;
  }
}
</style>

