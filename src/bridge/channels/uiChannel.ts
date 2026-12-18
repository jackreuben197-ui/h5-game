import { pauseLobbyStorage } from '@/utils/lobbyStorage'
import { readonly, ref } from 'vue'
import { subscribeCocosMessages } from '../core/cocosBridgeChannel'
import {
  BRIDGE_ACTION,
  BRIDGE_MSG_TYPE,
  H5_LOGIN_CONTEXT,
  type BridgeMessage,
  type H5NavigatePayload,
  type SetHeartbeatModePayload,
} from '@bridge-protocol'
import router from '@/router'
import type { RouteLocationRaw } from 'vue-router'
import { useGameStore } from '@/stores/game'
import { useLoginModalStore } from '@/stores/loginModal'
import { isPartnerBootstrapInProgress, peekPartnerLaunchParams } from '@/session/partnerParams'
import { pinia } from '@/stores/pinia'
import { createLogger } from '@/utils/logger'

const log = createLogger('[bridge]')

let stopH5VisibilityListener: (() => void) | null = null

// DX 加载时先隐藏大厅，房间就绪后才进入 gameplay。牌桌内的 H5 弹窗也会切换可见性。
const tableRequested = ref(false)
export const isTableRequested = readonly(tableRequested)
const tableActive = ref(false)
export const isTableActive = readonly(tableActive)

const COCOS_ACTIVE_ATTRIBUTE = 'data-cocos-active'
const COCOS_TABLE_AUTH_OVERLAY_ATTRIBUTE = 'data-cocos-table-auth-overlay'

function getH5Root(): HTMLElement | null {
  if (typeof document === 'undefined') {
    return null
  }
  return document.getElementById('app')
}

export function setH5Visible(visible: boolean): void {
  const root = getH5Root()
  if (!root) {
    return
  }

  // 只控制 H5 根节点可见性，Cocos 画布层保持不变。
  root.style.display = visible ? '' : 'none'
  if (typeof window !== 'undefined') {
    window.__H5_VISIBLE__ = visible

    // 进入牌桌后，桌面浏览器需要让 Cocos 画布使用完整视口。
    // 移动端是否放宽由宿主页的断点控制，这里只维护牌桌显示状态。
    const documentRoot = document.documentElement
    const cocosWasActive = documentRoot.hasAttribute(COCOS_ACTIVE_ATTRIBUTE)
    const cocosIsActive = !visible
    if (cocosIsActive) {
      documentRoot.setAttribute(COCOS_ACTIVE_ATTRIBUTE, '1')
    } else {
      documentRoot.removeAttribute(COCOS_ACTIVE_ATTRIBUTE)
    }

    if (cocosWasActive !== cocosIsActive) {
      window.requestAnimationFrame(() => {
        window.dispatchEvent(new Event('h5:cocos-layout-change'))
      })
    }

    window.dispatchEvent(
      new CustomEvent('h5:visibility-change', {
        detail: { visible },
      }),
    )
  }

  log.info('[h5-visibility]', {
    visible,
    action: visible ? BRIDGE_ACTION.H5_SHOW : BRIDGE_ACTION.H5_HIDE,
  })
}

function isRecord(raw: unknown): raw is Record<string, unknown> {
  return Boolean(raw) && typeof raw === 'object' && !Array.isArray(raw)
}

function normalizeNavigateTarget(payload: unknown): {
  route: RouteLocationRaw
  replace: boolean
  ensureVisible: boolean
  openLoginModal: boolean
  tableAuthOverlay: boolean
} | null {
  if (typeof payload === 'string' && payload.trim()) {
    return {
      route: payload.trim(),
      replace: false,
      ensureVisible: false,
      openLoginModal: false,
      tableAuthOverlay: false,
    }
  }

  if (!isRecord(payload)) {
    return null
  }

  const raw = payload as H5NavigatePayload
  const path = typeof raw.path === 'string' ? raw.path.trim() : ''
  const hasPath = Boolean(path)
  const name = typeof raw.name === 'string' ? raw.name.trim() : ''
  const hasName = name.length > 0
  if (!hasPath && !hasName) {
    return null
  }

  const shouldOpenLoginModal = raw.openLoginModal === true || name === 'login' || name === 'login1'
  const tableAuthOverlay =
    shouldOpenLoginModal && raw.loginContext === H5_LOGIN_CONTEXT.TABLE_SITDOWN
  const query = isRecord(raw.query) ? raw.query : undefined
  const hash = typeof raw.hash === 'string' && raw.hash ? raw.hash : undefined
  // DX 退桌时 path 是完整地址。Vue Router 的对象式 path 会丢弃内嵌的 query 和 hash。
  let route: RouteLocationRaw = path
  if (!hasPath) {
    route = {
      name: shouldOpenLoginModal ? 'lobby' : name,
      params: isRecord(raw.params) ? raw.params : undefined,
      query,
      hash,
    } as RouteLocationRaw
  } else if (query || hash) {
    const parsed = router.resolve(path)
    route = {
      path: parsed.path,
      query: { ...parsed.query, ...query },
      hash: hash ?? parsed.hash,
    } as RouteLocationRaw
  }

  return {
    route,
    replace: raw.replace === true,
    ensureVisible: raw.ensureVisible === true,
    openLoginModal: shouldOpenLoginModal,
    tableAuthOverlay,
  }
}

export function setH5TableAuthOverlay(visible: boolean): void {
  const root = getH5Root()
  if (!root) return
  root.toggleAttribute(COCOS_TABLE_AUTH_OVERLAY_ATTRIBUTE, visible)
  if (visible) {
    root.style.display = ''
  }
  if (visible && typeof window !== 'undefined') {
    window.__H5_VISIBLE__ = visible
    document.documentElement.setAttribute(COCOS_ACTIVE_ATTRIBUTE, '1')
    // 登录弹窗虽然由 H5 绘制，但底层仍处于牌桌场景；充值奖励不能覆盖牌桌登录流程。
    window.dispatchEvent(
      new CustomEvent('h5:visibility-change', {
        detail: { visible: false },
      }),
    )
  }
}

async function navigateH5(payload: unknown): Promise<void> {
  const normalized = normalizeNavigateTarget(payload)
  if (!normalized) {
    log.warn('[h5-navigate] invalid payload:', payload)
    return
  }

  const suppressPartnerLoginModal =
    useGameStore(pinia).isPartnerUser ||
    isPartnerBootstrapInProgress() ||
    Boolean(peekPartnerLaunchParams())

  if (normalized.tableAuthOverlay) {
    if (suppressPartnerLoginModal) {
      log.info('[h5-navigate] suppressed cocos table auth overlay in partner mode')
      return
    }
    setH5TableAuthOverlay(true)
    useLoginModalStore(pinia).open({ context: H5_LOGIN_CONTEXT.TABLE_SITDOWN })
    log.info('[h5-navigate] opened cocos table auth overlay')
    return
  }

  if (normalized.ensureVisible) {
    setH5Visible(true)
  }

  const openLoginModal =
    normalized.openLoginModal && !suppressPartnerLoginModal && !useGameStore(pinia).isRealUser

  try {
    await router.isReady()
    const failure = normalized.replace
      ? await router.replace(normalized.route)
      : await router.push(normalized.route)
    if (failure) {
      log.warn('[h5-navigate] navigation failed:', failure)
      // 牌桌内请求登录时，H5 路由通常仍停留在大厅，只是根节点被隐藏。
      // 重复导航会返回 failure，但登录弹窗仍应在当前页面打开。
      if (openLoginModal) {
        useLoginModalStore(pinia).open()
      }
      return
    }
    if (openLoginModal) {
      useLoginModalStore(pinia).open()
    }

    log.info('[h5-navigate] done', {
      mode: normalized.replace ? 'replace' : 'push',
      target: normalized.route,
      openLoginModal,
    })
  } catch (error) {
    log.warn('[h5-navigate] navigation error:', error)
  }
}

function onCocosMessage(message: BridgeMessage): void {
  if (message.action === BRIDGE_ACTION.H5_HIDE) {
    pauseLobbyStorage(true)
    tableRequested.value = true
    setH5Visible(false)
    return
  }

  if (message.action === BRIDGE_ACTION.SET_HEARTBEAT_MODE) {
    const mode = (message.payload as SetHeartbeatModePayload | undefined)?.mode
    if (mode === 'in-gameplay' && tableRequested.value) tableActive.value = true
    if (mode === 'normal') tableActive.value = false
    return
  }

  if (message.action === BRIDGE_ACTION.H5_SHOW) {
    tableRequested.value = false
    tableActive.value = false
    pauseLobbyStorage(false)
    setH5Visible(true)
    return
  }

  if (message.action === BRIDGE_ACTION.H5_NAVIGATE) {
    void navigateH5(message.payload)
  }
}

export function setupH5VisibilityBridgeChannel(): () => void {
  if (stopH5VisibilityListener) {
    return stopH5VisibilityListener
  }

  const unsubscribe = subscribeCocosMessages(onCocosMessage, {
    msgtype: BRIDGE_MSG_TYPE.H5,
  })
  stopH5VisibilityListener = () => {
    unsubscribe()
    tableRequested.value = false
    tableActive.value = false
    pauseLobbyStorage(false)
    stopH5VisibilityListener = null
  }

  return stopH5VisibilityListener
}
