import { handlePartnerFeatureAction } from '@/session/partnerFeatures'
import { pinia } from '@/stores/pinia'
import { useUserInfoStore } from '@/stores/userInfo'

export interface OpenGlobalCustomerServiceChatPayload {
  imServiceType?: number
  clubId?: number
  tribeId?: number
  supportUserId?: number
  orderMessage?: MatchSupportOrderMessagePayload
  fromTable?: boolean
  returnToCocosOnClose?: boolean
}

export interface MatchSupportOrderMessagePayload {
  subType?: number
  userInfo?: string
  amount?: number
  payPrice?: number
  typeName?: string
  orderNo?: string
  timestamp?: number
  address?: string
}

type GlobalCustomerServiceChatListener = (payload: OpenGlobalCustomerServiceChatPayload) => void

const listeners = new Set<GlobalCustomerServiceChatListener>()
let pendingPayload: OpenGlobalCustomerServiceChatPayload | null = null

const OFFICIAL_IM_SERVICE_TYPE = 2
const MATCH_ORDER_IM_SERVICE_TYPE = 4

function toSafeInt(value: unknown): number {
  const num = Number(value)
  if (!Number.isFinite(num)) return 0
  return Math.floor(num)
}

function hasClubSupportService(club: unknown): boolean {
  if (!club || typeof club !== 'object') return false
  const raw = (club as Record<string, unknown>).support_im_rid
  if (raw === undefined || raw === null) return false

  const text = String(raw).trim()
  if (!text) return false

  const num = Number(text)
  if (Number.isFinite(num)) return num > 0
  return true
}

function preprocessOpenPayload(
  payload: OpenGlobalCustomerServiceChatPayload,
): OpenGlobalCustomerServiceChatPayload {
  const normalized: OpenGlobalCustomerServiceChatPayload = {
    imServiceType: toSafeInt(payload.imServiceType),
    clubId: toSafeInt(payload.clubId),
    tribeId: toSafeInt(payload.tribeId),
    supportUserId: toSafeInt(payload.supportUserId),
    orderMessage: payload.orderMessage ? { ...payload.orderMessage } : undefined,
    fromTable: payload.fromTable === true,
    returnToCocosOnClose: payload.returnToCocosOnClose === true,
  }

  // 撮合订单客服有独立的 type 4 频道，不依赖俱乐部客服开关。
  if (normalized.imServiceType === MATCH_ORDER_IM_SERVICE_TYPE) {
    return normalized
  }

  const clubId = Number(normalized.clubId || 0)
  if (clubId <= 0) {
    normalized.imServiceType = OFFICIAL_IM_SERVICE_TYPE
    return normalized
  }

  const userInfoStore = useUserInfoStore(pinia)
  const matchedClub = userInfoStore.clubList.find((club) => Number(club.club_id || 0) === clubId)
  if (!hasClubSupportService(matchedClub)) {
    normalized.imServiceType = OFFICIAL_IM_SERVICE_TYPE
  }

  return normalized
}

export function openGlobalCustomerServiceChat(
  payload: OpenGlobalCustomerServiceChatPayload = {},
): void {
  if (handlePartnerFeatureAction('customer_service')) return
  const normalized = preprocessOpenPayload(payload)
  if (!listeners.size) {
    // 客服组件会在会话 token 就绪后异步挂载；保留最近一次打开请求，避免首击丢失。
    pendingPayload = normalized
    return
  }
  listeners.forEach((listener) => {
    listener(normalized)
  })
}

export function subscribeGlobalCustomerServiceChat(
  listener: GlobalCustomerServiceChatListener,
): () => void {
  listeners.add(listener)
  if (pendingPayload) {
    const payload = pendingPayload
    pendingPayload = null
    listener(payload)
  }
  return () => {
    listeners.delete(listener)
  }
}
