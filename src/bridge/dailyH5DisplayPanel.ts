import { readonly, ref, type Ref } from 'vue'
import { postMiscH5DisplayApi } from '@/api/misc'
import type {
  MiscH5DisplayDownloadApp,
  MiscH5DisplayFindUs,
  MiscH5DisplayPopupNotice,
} from '@/api/models/misc'
import { openBridgePanel } from '@/bridge/channels/panelChannel'
import { subscribeCocosMessages } from '@/bridge/core/cocosBridgeChannel'
import StorageKey from '@/constants/storageKey'
import { isChannelPackageHost, isPrivateDomainMode, isTelegramClubContext } from '@/utils/channelPackage'
import { isClubSplashActive, waitForClubSplashDismiss } from '@/utils/clubSplashState'
import { BRIDGE_ACTION, BRIDGE_MSG_TYPE, type BridgeMessage } from '@bridge-protocol'
import { localStore } from '@/utils/localStore'
import { createLogger } from '@/utils/logger'
import { getLocalDateKey } from '@/utils/time'
import { filterH5DisplayByScope } from '@/utils/h5DisplayScope'
import { pinia } from '@/stores/pinia'
import { useGameStore } from '@/stores/game'
import { peekPartnerLaunchParams, isPartnerBootstrapInProgress } from '@/session/partnerParams'

const log = createLogger('[h5-display]')

// 群组/频道的俱乐部深链（startapp=home_<roomId>_<clubRandomId> 等）进来的会话不弹下载推广。
// 页内重载后 Telegram 不再把 tgWebAppStartParam 放回地址，start_param 随之消失，
// 所以首次判定成功就在 sessionStorage 打标记，后续触点凭标记继续屏蔽。
// 用 sessionStorage 而非 localStorage：origin 与普通站点相同，落到 localStorage 会连浏览器里也永久屏蔽。
const TG_CLUB_ENTRY_SESSION_KEY = 'H5_DISPLAY_TG_CLUB_ENTRY'

function isTelegramClubEntry(): boolean {
  try {
    if (window.sessionStorage.getItem(TG_CLUB_ENTRY_SESSION_KEY) === '1') {
      return true
    }
  } catch {
    // sessionStorage 不可用：退化为实时判定
  }

  if (!isTelegramClubContext()) {
    return false
  }

  try {
    window.sessionStorage.setItem(TG_CLUB_ENTRY_SESSION_KEY, '1')
  } catch {
    // 打标记失败不影响本次屏蔽
  }
  return true
}

const dailyH5DisplayPending = ref(false)
const downloadAppCache = new Map<boolean, MiscH5DisplayDownloadApp | null>()
const downloadAppInflight = new Map<boolean, Promise<MiscH5DisplayDownloadApp | null>>()

export function useDailyH5DisplayPending(): Readonly<Ref<boolean>> {
  return readonly(dailyH5DisplayPending)
}

function isClubDisplayEntry(): boolean {
  return isChannelPackageHost() || isPrivateDomainMode()
}

export function getCachedH5DownloadApp(): MiscH5DisplayDownloadApp | null {
  return downloadAppCache.get(isClubDisplayEntry()) ?? null
}

export async function ensureH5DownloadApp(): Promise<MiscH5DisplayDownloadApp | null> {
  const isClubEntry = isClubDisplayEntry()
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
  // 先于日期标记返回：否则俱乐部深链会吃掉当天的展示机会，同一天从主站进来就再也看不到。
  if (isTelegramClubEntry()) {
    return
  }
  if (shouldSuppressDailyH5DisplayPanel()) {
    return
  }

  const isClubEntry = isClubDisplayEntry()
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

    // 若处于俱乐部 Splash 启动或加载状态，等待 Splash 完全关闭且主页内容渲染完毕后再弹出引导
    if (isClubSplashActive()) {
      await waitForClubSplashDismiss()
      await new Promise((resolve) => setTimeout(resolve, 400))
    }

    openBridgePanel({
      panelType: 'notification',
      title: '',
      props: {
        download_app: downloadApp ?? undefined,
        popup_notices: popupNotices,
        find_us: findUs ?? undefined,
        isClub: isClubEntry,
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

// 主页组件完全加载就绪后（且任何冷启动 Splash 均已平稳淡出后）由首页精确触发
export function triggerDailyH5DisplayPanelAfterHomeReady(): void {
  runTrigger('home:ready')
}

// 启动每日触发链路：可见性变化、Cocos h5Show 会重新检查一次本地日期。
// 不在 main.ts 挂载时立即盲目弹窗，避免打断冷启动 Splash 或页面初始化流程。
export function setupDailyH5DisplayPanel(): () => void {
  const onPartnerReady = () => runTrigger('partner:ready')
  if (typeof window !== 'undefined') window.addEventListener('partner:ready', onPartnerReady)

  // 1) document.visibilitychange：覆盖系统级前后台切换（如浏览器/系统层面）。
  const onVisibilityChange = (): void => {
    if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
      runTrigger('visibilitychange')
    }
  }
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', onVisibilityChange)
  }

  // 2) Cocos h5Show 桥接：Cocos 调起 WebView 时不一定触发浏览器 visibilitychange，单独兜底。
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
