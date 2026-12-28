<script lang="ts">
let hasHomeContentCommitted = false
let hasClubSplashCompleted = false
</script>

<script setup lang="ts">
import { computed, defineAsyncComponent, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import clubDetailButtonIconDark from '@/assets/icons/img_club_detail_button.png'
import clubDetailButtonIconLight from '@/assets/icons/img_club_detail_button_light.svg'
import { theme } from '@/utils/theme'
import { useRoute, useRouter } from 'vue-router'
import { useMttListStore } from '@/stores/mttList'
import { useRoomListStore } from '@/stores/roomList'
import { type ClubInfo, useUserInfoStore } from '@/stores/userInfo'
import { useAppConfigStore } from '@/stores/appConfig'
import { t } from '@/i18n'
import { useLobbyBannerImages } from '@/composables/useLobbyBannerImages'
import { useCasinoStore } from '@/stores/casino'
import { useGameStore } from '@/stores/game'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { isOfficialPackageHost, hasClubLinkParams } from '@/utils/channelPackage'
import ClubSplashLoading from '@/components/Splash/ClubSplashLoading.vue'
import { setClubSplashActive } from '@/utils/clubSplashState'
import { triggerDailyH5DisplayPanelAfterHomeReady } from '@/bridge/dailyH5DisplayPanel'
import { requireRealUser } from '@/session/realUserGate'
import { getUserClubApi } from '@/api/user'
import { ensureExperienceSession } from '@/session/experienceSession'
import LoginSession from '@/session/loginSession'
import { isBridgeHandshakeDone, onBridgeHandshakeDone } from '@/bridge/core/cocosBridgeChannel'
import { ensureWsProxyConnected } from '@/bridge/ws'
import { markH5HomeMounted, waitForH5FirstPaint } from '@/utils/firstPaint'
import { isH5OnlyDevMode } from '@/utils/h5OnlyDev'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import { useChannelClubAccess } from '@/composables/useChannelClubAccess'

const ClassicHomeView = defineAsyncComponent(() => import('./ClassicHomeView.vue'))
const HomeNewView = defineAsyncComponent(() => import('./HomeNewView.vue'))
const ChannelCHome = defineAsyncComponent(() => import('@/components/ChannelC/ChannelCHome.vue'))

const isLightTheme = computed(() => theme.value === 'light')
const clubDetailButtonIcon = computed(() =>
  isLightTheme.value ? clubDetailButtonIconLight : clubDetailButtonIconDark,
)

const router = useRouter()
const route = useRoute()
const userInfoStore = useUserInfoStore()
const roomListStore = useRoomListStore()
const mttListStore = useMttListStore()
const casinoStore = useCasinoStore()
const appConfigStore = useAppConfigStore()
const gameStore = useGameStore()
const {
  isChannelPackage,
  isVersionB,
  isVersionC,
  isVersionD,
  isVersionDNoBottomNav,
  isVersionCOrD,
  showVersionDMatchTab,
} = useChannelBottomMenu()
const isOfficialNewHome = computed(
  () => !isChannelPackage.value && appConfigStore.h5HomeVersion === 1,
)
const { isOfficialVersionB, lobbyContent } = useOfficialWebsite()

let stopHomeWsBridgeReadyListener: (() => void) | null = null

async function ensureHomeWebSocket(forceExistingConnection = false): Promise<void> {
  try {
    const cachedPort = LoginSession.WSPort
    if (forceExistingConnection && cachedPort > 0) {
      // 真实账号的 post-auth 可能早于延后启动的 Cocos 建立 WS。握手完成后强制
      // 重连一次，让 Cocos 收到新的 wsOpen/REGISTER；游客有缓存端口时同样适用。
      await ensureWsProxyConnected({ port: cachedPort, force: true })
      return
    }
    await LoginSession.EnsureWS()
  } catch (error) {
    console.warn('[home] ensure websocket failed:', error)
  }
}

function startHomeWebSocketAfterCocosReady(): void {
  stopHomeWsBridgeReadyListener?.()
  stopHomeWsBridgeReadyListener = null

  if (isH5OnlyDevMode()) {
    void ensureHomeWebSocket()
    return
  }

  if (isBridgeHandshakeDone()) {
    void ensureHomeWebSocket()
    return
  }

  // 游客也能进入牌桌。会话就绪后预先等待 Cocos 握手并建立 WS，不能等点击牌桌。
  stopHomeWsBridgeReadyListener = onBridgeHandshakeDone(() => {
    stopHomeWsBridgeReadyListener?.()
    stopHomeWsBridgeReadyListener = null
    void ensureHomeWebSocket(true)
  })
}

const requestedHomeSection = computed<'mtt' | 'poker' | null>(() => {
  const rawSection = Array.isArray(route.query.section)
    ? route.query.section[0]
    : route.query.section
  return rawSection === 'mtt' || rawSection === 'poker' ? rawSection : null
})
watch(
  [isVersionCOrD, isVersionD, isVersionDNoBottomNav, showVersionDMatchTab, requestedHomeSection],
  ([versionCOrD, versionD, noBottomNav, showMatchTab, section]) => {
    if (versionCOrD && section) {
      if (noBottomNav) return
      if (versionD && section === 'mtt' && !showMatchTab) return
      void router.replace({ name: section === 'poker' ? 'channel-c-poker' : 'channel-c-mtt' })
    }
  },
  { immediate: true },
)

const homeContentReady = ref(hasHomeContentCommitted)
const homeLayoutMounted = ref(false)

function handleHomeLayoutMounted(): void {
  homeLayoutMounted.value = true
  markH5HomeMounted()
}

const layoutTimeoutReached = ref(false)
let layoutTimeoutTimer: ReturnType<typeof setTimeout> | null = null

// 首页布局就绪状态：冷启动时等待版本确认（官方首页 / 渠道 A/B/C），确认前停留在 splash 壳下，防止 A 版半屏 UI 闪现
const isHomeLayoutReady = computed(() => {
  // 超时兜底：若网络异常或超时，直接展示默认布局，避免永久停留
  if (layoutTimeoutReached.value) return true
  if (homeContentReady.value) return true

  // 1. 若全局域名配置尚未就绪，说明还在冷启动等待判定当前域名是官方还是渠道，保持在 splash 壳下
  if (!appConfigStore.platformDomainsReady) return false

  // 2. 官方包：平台域名已就绪且判定为官方包，由 isOfficialNewHome 或默认首页接管
  if (!isChannelPackage.value) return true

  // 3. 渠道包 / 私域模式：必须等待默认俱乐部配置确认 (以确定是 Version A, B, 还是 C)
  return userInfoStore.isChannelDefaultClubResolved
})

// 仅对俱乐部私域链接（非平台官方大厅）展示 splash：
const isClubSplashEligible = computed(() => {
  if (hasClubSplashCompleted) return false
  if (appConfigStore.platformDomainsReady && !isChannelPackage.value) return false
  if (isChannelPackage.value) return true
  const host = typeof window !== 'undefined' ? window.location.hostname.toLowerCase() : ''
  if (host && !isOfficialPackageHost(host)) return true
  if (typeof window !== 'undefined' && hasClubLinkParams()) return true
  return false
})

const isClubSplashActive = ref(isClubSplashEligible.value)
setClubSplashActive(isClubSplashActive.value)
let splashSafetyTimer: ReturnType<typeof setTimeout> | null = null

let hasTriggeredDailyPanel = false
function onHomeCompletelyReady(): void {
  if (hasTriggeredDailyPanel) return
  hasTriggeredDailyPanel = true
  // 等待主页首屏完全稳定展示后（500ms），再精准调起添加桌面快捷方式等通知弹窗
  setTimeout(() => {
    triggerDailyH5DisplayPanelAfterHomeReady()
  }, 500)
}

function dismissClubSplash(): void {
  if (!isClubSplashActive.value) return
  hasClubSplashCompleted = true
  isClubSplashActive.value = false
  setClubSplashActive(false)
  if (splashSafetyTimer) {
    clearTimeout(splashSafetyTimer)
    splashSafetyTimer = null
  }
  // Splash 平滑淡出 (350ms) 后，主页面完整呈现，此时精确触发桌面引导弹窗
  setTimeout(() => {
    onHomeCompletelyReady()
  }, 400)
}

function checkSplashDismissal(): void {
  if (!isClubSplashActive.value) return

  // 1. 官方新版首页不需要俱乐部 splash，立即关闭
  if (appConfigStore.platformDomainsReady && isOfficialNewHome.value) {
    dismissClubSplash()
    return
  }

  // 2. 官方大厅包不需要展示
  if (appConfigStore.platformDomainsReady && !isChannelPackage.value) {
    dismissClubSplash()
    return
  }

  // 3. 渠道包：必须等待默认俱乐部配置确认 (以得知具体是 Version A/B/C)
  if (!userInfoStore.isChannelDefaultClubResolved) return

  // 4. 只有 Version B 和 Version C 保持展示 splash，Version A 确认后立即关闭
  if (!isVersionB.value && !isVersionC.value) {
    dismissClubSplash()
    return
  }

  // 5. Version B 或 Version C：必须等待所有 UI 组件与 API 完全加载就绪 (homeContentReady)
  if (homeContentReady.value && homeLayoutMounted.value) {
    void nextTick(() => {
      setTimeout(() => {
        dismissClubSplash()
      }, 120)
    })
  }
}

watch(
  [
    () => appConfigStore.platformDomainsReady,
    () => isOfficialNewHome.value,
    () => isChannelPackage.value,
    () => userInfoStore.isChannelDefaultClubResolved,
    () => isVersionB.value,
    () => isVersionC.value,
    () => homeContentReady.value,
    () => homeLayoutMounted.value,
  ],
  () => {
    checkSplashDismissal()
    if (homeContentReady.value && homeLayoutMounted.value && !isClubSplashActive.value) {
      onHomeCompletelyReady()
    }
  },
  { immediate: true },
)

const currentJoinedClub = computed(() => userInfoStore.currentJoinedClub)
const { canManageChannelClub } = useChannelClubAccess()
const showChannelFloatingActions = computed(
  () => isHomeLayoutReady.value && canManageChannelClub.value,
)

const CLUB_LIST_RECOVERY_DELAY_MS = 2500
const isChannelClubMissing = computed(
  () => isChannelPackage.value && gameStore.isRealUser && !currentJoinedClub.value,
)
let clubListRecoveryTimer: ReturnType<typeof setTimeout> | null = null
let clubListRecoveryToken = ''

function cancelClubListRecovery(): void {
  if (clubListRecoveryTimer) {
    clearTimeout(clubListRecoveryTimer)
    clubListRecoveryTimer = null
  }
}

function scheduleClubListRecovery(): void {
  cancelClubListRecovery()
  clubListRecoveryTimer = setTimeout(() => {
    clubListRecoveryTimer = null
    const token = gameStore.sessionToken.trim()
    if (!isChannelClubMissing.value || !token || clubListRecoveryToken === token) return
    clubListRecoveryToken = token
    void getUserClubApi().catch((error) => {
      console.warn('[home] recover club list failed:', error)
    })
  }, CLUB_LIST_RECOVERY_DELAY_MS)
}

watch(
  isChannelClubMissing,
  (missing) => {
    if (missing) {
      scheduleClubListRecovery()
      return
    }
    cancelClubListRecovery()
    clubListRecoveryToken = ''
  },
  { immediate: true },
)

onBeforeUnmount(cancelClubListRecovery)

function ensureClubDataReady(): void {
  // 仅消费 store 已有俱乐部数据，不在首页回流时触发 user/club 请求。
  if (!isChannelPackage.value && !userInfoStore.currentClub && userInfoStore.clubList.length) {
    userInfoStore.setCurrentClub(userInfoStore.clubList[0] || null)
  }
}

function goToClubDetail(): void {
  if (!requireRealUser(goToClubDetail)) return
  void router.push('/club/detail')
}

async function bootstrapHomeContent(): Promise<void> {
  // 本地缓存和渠道 /default 可以在壳渲染后立刻启动，但都不能阻塞 Vue 首次挂载。
  const restoreConfigCacheReady = appConfigStore.restorePublicConfigCache().catch((error) => {
    console.warn('[home] restore public config cache failed:', error)
  })
  const initialIsChannelPackage = isChannelPackage.value
  let channelClubReady: Promise<ClubInfo | null> = initialIsChannelPackage
    ? userInfoStore.ensureChannelDefaultClub()
    : Promise.resolve(null)

  // 仅在非俱乐部 Splash 场景等待首屏绘制，避免与首页壳争抢；俱乐部私域场景在 Splash 保护下立即并发加载数据
  if (!isClubSplashActive.value) {
    await waitForH5FirstPaint()
  }

  // 公开配置不携带 token，可以和会话校验并行；任何 user/* 请求必须等旧 token
  // 校验/恢复完成，避免刷新时拿刚被 pagehide/logout 释放的体验 token 抢跑。
  const publicConfigReady = restoreConfigCacheReady.then(() =>
    appConfigStore.ensurePlatformDomainsReady(),
  )
  const ensureSessionConfig = gameStore.shouldSyncIdentity(gameStore.sessionToken)
    ? appConfigStore.waitForFreshGlobalConfig
    : appConfigStore.ensureFreshGlobalConfig
  const sessionReady = ensureExperienceSession().catch((error) => {
    console.warn('[home] resolve session identity failed:', error)
    return false
  })
  const configReady = sessionReady.then(async (ready) => {
    const sessionKey = gameStore.sessionToken.trim()
    if (ready && sessionKey && !gameStore.isGuestAccount) {
      return ensureSessionConfig(sessionKey)
    }
    await publicConfigReady
    return false
  })

  // 本地可能保留已被 pagehide/logout 释放的体验 token。牌桌与赛事无论是否已有
  // token，都必须等会话校验完成后再请求，不能让 contrast/rooms 携带旧 token 抢跑。
  const loadHomeLists = async (): Promise<void> => {
    if (lobbyContent.value && !gameStore.isPartnerUser) return
    await Promise.allSettled([
      roomListStore.bootstrapRoomList(),
      mttListStore.bootstrapMttList(),
    ])
  }
  const listsReady = sessionReady.then(async (ready) => {
    if (!ready && isChannelPackage.value) return
    await loadHomeLists()
  })
  const websocketReady = sessionReady.then((ready) => {
    if (!ready || !gameStore.sessionToken.trim()) return
    startHomeWebSocketAfterCocosReady()
  })

  await Promise.allSettled([
    restoreConfigCacheReady,
    channelClubReady,
    sessionReady,
    configReady,
    listsReady,
    websocketReady,
  ])

  // 全局域名配置可能把“未知域名”重新识别为渠道入口，此时补齐 /default。
  if (!initialIsChannelPackage && isChannelPackage.value) {
    channelClubReady = userInfoStore.ensureChannelDefaultClub()
    await channelClubReady
  }

  ensureClubDataReady()
  const casinoClubId = isChannelPackage.value
    ? Math.floor(Number(userInfoStore.channelDefaultClub?.club_id)) || 0
    : 0
  await casinoStore
    .preloadCasinoData(
      casinoClubId || undefined,
      isChannelPackage.value ? false : casinoClubId <= 0,
    )
    .catch((e) => {
      console.warn('[home] preload casino data failed:', e)
    })

  if (isVersionCOrD.value) {
    try {
      await useLobbyBannerImages('c').fetchLobbyBannerImages()
    } catch (error) {
      console.warn('[home] preload version C banner failed:', error)
    }
  }

  hasHomeContentCommitted = true
  homeContentReady.value = true
}

onMounted(() => {
  if (!isHomeLayoutReady.value) {
    layoutTimeoutTimer = setTimeout(() => {
      layoutTimeoutReached.value = true
    }, 2500)
  }

  if (isClubSplashActive.value) {
    splashSafetyTimer = setTimeout(() => {
      dismissClubSplash()
    }, 10000)
    checkSplashDismissal()
  }

  void bootstrapHomeContent()
})

onBeforeUnmount(() => {
  setClubSplashActive(false)
  if (layoutTimeoutTimer) {
    clearTimeout(layoutTimeoutTimer)
    layoutTimeoutTimer = null
  }
  if (splashSafetyTimer) {
    clearTimeout(splashSafetyTimer)
    splashSafetyTimer = null
  }
  stopHomeWsBridgeReadyListener?.()
  stopHomeWsBridgeReadyListener = null
})
</script>

<template>
  <ChannelCHome
    v-if="isHomeLayoutReady && (isVersionCOrD || isOfficialVersionB)"
    :official="isOfficialVersionB && !isVersionD"
    :ready="homeContentReady"
    :club-management="canManageChannelClub"
    @ready="handleHomeLayoutMounted"
  />
  <HomeNewView
    v-else-if="isHomeLayoutReady && isOfficialNewHome"
    @vue:mounted="handleHomeLayoutMounted"
  />
  <ClassicHomeView
    v-else-if="isHomeLayoutReady"
    :section="requestedHomeSection"
    :ready="homeContentReady"
    @vue:mounted="handleHomeLayoutMounted"
  />
  <div v-else class="home-page-splash-shell" aria-hidden="true" />
  <div v-if="showChannelFloatingActions" class="floating-action-area">
    <button
      v-if="canManageChannelClub"
      class="floating-menu-btn"
      type="button"
      :aria-label="t('UIClub_ClubManager')"
      @click="goToClubDetail"
    >
      <img :src="clubDetailButtonIcon" alt="" />
    </button>
  </div>
  <ClubSplashLoading :visible="isClubSplashActive" />
</template>

<style scoped lang="scss">
.floating-action-area {
  position: fixed;
  right: 0.48rem;
  bottom: calc(2.82rem + env(safe-area-inset-bottom));
  z-index: 23;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.14rem;
}

.floating-menu-btn {
  width: 1.04rem;
  height: 1.04rem;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;

  img {
    width: 100%;
    height: 100%;
    object-fit: contain;
  }
}

.home-page-splash-shell {
  width: 100%;
  min-height: 100%;
  height: 100%;
  box-sizing: border-box;
  background-color: transparent;
}
</style>
