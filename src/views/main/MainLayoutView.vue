<script setup lang="ts">
import { computed, watch } from 'vue'
import { RouterView, useRoute } from 'vue-router'
import mainBgUrl from '@/assets/images/main_bg.webp'
import mainBgLightUrl from '@/assets/images/main_bg_light.png'
import { useMainTabsStore, type MainTabKey } from '@/stores/mainTabs'
import { useGameStore } from '@/stores/game'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'

const route = useRoute()
const tabsStore = useMainTabsStore()
const gameStore = useGameStore()
const { isVersionC } = useChannelBottomMenu()
const { isOfficialVersionB } = useOfficialWebsite()

// 背景素材由 CSS 根据 data-theme 选择，切换主题时无需重建页面。
const backgroundStyle = computed(() => ({
  '--main-bg-dark': `url(${mainBgUrl})`,
  '--main-bg-light': `url(${mainBgLightUrl})`,
}))

const isHomeRoute = computed(() => route.name === 'lobby')
const isSearchRoute = computed(() => route.name === 'channel-c-search')
const hideBottomMenu = computed(
  () => isSearchRoute.value ||
    (isVersionC.value && route.name === 'message') ||
    (isOfficialVersionB.value && route.name === 'club'),
)
const isChannelCPage = computed(
  () =>
    isSearchRoute.value ||
    ((isVersionC.value || isOfficialVersionB.value) && (isHomeRoute.value || String(route.name).startsWith('channel-c-'))),
)
const isPrimaryLayout = computed(() => route.meta.desktopLayout === 'primary')
const isGuestPreview = computed(() => !gameStore.isRealUser)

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
    <div class="main-layout-content">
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
    <MainBottomTab v-if="!hideBottomMenu" />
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
  padding: calc(var(--app-content-safe-area-top, env(safe-area-inset-top)) + 0.4rem) env(safe-area-inset-right, 0px) calc(env(safe-area-inset-bottom) + 2.72rem) env(safe-area-inset-left, 0px);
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
