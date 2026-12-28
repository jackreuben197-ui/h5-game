<script setup lang="ts">
import { computed, onActivated, onDeactivated, onMounted, ref, shallowRef, watch } from 'vue'
import MainBottomTab from '@/components/Tabbar/MainBottomTab.vue'
import { useMainTabSwipe } from '@/composables/useMainTabSwipe'
import { isTableActive } from '@/bridge/channels/uiChannel'
import { loadRouteLocation, useRoute, useRouter, type RouteLocationNormalizedLoaded } from 'vue-router'
import MainTabRoute from '@/components/Tabbar/MainTabRoute.vue'
import mainBgUrl from '@/assets/images/main_bg.webp'
import mainBg2Url from '@/assets/images/main_bg2.jpg'
import mainBgLightUrl from '@/assets/images/main_bg_light.webp'
import { theme } from '@/utils/theme'
import { getUserClubApi, getUserInfoApi } from '@/api/user'
import { postDiamondConfigApi, postGlobalConfigApi } from '@/api/config'
import {
  forwardDiamondConfigToCocos,
  forwardGlobalConfigToCocos,
} from '@/bridge/sync/h5BusinessSync'
import { ensureMultiLanguageTemplateLoaded } from '@/utils/multiLanguageTemplate'
import LoginSession from '@/session/loginSession'
import { useMainTabsStore, type MainTabKey } from '@/stores/mainTabs'
import { useGameStore } from '@/stores/game'
import { useAppConfigStore } from '@/stores/appConfig'
import { useTextI18n } from '@/i18n/useTextI18n'
import StorageKey from '@/constants/storageKey'
import { localStore } from '@/utils/localStore'
import { useUserInfoStore } from '@/stores/userInfo'
import { isPrivateDomainMode } from '@/utils/channelPackage'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'

defineOptions({ name: 'MainLayoutView' })

const route = useRoute()
const gameStore = useGameStore()
const tabsStore = useMainTabsStore()
const appConfigStore = useAppConfigStore()
const userInfoStore = useUserInfoStore()
const { setLocale, locale } = useTextI18n()
const { isVersionB, isVersionCOrD, isVersionDNoBottomNav, isChannelPackage } = useChannelBottomMenu()
const { isOfficialVersionB } = useOfficialWebsite()

// 主容器背景图：全页面共用一张底图，首页使用 main_bg2.png。
const LIGHT_THEME_TABS: ReadonlyArray<MainTabKey> = [
  'message',
  'mine',
  'friendsTable',
  'club',
  'home',
]

function backgroundStyle(route: RouteLocationNormalizedLoaded) {
  const tabKey = route.meta.tabKey as MainTabKey | undefined
  if (theme.value === 'light' && route.name === 'friendsTable') {
    return { backgroundImage: 'none', backgroundColor: '#f3f4f6' }
  }
  if (theme.value === 'light' && tabKey && LIGHT_THEME_TABS.includes(tabKey)) {
    return { backgroundImage: `url(${mainBgLightUrl})` }
  }

  return {
    // 只有真正的首页使用首页专用背景；平台资讯虽然复用 home tab 高亮，
    // 但整页背景应继续使用通用深色背景。
    backgroundImage: route.name === 'lobby' ? `url(${mainBg2Url})` : `url(${mainBgUrl})`,
  }
}

const isSearchRoute = computed(() => route.name === 'channel-c-search')
const hideBottomMenu = computed(
  () =>
    isSearchRoute.value ||
    isVersionDNoBottomNav.value ||
    gameStore.isPartnerTableOnlyMode ||
    (isVersionCOrD.value && route.name === 'message') ||
    (isOfficialVersionB.value && route.name === 'club'),
)
const bottomMenu = ref<InstanceType<typeof MainBottomTab> | null>(null)
const router = useRouter()
const deck = ref<HTMLElement | null>(null)
const layoutActive = ref(true)
onActivated(() => { layoutActive.value = true })
onDeactivated(() => { layoutActive.value = false })
const tabs = computed(() => bottomMenu.value?.displayedTabs ?? [])
const activePath = computed(() => {
  const item = tabs.value.find(tab => tab.key === bottomMenu.value?.activeTabKey)
  return item && router.resolve(item.path).path === route.path ? item.path : ''
})
const current = computed(() => router.currentRoute.value)
const activeKey = computed(() => activePath.value || current.value.path)
const scope = computed(() => JSON.stringify([gameStore.sessionToken, userInfoStore.currentClubId,
  userInfoStore.channelDefaultClub?.club_id, appConfigStore.h5HomeVersion, isChannelPackage.value]))
const cached = shallowRef<Record<string, RouteLocationNormalizedLoaded>>({})
watch(scope, () => { cached.value = {} }, { flush: 'sync' })
watch([activePath, current, scope, isTableActive], ([key, location, , inTable], previous) => {
  if (inTable) {
    // 只在进桌时裁剪一次，保留入口的 key 和实例，临时打开钱包时也不替换它。
    if (!previous[3]) cached.value = key ? { [key]: location } : {}
  } else if (key) {
    cached.value = { ...cached.value, [key]: location }
  }
}, { immediate: true })
const menuPaths = computed(() => JSON.stringify(tabs.value.map(tab => tab.path)))
watch([menuPaths, scope, layoutActive, () => gameStore.isRealUser, isTableActive], ([_paths, _scope, active], _, onCleanup) => {
  if (!active || isTableActive.value || !tabs.value.length) return
  const paths = tabs.value.map(tab => tab.path)
  cached.value = Object.fromEntries(Object.entries(cached.value).filter(([key]) => paths.includes(key)))
  let cancelled = false
  let timer: ReturnType<typeof setTimeout>
  async function warm(index: number) {
    const path = paths[index]
    if (cancelled || isTableActive.value || !path) return
    if (path !== activePath.value && !cached.value[path]) {
      const resolved = router.resolve(path)
      if (!resolved.meta.requiresAuth || resolved.meta.guestPreview || gameStore.isRealUser) {
        try {
          const loaded = await loadRouteLocation(resolved)
          if (!cancelled && !isTableActive.value && !cached.value[path]) cached.value = { ...cached.value, [path]: loaded }
        } catch { /* Normal navigation retries a failed lazy import. */ }
      }
    }
    if (!cancelled) timer = setTimeout(() => void warm(index + 1), 32)
  }
  timer = setTimeout(() => void warm(0), 32)
  onCleanup(() => { cancelled = true; clearTimeout(timer) })
}, { immediate: true, flush: 'post' })
const panes = computed(() => {
  const pages = { ...cached.value }
  const location = current.value
  const standalone = (location.name === 'wallet' && isChannelPackage.value) ||
    (location.name === 'casino' && isVersionB.value)
  if (location.matched[0]?.path === '/' || standalone) {
    pages[activeKey.value] = location
  }
  return Object.entries(pages)
})
const swipe = useMainTabSwipe(deck, bottomMenu, activePath)
watch([scope, theme, locale, isTableActive], swipe.clear)
function paneClasses(location: RouteLocationNormalizedLoaded) {
  const home = location.name === 'lobby'
  const search = location.name === 'channel-c-search'
  const channel = String(location.name).startsWith('channel-c-')
  const primary = location.meta.desktopLayout === 'primary'
  return {
    'is-home': location.meta.tabKey === 'home', 'is-club': location.meta.tabKey === 'club',
    'is-message': location.meta.tabKey === 'message', 'is-mine': location.meta.tabKey === 'mine',
    'is-friends-table': location.meta.tabKey === 'friendsTable',
    'main-layout--home': home, 'main-layout--pure-black': home,
    'main-layout--channel-c': search || ((isVersionCOrD.value || isOfficialVersionB.value) && (home || channel)),
    'main-layout--d-glass': ['lobby', 'channel-c-poker', 'channel-c-mtt', 'mine'].includes(String(location.name)),
    'main-layout--channel-c-list': ['channel-c-mtt', 'channel-c-poker'].includes(String(location.name)),
    'main-layout--search': search, 'main-layout--home-bg': home || search,
    'main-layout--without-tabs': search || isVersionDNoBottomNav.value ||
      gameStore.isPartnerTableOnlyMode || (isVersionCOrD.value && location.name === 'message') ||
      (isOfficialVersionB.value && location.name === 'club'),
    'main-layout--primary': primary, 'main-layout--guest': isGuestPreview.value,
    'main-layout--authenticated': primary && !isGuestPreview.value, 'is-version-b': isVersionB.value,
  }
}
const isGuestPreview = computed(() => !gameStore.isRealUser)

async function fetchUserInfoOnEnter(): Promise<void> {
  const token = gameStore.sessionToken.trim()
  // 体验账号只做预览，真实账号资料由会话层统一同步。
  if (!token || !gameStore.isRealUser) {
    return
  }

  // 同一 token 在当前应用会话内只同步一次 userinfo / club。
  if (gameStore.shouldSyncIdentity(token)) {
    // 后台静默同步：不阻塞首页渲染，不打断用户操作。
    void getUserInfoApi()
      .then((userInfo) => {
        const user = userInfo.user as Record<string, unknown>
        const userId = String(user.p_u_id ?? user.pUid ?? user.userid ?? '')
        const userName = String(user.nickname ?? gameStore.loginAccount ?? '')

        gameStore.setLoginUser({
          account: gameStore.loginAccount || userName,
          nickname: userName,
          userId,
        })

        // 读取后端语言字段；本地已有用户明确选择的语言时不覆盖，避免登录后重置为服务端值。
        const languageCode = resolveLanguageCode(user)
        const localSavedLanguage = localStore.getItem<string>(StorageKey.Language, '')
        if (!localSavedLanguage) {
          setLocale(languageCode || 'en')
        }
      })
      .catch((error) => {
        console.warn('[main-layout] sync user info failed:', error)
      })

    // 俱乐部信息静默同步，失败仅记日志。
    void getUserClubApi().catch((error) => {
      console.warn('[main-layout] sync user club failed:', error)
    })

    // 全局配置静默拉取并缓存到 Pinia + localStorage（对齐 Unity GameCache）。
    void postGlobalConfigApi({})
      .then((res) => {
        if (res.code === 0 && res.data) {
          appConfigStore.setGlobalConfig(res.data)
          forwardGlobalConfigToCocos(res.data)
        }
      })
      .catch((error) => {
        console.warn('[main-layout] sync global config failed:', error)
      })

    // 全局收费配置静默拉取并缓存，随后同步给 Cocos。
    void postDiamondConfigApi({})
      .then((res) => {
        if (res.code === 0 && res.data) {
          appConfigStore.setDiamondConfig(res.data)
          forwardDiamondConfigToCocos(appConfigStore.diamondConfig)
        }
      })
      .catch((error) => {
        console.warn('[main-layout] sync diamond config failed:', error)
      })

    // 多语言模板静默拉取并缓存到 localStorage（模块初始化时已从缓存恢复，此处更新）。
    void ensureMultiLanguageTemplateLoaded().catch((error) => {
      console.warn('[main-layout] sync multi-language template failed:', error)
    })
  }

  void LoginSession.EnsureWS().catch((error) => {
    console.warn('[main-layout] ensure ws failed:', error)
  })
}

function resolveLanguageCode(user: Record<string, unknown>): string {
  const languageKeys = ['language', 'client_language', 'system_language', 'lt']
  for (const key of languageKeys) {
    const value = user[key]
    if (typeof value === 'string' && value.trim()) {
      return value.trim()
    }
  }
  return ''
}

function enterMainLayout(): void {
  void fetchUserInfoOnEnter()
  if (isPrivateDomainMode() && !gameStore.isRealUser) {
    void userInfoStore.ensureChannelDefaultClub()
  }
}

let wasDeactivated = false

onMounted(enterMainLayout)

onDeactivated(() => {
  wasDeactivated = true
})

onActivated(() => {
  if (!wasDeactivated) return
  wasDeactivated = false
  enterMainLayout()
})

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
  <div ref="deck" class="main-tab-deck" @touchstart.passive="swipe.start" @touchmove="swipe.move"
    @touchend="swipe.end" @touchcancel="swipe.cancel" @click.capture="swipe.guardClick">
    <div v-for="[key, location] in panes" :key="scope + key" :data-tab-pane="key"
      class="main-layout" :class="paneClasses(location)" :style="backgroundStyle(location)"
      :inert="key !== activeKey" :aria-hidden="key !== activeKey">
      <div :class="location.matched.length === 1 ? 'standalone-content' : 'main-layout-content'">
        <section class="module-slot">
          <MainTabRoute :location="location" :active="layoutActive && key === activeKey" />
        </section>
      </div>
    </div>
    <MainBottomTab v-if="!hideBottomMenu" ref="bottomMenu" />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.main-layout {
  position: relative;
  // 固定高度（border-box）：Telegram guard padding-top 吃进自身高度，
  min-height: var(--app-full-height, var(--app-viewport-height, 100dvh));
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;

  &.is-home,
  &.is-club,
  &.is-message,
  &.is-mine,
  &.is-friends-table {
    background-size: cover;

    &::before {
      display: none;
    }
  }
}

:root[data-theme='light'] .main-layout.is-message::before,
:root[data-theme='light'] .main-layout.is-mine::before,
:root[data-theme='light'] .main-layout.is-friends-table::before,
:root[data-theme='light'] .main-layout.is-club::before,
:root[data-theme='light'] .main-layout.is-home::before {
  background-color: transparent;
  backdrop-filter: none;
}

.main-layout--pure-black {
  background-color: #222627;
  background-image: none !important;

  .main-layout-content {
    background: #222627;
  }
}

:root[data-theme='light'] .main-layout--pure-black {
  background-color: transparent;
  background-image: url('@/assets/images/main_bg_light.webp') !important;

  .main-layout-content {
    background: transparent;
  }
}

.main-layout.main-layout--home-bg {
  background-color: #0d121c;
  background-image: url('@/assets/images/main_bg.webp') !important;
  background-size: cover;
  background-position: center;

  .main-layout-content {
    background: transparent;
  }
}

:root[data-theme='light'] .main-layout--home {
  background-color: transparent;
  background-image: url('@/assets/images/main_bg_light.webp') !important;

  .main-layout-content {
    background: transparent;
  }
}

html[data-channel-version='d'] .main-layout.main-layout {
  --c-page: var(--c-d-page);
  background-color: var(--c-d-page) !important;
  background-image: var(--c-d-page-bg) !important;
  background-position: 0 0 !important;
  background-size: 100% 100% !important;
  background-repeat: no-repeat !important;

  .main-layout-content {
    background: transparent;
  }
}

html[data-channel-version='d'] .main-layout.main-layout.main-layout--d-glass {
  background-color: #12131a !important;
  background-image: url('@/assets/channelD/lobby-bg-dark.svg') !important;
  background-position: 50% 0 !important;
  background-size: cover !important;
}

html[data-channel-version='d'][data-theme='light']
  .main-layout.main-layout.main-layout--d-glass {
  background-color: #f2f2f6 !important;
  background-image: url('@/assets/channelD/lobby-bg-light.svg') !important;

  @media (min-width: 600px) {
    background-image: url('@/assets/channelD/lobby-bg-light-tile.svg') !important;
    background-size: 480px auto !important;
    background-repeat: repeat !important;
  }
}

.main-layout-content {
  position: relative;
  z-index: 2;
  // 统一作为“页面滚动容器”：在 html/body fixed 的背景下也可稳定滚动。
  height: var(--app-full-height, var(--app-viewport-height, 100dvh));
  box-sizing: border-box;
  display: flex;
  flex-direction: column;
  min-height: 0;
  overflow-y: auto;
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  overscroll-behavior-y: none;
  padding: calc(var(--app-content-safe-area-top, env(safe-area-inset-top)) + 0.2rem)
    env(safe-area-inset-right, 0px) calc(env(safe-area-inset-bottom) + 2.72rem)
    env(safe-area-inset-left, 0px);
}

.main-layout--home .main-layout-content {
  background: #222627;
  padding-top: var(--app-content-safe-area-top, env(safe-area-inset-top));
  padding-bottom: calc(env(safe-area-inset-bottom) + 2rem);
}

.main-layout.is-version-b .main-layout-content {
  padding-bottom: calc(env(safe-area-inset-bottom) + 2.5rem);
}

.main-tab-deck {
  position: relative;
  height: var(--app-full-height, var(--app-viewport-height, 100dvh));
  overflow: clip;
  touch-action: pan-y;
}
.main-tab-deck > .main-layout { position: absolute; inset: 0; }
.main-layout[inert] { visibility: hidden; pointer-events: none; }
.main-layout[inert].swipe-neighbor { visibility: visible; }
.standalone-content, .standalone-content > .module-slot { height: 100%; }
.module-slot {
  // 子页面容器只负责承载内容，不再单独接管滚动。
  flex: 1;
  min-height: 0;
}

.main-layout--channel-c {
  @include theme-light-own {
    --c-page: #f3f4f6;
    --c-text-muted: rgba(34, 34, 34, 0.55);
  }
  .main-layout-content {
    padding-top: var(--app-content-safe-area-top, env(safe-area-inset-top));
  }
  .module-slot {
    // 长列表必须撑开内容容器，底部菜单的预留空间才能计入滚动范围。
    flex: 1 0 auto;
  }
}

.main-layout--search,
.main-layout--channel-c-list {
  @include theme-light-own {
    background:
      url('@/assets/channelC/search-bg-left.svg') left -9.44rem top -9.893rem / 17.627rem 19.973rem no-repeat,
      url('@/assets/channelC/search-bg-right.svg') left 3.627rem top -7.227rem / 13.547rem 19.093rem no-repeat,
      #f3f4f6 !important;
  }
}

.main-layout--search .main-layout-content {
  padding-top: var(--app-content-safe-area-top, env(safe-area-inset-top));
}
.main-layout--without-tabs .main-layout-content {
  padding-bottom: env(safe-area-inset-bottom);
}
</style>
