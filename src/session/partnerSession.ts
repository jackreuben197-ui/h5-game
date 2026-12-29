import {
  postPartnerSyncOutApi,
  postPartnerTicketLoginApi,
  type PartnerTicketLoginResponse,
} from '@/api/user'
import { getRoomsDetailApi, postRoomcenterRoomInfoApi } from '@/api/roomcenter'
import type { RoomRecord } from '@/api/models/roomcenter'
import {
  enterTable,
  isBridgeHandshakeDone,
  onBridgeHandshakeDone,
  subscribeCocosMessages,
} from '@/bridge/core/cocosBridgeChannel'
type EnterTablePayload = Parameters<typeof enterTable>[0]
import { setLocale, t } from '@/i18n'
import { useAppConfigStore } from '@/stores/appConfig'
import { configReady, resolveApiBaseUrl } from '@/utils/appConfig'
import { forwardGlobalConfigToCocos } from '@/bridge/sync/h5BusinessSync'
import { syncPartnerModeToCocos } from '@/bridge/sync/partnerSync'
import {
  normalizePartnerBottomNavCount,
  normalizePartnerFeatures,
  resolvePartnerReturnUrl,
  safePartnerUrl,
} from './partnerPolicy'
export { handlePartnerFeatureAction } from './partnerFeatures'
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
let syncOutPromise: Promise<void> | null = null
let exitCompleted = false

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
    spinner.dataset.role = 'spinner'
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
  el.setAttribute('aria-busy', 'true')
  const spinner = el.querySelector<HTMLElement>('[data-role="spinner"]')
  if (spinner) spinner.style.display = ''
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
  if (params || useGameStore(pinia).isPartnerUser) {
    showPartnerMode2Mask()
  }
}

async function resolveOpenApiOrigin(): Promise<string> {
  const envOpenApi = String(import.meta.env?.VITE_OPENAPI_BASE_URL || '').trim()
  if (envOpenApi) {
    return envOpenApi.replace(/\/+$/, '')
  }
  try {
    await configReady
    const runtimeApi = String(resolveApiBaseUrl() || '').trim()
    if (/^https?:\/\//i.test(runtimeApi)) {
      return new URL(runtimeApi).origin
    }
  } catch {
    // fall through
  }
  if (typeof window !== 'undefined') {
    return window.location.origin
  }
  return ''
}

let featureRequestRevision = 0
let featureController: AbortController | null = null

/** Only the initiating session may install a public configuration response. */
export async function fetchPartnerH5Features(options: {
  partnerId?: number
  clubId?: number
  host?: string
}): Promise<Record<string, PartnerFeatureRule>> {
  const gameStore = useGameStore(pinia)
  const token = gameStore.sessionToken
  const partnerId = gameStore.partnerId
  const clubId = gameStore.partnerClubId
  const revision = ++featureRequestRevision
  featureController?.abort()
  const controller = new AbortController()
  featureController = controller
  const timeout = setTimeout(() => controller.abort(), 4000)
  gameStore.setPartnerFeatures([])
  const qs = new URLSearchParams()
  if (options.partnerId) qs.set('partner_id', String(options.partnerId))
  else if (options.clubId) qs.set('club_id', String(options.clubId))
  else if (options.host) qs.set('host', options.host)
  try {
    const origin = await resolveOpenApiOrigin()
    if (
      controller.signal.aborted ||
      revision !== featureRequestRevision ||
      token !== gameStore.sessionToken ||
      partnerId !== gameStore.partnerId ||
      clubId !== gameStore.partnerClubId
    )
      throw new Error('partner feature session superseded')
    if (!origin || !qs.size) throw new Error('partner feature origin missing')
    const response = await fetch(`${origin}/open/v1/h5/features?${qs}`, {
      method: 'GET',
      credentials: 'omit',
      cache: 'no-store',
      signal: controller.signal,
    })
    if (!response.ok) throw new Error('partner features unavailable')
    const body = await response.json()
    if (
      body?.code !== 0 ||
      !body.data ||
      (body.data.partner_id !== undefined && Number(body.data.partner_id) !== partnerId)
    )
      throw new Error('partner features invalid')
    if (
      controller.signal.aborted ||
      revision !== featureRequestRevision ||
      token !== gameStore.sessionToken ||
      partnerId !== gameStore.partnerId ||
      clubId !== gameStore.partnerClubId
    )
      throw new Error('partner feature session superseded')
    const rules = normalizePartnerFeatures(body.data.feature_map ?? body.data.features ?? [])
    gameStore.setPartnerFeatures(rules)
    gameStore.partnerBottomNavCount = normalizePartnerBottomNavCount(body.data.bottom_nav_count)
    if (typeof body.data.wallet_mode === 'string') {
      gameStore.partnerWalletMode = body.data.wallet_mode
    }
    return rules
  } finally {
    clearTimeout(timeout)
    if (featureController === controller) featureController = null
  }
}

type PartnerSessionIdentity = Pick<
  PartnerTicketLoginResponse,
  | 'token'
  | 'partner_id'
  | 'partner_user_id'
  | 'club_id'
  | 'entry_mode'
  | 'room_id'
  | 'match_id'
  | 'lang'
  | 'return_url'
  | 'ui_flags'
> &
  Partial<Pick<PartnerTicketLoginResponse, 'user_id'>>

interface PendingPartnerSession {
  params: PartnerLaunchParams
  data?: PartnerSessionIdentity
  ticketResponse?: PartnerTicketLoginResponse
  ticketAttempted?: boolean
  resume: () => void
}
let pendingPartnerSession: PendingPartnerSession | null = null
let bootstrapPromise: Promise<PartnerTicketLoginResponse | null> | null = null
let sessionRevision = 0
let completedToken = ''

async function withTimeout<T>(task: Promise<T>, milliseconds: number): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    return await Promise.race([
      task,
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('partner initialization timeout')), milliseconds)
      }),
    ])
  } finally {
    clearTimeout(timer)
  }
}

async function waitForPartnerBridge(): Promise<void> {
  if (isBridgeHandshakeDone()) return
  let stop: (() => void) | undefined
  try {
    await withTimeout(
      new Promise<void>((resolve) => {
        stop = onBridgeHandshakeDone(resolve)
      }),
      15000,
    )
  } finally {
    stop?.()
  }
}

function finishPendingSession(ready = false): void {
  pendingPartnerSession?.resume()
  pendingPartnerSession = null
  setPartnerBootstrapInProgress(false)
  useGameStore(pinia).partnerInitializing = false
  if (ready) window.dispatchEvent(new Event('partner:ready'))
}

function showPartnerRecovery(
  retry?: () => void,
  returnUrl = '',
  status = t('UIClub_LoadDataDetailFail'),
): void {
  showPartnerMode2Mask(status)
  const host = document.getElementById(PARTNER_MODE2_MASK_ID)
  if (!host) return
  host.removeAttribute('aria-hidden')
  host.setAttribute('role', 'alertdialog')
  host.setAttribute('aria-modal', 'true')
  host.setAttribute('aria-label', status)
  host.setAttribute('aria-busy', 'false')
  const spinner = host.querySelector<HTMLElement>('[data-role="spinner"]')
  if (spinner) spinner.style.display = 'none'
  host.querySelector('[data-role="actions"]')?.remove()
  const actions = document.createElement('div')
  actions.dataset.role = 'actions'
  actions.style.cssText = 'display:flex;gap:24px;'
  const buttons: HTMLButtonElement[] = []
  const addButton = (label: string, action: () => void) => {
    const button = document.createElement('button')
    button.type = 'button'
    button.textContent = label
    button.style.cssText =
      'padding:10px 20px;border:1px solid currentColor;border-radius:6px;background:transparent;color:inherit;cursor:pointer;'
    button.onclick = () => {
      buttons.forEach((item) => {
        item.disabled = true
      })
      action()
    }
    buttons.push(button)
    actions.appendChild(button)
  }
  if (retry) addButton(t('UIChannelC_Retry'), retry)
  let exiting = false
  addButton(t('UIHappyShop_Return'), () => {
    if (exiting) return
    exiting = true
    const context = pendingPartnerSession
    const store = useGameStore(pinia)
    const token = store.sessionToken
    void (async () => {
      if (context?.data && store.isPartnerUser && context.data.token === token) {
        const automaticReturn =
          store.isPartnerTableOnlyMode && !!safePartnerUrl(store.partnerReturnUrl)
        await syncPartnerWalletOutOnExit()
        if (
          pendingPartnerSession !== context ||
          (store.sessionToken && store.sessionToken !== token)
        )
          return
        if (automaticReturn) {
          finishPendingSession()
          return
        }
      }
      const safeReturn = safePartnerUrl(returnUrl)
      ++sessionRevision
      finishPendingSession()
      store.clearLogin()
      LoginSession.ClearWS()
      if (safeReturn) {
        window.location.replace(safeReturn)
        return
      }
      hidePartnerMode2Mask()
      await router.replace({ name: 'mine' })
    })()
  })
  host.appendChild(actions)
  ;(actions.firstElementChild as HTMLButtonElement | null)?.focus()
}

/** The ticket is consumed once. Retrying post-auth initialization reuses the issued session. */
export function bootstrapPartnerSession(): Promise<PartnerTicketLoginResponse | null> {
  if (bootstrapPromise && !peekPartnerLaunchParams()) return bootstrapPromise
  const params = extractPartnerLaunchParams()
  if (params) {
    finishPendingSession()
    pendingPartnerSession = { params, resume: suspendExperienceSessionInitialization() }
    ++sessionRevision
    tableEnteredInPartnerMode = false
    syncOutPromise = null
    exitCompleted = false
    completedToken = ''
    useGameStore(pinia).clearLogin()
    LoginSession.ClearWS()
  }
  const cached = useGameStore(pinia)
  if (!params && !pendingPartnerSession && completedToken && completedToken === cached.sessionToken)
    return Promise.resolve(null)
  if (!params && !pendingPartnerSession && cached.isPartnerUser && cached.sessionToken) {
    // Reloads recover the authenticated snapshot rather than replaying the scrubbed ticket.
    pendingPartnerSession = {
      resume: suspendExperienceSessionInitialization(),
      ticketAttempted: true,
      params: {
        ticket: '',
        mode: cached.isPartnerTableOnlyMode ? 'table' : 'full',
        lang: '',
        roomId: cached.partnerRoomId,
        matchId: cached.partnerMatchId,
        returnUrl: cached.partnerReturnUrl,
        container: cached.partnerContainer,
      },
      data: {
        token: cached.sessionToken,
        partner_id: cached.partnerId,
        partner_user_id: cached.partnerUserId,
        club_id: cached.partnerClubId,
        entry_mode: cached.partnerEntryMode,
        room_id: cached.partnerRoomId,
        match_id: cached.partnerMatchId,
        return_url: cached.partnerReturnUrl,
        lang: '',
        ui_flags: cached.partnerUiFlags,
      },
    }
    ++sessionRevision
    exitCompleted = false
  }
  if (!pendingPartnerSession) return Promise.resolve(null)
  const context = pendingPartnerSession
  const revision = sessionRevision
  const task = runPartnerBootstrap(context, revision)
  bootstrapPromise = task
  void task.finally(() => {
    if (bootstrapPromise === task) bootstrapPromise = null
  })
  return task
}

async function runPartnerBootstrap(
  context: PendingPartnerSession,
  revision: number,
): Promise<PartnerTicketLoginResponse | null> {
  const { params } = context
  const gameStore = useGameStore(pinia)
  setPartnerBootstrapInProgress(true)
  gameStore.partnerInitializing = true
  useLoginModalStore(pinia).close()
  document.documentElement.setAttribute('data-partner-container', params.container)
  showPartnerMode2Mask()
  document.getElementById(PARTNER_MODE2_MASK_ID)?.querySelector('[data-role="actions"]')?.remove()
  const assertCurrent = () => {
    if (
      revision !== sessionRevision ||
      pendingPartnerSession !== context ||
      gameStore.sessionToken !== (context.data?.token || '')
    )
      throw new Error('partner session superseded')
  }
  try {
    const locale = normalizePartnerLocale(params.lang)
    if (locale) setLocale(locale)
    if (!context.data) {
      if (context.ticketAttempted) throw new Error('partner ticket already attempted')
      context.ticketAttempted = true
      const response = await withTimeout(postPartnerTicketLoginApi(params.ticket), 20000)
      assertCurrent()
      if (
        response?.code !== 0 ||
        !response.data?.token ||
        response.data.partner_id <= 0 ||
        response.data.club_id <= 0
      )
        throw new Error('partner ticket rejected')
      context.data = response.data
      context.ticketResponse = response.data
      const data = response.data
      const serverLocale = normalizePartnerLocale(data.lang || params.lang)
      if (serverLocale) setLocale(serverLocale)
      gameStore.setGuestAccount(false)
      gameStore.setSessionToken(data.token)
      gameStore.setPartnerSession({
        partnerId: data.partner_id,
        partnerUserId: data.partner_user_id,
        clubId: data.club_id,
        entryMode: data.entry_mode,
        roomId: data.room_id || params.roomId,
        matchId: data.match_id || params.matchId,
        returnUrl: resolvePartnerReturnUrl(data.return_url, params.returnUrl, document.referrer),
        container: params.container,
        uiFlags: Object.assign(
          {
            hide_recharge: true,
            hide_withdraw: true,
            hide_account_modify: true,
            hide_club_switch: true,
            hide_lobby: data.entry_mode === 2,
          },
          data.ui_flags,
        ),
      })
      if (data.bottom_nav_count !== undefined) {
        gameStore.partnerBottomNavCount = normalizePartnerBottomNavCount(data.bottom_nav_count)
      }
      if (typeof data.wallet_mode === 'string') {
        gameStore.partnerWalletMode = data.wallet_mode
      }
      useUserInfoStore(pinia).setCurrentClubById(String(data.club_id))
      gameStore.setLoginUser({
        account: data.partner_user_id,
        nickname: data.partner_user_id,
        userId: String(data.user_id),
      })
      if (typeof window !== 'undefined' && window.parent && window.parent !== window) {
        try {
          window.parent.postMessage(
            {
              type: 'game:ready',
              partner_id: data.partner_id,
              partner_user_id: data.partner_user_id,
              wallet_mode: data.wallet_mode,
              bottom_nav_count: data.bottom_nav_count,
            },
            '*',
          )
        } catch {
          // ignore cross-origin postMessage failure
        }
      }
    }
    assertCurrent()
    const data = context.data!
    const configStore = useAppConfigStore(pinia)
    const [identity, globalReady] = await withTimeout(
      Promise.all([
        syncPostAuthData(),
        configStore.ensureFreshGlobalConfig(data.token),
        fetchPartnerH5Features({ partnerId: data.partner_id, clubId: data.club_id }),
      ]),
      25000,
    )
    assertCurrent()
    if (
      !gameStore.loginUserId ||
      !identity.userInfoSynced ||
      !identity.userClubSynced ||
      !globalReady ||
      (identity.websocketRequired && !identity.websocketSynced)
    )
      throw new Error('partner initialization incomplete')
    if (configStore.globalConfig) forwardGlobalConfigToCocos(configStore.globalConfig)
    useUserInfoStore(pinia).setCurrentClubById(String(data.club_id))
    syncPartnerModeToCocos()
    useLoginModalStore(pinia).close()
    if (data.entry_mode !== 2) {
      completedToken = data.token
      finishPendingSession(true)
      hidePartnerMode2Mask()
      return context.ticketResponse ?? null
    }
    if (gameStore.partnerMatchId > 0) {
      await router.replace({ name: 'mtt-detail', query: { id: String(gameStore.partnerMatchId) } })
      assertCurrent()
      completedToken = data.token
      finishPendingSession(true)
      hidePartnerMode2Mask()
      return context.ticketResponse ?? null
    }
    const targetRoomId = gameStore.partnerRoomId
    if (!Number.isSafeInteger(targetRoomId) || targetRoomId <= 0)
      throw new Error('partner room missing')
    const wsPort = await withTimeout(LoginSession.EnsureWS(), 15000)
    assertCurrent()
    if (!Number.isSafeInteger(wsPort) || wsPort <= 0)
      throw new Error('partner websocket unavailable')
    let roomRecord: Partial<RoomRecord> | null = null
    for (let attempt = 0; attempt < 2 && !roomRecord; attempt++) {
      try {
        const detail = await withTimeout(
          getRoomsDetailApi({ room_ids: [targetRoomId], room_type: 0 }),
          10000,
        )
        roomRecord =
          detail?.data?.records?.find((room) => Number(room.rid) === targetRoomId) || null
      } catch {
        /* Retry through the room-info endpoint. */
      }
      assertCurrent()
      if (!roomRecord) {
        try {
          const response = await withTimeout(
            postRoomcenterRoomInfoApi({ room_id: targetRoomId }),
            10000,
          )
          const record = response?.data?.data || response?.data?.room
          if (record && Number((record as Partial<RoomRecord>).rid) === targetRoomId)
            roomRecord = record as Partial<RoomRecord>
        } catch {
          /* Keep the recovery UI rather than entering with fabricated room data. */
        }
      }
      assertCurrent()
    }
    if (!roomRecord) throw new Error('partner room unavailable')
    await waitForPartnerBridge()
    assertCurrent()
    const payload: EnterTablePayload = {
      userName: gameStore.loginNickname || data.partner_user_id,
      userId: gameStore.loginUserId || String(data.user_id),
      token: data.token,
      websocketPort: wsPort,
      from: 'h5-partner-table',
      clubId: data.club_id,
      clubRandomId: Number((roomRecord as Record<string, unknown>).club_rid) || 0,
      roomId: String(targetRoomId),
      roomName: String(roomRecord.name || ''),
      roomInfo: roomRecord as RoomRecord,
    }
    syncPartnerModeToCocos()
    if (!enterTable(payload)) throw new Error('partner table bridge unavailable')
    tableEnteredInPartnerMode = true
    gameStore.setLastEnterTable(payload)
    completedToken = data.token
    finishPendingSession(true)
    return context.ticketResponse ?? null
  } catch {
    if (revision !== sessionRevision || pendingPartnerSession !== context) return null
    if (gameStore.sessionToken && gameStore.sessionToken !== context.data?.token) {
      finishPendingSession()
      hidePartnerMode2Mask()
      return null
    }
    // A failed ticket is not replayed. Post-auth retries keep the successfully issued token.
    showPartnerRecovery(
      context.data
        ? () => {
            void bootstrapPartnerSession()
          }
        : undefined,
      resolvePartnerReturnUrl(context.data?.return_url, params.returnUrl, document.referrer),
    )
    return null
  }
}

/** Dedupe one exit, bound to its original identity; never redirect a newly switched account. */
export function syncPartnerWalletOutOnExit(bizType = 'LEAVE_ROOM_SYNC'): Promise<void> {
  if (syncOutPromise) return syncOutPromise
  const store = useGameStore(pinia)
  if (!store.isPartnerUser || store.partnerClubId <= 0 || exitCompleted) return Promise.resolve()
  const snapshot = {
    token: store.sessionToken,
    partnerId: store.partnerId,
    clubId: store.partnerClubId,
    roomId: store.partnerRoomId,
    tableOnly: store.isPartnerTableOnlyMode,
    returnUrl: safePartnerUrl(store.partnerReturnUrl),
    container: store.partnerContainer,
  }
  const task = (async () => {
    if (snapshot.tableOnly) showPartnerMode2Mask()
    try {
      await withTimeout(
        postPartnerSyncOutApi(
          { club_id: snapshot.clubId, room_id: snapshot.roomId || undefined, biz_type: bizType },
          { suppressBusinessToast: true, suppressErrorToast: true },
        ),
        2500,
      )
    } catch {
      /* The server owns settlement/reconciliation after timeout; do not send a duplicate transfer. */
    }
    if (snapshot.token !== store.sessionToken || snapshot.partnerId !== store.partnerId) {
      if (!store.partnerInitializing && !store.isPartnerTableOnlyMode) hidePartnerMode2Mask()
      return
    }
    exitCompleted = snapshot.tableOnly
    if (!snapshot.tableOnly) return
    store.clearLogin()
    LoginSession.ClearWS()
    if (snapshot.returnUrl) {
      window.location.replace(snapshot.returnUrl)
      return
    }
    if (snapshot.container === 'webview') {
      window.dispatchEvent(new CustomEvent('partner:exit', { detail: { reason: bizType } }))
      try {
        window.close()
      } catch {
        /* The host may not allow programmatic close. */
      }
    }
    showPartnerRecovery(undefined, '', t('UIClub_DoneExit'))
  })()
  syncOutPromise = task
  void task.finally(() => {
    if (syncOutPromise === task) syncOutPromise = null
  })
  return task
}

/** h5Show can also open support/auth panels. Only an explicit table exit may transfer the wallet. */
export function setupPartnerExitLifecycle(): () => void {
  const notifyParent = (payload: Record<string, unknown>) => {
    if (typeof window === 'undefined' || !window.parent || window.parent === window) return
    try {
      window.parent.postMessage(payload, '*')
    } catch {
      // ignore cross-origin postMessage failure
    }
  }
  const onHostMessage = (event: MessageEvent) => {
    const data = event?.data
    if (!data || typeof data !== 'object') return
    if (data.type === 'partner:logout') {
      useGameStore(pinia).clearLogin()
      LoginSession.ClearWS()
      notifyParent({ type: 'game:logged_out' })
    }
  }
  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
    window.addEventListener('message', onHostMessage)
  }
  const unsubCocos = subscribeCocosMessages((message) => {
    if (message.action === 'h5Hide') {
      tableEnteredInPartnerMode = true
      notifyParent({ type: 'game:table_enter' })
      return
    }
    if (message.action !== 'h5Show') return
    notifyParent({ type: 'game:table_leave' })
    const payload = message.payload as { reason?: string; roomId?: number } | undefined
    if (!['partnerLeaveTable', 'tableHidden'].includes(payload?.reason || '')) return
    const store = useGameStore(pinia)
    if (!store.isPartnerTableOnlyMode || !tableEnteredInPartnerMode || exitCompleted) return
    tableEnteredInPartnerMode = false
    if (Number.isSafeInteger(payload?.roomId) && Number(payload?.roomId) > 0)
      store.partnerRoomId = payload!.roomId!
    showPartnerMode2Mask()
    void syncPartnerWalletOutOnExit('LEAVE_ROOM_SYNC')
  })
  return () => {
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function') {
      window.removeEventListener('message', onHostMessage)
    }
    unsubCocos()
  }
}
