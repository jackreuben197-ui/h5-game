<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, reactive, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { useBridgePanelState } from '@/bridge/channels/panelChannel'
import { useDailyH5DisplayPending } from '@/bridge/dailyH5DisplayPanel'
import { useAppDownload } from '@/composables/useAppDownload'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { getLocale, t } from '@/i18n'
import { isChannelPackageHost } from '@/utils/channelPackage'
import floatDownloadArc from '@/assets/icons/float_download_arc.svg'
import floatDownloadIcon from '@/assets/icons/float_download_icon.svg'

const EXPANDED_WIDTH = 58
const EXPANDED_HEIGHT = 58
const COLLAPSED_HIT_WIDTH = 44
const COLLAPSED_HEIGHT = 52
const EDGE_MARGIN = 12
const DRAG_CLICK_THRESHOLD = 6
const COLLAPSE_OUTWARD_OVERSHOOT = 8
const MAX_OUTWARD_DRAG = 26
const DEFAULT_CENTER_Y_RATIO = 0.6
const FALLBACK_BOTTOM_TAB_SPACE = 88

const PRIMARY_FLOAT_ROUTE_NAMES = new Set([
  'lobby',
  'club',
  'friendsTable',
  'official-b-friends',
  'channel-c-poker',
  'channel-c-mtt',
  'message',
  'match-index',
])

type Side = 'left' | 'right'

interface FloatPersistedState {
  initialized: boolean
  side: Side
  collapsed: boolean
  centerY: number
}

// 切换页面时保留上次移动的位置及展开、收起状态
const persistedState = reactive<FloatPersistedState>({
  initialized: false,
  side: 'right',
  collapsed: false,
  centerY: 0,
})

const route = useRoute()
const activeBridgePanel = useBridgePanelState()
const isDailyH5DisplayPending = useDailyH5DisplayPending()
const { isVersionB: isChannelMenuVersionB } = useChannelBottomMenu()
const { canShowDownloadEntry, isDownloading, preloadDownloadAppData, triggerAppDownload } =
  useAppDownload()

const isPrimaryFloatRoute = computed(() => {
  const name = typeof route.name === 'string' ? route.name : ''
  if (!name || name === 'mine' || name === 'channel-c-search') return false
  if (PRIMARY_FLOAT_ROUTE_NAMES.has(name)) return true
  if (name === 'wallet' && isChannelPackageHost()) return true
  if (name === 'game-list' && isChannelPackageHost() && isChannelMenuVersionB.value) return true
  return false
})

const shouldShowFloat = computed(
  () =>
    canShowDownloadEntry.value &&
    isPrimaryFloatRoute.value &&
    !isDailyH5DisplayPending.value &&
    activeBridgePanel.value?.panelType !== 'notification',
)

const downloadLabel = computed(() => `${t('UIGuildDownloadFightData_Tip17')} APP`)
const isCompactLabel = computed(() => {
  const locale = getLocale()
  return locale === 'en' || locale === 'pt'
})

const currentWidth = computed(() => (persistedState.collapsed ? COLLAPSED_HIT_WIDTH : EXPANDED_WIDTH))
const currentHeight = computed(() => (persistedState.collapsed ? COLLAPSED_HEIGHT : EXPANDED_HEIGHT))

const leftPx = ref(0)
const topPx = ref(0)
const isDragging = ref(false)
const safeProbeRef = ref<HTMLElement | null>(null)

interface StageBounds {
  left: number
  right: number
  minTop: number
  maxBottom: number
  viewportHeight: number
}

function readSafeAreaInsets(): { top: number; bottom: number } {
  if (typeof window === 'undefined') return { top: 0, bottom: 0 }
  const probe = safeProbeRef.value
  if (!probe) return { top: 0, bottom: 0 }
  const style = window.getComputedStyle(probe)
  return {
    top: parseFloat(style.paddingTop) || 0,
    bottom: parseFloat(style.paddingBottom) || 0,
  }
}

function computeStageBounds(): StageBounds {
  if (typeof window === 'undefined') {
    return { left: 0, right: 375, minTop: 12, maxBottom: 720, viewportHeight: 812 }
  }
  const viewportWidth = window.innerWidth
  const viewportHeight = window.visualViewport?.height ?? window.innerHeight
  const { top: safeTop, bottom: safeBottom } = readSafeAreaInsets()

  let left = 0
  let right = viewportWidth

  const mainLayoutAttr = document.documentElement.getAttribute('data-main-layout')
  if (viewportWidth >= 600 && mainLayoutAttr === 'primary') {
    const stageWidth = Math.min(viewportWidth, 1440)
    left = (viewportWidth - stageWidth) / 2
    right = left + stageWidth
  } else {
    const bodyRect = document.body.getBoundingClientRect()
    if (bodyRect.width > 0 && bodyRect.width <= viewportWidth) {
      left = Math.max(0, bodyRect.left)
      right = Math.min(viewportWidth, bodyRect.right)
    }
  }

  const minTop = Math.max(safeTop, 0) + 12

  let maxBottom = viewportHeight - safeBottom - FALLBACK_BOTTOM_TAB_SPACE
  const bottomNav = document.querySelector<HTMLElement>('.bottom-nav-wrap')
  if (bottomNav) {
    const navRect = bottomNav.getBoundingClientRect()
    if (navRect.height > 0 && navRect.top > minTop + EXPANDED_HEIGHT) {
      maxBottom = Math.min(maxBottom, navRect.top - 12)
    }
  }

  if (maxBottom < minTop + EXPANDED_HEIGHT) {
    maxBottom = Math.max(minTop + EXPANDED_HEIGHT, viewportHeight - 12)
  }

  return { left, right, minTop, maxBottom, viewportHeight }
}

function clampCenterY(centerY: number, height: number, bounds: StageBounds): number {
  const halfH = height / 2
  const minCenter = bounds.minTop + halfH
  const maxCenter = Math.max(minCenter, bounds.maxBottom - halfH)
  return Math.min(maxCenter, Math.max(minCenter, centerY))
}

function resolveRestLeft(side: Side, collapsed: boolean, bounds: StageBounds): number {
  if (collapsed) {
    return side === 'left' ? bounds.left : bounds.right - COLLAPSED_HIT_WIDTH
  }
  return side === 'left' ? bounds.left + EDGE_MARGIN : bounds.right - EDGE_MARGIN - EXPANDED_WIDTH
}

function syncRestPosition(): void {
  const bounds = computeStageBounds()
  if (!persistedState.initialized) {
    persistedState.side = 'right'
    persistedState.collapsed = false
    persistedState.centerY = clampCenterY(
      bounds.viewportHeight * DEFAULT_CENTER_Y_RATIO,
      EXPANDED_HEIGHT,
      bounds,
    )
    persistedState.initialized = true
  } else {
    persistedState.centerY = clampCenterY(persistedState.centerY, currentHeight.value, bounds)
  }
  leftPx.value = resolveRestLeft(persistedState.side, persistedState.collapsed, bounds)
  topPx.value = persistedState.centerY - currentHeight.value / 2
}

// 拖拽状态
let activePointerId: number | null = null
let dragStartClientX = 0
let dragStartClientY = 0
let dragStartLeft = 0
let dragStartTop = 0
let dragBounds: StageBounds | null = null
let hasMoved = false
let suppressNextClick = false

function onPointerDown(event: PointerEvent): void {
  if (event.button !== 0 && event.pointerType === 'mouse') return
  activePointerId = event.pointerId
  dragStartClientX = event.clientX
  dragStartClientY = event.clientY
  dragStartLeft = leftPx.value
  dragStartTop = topPx.value
  dragBounds = computeStageBounds()
  hasMoved = false
  suppressNextClick = false
  ;(event.currentTarget as HTMLElement | null)?.setPointerCapture?.(event.pointerId)
}

function onPointerMove(event: PointerEvent): void {
  if (activePointerId === null || event.pointerId !== activePointerId || !dragBounds) return

  const dx = event.clientX - dragStartClientX
  const dy = event.clientY - dragStartClientY

  if (!hasMoved) {
    if (Math.hypot(dx, dy) < DRAG_CLICK_THRESHOLD) return
    hasMoved = true
    isDragging.value = true
  }

  const width = currentWidth.value
  const height = currentHeight.value
  const minLeft = dragBounds.left - MAX_OUTWARD_DRAG
  const maxLeft = dragBounds.right - width + MAX_OUTWARD_DRAG
  const minTop = dragBounds.minTop
  const maxTop = Math.max(minTop, dragBounds.maxBottom - height)

  leftPx.value = Math.min(maxLeft, Math.max(minLeft, dragStartLeft + dx))
  topPx.value = Math.min(maxTop, Math.max(minTop, dragStartTop + dy))
}

function finishDrag(event: PointerEvent, cancelled: boolean): void {
  if (activePointerId === null || event.pointerId !== activePointerId) return
  const target = event.currentTarget as HTMLElement | null
  if (target?.hasPointerCapture?.(event.pointerId)) {
    target.releasePointerCapture(event.pointerId)
  }
  activePointerId = null

  if (!hasMoved) {
    isDragging.value = false
    dragBounds = null
    return
  }

  suppressNextClick = true
  isDragging.value = false
  const bounds = dragBounds ?? computeStageBounds()
  dragBounds = null

  if (cancelled) {
    syncRestPosition()
    return
  }

  const width = currentWidth.value
  const height = currentHeight.value
  const stageCenterX = (bounds.left + bounds.right) / 2
  const itemCenterX = leftPx.value + width / 2
  const itemCenterY = topPx.value + height / 2
  const dx = event.clientX - dragStartClientX

  const pushedPastLeft = leftPx.value <= bounds.left - COLLAPSE_OUTWARD_OVERSHOOT
  const pushedPastRight = leftPx.value + width >= bounds.right + COLLAPSE_OUTWARD_OVERSHOOT

  let nextSide: Side = itemCenterX < stageCenterX ? 'left' : 'right'
  let nextCollapsed = persistedState.collapsed

  if (pushedPastLeft) {
    nextSide = 'left'
    nextCollapsed = true
  } else if (pushedPastRight) {
    nextSide = 'right'
    nextCollapsed = true
  } else if (persistedState.collapsed) {
    // 收起态下仅沿边缘上下移动保持收起；明显向屏幕内侧拖出时恢复展开
    const pulledInward =
      (persistedState.side === 'left' && dx > 24) || (persistedState.side === 'right' && dx < -24)
    nextCollapsed = !pulledInward
  } else {
    nextCollapsed = false
  }

  const nextHeight = nextCollapsed ? COLLAPSED_HEIGHT : EXPANDED_HEIGHT
  persistedState.side = nextSide
  persistedState.collapsed = nextCollapsed
  persistedState.centerY = clampCenterY(itemCenterY, nextHeight, bounds)

  leftPx.value = resolveRestLeft(nextSide, nextCollapsed, bounds)
  topPx.value = persistedState.centerY - nextHeight / 2
}

function onPointerUp(event: PointerEvent): void {
  finishDrag(event, false)
}

function onPointerCancel(event: PointerEvent): void {
  finishDrag(event, true)
}

function onClick(): void {
  if (suppressNextClick) {
    suppressNextClick = false
    return
  }

  if (persistedState.collapsed) {
    persistedState.collapsed = false
    syncRestPosition()
    return
  }

  void triggerAppDownload()
}

const floatStyle = computed(() => ({
  left: `${leftPx.value}px`,
  top: `${topPx.value}px`,
}))

let resizeRaf = 0
function handleViewportResize(): void {
  if (resizeRaf) return
  resizeRaf = window.requestAnimationFrame(() => {
    resizeRaf = 0
    if (shouldShowFloat.value && !isDragging.value) {
      syncRestPosition()
    }
  })
}

watch(
  shouldShowFloat,
  (visible) => {
    if (!visible) return
    preloadDownloadAppData()
    void nextTick(() => {
      syncRestPosition()
    })
  },
  { immediate: true },
)

watch(
  () => route.fullPath,
  () => {
    if (!shouldShowFloat.value) return
    void nextTick(() => {
      syncRestPosition()
    })
  },
)

onMounted(() => {
  window.addEventListener('resize', handleViewportResize, { passive: true })
  window.visualViewport?.addEventListener('resize', handleViewportResize, { passive: true })
  if (shouldShowFloat.value) {
    void nextTick(() => {
      syncRestPosition()
    })
  }
})

onBeforeUnmount(() => {
  if (resizeRaf) {
    window.cancelAnimationFrame(resizeRaf)
    resizeRaf = 0
  }
  window.removeEventListener('resize', handleViewportResize)
  window.visualViewport?.removeEventListener('resize', handleViewportResize)
})
</script>

<template>
  <!-- 安全区测量探针，用于准确避开顶部安全区与底部导航栏 -->
  <div ref="safeProbeRef" class="download-float-safe-probe" aria-hidden="true"></div>

  <button
    v-if="shouldShowFloat"
    type="button"
    class="download-float"
    :class="[
      `download-float--${persistedState.side}`,
      {
        'download-float--collapsed': persistedState.collapsed,
        'download-float--dragging': isDragging,
      },
    ]"
    :style="floatStyle"
    :aria-label="downloadLabel"
    :aria-busy="isDownloading"
    @pointerdown="onPointerDown"
    @pointermove="onPointerMove"
    @pointerup="onPointerUp"
    @pointercancel="onPointerCancel"
    @click="onClick"
  >
    <span class="download-float__plate">
      <span class="download-float__glass" aria-hidden="true"></span>
      <img
        class="download-float__arc"
        :src="floatDownloadArc"
        alt=""
        aria-hidden="true"
        draggable="false"
      />
      <span class="download-float__inner-shadow" aria-hidden="true"></span>
      <span class="download-float__content">
        <img
          class="download-float__icon"
          :src="floatDownloadIcon"
          alt=""
          aria-hidden="true"
          draggable="false"
        />
        <span
          v-if="!persistedState.collapsed"
          class="download-float__label"
          :class="{ 'download-float__label--compact': isCompactLabel }"
        >
          {{ downloadLabel }}
        </span>
      </span>
    </span>
  </button>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.download-float-safe-probe {
  position: fixed;
  top: 0;
  left: 0;
  width: 0;
  height: 0;
  padding-top: var(--app-content-safe-area-top, env(safe-area-inset-top, 0px));
  padding-bottom: var(--app-bottom-menu-safe-area, env(safe-area-inset-bottom, 0px));
  pointer-events: none;
  visibility: hidden;
  z-index: -1;
}

.download-float {
  position: fixed;
  z-index: 125;
  width: 58px;
  height: 58px;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  touch-action: none;
  user-select: none;
  -webkit-user-select: none;
  -webkit-tap-highlight-color: transparent;
  display: flex;
  align-items: center;
  justify-content: center;
  transition:
    left 0.28s cubic-bezier(0.22, 1, 0.36, 1),
    top 0.28s cubic-bezier(0.22, 1, 0.36, 1),
    width 0.22s ease,
    height 0.22s ease;

  &--dragging {
    transition: none;
  }

  /* 收起态外层热区 44 × 52px，视觉底板 28 × 52px 紧贴左右边缘 */
  &--collapsed {
    width: 44px;
    height: 52px;

    &.download-float--right {
      justify-content: flex-end;
    }

    &.download-float--left {
      justify-content: flex-start;
    }
  }
}

.download-float__plate {
  position: relative;
  width: 58px;
  height: 58px;
  border-radius: 19px;
  border: 0.8px solid rgba(255, 255, 255, 0.92);
  overflow: hidden;
  box-sizing: border-box;
  box-shadow:
    1px 7px 11px 0 rgba(3, 10, 25, 0.42),
    0 2.5px 1.6px 0 rgba(5, 13, 33, 0.57);
  transition:
    width 0.22s ease,
    height 0.22s ease,
    border-radius 0.22s ease;

  @include theme-light {
    border-color: rgba(255, 255, 255, 0.85);
    box-shadow:
      1px 6px 12px 0 rgba(10, 24, 48, 0.24),
      0 2px 2px 0 rgba(10, 24, 48, 0.18);
  }
}

.download-float--collapsed .download-float__plate {
  width: 28px;
  height: 52px;
}

/* 右吸边：左侧圆角，右侧贴边 */
.download-float--collapsed.download-float--right .download-float__plate {
  border-radius: 16px 0 0 16px;
  border-right-width: 0;
}

/* 左吸边：底板镜像，右侧圆角，左侧贴边 */
.download-float--collapsed.download-float--left .download-float__plate {
  border-radius: 0 16px 16px 0;
  border-left-width: 0;
}

.download-float__glass {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  background-image: linear-gradient(
    170deg,
    rgba(206, 230, 255, 0.38) 0%,
    rgba(88, 101, 124, 0.27) 20%,
    rgba(40, 50, 72, 0.36) 52%,
    rgba(20, 34, 58, 0.45) 85%,
    rgba(146, 198, 235, 0.36) 100%
  );

  /* 浅色背景下略微加深玻璃底色并保持通透感，兼顾毛玻璃质感与图标文字清晰度 */
  @include theme-light {
    background-image: linear-gradient(
      170deg,
      rgba(176, 208, 242, 0.44) 0%,
      rgba(64, 78, 104, 0.40) 20%,
      rgba(32, 44, 66, 0.48) 52%,
      rgba(18, 30, 52, 0.56) 85%,
      rgba(116, 168, 212, 0.44) 100%
    );
  }
}

.download-float__arc {
  position: absolute;
  top: -0.8px;
  left: -0.8px;
  width: 58px;
  height: 30px;
  max-width: none;
  pointer-events: none;
}

/* 左吸边时同步镜像顶部高光弧线 */
.download-float--collapsed.download-float--left .download-float__arc {
  left: auto;
  right: -0.8px;
  transform: scaleX(-1);
}

.download-float__inner-shadow {
  position: absolute;
  inset: 0;
  border-radius: inherit;
  pointer-events: none;
  box-shadow:
    inset 0 -1.1px 2.7px 0 rgba(202, 235, 255, 0.52),
    inset -0.7px -2.8px 6px 0 rgba(6, 18, 38, 0.47),
    inset 1px 1.6px 3.6px 0 rgba(255, 255, 255, 0.44);
}

.download-float--collapsed.download-float--left .download-float__inner-shadow {
  box-shadow:
    inset 0 -1.1px 2.7px 0 rgba(202, 235, 255, 0.52),
    inset 0.7px -2.8px 6px 0 rgba(6, 18, 38, 0.47),
    inset -1px 1.6px 3.6px 0 rgba(255, 255, 255, 0.44);
}

.download-float__content {
  position: relative;
  z-index: 1;
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  pointer-events: none;
}

.download-float__icon {
  display: block;
  width: 26px;
  height: 28px;
  margin-top: 2px;
  flex-shrink: 0;
  /* 左右吸边时底板镜像，下载图标始终保持正向 */
  transform: none;
}

.download-float--collapsed .download-float__icon {
  width: 20px;
  height: 22px;
  margin-top: 0;
}

.download-float__label {
  display: block;
  max-width: 54px;
  margin-top: 1px;
  font-family: 'Noto Sans SC', 'HONOR Sans CN', 'PingFang SC', sans-serif;
  font-size: 11px;
  font-weight: 500;
  line-height: 1.15;
  color: #fff;
  text-shadow: 0 1px 2px rgba(11, 20, 33, 0.5);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  &--compact {
    font-size: 9px;
    letter-spacing: -0.02em;
  }
}
</style>
