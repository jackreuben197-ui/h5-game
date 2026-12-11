import { postChatSupportChannelListApi } from '@/api/chat'
import { pinia } from '@/stores/pinia'
import { useUserInfoStore } from '@/stores/userInfo'

type CsOrderChatListener = (clubId?: number) => void

const listeners = new Set<CsOrderChatListener>()

const MATCH_ORDER_IM_SERVICE_TYPE = 4

export interface MatchOrderChatTarget {
  clubId: number
  tribeId: number
  supportUserId: number
}

// 创建充值/提现订单后，统一打开“交易中”浮动客服聊天（同一个聊天，展示全部 recharge+withdraw 订单）。
export function openCsOrderChat(clubId?: number): void {
  listeners.forEach((listener) => {
    listener(clubId)
  })
}

export function subscribeCsOrderChat(listener: CsOrderChatListener): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function findOrderClub(clubId: number) {
  const userInfoStore = useUserInfoStore(pinia)
  const club = userInfoStore.clubList.find((item) => Number(item.club_id) === clubId)
  if (club) return club
  const defaultClub = userInfoStore.channelDefaultClub
  return Number(defaultClub?.club_id) === clubId ? defaultClub : null
}

export async function resolveMatchOrderChatTarget(
  clubId: number,
): Promise<MatchOrderChatTarget | null> {
  const club = Number.isSafeInteger(clubId) && clubId > 0 ? findOrderClub(clubId) : null
  if (!club) return null

  const hasOwnSupport = String(club.support_im_rid || '').trim() !== ''
  const tribeId = Number(club.tribe_id || 0)
  if (!hasOwnSupport && tribeId <= 0) return null

  const target = hasOwnSupport ? { clubId, tribeId: 0 } : { clubId: 0, tribeId }
  try {
    const response = await postChatSupportChannelListApi(
      { im_service_types: [MATCH_ORDER_IM_SERVICE_TYPE], limit: 100, offset: 0 },
      { suppressBusinessToast: true },
    )
    const rows = response.code === 0 ? (response.data?.list ?? []) : []
    const row = rows.find(
      (item) =>
        Number(item.club_id || 0) === target.clubId &&
        Number(item.tribe_id || 0) === target.tribeId,
    )
    return { ...target, supportUserId: Number(row?.support_user_id || 0) }
  } catch {
    return { ...target, supportUserId: 0 }
  }
}
