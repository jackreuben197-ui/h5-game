import {
  postPartnerSyncOutApi,
  postPartnerTicketLoginApi,
  type PartnerTicketLoginResponse,
} from '@/api/user'
import { getRoomsDetailApi, postRoomcenterRoomInfoApi } from '@/api/roomcenter'
import type { RoomRecord } from '@/api/models/roomcenter'
import { enterTable } from '@/bridge/core/cocosBridgeChannel'
type EnterTablePayload = Parameters<typeof enterTable>[0]
import { setLocale } from '@/i18n'
import router from '@/router'
import { suspendExperienceSessionInitialization } from '@/session/experienceSession'
import LoginSession from '@/session/loginSession'
import { syncPostAuthData } from '@/session/postAuthSync'
import { pinia } from '@/stores/pinia'
import { useGameStore, type PartnerFeatureRule } from '@/stores/game'
import { useLoginModalStore } from '@/stores/loginModal'
import { useUserInfoStore } from '@/stores/userInfo'
import { createLogger } from '@/utils/logger'
import {
  extractPartnerLaunchParams,
  isPartnerBootstrapInProgress,
  normalizePartnerContainer,
  normalizePartnerLocale,
  peekPartnerLaunchParams,
  setPartnerBootstrapInProgress,
  type PartnerContainerType,
  type PartnerLaunchParams,
} from './partnerParams'

export {
  extractPartnerLaunchParams,
  isPartnerBootstrapInProgress,
  normalizePartnerContainer,
  normalizePartnerLocale,
  peekPartnerLaunchParams,
  type PartnerContainerType,
  type PartnerLaunchParams,
}

const log = createLogger('[partner-session]')

const PARTNER_MODE2_MASK_ID = 'partner-mode2-mask'
const PARTNER_MODE2_MASK_STYLE_ID = 'partner-mode2-mask-style'

let tableEnteredInPartnerMode = false
let syncOutInFlight = false

function getPartnerMaskHost(): HTMLElement | null {
  if (typeof document === 'undefined') return null
  return document.getElementById('app') || document.body
}

/**
 * 第三方启动/模式二全屏过渡遮罩：
 * 挂载在 #app 内部，保证登录、钱包同步、用户信息/WS 建连未完成前完全覆盖首页；
 * 牌桌激活时 #app 被 h5Hide 隐藏，遮罩同步隐藏；
 * 离桌 h5Show 恢复可见的同一帧立即覆盖首页，彻底消除闪现首页或其他中间页面。
 */
export function showPartnerMode2Mask(statusText = ''): void {
  if (typeof document === 'undefined') return
  const host = getPartnerMaskHost()
  if (!host) return
  if (!document.getElementById(PARTNER_MODE2_MASK_STYLE_ID)) {
    const style = document.createElement('style')
    style.id = PARTNER_MODE2_MASK_STYLE_ID
    style.textContent = '@keyframes partnerMaskSpin{to{transform:rotate(360deg)}}'
    document.head?.appendChild(style)
  }
  let el = document.getElementById(PARTNER_MODE2_MASK_ID)
  if (!el) {
    el = document.createElement('div')
    el.id = PARTNER_MODE2_MASK_ID
    el.setAttribute('aria-hidden', 'true')
    el.style.cssText =
      'position:fixed;inset:0;z-index:2147483647;background:#0b0f19;pointer-events:auto;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:14px;color:rgba(255,255,255,0.78);font-size:14px;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;'
    const spinner = document.createElement('div')
    spinner.style.cssText =
      'width:32px;height:32px;border-radius:50%;border:3px solid rgba(255,255,255,0.18);border-top-color:#38bdf8;animation:partnerMaskSpin 0.8s linear infinite;'
    const label = document.createElement('div')
    label.dataset.role = 'status'
    el.appendChild(spinner)
    el.appendChild(label)
  }
  const labelEl = el.querySelector<HTMLElement>('[data-role="status"]')
  if (labelEl) {
    labelEl.textContent = statusText
    labelEl.style.display = statusText ? 'block' : 'none'
  }
  if (el.parentElement !== host) {
    host.appendChild(el)
  }
  el.style.display = 'flex'
}

export function hidePartnerMode2Mask(): void {
  if (typeof document === 'undefined') return
  const el = document.getElementById(PARTNER_MODE2_MASK_ID)
  if (el) {
    el.remove()
  }
}

/** 在 Vue 应用挂载前尽早挂载启动遮罩，防止首帧闪现未登录首页（只读探测，不消耗 URL 中的 ticket） */
export function ensurePartnerMode2MaskEarly(): void {
  const params = peekPartnerLaunchParams()
  if (params) {
    showPartnerMode2Mask()
  }
}

function resolveOpenApiOrigin(): string {
  const envOpenApi = String(import.meta.env.VITE_OPENAPI_BASE_URL || '').trim()
  if (envOpenApi) {
    return envOpenApi.replace(/\/+$/, '')
  }
  const envApi = String(import.meta.env.VITE_API_BASE_URL || '').trim()
  if (/^https?:\/\//i.test(envApi)) {
    try {
      return new URL(envApi).origin
    } catch {
      // fall through
    }
  }
  if (typeof window !== 'undefined') {
    const host = window.location.hostname.toLowerCase()
    if (host === 'test2-game.awanptest.com' || host.endsWith('.test2-game.awanptest.com')) {
      return 'https://test2.awanptest.com'
    }
    return window.location.origin
  }
  return ''
}

/** 从 openapi 拉取商户级 H5 功能显隐/跳转配置，供 H5 前端按功能 key 控制隐藏或跳转 */
export async function fetchPartnerH5Features(options: {
  partnerId?: number
  clubId?: number
  host?: string
}): Promise<Record<string, PartnerFeatureRule>> {
  const origin = resolveOpenApiOrigin()
  if (!origin) return {}
  const qs = new URLSearchParams()
  if (options.partnerId && options.partnerId > 0) {
    qs.set('partner_id', String(options.partnerId))
  } else if (options.clubId && options.clubId > 0) {
    qs.set('club_id', String(options.clubId))
  } else if (options.host) {
    qs.set('host', options.host)
  } else {
    return {}
  }

  try {
    const resp = await fetch(`${origin}/open/v1/h5/features?${qs.toString()}`, {
      method: 'GET',
      credentials: 'omit',
    })
    if (!resp.ok) return {}
    const body = (await resp.json()) as {
      code?: number
      data?: {
        features?: PartnerFeatureRule[]
        feature_map?: Record<string, PartnerFeatureRule>
      }
    }
    if (!body || body.code !== 0 || !body.data) return {}
    const gameStore = useGameStore(pinia)
    if (body.data.feature_map && Object.keys(body.data.feature_map).length > 0) {
      gameStore.setPartnerFeatures(body.data.feature_map)
    } else if (Array.isArray(body.data.features)) {
      gameStore.setPartnerFeatures(body.data.features)
    }
    return gameStore.partnerFeatureMap
  } catch (err) {
    log.warn('fetchPartnerH5Features failed:', err)
    return {}
  }
}

/**
 * 统一执行商户功能规则：
 * - hide: 阻断并返回 true
 * - redirect: 按 open_mode 跳转配置 URL 并返回 true
 * - show / 未配置: 执行 fallback 并返回 false
 */
export function handlePartnerFeatureAction(key: string, fallback?: () => void): boolean {
  const gameStore = useGameStore(pinia)
  const rule = gameStore.getPartnerFeature(key)
  if (rule) {
    if (rule.action === 'hide') {
      return true
    }
    if (rule.action === 'redirect' && rule.url) {
      if (rule.open_mode === 'blank') {
        window.open(rule.url, '_blank', 'noopener,noreferrer')
      } else {
        window.location.href = rule.url
      }
      return true
    }
  }
  fallback?.()
  return false
}

/** 启动第三方免密会话：挂起游客登录 -> 消费 ticket 同步余额 -> 等待完整用户信息/俱乐部/WS 就绪 -> 再进入目标页面/牌桌 */
export async function bootstrapPartnerSession(): Promise<PartnerTicketLoginResponse | null> {
  const params = extractPartnerLaunchParams()
  if (!params) return null

  setPartnerBootstrapInProgress(true)
  // 关键：在第三方免密登录全链路完成前，暂停体验账号（游客）初始化，防止弱网并发触发「未登录」弹窗
  const resumeExperienceInit = suspendExperienceSessionInitialization()
  useLoginModalStore(pinia).close()

  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-partner-container', params.container)
  }

  const isMode2CashEntry = params.mode === 'table' && params.roomId > 0
  showPartnerMode2Mask()

  // 优先按 URL 传入语言强制初始化，无需用户手动切换
  const urlLocale = normalizePartnerLocale(params.lang)
  if (urlLocale) {
    setLocale(urlLocale)
  }

  try {
    const resp = await postPartnerTicketLoginApi(params.ticket)
    if (!resp || resp.code !== 0 || !resp.data?.token) {
      log.warn('partner ticket_login failed:', resp)
      if (isMode2CashEntry && params.returnUrl) {
        window.location.replace(params.returnUrl)
      } else {
        hidePartnerMode2Mask()
      }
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
    const syncPartnerModeToCocos = (): void => {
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
    }
    syncPartnerModeToCocos()

    // 关键：等待登录态、用户信息（random_id/余额）、俱乐部、全局配置、WS 建连与商户 H5 功能配置全部同步完成后再展示页面或进桌，
    // 彻底杜绝弱网环境下未同步完成就进桌弹出「未登录」的问题。
    await Promise.allSettled([
      syncPostAuthData(),
      Promise.race([
        fetchPartnerH5Features({
          partnerId: data.partner_id,
          clubId: data.club_id,
          host: typeof window !== 'undefined' ? window.location.hostname : '',
        }),
        new Promise<void>((resolve) => {
          window.setTimeout(resolve, 4000)
        }),
      ]),
    ])
    useLoginModalStore(pinia).close()

    // 模式一（全页面接入）：所有登录与同步均已完成，关闭启动遮罩展示大厅
    if (data.entry_mode !== 2) {
      hidePartnerMode2Mask()
      return data
    }

    // 模式二（仅牌桌接入）：确保 WS 已连通且完整拉取房间信息后再进入目标牌桌/比赛
    const targetRoomId = data.room_id || params.roomId
    const targetMatchId = data.match_id || params.matchId
    let wsPort = 0
    for (let attempt = 0; attempt < 2 && wsPort <= 0; attempt += 1) {
      try {
        wsPort = await LoginSession.EnsureWS()
      } catch (wsErr) {
        log.warn(`partner mode2 EnsureWS attempt ${attempt + 1} failed:`, wsErr)
      }
    }
    if (targetMatchId > 0) {
      // MTT 必须进入赛事详情/报名页，不允许跳过报名直接进入牌桌
      await router.replace({
        name: 'mtt-detail',
        query: { id: String(targetMatchId) },
      })
      hidePartnerMode2Mask()
    } else if (targetRoomId > 0) {
      showPartnerMode2Mask()
      let roomRecord: Partial<RoomRecord> | null = null
      for (let attempt = 0; attempt < 2 && !roomRecord; attempt += 1) {
        try {
          const detailResp = await getRoomsDetailApi({ room_ids: [targetRoomId], room_type: 0 })
          const matched = detailResp?.data?.records?.find((r) => Number(r.rid) === targetRoomId)
          if (matched) {
            roomRecord = matched
          }
        } catch (err) {
          log.warn(`partner mode2 getRoomsDetailApi attempt ${attempt + 1} failed:`, err)
        }
        if (!roomRecord) {
          try {
            const infoResp = await postRoomcenterRoomInfoApi({ room_id: targetRoomId })
            const rec = infoResp?.data?.data || (infoResp?.data?.room as Partial<RoomRecord> | undefined)
            if (rec) {
              roomRecord = rec
            }
          } catch (err) {
            log.warn(`partner mode2 postRoomcenterRoomInfoApi attempt ${attempt + 1} failed:`, err)
          }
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
      // 进桌前再次同步一次 partner mode，确保牌桌内核已拿到最新配置
      syncPartnerModeToCocos()
      tableEnteredInPartnerMode = true
      enterTable(tablePayload)
      gameStore.setLastEnterTable(tablePayload)
    }

    return data
  } catch (error) {
    log.warn('bootstrapPartnerSession error:', error)
    if (isMode2CashEntry && params.returnUrl) {
      window.location.replace(params.returnUrl)
    } else {
      hidePartnerMode2Mask()
    }
    return null
  } finally {
    setPartnerBootstrapInProgress(false)
    resumeExperienceInit()
  }
}

/** 离桌或退出时将平台钱包可用余额同步回第三方平台，模式二完成后一次性直接跳转 returnUrl（不闪现首页） */
export async function syncPartnerWalletOutOnExit(bizType = 'LEAVE_ROOM_SYNC'): Promise<void> {
  if (syncOutInFlight) return
  const gameStore = useGameStore(pinia)
  if (!gameStore.isPartnerUser || gameStore.partnerClubId <= 0) return

  if (gameStore.isPartnerTableOnlyMode && gameStore.partnerRoomId > 0) {
    showPartnerMode2Mask()
  }

  syncOutInFlight = true
  try {
    await Promise.race([
      postPartnerSyncOutApi(
        {
          club_id: gameStore.partnerClubId,
          room_id: gameStore.partnerRoomId || undefined,
          biz_type: bizType,
        },
        { suppressBusinessToast: true, suppressErrorToast: true },
      ),
      new Promise<void>((resolve) => {
        window.setTimeout(resolve, 2500)
      }),
    ])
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
      showPartnerMode2Mask()
      tableEnteredInPartnerMode = false
      void syncPartnerWalletOutOnExit('LEAVE_ROOM_SYNC')
    }
  }

  window.addEventListener('h5:visibility-change', onVisibilityChange)
  return () => {
    window.removeEventListener('h5:visibility-change', onVisibilityChange)
  }
}
