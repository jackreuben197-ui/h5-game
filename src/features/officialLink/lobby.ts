import type { OfficialLinkConfig } from '@/api/models/config'
import type { RoomRecord } from '@/api/models/roomcenter'
import type { ChannelCSection } from '@/features/channelC/model'
import { checkIsShowForTribe, ROOM_ORIGIN_TYPE } from '@/utils/roomVisibility'

/** 大厅联盟自建及被共享的内容；约局联盟通过好友桌和俱乐部详情展示。 */
export function isOfficialLobbyContentVisible(
  record: Record<string, unknown>,
  link: Pick<OfficialLinkConfig, 'lobby_wallet_tribe_id'>,
  owned = false,
): boolean {
  const tribeId = Number(link.lobby_wallet_tribe_id)
  if (!(tribeId > 0) || Number(record.origin_type) !== ROOM_ORIGIN_TYPE.UNION) return false
  return owned || Number(record.tribe_id) === tribeId ||
    checkIsShowForTribe(record as unknown as RoomRecord, tribeId)
}

/** 单一类型直接展示完整列表；同时具备两类内容才启用热门与分类页。 */
export function resolveOfficialLobbySection(query: unknown, rooms: number, matches: number): ChannelCSection {
  if (rooms === 0 && matches === 0) return 'home'
  if (rooms > 0 && matches === 0) return 'poker'
  if (matches > 0 && rooms === 0) return 'mtt'
  return query === 'poker' || query === 'mtt' ? query : 'home'
}
