<script setup lang="ts">
import { computed, defineAsyncComponent, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { t } from '@/i18n'
import { useAppConfigStore } from '@/stores/appConfig'
import { useMttListStore } from '@/stores/mttList'
import { useRoomListStore } from '@/stores/roomList'
import { useUserInfoStore } from '@/stores/userInfo'
import { useGameStore } from '@/stores/game'
import { isChannelPackageHost } from '@/utils/channelPackage'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { requireRealUser } from '@/session/realUserGate'
import { ensureExperienceSession } from '@/session/experienceSession'
import LoginSession from '@/session/loginSession'
import { isBridgeHandshakeDone, onBridgeHandshakeDone } from '@/bridge/core/cocosBridgeChannel'
import { ensureWsProxyConnected } from '@/bridge/ws'
import { markH5HomeMounted, waitForH5FirstPaint } from '@/utils/firstPaint'
import { isH5OnlyDevMode } from '@/utils/h5OnlyDev'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import { useChannelClubAccess } from '@/composables/useChannelClubAccess'

const ClassicHomeView = defineAsyncComponent(() => import('./ClassicHomeView.vue'))
const ChannelCHome = defineAsyncComponent(() => import('@/components/ChannelC/ChannelCHome.vue'))

const router = useRouter()
const route = useRoute()
const userInfoStore = useUserInfoStore()
const roomListStore = useRoomListStore()
const mttListStore = useMttListStore()
const appConfigStore = useAppConfigStore()
const gameStore = useGameStore()
// 配置缓存/接口到达后重新判断域名类型；未知域名首屏按渠道处理，避免错显官方布局。
const isChannelPackage = computed(() => {
  void appConfigStore.globalConfig
  return isChannelPackageHost()
})
const { isVersionC, isVersionD, isVersionDNoBottomNav, showVersionDMatchTab } = useChannelBottomMenu()
const { isOfficialVersionB, lobbyContent } = useOfficialWebsite()

const homeContentReady = ref(false)
const channelMenuReady = ref(false)
const useChannelLayout = computed(() => isVersionD.value || (channelMenuReady.value && isVersionC.value))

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
  [useChannelLayout, isVersionD, isVersionDNoBottomNav, showVersionDMatchTab, requestedHomeSection],
  ([channelLayout, versionD, noBottomNav, showMatchTab, section]) => {
    if (channelLayout && section) {
      if (noBottomNav) return
      if (versionD && section === 'mtt' && !showMatchTab) return
      void router.replace({ name: section === 'poker' ? 'channel-c-poker' : 'channel-c-mtt' })
    }
  },
  { immediate: true },
)

const { canManageChannelClub } = useChannelClubAccess()
const showChannelFloatingActions = computed(() => canManageChannelClub.value)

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
  const channelClubReady = initialIsChannelPackage
    ? userInfoStore.ensureChannelDefaultClub()
    : Promise.resolve(null)

  const menuReady = channelClubReady.then(() => {
    if (initialIsChannelPackage) channelMenuReady.value = true
  })

  // 游客登录和 login/config 后置到首帧之后，避免与首页壳争抢主线程和网络调度。
  await waitForH5FirstPaint()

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
    if (!ready || !gameStore.sessionToken.trim()) return
    await loadHomeLists()
  })
  const websocketReady = sessionReady.then((ready) => {
    if (!ready || !gameStore.sessionToken.trim()) return
    startHomeWebSocketAfterCocosReady()
  })

  await Promise.allSettled([
    restoreConfigCacheReady,
    menuReady,
    sessionReady,
    configReady,
    listsReady,
    websocketReady,
  ])

  // 全局域名配置可能把“未知域名”重新识别为渠道入口，此时补齐 /default。
  if (!initialIsChannelPackage && isChannelPackage.value) {
    await userInfoStore.ensureChannelDefaultClub()
    channelMenuReady.value = true
  }

  ensureClubDataReady()
  homeContentReady.value = true
}

onMounted(() => { void bootstrapHomeContent() })
onBeforeUnmount(() => stopHomeWsBridgeReadyListener?.())
</script>

<template>
  <ChannelCHome
    v-if="isOfficialVersionB || useChannelLayout"
    @ready="markH5HomeMounted"
    :official="isOfficialVersionB && !isVersionD"
    :ready="homeContentReady"
    :club-management="canManageChannelClub"
  />
  <ClassicHomeView
    v-else-if="!isChannelPackage || channelMenuReady"
    :channel="isChannelPackage"
    :section="requestedHomeSection"
    :ready="homeContentReady"
  />
  <div v-if="showChannelFloatingActions" class="floating-action-area">
    <button
      v-if="canManageChannelClub"
      class="floating-menu-btn"
      type="button"
      :aria-label="t('UIClub_ClubManager')"
      @click="goToClubDetail"
    >
      <span></span>
      <span></span>
      <span></span>
    </button>
  </div>
</template>

<style scoped lang="scss">
.floating-action-area {
  position: fixed;
  right: 0.48rem;
  bottom: calc(2.82rem + var(--app-bottom-menu-safe-area, env(safe-area-inset-bottom, 0px)));
  z-index: 23;
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.14rem;
}

.floating-menu-btn {
  width: 0.86rem;
  height: 0.86rem;
  padding: 0;
  border: none;
  border-radius: 50%;
  background: radial-gradient(circle at 30% 25%, #056a57 0%, #01382f 75%);
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.07rem;
  box-shadow: 0 0.12rem 0.26rem rgba(0, 0, 0, 0.34);
}

.floating-menu-btn span {
  width: 0.23rem;
  height: 0.055rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.95);
}
</style>
