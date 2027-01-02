export interface MatchOrderChannelLike {
  im_service_type?: unknown
  club_id?: unknown
  tribe_id?: unknown
  support_user_id?: unknown
}

export interface SelectMatchOrderChannelOptions {
  clubId?: unknown
  tribeId?: unknown
  supportUserId?: unknown
}

const MATCH_ORDER_IM_SERVICE_TYPE = 4

function toPositiveInt(value: unknown): number {
  const num = Number(value)
  if (!Number.isFinite(num) || num <= 0) return 0
  return Math.floor(num)
}

function isMatchOrderChannelCandidate(item: MatchOrderChannelLike | null | undefined): boolean {
  if (!item || typeof item !== 'object') return false
  const serviceType = Number(item.im_service_type || 0)
  return serviceType === 0 || serviceType === MATCH_ORDER_IM_SERVICE_TYPE
}

/**
 * 为撮合订单客服（im_service_type = 4）选择目标频道。
 * 当调用方指定了 clubId 时，必须严格限定在同俱乐部频道内，绝不回退到其他俱乐部或联盟的频道。
 */
export function selectMatchOrderChannel<T extends MatchOrderChannelLike>(
  list: readonly T[] | null | undefined,
  options: SelectMatchOrderChannelOptions = {},
): T | null {
  if (!Array.isArray(list) || !list.length) return null

  const candidates = list.filter((item) => isMatchOrderChannelCandidate(item))
  if (!candidates.length) return null

  const clubId = toPositiveInt(options.clubId)
  const tribeId = toPositiveInt(options.tribeId)
  const supportUserId = toPositiveInt(options.supportUserId)

  if (clubId > 0) {
    const byClub = candidates.filter((item) => toPositiveInt(item.club_id) === clubId)
    if (!byClub.length) return null

    const tribeMatched =
      tribeId > 0 ? byClub.filter((item) => toPositiveInt(item.tribe_id) === tribeId) : []
    const scoped = tribeMatched.length > 0 ? tribeMatched : byClub

    if (supportUserId > 0) {
      const bySupport = scoped.find((item) => toPositiveInt(item.support_user_id) === supportUserId)
      if (bySupport) return bySupport
    }

    return scoped[0] || null
  }

  if (tribeId > 0) {
    const byTribe = candidates.filter((item) => toPositiveInt(item.tribe_id) === tribeId)
    if (byTribe.length > 0) {
      if (supportUserId > 0) {
        const bySupport = byTribe.find(
          (item) => toPositiveInt(item.support_user_id) === supportUserId,
        )
        if (bySupport) return bySupport
      }
      return byTribe[0] || null
    }
    return null
  }

  if (supportUserId > 0) {
    const bySupport = candidates.find(
      (item) => toPositiveInt(item.support_user_id) === supportUserId,
    )
    if (bySupport) return bySupport
  }

  return candidates[0] || null
}

export function isMatchOrderPayloadInScope(
  payload: { clubId: number; tribeId: number; imServiceType: number },
  channel: MatchOrderChannelLike,
): boolean {
  const serviceType = payload.imServiceType || Number(channel.im_service_type || 0)
  if (serviceType !== MATCH_ORDER_IM_SERVICE_TYPE) return true
  if (payload.clubId > 0 && payload.clubId !== toPositiveInt(channel.club_id)) return false
  return payload.tribeId <= 0 || payload.tribeId === toPositiveInt(channel.tribe_id)
}
