<script setup lang="ts">
import { computed, onBeforeUnmount, onDeactivated, ref, shallowRef, watch } from 'vue'
import { useRouter } from 'vue-router'
import { useLobbyBannerMatch } from '@/composables/useLobbyBannerMatch'
import { t } from '@/i18n'
import type { LobbyBanner, RefreshLobbyBanner } from '@/utils/lobbyBannerAssociation'
import {
  getCachedBannerMedia,
  isPotentiallyAnimatedBannerUrl,
  loadBannerMedia,
  type BannerMediaEntry,
} from '@/utils/lobbyBannerMediaCache'
import { stageMttDetailForNavigation } from '@/utils/mttDetailHandoff'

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

const router = useRouter()
const resolveMatch = useLobbyBannerMatch()
const busy = ref(false)
const currentBanner = shallowRef(props.banner)
const posterOpen = ref(false)
const posterRawUrl = computed(() => {
  const association = currentBanner.value?.association
  return posterOpen.value && association?.type === 'poster' ? association.url : ''
})
const mediaEntry = shallowRef<BannerMediaEntry | null>(getCachedBannerMedia(props.src))
const posterMediaEntry = shallowRef<BannerMediaEntry | null>(null)
const imageLoadFailed = ref(false)

let mediaRequestId = 0
let posterMediaRequestId = 0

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

watch(
  posterRawUrl,
  (url) => {
    const requestId = ++posterMediaRequestId
    const trimmed = url.trim()
    if (!trimmed) {
      posterMediaEntry.value = null
      return
    }
    const cached = getCachedBannerMedia(trimmed)
    if (cached) {
      posterMediaEntry.value = cached
      return
    }
    posterMediaEntry.value = null
    void loadBannerMedia(trimmed).then((entry) => {
      if (requestId !== posterMediaRequestId) return
      posterMediaEntry.value = entry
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

const posterSrc = computed(() => {
  const raw = posterRawUrl.value.trim()
  if (!raw) return ''
  return posterMediaEntry.value?.playSrc || (isPotentiallyAnimatedBannerUrl(raw) ? '' : raw)
})
const actionLabel = computed(() => {
  const association = currentBanner.value?.association
  if (!association) return undefined
  return (association.type === 'mtt' && association.templateName) || t('UIMine_RecordItemsNormal')
})
let revision = 0

function closeBanner() {
  revision += 1
  busy.value = false
  posterOpen.value = false
}
onDeactivated(closeBanner)
onBeforeUnmount(closeBanner)
watch(() => props.banner, (banner) => {
  closeBanner()
  currentBanner.value = banner
})

function handleImageError(event: Event) {
  const image = event.target as HTMLImageElement
  if (props.fallback && image.getAttribute('src') !== props.fallback) {
    imageLoadFailed.value = true
    image.src = props.fallback
  }
}

async function openBanner() {
  const selected = currentBanner.value
  if (!selected?.association || busy.value || posterOpen.value) return
  // 已知海报立即打开，刷新配置在后台进行，重复点击不等待列表请求。
  posterOpen.value = selected.association.type === 'poster'
  busy.value = !posterOpen.value
  const request = ++revision
  const currentRoute = router.currentRoute.value
  const isCurrent = () => request === revision && router.currentRoute.value === currentRoute
  try {
    const banner = await props.refresh(selected)
    if (!isCurrent() || banner === undefined) return
    currentBanner.value = banner ?? undefined
    if (banner?.association?.type === 'poster') {
      posterOpen.value = true
      return
    }

    posterOpen.value = false
    if (banner?.association?.type !== 'mtt') return
    busy.value = true
    const match = await resolveMatch(banner.clubId, banner.association.templateId)
    if (!match || !isCurrent()) return
    const discardDetail = stageMttDetailForNavigation(match)
    try {
      const failure = await router.push({ name: 'mtt-detail', query: { id: String(match.id) } })
      if (failure) discardDetail()
    } catch (error) {
      discardDetail()
      throw error
    }
  } catch (error) {
    console.warn('[lobby-banner] Unable to open associated content', error)
  } finally {
    if (request === revision) busy.value = false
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
      @click="openBanner"
    >
      <img
        v-if="resolvedImageSrc"
        class="lobby-banner-image__art"
        :src="resolvedImageSrc"
        :alt="alt"
        draggable="false"
        @error="handleImageError"
      />
      <div v-else class="lobby-banner-image__art lobby-banner-image__art--placeholder" aria-hidden="true"></div>
      <van-icon
        v-if="currentBanner?.association"
        class="lobby-banner-image__arrow"
        name="arrow"
        aria-hidden="true"
      />
    </component>

    <van-popup
      v-if="posterRawUrl"
      :show="posterOpen"
      :duration="0"
      teleport="body"
      close-on-popstate
      class="lobby-banner-poster"
      :aria-label="t('UISNG_CreateSNGPoster')"
      @update:show="(show) => { if (!show) closeBanner() }"
      @click.self="closeBanner"
    >
      <img
        v-if="posterSrc"
        class="lobby-banner-poster__image"
        :src="posterSrc"
        :alt="t('UISNG_CreateSNGPoster')"
      />
      <button
        type="button"
        class="lobby-banner-poster__close"
        :aria-label="t('UIBackDialog_ticketsbtnClose')"
        @click="closeBanner"
      >
        <van-icon name="cross" aria-hidden="true" />
      </button>
    </van-popup>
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

.lobby-banner-poster {
  --poster-close-size: 40px;
  --poster-top: max(12px, var(--app-content-safe-area-top, env(safe-area-inset-top)));
  --poster-right: max(12px, env(safe-area-inset-right));

  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  max-width: none;
  height: 100%;
  height: var(--app-viewport-height, 100dvh);
  overflow: hidden;
  padding: calc(var(--poster-top) + var(--poster-close-size) + 8px) var(--poster-right)
    max(12px, env(safe-area-inset-bottom)) max(12px, env(safe-area-inset-left));
  background: transparent;
}

.lobby-banner-poster__image {
  display: block;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}

.lobby-banner-poster__close {
  position: absolute;
  top: var(--poster-top);
  right: var(--poster-right);
  display: grid;
  width: var(--poster-close-size);
  height: var(--poster-close-size);
  padding: 0;
  place-items: center;
  border: 1px solid #ffffff4d;
  border-radius: 50%;
  color: #fff;
  background: #ffffff26;
  font-size: 20px;
  cursor: pointer;
}
</style>
