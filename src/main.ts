import { redactPartnerTicket } from './session/partnerParams'
import { partnerFeatureDirective } from './directives/partnerFeature'
import { setupPartnerModeSync } from './bridge/sync/partnerSync'
import { createApp, watch, type App as VueApp } from 'vue'
import router from './router'
import App from './App.vue'
// 函数式 Toast 不会自动按模板组件注入样式，这里在入口统一引入。
import 'vant/es/dialog/style'
import 'vant/es/toast/style'
import 'vant/es/icon/style'
import './bridge/core'
import {
  setupGlobalBridgeDialogChannel,
  setupGlobalBridgePanelChannel,
  setupGlobalBridgeToastChannel,
  setupH5VisibilityBridgeChannel,
} from './bridge/channels'
import { setupWsProxyBridgeChannel } from './bridge/ws'
import { installCcStorageProxy } from './bridge/sync/ccStorageProxy'
import { initCurrentClubSync } from './bridge/sync/h5BusinessSync'
import { setupDailyH5DisplayPanel } from './bridge/dailyH5DisplayPanel'
import {
  checkLocalTokenAtBootstrap,
  startTokenRefreshLoop,
  stopTokenRefreshLoop,
} from './session/tokenRefresh'
import {
  releaseExperienceSessionOnPageExit,
  setupExperienceSessionLifecycle,
} from './session/experienceSession'
import {
  bootstrapPartnerSession,
  ensurePartnerMode2MaskEarly,
  peekPartnerLaunchParams,
  setupPartnerExitLifecycle,
} from './session/partnerSession'
import './styles/main.scss'
import { setupRem } from './utils/rem'
import { initTheme } from './utils/theme'
import { recordDebugEvent } from './utils/debugCapture'
import { setupTableDiagnostics } from './utils/setupTableDiagnostics'
import { faultFrames } from './utils/tableHealth'
import { logTableEvent } from './utils/tableDiagnostics'
import { createLogger } from './utils/logger'
import { clearMainLayout } from './utils/mainLayout'
import { useGameStore } from './stores/game'
import { useUserInfoStore } from './stores/userInfo'
import { useAppConfigStore } from './stores/appConfig'
import { applyOfficialBranding, applySafariWebAppConfig } from './utils/safariWebApp'
import { setupViewportZoomGuard } from './utils/viewportZoomGuard'
import { setupNativeMenuGuard } from './utils/nativeMenuGuard'
import { setupStartupScreen } from './utils/startupScreen'
import {
  cacheAgentInviteCodeIfPresent,
  isPrivateDomainMode,
  restoreStorageFromUrl,
} from '@/utils/channelPackage'
import { ensureTelegramAutoLogin } from '@/api/http'

const log = createLogger('[h5]')
import { pinia } from './stores/pinia'
import { textI18nPlugin } from './i18n'
import { fitTextPlugin } from './directives/fitText'

let app: VueApp<Element> | null = null
let stopBridgeDialogChannel: (() => void) | null = null
let stopBridgePanelChannel: (() => void) | null = null
let stopBridgeToastChannel: (() => void) | null = null
let stopWsProxyBridgeChannel: (() => void) | null = null
let stopH5VisibilityBridgeChannel: (() => void) | null = null
let stopCcStorageProxy: (() => void) | null = null
let stopCurrentClubSync: (() => void) | null = null
let stopOfficialBranding: (() => void) | null = null
let stopNativeMenuGuard: (() => void) | null = null
let stopNativeDragGuard: (() => void) | null = null
let stopViewportZoomGuard: (() => void) | null = null
let stopDailyH5DisplayPanel: (() => void) | null = null
let stopExperienceSessionLifecycle: (() => void) | null = null
let stopPartnerModeSync: (() => void) | null = null
let stopPartnerExitLifecycle: (() => void) | null = null
let stopStartupScreen: (() => void) | null = null
let stopDiagnostics: (() => void) | null = null
// 启动即接管主题：恢复持久化模式 + 监听系统明暗变化（首帧由 index.html 内联脚本防闪烁）。
initTheme()
// 启动时缓存 URL 中的代理邀请码，防止跨页面丢失
cacheAgentInviteCodeIfPresent()
// 启动时从 URL 恢复可能的存储数据，子域名跳转主域名时使用。
restoreStorageFromUrl()

const debugConsoleEnabled =
  import.meta.env.DEV ||
  ['true', '1', 'yes', 'on'].includes(import.meta.env.VITE_DEBUG_CONSOLE || '')

if (debugConsoleEnabled) {
  void import('./utils/debugConsole')
    .then(({ initDebugConsole }) => initDebugConsole())
    .catch((error) => console.warn('[h5] debug console load failed:', error))
}

function setupNativeDragGuard(): () => void {
  if (typeof document === 'undefined') {
    return () => {}
  }

  const onDragStart = (event: DragEvent): void => {
    const target = event.target
    // 后续若确实存在拖拽交互，可在组件根节点显式声明 data-allow-drag="true"。
    if (target instanceof Element && target.closest('[data-allow-drag="true"]')) {
      return
    }
    event.preventDefault()
  }

  document.addEventListener('dragstart', onDragStart, { capture: true })

  return () => {
    document.removeEventListener('dragstart', onDragStart, { capture: true })
  }
}

export function mountH5App(container: string | Element = '#app'): VueApp<Element> | null {
  if (typeof window === 'undefined') {
    return null
  }

  if (app) {
    recordDebugEvent('[h5]', 'mount skipped: app already mounted')
    return app
  }

  recordDebugEvent('[h5]', 'mount start', {
    container: typeof container === 'string' ? container : '<element>',
    route: redactPartnerTicket(window.location.hash || window.location.pathname),
  })

  const mountTarget = typeof container === 'string' ? document.querySelector(container) : container

  if (!mountTarget) {
    log.warn('mount target not found:', container)
    recordDebugEvent('[h5]', 'mount target not found', {
      container: typeof container === 'string' ? container : '<element>',
    })
    return null
  }

  setupRem()
  document.documentElement.toggleAttribute('data-channel-package', isPrivateDomainMode())
  stopViewportZoomGuard = setupViewportZoomGuard()
  stopNativeMenuGuard = setupNativeMenuGuard()
  stopNativeDragGuard = setupNativeDragGuard()

  try {
    app = createApp(App)
    app.use(pinia)
    stopCurrentClubSync = initCurrentClubSync()
    const userInfoStore = useUserInfoStore(pinia)
    if (userInfoStore.channelDefaultClub) {
      applySafariWebAppConfig(userInfoStore.channelDefaultClub)
    }
    app.directive('partner-feature', partnerFeatureDirective)
    app.use(textI18nPlugin)
    app.use(fitTextPlugin)
    app.use(router)
    const gameStore = useGameStore(pinia)
    stopDiagnostics = setupTableDiagnostics()
    // 真实 token 先做本地过期检查；体验 token 由 user/info + 90010 流程校验，避免误弹登录。
    if (gameStore.isRealUser) {
      // 本地 token 已过期：先清登录并弹登录窗，避免 wsConnect 用旧 token。
      // 第三方免密入口携带新 ticket 时跳过旧 token 校验，避免并发触发 forceToLogin
      if (!peekPartnerLaunchParams() && checkLocalTokenAtBootstrap()) {
        void import('@/session/telegramDeepLink').then(({ runTelegramDeepLinkAfterLogin }) => {
          runTelegramDeepLinkAfterLogin()
        })
      }
    } else {
      // Telegram Mini App: trigger auto-login at startup before the guest session takes over.
      void ensureTelegramAutoLogin()
    }
    // 无条件启动 token 续期循环：内部按 sessionToken 是否存在自动跳过，登录后无需额外触发。
    startTokenRefreshLoop()
    // 启动 WS 代理通道：Cocos 发指令给 H5，由 H5 执行 websocket 收发并回传结果。
    stopWsProxyBridgeChannel = setupWsProxyBridgeChannel()
    // 启动全局桥接 dialog：接收 Cocos 消息后统一弹窗并回传交互结果。
    stopBridgeDialogChannel = setupGlobalBridgeDialogChannel()
    // 启动全局桥接 panel：接收 Cocos 消息后展示复杂 H5 交互面板。
    stopBridgePanelChannel = setupGlobalBridgePanelChannel()
    // 启动全局桥接 toast：接收 Cocos 消息后统一弹窗。
    stopBridgeToastChannel = setupGlobalBridgeToastChannel()
    // 启动 H5 UI 桥接：接收 Cocos 下发的 h5Hide/h5Show/h5Navigate。
    stopH5VisibilityBridgeChannel = setupH5VisibilityBridgeChannel()
    // 启动持久化代理：Cocos 把 indexedDB/localStorage 操作经 bridge 委托给 H5，
    // h5 与 cocos 共用 user_cache_${userId} 一个 IndexedDB；localStorage 用 dzpk_cc_ 前缀隔离。
    stopCcStorageProxy = installCcStorageProxy()
    const appConfigStore = useAppConfigStore(pinia)
    stopStartupScreen = setupStartupScreen(router, appConfigStore)
    stopOfficialBranding = watch(
      () => appConfigStore.officialLink,
      (officialLink) => applyOfficialBranding(officialLink),
      { immediate: true },
    )
    ensurePartnerMode2MaskEarly()
    app.mount(mountTarget)
    // Vue 壳挂载后，渠道入口才请求 /default 并更新 Safari 名称、图标。
    // HomeIndexView 同时调用时会复用 store 内的同一个 in-flight 请求。
    void userInfoStore
      .ensureChannelDefaultClub()
      .then((club) => applySafariWebAppConfig(club))
      .catch((error) => console.warn('[safariWebApp] load config failed:', error))
    // 模式二直入牌桌时将遮罩确保迁入 #app 内，随 h5Hide/h5Show 同步显隐，杜绝闪现首页
    ensurePartnerMode2MaskEarly()
    // pagehide 时体验账号必须调用服务端登出，真实账号保持正常持久登录。
    // 首次游客登录由首页在首帧后启动，不能与 Vue 壳争抢首次渲染。
    stopExperienceSessionLifecycle = setupExperienceSessionLifecycle()
    // 每天首次进入 H5 自动弹一次大厅展示面板：挂载、可见性变化、Cocos h5Show 均会触发。
    stopDailyH5DisplayPanel = setupDailyH5DisplayPanel()
    stopPartnerModeSync = setupPartnerModeSync()
    stopPartnerExitLifecycle = setupPartnerExitLifecycle()
    void bootstrapPartnerSession()
    recordDebugEvent('[h5]', 'mount success', {
      route: redactPartnerTicket(window.location.hash || window.location.pathname),
      visible: window.__H5_VISIBLE__ !== false,
    })
    return app
  } catch (error) {
    stopStartupScreen?.()
    stopStartupScreen = null
    faultFrames(error, 3)
    logTableEvent('mount.failed')
    stopDiagnostics?.()
    stopDiagnostics = null
    recordDebugEvent('[h5]', 'mount failed', error)
    throw error
  }
}

export function unmountH5App(): void {
  if (!app) {
    return
  }
  recordDebugEvent('[h5]', 'unmount start')
  stopDiagnostics?.()
  stopDiagnostics = null
  stopStartupScreen?.()
  stopStartupScreen = null
  releaseExperienceSessionOnPageExit()
  stopExperienceSessionLifecycle?.()
  stopExperienceSessionLifecycle = null
  stopPartnerModeSync?.()
  stopPartnerModeSync = null
  stopPartnerExitLifecycle?.()
  stopPartnerExitLifecycle = null
  // 卸载时释放桥接订阅，避免重复监听。
  stopBridgeDialogChannel?.()
  stopBridgeDialogChannel = null
  stopBridgePanelChannel?.()
  stopBridgePanelChannel = null
  stopBridgeToastChannel?.()
  stopBridgeToastChannel = null
  stopWsProxyBridgeChannel?.()
  stopWsProxyBridgeChannel = null
  stopH5VisibilityBridgeChannel?.()
  stopH5VisibilityBridgeChannel = null
  stopCcStorageProxy?.()
  stopCcStorageProxy = null
  stopOfficialBranding?.()
  stopOfficialBranding = null
  stopCurrentClubSync?.()
  stopCurrentClubSync = null
  stopNativeMenuGuard?.()
  stopNativeMenuGuard = null
  stopNativeDragGuard?.()
  stopNativeDragGuard = null
  stopViewportZoomGuard?.()
  stopViewportZoomGuard = null
  stopDailyH5DisplayPanel?.()
  stopDailyH5DisplayPanel = null
  stopTokenRefreshLoop()
  app.unmount()
  clearMainLayout()
  app = null
  recordDebugEvent('[h5]', 'unmount success')
}
