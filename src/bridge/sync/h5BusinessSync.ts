import {
  isBridgeHandshakeDone,
  onBridgeHandshakeDone,
  sendBridgeMessage,
} from '../core/cocosBridgeChannel'
import {
  BRIDGE_ACTION,
  BRIDGE_MSG_TYPE,
  type SyncDiamondConfigPayload,
  type SyncGlobalConfigPayload,
  type SyncLanguagePayload,
  type SyncCurrentClubPayload,
  type SyncPrivateUcChargeConfigPayload,
  type SyncRoomsListPayload,
  type SyncUserClubPayload,
  type SyncUserPayload,
} from '@bridge-protocol'
import { watch } from 'vue'
import { Code, subscribeH5WsCode } from '../ws/messageCenter'
import { decodeUserDiamondChange, decodeUserGoldChange } from '../ws/userBalanceNotify'
import { decodeUserTraderOrderNotify } from '../ws/traderOrderNotify'
import { decodeUserOrderAudit } from '../ws/orderAuditNotify'
import { useWalletStore } from '@/stores/wallet'
import type { UserInfoData } from '@/api/models/user'
import type { DiamondConfigMap, GlobalConfigData } from '@/api/models/config'
import type { ApiResponse } from '@/api/models/common'
import type { RoomDetailData, RoomDetailRequest } from '@/api/models/roomcenter'
import { isExperienceUserInfo } from '@/session/experienceIdentity'
import { useUserInfoStore } from '@/stores/userInfo'
import { pinia } from '@/stores/pinia'
import { isChannelDiamondFreeMode } from '@/utils/channelPackage'

const TRADER_ORDER_STATUS_APPROVED = 2

// 记录已落地的推送，HTTP 快照返回时只保留请求期间发生的余额变动。
export const wsBalanceRevisions = {
  latest: 0,
  userGold: 0,
  userDiamonds: 0,
  clubGold: new Map<number, number>(),
}

function emitH5BusinessMessage<TPayload>(action: string, payload: TPayload): void {
  sendBridgeMessage(action, payload, { msgtype: BRIDGE_MSG_TYPE.H5 })
}

const pendingHandshakeSyncMap = new Map<string, unknown>()

let stopHandshakeDoneListener: (() => void) | null = null

function ensureHandshakeSyncListener(): void {
  if (stopHandshakeDoneListener) {
    return
  }
  stopHandshakeDoneListener = onBridgeHandshakeDone(() => {
    flushHandshakeSyncMessages()
    stopHandshakeDoneListener?.()
    stopHandshakeDoneListener = null
  })
}

function queueSyncUntilHandshake<TPayload>(action: string, payload: TPayload): void {
  if (isBridgeHandshakeDone()) {
    emitH5BusinessMessage(action, payload)
    return
  }

  // 握手前仅保留每个 action 的最新快照，避免重复下发旧数据。
  pendingHandshakeSyncMap.set(action, payload)
  ensureHandshakeSyncListener()
}

function flushHandshakeSyncMessages(): void {
  if (!isBridgeHandshakeDone() || !pendingHandshakeSyncMap.size) {
    return
  }

  const entries = Array.from(pendingHandshakeSyncMap.entries())
  pendingHandshakeSyncMap.clear()
  entries.forEach(([action, payload]) => {
    emitH5BusinessMessage(action, payload)
  })
}

function resolveUserField(user: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = user[key]
    if (value !== undefined && value !== null && String(value).trim()) {
      return String(value).trim()
    }
  }
  return ''
}

function resolveUserId(user: Record<string, unknown>): number {
  const raw =
    user['p_u_id'] ?? user['pUid'] ?? user['userid'] ?? user['id'] ?? user['wUid'] ?? user['unid']
  const n = Number(raw)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
}

export function forwardUserInfoToCocos(data: UserInfoData): void {
  const user = (data.user || {}) as Record<string, unknown>
  const payload: SyncUserPayload = {
    uid: resolveUserField(user, ['p_u_id', 'pUid', 'userid', 'id', 'wUid']),
    randomId: resolveUserField(user, ['un_id', 'unid']),
    nickname: resolveUserField(user, ['nickname', 'name']),
    avatar: resolveUserField(user, ['avatar', 'headimg']) || undefined,
    sex: Number(user.sex || 0),
    isExperience: isExperienceUserInfo(data),
    raw: data,
  }
  queueSyncUntilHandshake(BRIDGE_ACTION.SYNC_USER, payload)
}

export function forwardUserClubToCocos(response: ApiResponse<unknown>): void {
  const payload: SyncUserClubPayload = {
    response,
  }
  queueSyncUntilHandshake(BRIDGE_ACTION.SYNC_USER_CLUB, payload)
}

export function initCurrentClubSync(): () => void {
  const store = useUserInfoStore(pinia)
  return watch(
    () => store.currentClubId,
    (rawClubId) => {
      const clubId = Number(rawClubId)
      const payload: SyncCurrentClubPayload = {
        clubId: Number.isFinite(clubId) && clubId > 0 ? clubId : 0,
      }
      queueSyncUntilHandshake(BRIDGE_ACTION.SYNC_CURRENT_CLUB, payload)
    },
    { immediate: true, flush: 'sync' },
  )
}

export function forwardRoomsListToCocos(
  request: RoomDetailRequest,
  response: ApiResponse<RoomDetailData>,
): void {
  const payload: SyncRoomsListPayload = {
    request,
    response,
  }
  // 对齐 syncUser/syncUserClub：握手未完成时先缓存，完成后补发最新快照。
  queueSyncUntilHandshake(BRIDGE_ACTION.SYNC_ROOMS_LIST, payload)
}

export function forwardLanguageChangedToCocos(locale: string): void {
  const payload: SyncLanguagePayload = {
    locale: String(locale || '').trim(),
  }
  if (!payload.locale) {
    return
  }
  queueSyncUntilHandshake(BRIDGE_ACTION.SYNC_LANGUAGE, payload)
}

// 握手完成后将 globalConfig 同步给 Cocos。与 syncUser/syncRoomsList 相同机制：
// 握手前调用时缓存，握手完成后随其他 pending 消息一起 flush。
export function forwardGlobalConfigToCocos(config: GlobalConfigData): void {
  const payload: SyncGlobalConfigPayload = {
    raw: {
      ...config,
      channel_package_diamond_free_mode: isChannelDiamondFreeMode(),
    },
  }
  queueSyncUntilHandshake(BRIDGE_ACTION.SYNC_GLOBAL_CONFIG, payload)
}

// 握手完成后将已转换的 diamondConfig map 同步给 Cocos。
export function forwardDiamondConfigToCocos(config: DiamondConfigMap | null): void {
  if (!config) return
  const payload: SyncDiamondConfigPayload = { raw: config }
  queueSyncUntilHandshake(BRIDGE_ACTION.SYNC_DIAMOND_CONFIG, payload)
}

// 私域 UC 收费配置由 H5 维护并下发；items 中没有的收费类型由 Cocos 保持隐藏。
export function forwardPrivateUcChargeConfigToCocos(
  items: SyncPrivateUcChargeConfigPayload['items'],
): void {
  const payload: SyncPrivateUcChargeConfigPayload = { items }
  queueSyncUntilHandshake(BRIDGE_ACTION.SYNC_PRIVATE_UC_CHARGE_CONFIG, payload)
}

// 订阅 proto 138（钻石变动）和 141（UC/金豆变动），更新本地 userInfo 并重新同步给 Cocos。
// 返回取消订阅函数，登出时调用。
export function initUserBalanceSync(): () => void {
  const unsubDiamond = subscribeH5WsCode(Code.MSG_S_USER_DIAMOND_CHANGE, (msg) => {
    const payload = decodeUserDiamondChange(msg.rawBuffer)
    if (!payload) return

    const store = useUserInfoStore()
    const current = store.userInfo
    if (!current) return

    const user = current.user as Record<string, unknown>
    const storeUserId = resolveUserId(user)
    if (storeUserId && storeUserId !== payload.userId) return

    const updated: UserInfoData = {
      ...current,
      user: {
        ...current.user,
        diamonds: payload.diamonds,
        diamondsLock: payload.diamondsLock,
      },
    }
    wsBalanceRevisions.userDiamonds = ++wsBalanceRevisions.latest
    store.setUserInfo(updated)
    forwardUserInfoToCocos(updated)
  })

  const unsubGold = subscribeH5WsCode(Code.MSG_S_USER_GOLD_CHANGE, (msg) => {
    const payload = decodeUserGoldChange(msg.rawBuffer)
    if (!payload) return

    const store = useUserInfoStore()
    const current = store.userInfo
    if (!current) return

    const user = current.user as Record<string, unknown>
    const storeUserId = resolveUserId(user)
    if (storeUserId && storeUserId !== payload.userId) return

    const updated: UserInfoData = {
      ...current,
      user: {
        ...current.user,
        gold: payload.gold,
        goldLock: payload.goldLock,
      },
    }
    wsBalanceRevisions.userGold = ++wsBalanceRevisions.latest
    store.setUserInfo(updated)
    if (store.syncClubGold(payload.clubId, payload.gold)) {
      wsBalanceRevisions.clubGold.set(payload.clubId, wsBalanceRevisions.userGold)
    }
    forwardUserInfoToCocos(updated)
  })

  // 批发商审核通过后，重新拉取 userInfo，刷新 trader_expire_time。
  const unsubTraderOrder = subscribeH5WsCode(Code.MSG_S_USER_TRADER_ORDER_NOTIFY, (msg) => {
    const payload = decodeUserTraderOrderNotify(msg.rawBuffer)
    if (!payload || payload.status !== TRADER_ORDER_STATUS_APPROVED) {
      return
    }

    // 避免 bridge/sync <-> api/user 模块循环依赖，使用动态导入。
    void import('@/api/user').then(({ getUserInfoApi }) => getUserInfoApi()).catch(() => undefined)
  })

  // 监听客服订单审核结果推送（Code: 133）
  const unsubOrderAudit = subscribeH5WsCode(Code.MSG_S_USER_ORDER_AUDIT, (msg) => {
    const payload = decodeUserOrderAudit(msg.rawBuffer)
    if (!payload) return

    // 打印 TCP 消息详情以供调试查看
    console.log('[ws] Received MSG_S_USER_ORDER_AUDIT:', payload)

    const walletStore = useWalletStore(pinia)
    walletStore.handleOrderAuditNotification({
      orderNo: payload.orderNo,
      status: payload.status,
      delay: payload.delay,
    })
  })

  return () => {
    unsubDiamond()
    unsubGold()
    unsubTraderOrder()
    unsubOrderAudit()
  }
}
