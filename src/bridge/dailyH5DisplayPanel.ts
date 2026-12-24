import { readonly, ref, type Ref } from 'vue'
import { postMiscH5DisplayApi } from '@/api/misc'
import type { MiscH5DisplayDownloadApp } from '@/api/models/misc'
import { openBridgePanel } from '@/bridge/channels/panelChannel'
import { subscribeCocosMessages } from '@/bridge/core/cocosBridgeChannel'
import StorageKey from '@/constants/storageKey'
import { BRIDGE_ACTION, BRIDGE_MSG_TYPE, type BridgeMessage } from '@bridge-protocol'
import { localStore } from '@/utils/localStore'
import { createLogger } from '@/utils/logger'
import { getLocalDateKey } from '@/utils/time'
import { isChannelPackageHost } from '@/utils/channelPackage'
import { filterH5DisplayByScope } from '@/utils/h5DisplayScope'
import { pinia } from '@/stores/pinia'
import { useGameStore } from '@/stores/game'
import { peekPartnerLaunchParams, isPartnerBootstrapInProgress } from '@/session/partnerParams'

const log = createLogger('[h5-display]')

const dailyH5DisplayPending = ref(false)
const downloadAppCache = new Map<boolean, MiscH5DisplayDownloadApp | null>()
const downloadAppInflight = new Map<boolean, Promise<MiscH5DisplayDownloadApp | null>>()

export function useDailyH5DisplayPending(): Readonly<Ref<boolean>> {
  return readonly(dailyH5DisplayPending)
}

export function getCachedH5DownloadApp(): MiscH5DisplayDownloadApp | null {
  return downloadAppCache.get(isChannelPackageHost()) ?? null
}

export async function ensureH5DownloadApp(): Promise<MiscH5DisplayDownloadApp | null> {
  const isClubEntry = isChannelPackageHost()
  if (downloadAppCache.has(isClubEntry)) {
    return downloadAppCache.get(isClubEntry) ?? null
  }
  const existing = downloadAppInflight.get(isClubEntry)
  if (existing) {
    return existing
  }
  const task = (async () => {
    try {
      const response = await postMiscH5DisplayApi()
      if (Number(response.code) !== 0) {
        return null
      }
      const filtered = filterH5DisplayByScope(response.data, isClubEntry)
      const data = filtered.download_app ?? null
      downloadAppCache.set(isClubEntry, data)
      return data
    } catch (error) {
      log.warn('load download_app config failed:', error)
      return null
    } finally {
      downloadAppInflight.delete(isClubEntry)
    }
  })()
  downloadAppInflight.set(isClubEntry, task)
  return task
}

function shouldSuppressDailyH5DisplayPanel(): boolean {
  if (isPartnerBootstrapInProgress() || peekPartnerLaunchParams()) return true
  const gameStore = useGameStore(pinia)
  if (gameStore.isPartnerUser && gameStore.shouldSyncIdentity(gameStore.sessionToken)) return true
  if (gameStore.isPartnerTableOnlyMode || gameStore.isPartnerFeatureHidden('download_app')) {
    return true
  }
  return false
}

// 每天首次进入 H5 自动弹出"H5 展示"通知面板：登录/未登录都触发，过 0 点后凭本地日期标记自动重置。
// 第三方模式二（仅牌桌接入）或配置隐藏 download_app 时不弹出。
export async function tryShowDailyH5DisplayPanel(): Promise<void> {
  if (shouldSuppressDailyH5DisplayPanel()) {
    return
  }
  const isClubEntry = isChannelPackageHost()
  // 同一域名可通过不同链接进入官网或俱乐部，分别记录当天展示状态。
  const lastShownKey = isClubEntry
    ? `${StorageKey.H5_DISPLAY_LAST_SHOWN_DATE}_CLUB`
    : StorageKey.H5_DISPLAY_LAST_SHOWN_DATE
  const today = getLocalDateKey()
  const lastShown = localStore.getItem<string | null>(lastShownKey, null)
  if (lastShown === today) {
    return
  }

  dailyH5DisplayPending.value = true
  try {
    const response = await postMiscH5DisplayApi()
    if (Number(response.code) !== 0) {
      return
    }

    const {
      download_app: downloadApp,
      popup_notices: popupNotices = [],
      find_us: findUs,
    } = filterH5DisplayByScope(response.data, isClubEntry)

    downloadAppCache.set(isClubEntry, downloadApp ?? null)

    // 三类数据全为空时不弹窗，但仍标记当天避免重复请求。
    if (!downloadApp && popupNotices.length === 0 && !findUs) {
      localStore.setItem(lastShownKey, today)
      return
    }

    openBridgePanel({
      panelType: 'notification',
      title: '',
      props: {
        download_app: downloadApp ?? undefined,
        popup_notices: popupNotices,
        find_us: findUs ?? undefined,
      },
    })

    localStore.setItem(lastShownKey, today)
  } finally {
    dailyH5DisplayPending.value = false
  }
}

function runTrigger(reason: string): void {
  void tryShowDailyH5DisplayPanel().catch((error) => {
    log.warn(`trigger from ${reason} failed:`, error)
  })
}

// 启动每日触发链路：首次挂载、可见性变化、Cocos h5Show 都会重新检查一次本地日期。
// 任意触点发现"今天还没弹"就请求接口并弹窗。
export function setupDailyH5DisplayPanel(): () => void {
  // 1) 入口立即尝试一次。
  runTrigger('bootstrap')
  const onPartnerReady = () => runTrigger('partner:ready')
  if (typeof window !== 'undefined') window.addEventListener('partner:ready', onPartnerReady)

  // 2) document.visibilitychange：覆盖系统级前后台切换（如浏览器/系统层面）。
  const onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      runTrigger('visibilitychange')
    }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }

  // 3) Cocos h5Show 桥接：Cocos 调起 WebView 时不一定触发浏览器 visibilitychange，单独兜底。
  const unsubscribeBridge = subscribeCocosMessages(
    (message: BridgeMessage) => {
      if (message.action === BRIDGE_ACTION.H5_SHOW) {
        runTrigger('bridge:h5Show')
      }
    },
    { msgtype: BRIDGE_MSG_TYPE.H5 },
  )

  return () => {
    if (typeof window !== 'undefined') window.removeEventListener('partner:ready', onPartnerReady)
    if (typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', onVisibilityChange)
    }
    unsubscribeBridge()
  }
}
