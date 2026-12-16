import type { RoomRecord } from '@/api/models/roomcenter'
import { ROOM_ORIGIN_TYPE } from '@/utils/roomVisibility'

export function friendTableCreatorName(room: RoomRecord): string {
  // 朋友桌的创建者昵称由服务端直接返回，不从桌名或其他用户字段推测。
  if (Number(room.origin_type) === ROOM_ORIGIN_TYPE.FRIEND) {
    return String(room.creator_name ?? '').trim()
  }
  const nickname = String(room.creator_nickname || '').trim()
  const name = String(room.creator_name || '').trim()
  if (nickname || name) return nickname || name

  // 俱乐部桌兼容旧版默认桌名：昵称的牌桌/牌局。
  const roomName = String(room.name || '').trim()
  const defaultName = roomName.match(/^(.+?)(?:的牌桌|的牌局|'s table| - Mesa)(?:-\d+)?$/)
    ?? roomName.match(/^(?:Game of |Jogo de )(.+?)(?:-\d+)?$/)
  if (defaultName) return defaultName[1]!.trim()

  // 一键开桌由服务端生成“昵称-序号”，不能把序号当作创建者名字。
  const origin = Number(room.origin_type)
  if (origin === ROOM_ORIGIN_TYPE.CLUB) {
    return roomName.match(/^(.+)-[1-9]\d*$/)?.[1]?.trim() || ''
  }
  return ''
}

export function friendTableScope(
  room: RoomRecord,
  clubs: readonly { club_id?: number; club_name?: string; logo?: string; tribe_id?: number; tribe_name?: string; tribe_logo?: string }[],
): { name: string; avatar: string } {
  const origin = Number(room.origin_type)
  if (origin === ROOM_ORIGIN_TYPE.UNION) {
    const owner = clubs.find(club => Number(club.tribe_id) === Number(room.tribe_id))
    return { name: String(room.tribe_name || owner?.tribe_name || ''), avatar: String(room.tribe_logo || owner?.tribe_logo || '') }
  }
  if (origin !== ROOM_ORIGIN_TYPE.CLUB) {
    return { name: friendTableCreatorName(room), avatar: String(room.creator_avatar ?? '').trim() }
  }
  const owner = clubs.find(club => Number(club.club_id) === Number(room.club_id))
  // 归属使用开桌俱乐部；能够进入该桌的其他俱乐部不能替代其名称、头像。
  return { name: String(room.club_name || owner?.club_name || ''), avatar: String(room.club_logo || owner?.logo || '') }
}

/** 按创建者命名；无法识别创建者的自定义名称保留原文。 */
export function friendTableDisplayName(room: RoomRecord, formatName: (creator: string) => string): string {
  const creator = friendTableCreatorName(room)
  return creator ? formatName(creator) : String(room.name || '').trim()
}

/** 俱乐部和联盟牌桌以 share_table=2 标记外部桌。 */
export function isExternalTable(room: RoomRecord): boolean {
  const origin = Number(room.origin_type)
  return (origin === ROOM_ORIGIN_TYPE.CLUB || origin === ROOM_ORIGIN_TYPE.UNION) && Number(room.share_table) === 2
}
