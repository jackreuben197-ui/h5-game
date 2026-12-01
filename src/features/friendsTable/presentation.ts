import type { RoomRecord } from '@/api/models/roomcenter'
import { ROOM_ORIGIN_TYPE } from '@/utils/roomVisibility'

export function friendTableCreatorName(room: RoomRecord): string {
  return String(room.creator_nickname || room.creator_name || '').trim()
}

export function friendTableScope(
  room: RoomRecord,
  clubs: readonly { club_id?: number; club_name?: string; logo?: string }[],
): { name: string; avatar: string } {
  if (Number(room.origin_type) !== ROOM_ORIGIN_TYPE.CLUB) {
    return { name: friendTableCreatorName(room), avatar: String(room.creator_avatar || room.avatar || '') }
  }
  const owner = clubs.find(club => Number(club.club_id) === Number(room.club_id))
  // 归属使用开桌俱乐部；能够进入该桌的其他俱乐部不能替代其名称、头像。
  return { name: String(room.club_name || owner?.club_name || ''), avatar: String(room.club_logo || owner?.logo || '') }
}

/** 两种来源均按创建者命名；旧接口未提供创建者时保留服务端牌桌名。 */
export function friendTableDisplayName(room: RoomRecord, formatName: (creator: string) => string): string {
  const creator = friendTableCreatorName(room)
  return creator ? formatName(creator) : String(room.name || '').trim()
}

/** 与 Unity 桌型口径一致：列表中内外桌均为来源 3，share_table=2 为外部桌。 */
export function isExternalClubTable(room: RoomRecord): boolean {
  return Number(room.origin_type) === ROOM_ORIGIN_TYPE.CLUB && Number(room.share_table) === 2
}
