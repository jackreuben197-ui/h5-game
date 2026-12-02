import type { RoomRecord, RoomcenterFriendRoomRecord } from '@/api/models/roomcenter'
import { checkIsShowForClub, ROOM_ORIGIN_TYPE } from '@/utils/roomVisibility'
import { isRoomParticipated, sortRoomRecordsForDisplay } from '@/utils/roomListSort'
import { roomCreatorPatch } from '@/utils/lobbyDisplayFields'

export type FriendsTableFilter = 'all' | 'private' | number

/** 列表及俱乐部数量使用同一份有效牌桌，关闭中的终态不能继续计数。 */
export function activeFriendsTableRooms(rooms: readonly RoomRecord[]): RoomRecord[] {
  return rooms.filter(room => {
    const gameType = Number(room.game_type)
    return gameType >= 0 && gameType < 5 && ![3, 5].includes(Number(room.status))
  })
}

/** 俱乐部筛选只改变页面列表，不切换全局当前俱乐部；共享桌按可见关联计入各俱乐部。 */
export function filterFriendsTableRooms(rooms: readonly RoomRecord[], filter: FriendsTableFilter): RoomRecord[] {
  if (filter === 'all') return [...rooms]
  // 产品中的“密码局”是朋友桌分类，不按 private_room 混入俱乐部桌。
  if (filter === 'private') return rooms.filter(room => Number(room.origin_type) === ROOM_ORIGIN_TYPE.FRIEND)
  return filter > 0 ? rooms.filter(room => checkIsShowForClub(room, filter)) : []
}

/** 朋友桌接口兼容缺失来源字段；共享列表以实时详情为准，并保留任一来源确认的参与状态。 */
export function mergeFriendsTableRooms(
  apiRooms: readonly RoomcenterFriendRoomRecord[],
  sharedRooms: readonly RoomRecord[],
  clubRooms: readonly RoomRecord[],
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
  for (const room of clubRooms) {
    if (Number(room.origin_type) === ROOM_ORIGIN_TYPE.CLUB) merge(room)
  }
  return sortRoomRecordsForDisplay([...rooms.values()])
}
