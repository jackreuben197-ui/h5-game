import {
  postPartnerSyncOutApi,
  postPartnerTicketLoginApi,
  type PartnerTicketLoginResponse,
} from '@/api/user'
import { getRoomsDetailApi, postRoomcenterRoomInfoApi } from '@/api/roomcenter'
import type { RoomRecord } from '@/api/models/roomcenter'
import {
  enterMtt,
  enterTable,
  type EnterTablePayload,
} from '@/bridge/core/cocosBridgeChannel'
import { setLocale } from '@/i18n'
import { LoginSession } from '@/session/loginSession'
import { pinia } from '@/stores/pinia'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { createLogger } from '@/utils/logger'
import {
  extractPartnerLaunchParams,
  normalizePartnerContainer,
  normalizePartnerLocale,
  type PartnerContainerType,
  type PartnerLaunchParams,
} from './partnerParams'

export {
  extractPartnerLaunchParams,
  normalizePartnerContainer,
  normalizePartnerLocale,
  type PartnerContainerType,
  type PartnerLaunchParams,
}

const log = createLogger('[partner-session]')

let tableEnteredInPartnerMode = false
let syncOutInFlight = false

/** 启动第三方免密会话：消费 ticket -> 同步余额 -> 写入登录态 -> 自动切换语言 -> 模式二直入牌桌 */
export async function bootstrapPartnerSession(): Promise<PartnerTicketLoginResponse | null> {
  const params = extractPartnerLaunchParams()
  if (!params) return null

  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-partner-container', params.container)
  }

  // 优先按 URL 传入语言强制初始化，无需用户手动切换
  const urlLocale = normalizePartnerLocale(params.lang)
  if (urlLocale) {
    setLocale(urlLocale)
  }

  try {
    const resp = await postPartnerTicketLoginApi(params.ticket)
    if (!resp || resp.code !== 0 || !resp.data?.token) {
      log.warn('partner ticket_login failed:', resp)
      return null
    }
    const data = resp.data

    const serverLocale = normalizePartnerLocale(data.lang || params.lang)
    if (serverLocale) {
      setLocale(serverLocale)
    }

    const gameStore = useGameStore(pinia)
    gameStore.setGuestAccount(false)
    gameStore.setSessionToken(data.token)
    gameStore.setLoginUser({
      account: data.partner_user_id,
      nickname: data.partner_user_id,
      userId: String(data.user_id),
    })
    gameStore.setPartnerSession({
      partnerId: data.partner_id,
      partnerUserId: data.partner_user_id,
      clubId: data.club_id,
      entryMode: data.entry_mode,
      roomId: data.room_id || params.roomId,
      matchId: data.match_id || params.matchId,
      returnUrl: data.return_url || params.returnUrl,
      container: params.container,
      uiFlags: data.ui_flags ?? {
        hide_recharge: true,
        hide_withdraw: true,
        hide_account_modify: true,
        hide_club_switch: true,
        hide_lobby: data.entry_mode === 2,
      },
    })

    if (data.club_id > 0) {
      const userInfoStore = useUserInfoStore(pinia)
      userInfoStore.setCurrentClubById(String(data.club_id))
    }

    // 同步第三方会话标记给牌桌内核（h5-mx-game）
    try {
      window.postMessage(
        {
          type: 'H5_TO_COCOS',
          action: 'syncPartnerMode',
          payload: {
            partnerId: data.partner_id,
            entryMode: data.entry_mode,
            container: params.container,
            hideRecharge: true,
          },
        },
        '*',
      )
    } catch {
      // 忽略独立 H5 未挂载牌桌时的消息异常
    }

    // 模式二（仅牌桌接入）：先确保 WS 建连并拉取完整房间信息，再通过 Bridge 拉起目标牌桌或 MTT 比赛
    if (data.entry_mode === 2) {
      const targetRoomId = data.room_id || params.roomId
      const targetMatchId = data.match_id || params.matchId
      let wsPort = 0
      try {
        wsPort = await LoginSession.EnsureWS()
      } catch (wsErr) {
        log.warn('partner mode2 EnsureWS failed:', wsErr)
      }
      if (targetMatchId > 0) {
        tableEnteredInPartnerMode = true
        enterMtt({
          userName: gameStore.loginNickname || gameStore.loginAccount || data.partner_user_id,
          userId: gameStore.loginUserId || String(data.user_id),
          token: data.token,
          websocketPort: wsPort,
          clubId: data.club_id,
          matchId: targetMatchId,
          roomId: targetRoomId || 0,
        } as unknown as Parameters<typeof enterMtt>[0])
      } else if (targetRoomId > 0) {
        let roomRecord: Partial<RoomRecord> | null = null
        try {
          const detailResp = await getRoomsDetailApi({ room_ids: [targetRoomId], room_type: 0 })
          const matched = detailResp?.data?.records?.find((r) => Number(r.rid) === targetRoomId)
          if (matched) {
            roomRecord = matched
          }
        } catch (err) {
          log.warn('partner mode2 getRoomsDetailApi failed:', err)
        }
        if (!roomRecord) {
          try {
            const infoResp = await postRoomcenterRoomInfoApi({ room_id: targetRoomId })
            const rec = infoResp?.data?.data || (infoResp?.data?.room as Partial<RoomRecord> | undefined)
            if (rec) {
              roomRecord = rec
            }
          } catch (err) {
            log.warn('partner mode2 postRoomcenterRoomInfoApi failed:', err)
          }
        }

        const resolvedRoomInfo: RoomRecord = {
          ...(roomRecord || {}),
          rid: targetRoomId,
          room_type: Number(roomRecord?.room_type ?? 0),
          club_id: Number(roomRecord?.club_id ?? data.club_id),
        } as RoomRecord

        const tablePayload: EnterTablePayload = {
          userName: gameStore.loginNickname || gameStore.loginAccount || data.partner_user_id,
          userId: gameStore.loginUserId || String(data.user_id),
          token: data.token,
          websocketPort: wsPort,
          from: 'h5-partner-table',
          clubId: Number(resolvedRoomInfo.club_id) || data.club_id,
          clubRandomId: Number((roomRecord as Record<string, unknown> | null)?.club_rid ?? 0) || 0,
          roomId: String(targetRoomId),
          roomName: String(resolvedRoomInfo.name ?? ''),
          roomInfo: resolvedRoomInfo,
        }
        tableEnteredInPartnerMode = true
        enterTable(tablePayload)
        gameStore.setLastEnterTable(tablePayload)
      }
    }

    return data
  } catch (error) {
    log.warn('bootstrapPartnerSession error:', error)
    return null
  }
}

/** 离桌或退出时将平台钱包可用余额同步回第三方平台，模式二完成后跳转 returnUrl */
export async function syncPartnerWalletOutOnExit(bizType = 'LEAVE_ROOM_SYNC'): Promise<void> {
  if (syncOutInFlight) return
  const gameStore = useGameStore(pinia)
  if (!gameStore.isPartnerUser || gameStore.partnerClubId <= 0) return

  syncOutInFlight = true
  try {
    await postPartnerSyncOutApi(
      {
        club_id: gameStore.partnerClubId,
        room_id: gameStore.partnerRoomId || undefined,
        biz_type: bizType,
      },
      { suppressBusinessToast: true, suppressErrorToast: true },
    )
  } catch (error) {
    log.warn('syncPartnerWalletOutOnExit failed:', error)
  } finally {
    syncOutInFlight = false
  }

  if (gameStore.isPartnerTableOnlyMode) {
    if (gameStore.partnerReturnUrl) {
      window.location.replace(gameStore.partnerReturnUrl)
    } else if (gameStore.partnerContainer === 'webview') {
      try {
        window.postMessage({ type: 'PARTNER_EXIT', reason: bizType }, '*')
      } catch {
        // ignore
      }
      try {
        window.close()
      } catch {
        // ignore
      }
    }
  }
}

/** 监听牌桌退出（h5:visibility-change 恢复可见），在模式二下自动触发余额同步回三方 */
export function setupPartnerExitLifecycle(): () => void {
  if (typeof window === 'undefined') return () => {}

  const onVisibilityChange = (event: Event): void => {
    const custom = event as CustomEvent<{ visible?: boolean }>
    const visible = Boolean(custom?.detail?.visible)
    if (!visible) {
      tableEnteredInPartnerMode = true
      return
    }
    const gameStore = useGameStore(pinia)
    if (gameStore.isPartnerTableOnlyMode && tableEnteredInPartnerMode) {
      tableEnteredInPartnerMode = false
      void syncPartnerWalletOutOnExit('LEAVE_ROOM_SYNC')
    }
  }

  window.addEventListener('h5:visibility-change', onVisibilityChange)
  return () => {
    window.removeEventListener('h5:visibility-change', onVisibilityChange)
  }
}
