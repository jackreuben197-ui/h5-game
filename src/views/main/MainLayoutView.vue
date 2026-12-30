<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { RouterView, useRoute, useRouter } from 'vue-router'
import mainBgUrl from '@/assets/images/main_bg.webp'
import mainBgLightUrl from '@/assets/images/main_bg_light.png'
import { useMainTabsStore, type MainTabKey } from '@/stores/mainTabs'
import { useGameStore } from '@/stores/game'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'

const route = useRoute()
const router = useRouter()
const tabsStore = useMainTabsStore()
const gameStore = useGameStore()
const { isVersionCOrD, isVersionD, isVersionDNoBottomNav, showVersionDMatchTab } = useChannelBottomMenu()
const { isOfficialVersionB } = useOfficialWebsite()

// 背景素材由 CSS 根据 data-theme 选择，切换主题时无需重建页面。
const backgroundStyle = computed(() => ({
  '--main-bg-dark': `url(${mainBgUrl})`,
  '--main-bg-light': `url(${mainBgLightUrl})`,
}))

const isHomeRoute = computed(() => route.name === 'lobby')
const isSearchRoute = computed(() => route.name === 'channel-c-search')
const hideBottomMenu = computed(
  () =>
    isSearchRoute.value ||
    isVersionDNoBottomNav.value ||
    gameStore.isPartnerTableOnlyMode ||
    (isVersionCOrD.value && route.name === 'message') ||
    (isOfficialVersionB.value && route.name === 'club'),
)
const isChannelCPage = computed(
  () =>
    isSearchRoute.value ||
    ((isVersionCOrD.value || isOfficialVersionB.value) && (isHomeRoute.value || String(route.name).startsWith('channel-c-'))),
)
const isPrimaryLayout = computed(() => route.meta.desktopLayout === 'primary')
const isGuestPreview = computed(() => !gameStore.isRealUser)
const mainContent = ref<HTMLElement | null>(null)
const versionDSwipePaths = computed<string[]>(() => {
  if (!isVersionD.value || hideBottomMenu.value) return []
  const paths: string[] = []
  if (!gameStore.isPartnerFeatureHidden('lobby')) paths.push('/home')
  paths.push('/channel/tables')
  if (showVersionDMatchTab.value) paths.push('/channel/matches')
  paths.push('/mine')
  return paths
})
let tabSwipeStart: { x: number; y: number; time: number } | null = null

function handleTabSwipeStart(event: TouchEvent): void {
  if (versionDSwipePaths.value.length <= 1 || event.touches.length !== 1) {
    tabSwipeStart = null
    return
  }
  const target = event.target as Element | null
  // 在海报区域左右滑动时优先切换海报，不触发一级页面切换。
  if (target?.closest('[data-banner-swipe], input, textarea, [data-swipe-lock]')) {
    tabSwipeStart = null
    return
  }
  const touch = event.touches[0]
  tabSwipeStart = { x: touch.clientX, y: touch.clientY, time: Date.now() }
}

function handleTabSwipeEnd(event: TouchEvent): void {
  const start = tabSwipeStart
  tabSwipeStart = null
  if (!start || event.changedTouches.length !== 1) return
  const paths = versionDSwipePaths.value
  if (paths.length <= 1) return
  const touch = event.changedTouches[0]
  const dx = touch.clientX - start.x
  const dy = touch.clientY - start.y
  const elapsed = Date.now() - start.time
  if (Math.abs(dx) < 56 || Math.abs(dx) <= Math.abs(dy) * 1.5 || elapsed > 600) return
  const currentIndex = paths.indexOf(route.path)
  if (currentIndex < 0) return
  const nextPath = paths[dx < 0 ? currentIndex + 1 : currentIndex - 1]
  if (nextPath && nextPath !== route.path) {
    void router.push(nextPath)
  }
}

function resetTabSwipe(): void {
  tabSwipeStart = null
}

const isBottomTabCompact = ref(false)
const SCROLL_COLLAPSE_DISTANCE = 24
const SCROLL_EXPAND_DISTANCE = 12
const TAB_EXPAND_SETTLE_MS = 360
interface ScrollState {
  top: number
  direction: number
  distance: number
  revision: number
}
const scrollStates = new WeakMap<HTMLElement, ScrollState>()
let scrollRevision = 0
let expandUntil = performance.now() + TAB_EXPAND_SETTLE_MS

function expandBottomTab(): void {
  isBottomTabCompact.value = false
  scrollRevision += 1
  // 点击和路由切换后的惯性滚动、滚动位置恢复不能立即把底栏再次缩小。
  expandUntil = performance.now() + TAB_EXPAND_SETTLE_MS
}

function handleContentScroll(event: Event): void {
  const element = event.target
  if (!(element instanceof HTMLElement)) return
  const maxTop = Math.max(0, element.scrollHeight - element.clientHeight)
  if (maxTop === 0) return
  // 兼容 Safari 顶部/底部回弹；每个嵌套滚动区分别累计方向和距离。
  const top = Math.min(maxTop, Math.max(0, element.scrollTop))
  const state = scrollStates.get(element) ?? { top: 0, direction: 0, distance: 0, revision: scrollRevision }
  scrollStates.set(element, state)
  if (state.revision !== scrollRevision) {
    // 保留点击前的位置基线，避免停在列表中段时 1px 的滚动也触发缩小。
    state.direction = 0
    state.distance = 0
    state.revision = scrollRevision
  }
  const delta = top - state.top
  state.top = top
  if (performance.now() < expandUntil) {
    state.direction = 0
    state.distance = 0
    return
  }
  if (delta === 0) return
  if (top <= 0) {
    isBottomTabCompact.value = false
    state.direction = 0
    state.distance = 0
    return
  }
  const direction = Math.sign(delta)
  state.distance = direction === state.direction ? state.distance + Math.abs(delta) : Math.abs(delta)
  state.direction = direction
  const threshold = direction > 0 ? SCROLL_COLLAPSE_DISTANCE : SCROLL_EXPAND_DISTANCE
  if (state.distance >= threshold) {
    isBottomTabCompact.value = direction > 0
    state.distance = 0
  }
}

watch(() => route.fullPath, expandBottomTab, { flush: 'post' })

// 路由变化时同步底部 Tab 共享状态，确保子页面也能维持正确高亮。
watch(
  () => route.meta.tabKey,
  (tabKey) => {
    if (typeof tabKey === 'string') {
      tabsStore.setActiveTab(tabKey as MainTabKey)
    }
  },
  { immediate: true },
)
</script>

<template>
  <div
    class="main-layout"
    :class="{
      'main-layout--home': isHomeRoute,
      'main-layout--channel-c': isChannelCPage,
      'main-layout--search': isSearchRoute,
      'main-layout--without-tabs': hideBottomMenu,
      'main-layout--primary': isPrimaryLayout,
      'main-layout--guest': isGuestPreview,
      'main-layout--authenticated': isPrimaryLayout && !isGuestPreview,
    }"
    :style="backgroundStyle"
  >
    <div
      ref="mainContent"
      class="main-layout-content"
      @scroll.capture.passive="handleContentScroll"
      @touchstart.passive="handleTabSwipeStart"
      @touchend.passive="handleTabSwipeEnd"
      @touchcancel.passive="resetTabSwipe"
    >
      <!-- 首页首次完成服务端初始化后保活，底部导航返回时直接恢复最终布局，不再出现空白帧。 -->
      <section class="module-slot">
        <RouterView v-slot="{ Component }">
          <KeepAlive>
            <component :is="Component" v-if="isHomeRoute" />
          </KeepAlive>
          <component :is="Component" v-if="!isHomeRoute" />
        </RouterView>
      </section>
    </div>
    <!-- 公共底部导航：跨模块复用。 -->
    <MainBottomTab
      v-if="!hideBottomMenu"
      :compact="isBottomTabCompact"
      :refraction-source="mainContent"
      @expand="expandBottomTab"
    />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.main-layout {
  position: relative;
  min-height: calc(var(--app-full-height, var(--app-viewport-height, 100dvh)) - var(--app-route-safe-area-top, 0px));
  background-image: var(--main-bg-dark);
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;

  @include theme-light {
    background-color: var(--c-page);
    background-image: var(--main-bg-light);
  }
}

.main-layout-content {
  position: relative;
  z-index: 2;
  // 统一作为“页面滚动容器”：在 html/body fixed 的场景下也可稳定滚动。
  height: calc(var(--app-full-height, var(--app-viewport-height, 100dvh)) - var(--app-route-safe-area-top, 0px));
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  overscroll-behavior-y: none;
  padding: calc(var(--app-content-safe-area-top, env(safe-area-inset-top)) + 0.4rem) env(safe-area-inset-right, 0px) calc(var(--app-bottom-menu-safe-area, env(safe-area-inset-bottom, 0px)) + 2.72rem) env(safe-area-inset-left, 0px);
}

.module-slot {
  // 子页面容器只负责承载内容，不再单独接管滚动。
  flex: 1;
  min-height: 0;
}

.main-layout--channel-c {
  @include theme-light {
    background: radial-gradient(ellipse at 0 0, #bfe3fc 0, transparent 65%), #f3f4f6;
  }
  .main-layout-content {
    padding-top: var(--app-content-safe-area-top, env(safe-area-inset-top));
  }
  .module-slot {
    // 长列表必须撑开内容容器，底部菜单的预留空间才能计入滚动范围。
    flex: 1 0 auto;
  }
}

.main-layout--search .main-layout-content {
  padding-top: var(--app-content-safe-area-top, env(safe-area-inset-top));
}
.main-layout--without-tabs .main-layout-content {
  padding-bottom: env(safe-area-inset-bottom);
}
</style>
