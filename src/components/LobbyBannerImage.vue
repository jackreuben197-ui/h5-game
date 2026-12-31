<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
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
    banner?: LobbyBanner
    src: string
    alt: string
    fallback?: string
    refresh: RefreshLobbyBanner
    active?: boolean
  }>(),
  { banner: undefined, fallback: undefined, active: true },
)

const { busy, posterOpen, posterSrc, currentBanner, actionLabel, closeBanner, setBanner, openBanner } =
  useLobbyBannerAction(() => props.refresh)
setBanner(props.banner)
watch(() => props.banner, setBanner)

const mediaEntry = shallowRef<BannerMediaEntry | null>(getCachedBannerMedia(props.src))
const imageLoadFailed = shallowRef(false)
let mediaRequestId = 0

watch(
  () => [props.src, props.active] as const,
  ([src, active]) => {
    const requestId = ++mediaRequestId
    imageLoadFailed.value = false
    const trimmed = src.trim()
    if (!trimmed) {
      mediaEntry.value = null
      return
    }
    const cached = getCachedBannerMedia(trimmed)
    if (cached) {
      mediaEntry.value = cached
      return
    }
    // 非当前可见的动图不提前下载或解码，待轮播切换到该张时再加载播放。
    if (!active && isPotentiallyAnimatedBannerUrl(trimmed)) {
      mediaEntry.value = null
      return
    }
    mediaEntry.value = null
    void loadBannerMedia(trimmed).then((entry) => {
      if (requestId !== mediaRequestId) return
      mediaEntry.value = entry
    })
  },
  { immediate: true },
)

const resolvedImageSrc = computed(() => {
  if (imageLoadFailed.value) return props.fallback || ''
  const trimmed = props.src.trim()
  if (!trimmed) return props.fallback || ''

  const entry = mediaEntry.value
  const potentiallyAnimated = entry ? entry.animated : isPotentiallyAnimatedBannerUrl(trimmed)

  if (!props.active && potentiallyAnimated) {
    // 非可见动图仅展示首帧静态图（若已截帧），绝不挂载动图源在后台播放。
    return entry?.staticFrameUrl || ''
  }

  if (entry) return entry.playSrc
  // 静态图无需等待 fetch 缓存完成即可直接渲染，动图等待缓存单次拉取完成避免双请求。
  if (!potentiallyAnimated) return trimmed
  return ''
})

function handleImageError(event: Event) {
  const image = event.target as HTMLImageElement
  if (props.fallback && image.getAttribute('src') !== props.fallback) {
    imageLoadFailed.value = true
    image.src = props.fallback
  }
}
</script>

<template>
  <div>
    <component
      :is="currentBanner?.association ? 'button' : 'div'"
      class="lobby-banner-image__frame"
      :type="currentBanner?.association ? 'button' : undefined"
      :aria-busy="currentBanner?.association ? busy : undefined"
      :aria-label="actionLabel"
      @click="openBanner()"
    >
      <img
        v-if="resolvedImageSrc"
        class="lobby-banner-image__art"
        :src="resolvedImageSrc"
        :alt="alt"
        draggable="false"
        @error="handleImageError"
      />
      <div v-else class="lobby-banner-image__art" aria-hidden="true"></div>
      <van-icon
        v-if="currentBanner?.association"
        class="lobby-banner-image__arrow"
        name="arrow"
        aria-hidden="true"
      />
    </component>

    <LobbyBannerPoster :src="posterSrc" :open="posterOpen" @close="closeBanner" />
  </div>
</template>

<style scoped lang="scss">
.lobby-banner-image__frame,
.lobby-banner-image__art {
  display: block;
  width: 100%;
  height: 100%;
  border-radius: inherit;
}

.lobby-banner-image__frame {
  position: relative;
  padding: 0;
  border: 0;
  background: none;
}

button.lobby-banner-image__frame {
  cursor: pointer;
}

.lobby-banner-image__art {
  object-fit: cover;
}

.lobby-banner-image__arrow {
  position: absolute;
  top: 50%;
  right: clamp(8px, 0.32rem, 22px);
  display: grid;
  width: clamp(26px, 0.78rem, 36px);
  aspect-ratio: 1;
  place-items: center;
  transform: translateY(-50%);
  border-radius: 50%;
  background: rgba(0, 0, 0, 0.28);
  color: rgba(255, 255, 255, 0.76);
  font-size: clamp(16px, 0.48rem, 24px);
  -webkit-text-stroke: 0.7px currentColor;
  text-shadow: 0 1px 4px #0006;
  pointer-events: none;
}
</style>
