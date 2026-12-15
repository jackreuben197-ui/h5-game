import type { RoomRecord, RoomcenterFriendRoomRecord } from '@/api/models/roomcenter'
import type { OfficialLinkConfig } from '@/api/models/config'
import { checkIsShowForClubAndTribe, ROOM_ORIGIN_TYPE } from '@/utils/roomVisibility'
import { isRoomParticipated, sortRoomRecordsForDisplay } from '@/utils/roomListSort'
import { roomCreatorPatch } from '@/utils/lobbyDisplayFields'

/** 列表及俱乐部数量使用同一份有效牌桌，关闭中的终态不能继续计数。 */
export function activeFriendsTableRooms(
  rooms: readonly RoomRecord[],
  wallet?: Pick<OfficialLinkConfig, 'lobby_wallet_tribe_id' | 'lobby_wallet_club_id'> | null,
): RoomRecord[] {
  return rooms.filter(room => {
    const gameType = Number(room.game_type)
    if (!(gameType >= 0 && gameType < 5) || [3, 5].includes(Number(room.status))) return false
    const origin = Number(room.origin_type)
    // 关联关系决定可见范围，创建方才决定是否属于大厅钱包。
    if (origin === ROOM_ORIGIN_TYPE.UNION && wallet?.lobby_wallet_tribe_id) {
      return Number(room.tribe_id) !== wallet.lobby_wallet_tribe_id
    }
    if (origin === ROOM_ORIGIN_TYPE.CLUB && wallet?.lobby_wallet_club_id) {
      return Number(room.club_id) !== wallet.lobby_wallet_club_id
    }
    return true
  })
}

/** 俱乐部筛选只改变页面列表，不切换全局当前俱乐部；共享桌按可见关联计入各俱乐部。 */
export function filterClubFriendsTableRooms(
  rooms: readonly RoomRecord[],
  club: { club_id?: number; tribe_id?: number },
): RoomRecord[] {
  const clubId = Number(club.club_id) || 0
  const tribeId = Number(club.tribe_id) || 0
  return rooms.filter(room => {
    const origin = Number(room.origin_type)
    return (origin === ROOM_ORIGIN_TYPE.CLUB || origin === ROOM_ORIGIN_TYPE.UNION) &&
      checkIsShowForClubAndTribe(room, clubId, tribeId, false)
  })
}

/** 朋友桌接口兼容缺失来源字段；共享列表以实时详情为准，并保留任一来源确认的参与状态。 */
export function mergeFriendsTableRooms(
  apiRooms: readonly RoomcenterFriendRoomRecord[],
  sharedRooms: readonly RoomRecord[],
  organizationRooms: readonly RoomRecord[],
): RoomRecord[] {
  const rooms = new Map<string, RoomRecord>()
  function merge(room: RoomRecord): void {
    const rid = String(room.rid ?? '').trim()
    if (!rid || !Number.isFinite(Number(rid)) || Number(rid) <= 0) return
    const previous = rooms.get(rid)
    rooms.set(rid, {
      ...previous,
      ...room,
      ...roomCreatorPatch(previous ?? {}),
      ...roomCreatorPatch(room),
      participation_status: isRoomParticipated(room) || (previous && isRoomParticipated(previous)) ? 1 : 0,
    })
  }
  for (const room of apiRooms) {
    const origin = Number(room.origin_type ?? ROOM_ORIGIN_TYPE.FRIEND)
    if (origin !== ROOM_ORIGIN_TYPE.FRIEND) continue
    merge({
      ...room,
      rid: room.rid ?? 0,
      game_type: Number(room.game_type) || 0,
      poker_type: Number(room.poker_type) || 0,
      sb: Number(room.sb) || 0,
      origin_type: origin,
      start_time: room.start_time == null ? undefined : String(room.start_time),
      create_time: room.create_time ?? undefined,
    })
  }
  for (const room of sharedRooms) {
    if (Number(room.origin_type) === ROOM_ORIGIN_TYPE.FRIEND) merge(room)
  }
  for (const room of organizationRooms) {
    const origin = Number(room.origin_type)
    if (origin === ROOM_ORIGIN_TYPE.CLUB || origin === ROOM_ORIGIN_TYPE.UNION) merge(room)
  }
  return sortRoomRecordsForDisplay([...rooms.values()])
}
