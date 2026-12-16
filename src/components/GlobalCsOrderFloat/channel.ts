import { postChatSupportChannelListApi } from '@/api/chat'
import { postOrgClubSearchByIdApi } from '@/api/org'
import { useAppConfigStore } from '@/stores/appConfig'
import { pinia } from '@/stores/pinia'
import { useUserInfoStore } from '@/stores/userInfo'

type CsOrderChatListener = (clubId?: number) => void

const listeners = new Set<CsOrderChatListener>()

const MATCH_ORDER_IM_SERVICE_TYPE = 4

export interface MatchOrderChatClub {
  club_name?: string
  logo?: string
}

export interface MatchOrderChatTarget {
  clubId: number
  tribeId: number
  supportUserId: number
  club: MatchOrderChatClub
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

interface OrderClub extends MatchOrderChatClub {
  tribe_id?: number | string
  support_im_rid?: string
}

async function findLobbyWalletClub(clubId: number): Promise<OrderClub | null> {
  const link = useAppConfigStore(pinia).officialLink
  const randomId = link?.lobby_wallet_club_id === clubId ? link.lobby_wallet_club_random_id : 0
  if (!randomId) return null
  try {
    const response = await postOrgClubSearchByIdApi(
      { club_random_id: randomId },
      { suppressBusinessToast: true, suppressErrorToast: true, xClub: false },
    )
    const club = response.code === 0 ? response.data : null
    return club && Number(club.club_id) === clubId ? club : null
  } catch {
    return null
  }
}

async function findOrderClub(clubId: number): Promise<OrderClub | null> {
  const userInfoStore = useUserInfoStore(pinia)
  const club = userInfoStore.clubList.find((item) => Number(item.club_id) === clubId)
  if (club) return club
  const defaultClub = userInfoStore.channelDefaultClub
  if (defaultClub && Number(defaultClub.club_id) === clubId) return defaultClub
  return findLobbyWalletClub(clubId)
}

export async function resolveMatchOrderChatTarget(
  clubId: number,
): Promise<MatchOrderChatTarget | null> {
  const club = Number.isSafeInteger(clubId) && clubId > 0 ? await findOrderClub(clubId) : null
  if (!club) return null

  const hasOwnSupport = String(club.support_im_rid || '').trim() !== ''
  const tribeId = Number(club.tribe_id || 0)
  if (!hasOwnSupport && tribeId <= 0) return null

  const orderClub = { club_name: club.club_name, logo: club.logo }
  const rows = await postChatSupportChannelListApi(
    { im_service_types: [MATCH_ORDER_IM_SERVICE_TYPE], limit: 100, offset: 0 },
    { suppressBusinessToast: true },
  )
    .then((response) => (response.code === 0 ? (response.data?.list ?? []) : []))
    .catch(() => [])
  const findRow = (rowClubId: number, rowTribeId: number) =>
    rows.find(
      (item) =>
        Number(item.club_id || 0) === rowClubId && Number(item.tribe_id || 0) === rowTribeId,
    )
  const hasLegacyAllianceRow = !hasOwnSupport && !!findRow(0, tribeId)
  const target = hasOwnSupport
    ? { clubId, tribeId: 0 }
    : { clubId: hasLegacyAllianceRow ? 0 : clubId, tribeId }
  const row = findRow(target.clubId, target.tribeId)
  return { ...target, club: orderClub, supportUserId: Number(row?.support_user_id || 0) }
}
