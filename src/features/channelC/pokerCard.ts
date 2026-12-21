import type { RoomRecord, RoomUser } from '@/api/models/roomcenter'
import { formatDurationByUnity, toTimestampMs } from '@/utils/time'

export function roomDescription(room: RoomRecord): string[] {
  return [room.room_intro?.trim(), room.room_features?.trim()].filter((text): text is string =>
    Boolean(text),
  )
}

/** 与现有牌桌一致，小盲 × 2 × 最小买入 BB 倍率，结果仍为服务端金额单位。 */
export function getRoomBuyIn(room: RoomRecord): number {
  const smallBlind = Math.max(0, Number(room.sb) || 0)
  const minRate = Math.max(0, Number(room.min_rate) || 0)
  return smallBlind * 2 * minRate
}

/** 沿用现有牌桌的剩余/总时长，未开局显示完整时长，已到期固定为 0。 */
export function getRoomTimeText(room: RoomRecord, now = Date.now()): string {
  const total = Math.max(0, Math.floor(Number(room.play_duration) || 0))
  const start = toTimestampMs(room.start_time)
  const elapsed = start > 0 ? Math.max(0, Math.floor((now - start) / 1000)) : 0
  const remaining = Math.max(0, total - elapsed)
  const format = (seconds: number) => formatDurationByUnity(seconds).replace(/h(?=\d)/, 'h ')
  return `${format(remaining)}/${format(total)}`
}

/** 版本 D 卡片展示：已进行时长/总时长（紧凑格式，如 1h30m/2h、17m/1h）。 */
export function getRoomElapsedTimeText(room: RoomRecord, now = Date.now()): string {
  const total = Math.max(0, Math.floor(Number(room.play_duration) || 0))
  const start = toTimestampMs(room.start_time)
  const rawElapsed = start > 0 ? Math.max(0, Math.floor((now - start) / 1000)) : 0
  const elapsed = total > 0 ? Math.min(total, rawElapsed) : rawElapsed
  const format = (seconds: number) => formatDurationByUnity(seconds).replace(/\s+/g, '')
  return `${format(elapsed)}/${format(total)}`
}

// 版本 D 竖向牌桌 2–9 人座坐标（百分比，源自 Figma 设计稿 2–9 人座规范）。
const VERTICAL_SEATS_BY_COUNT: Record<number, ReadonlyArray<readonly [number, number]>> = {
  2: [
    [50, 15.6],
    [50, 90.9],
  ],
  3: [
    [50, 15.6],
    [80.8, 74.1],
    [19.2, 74.1],
  ],
  4: [
    [50, 15.6],
    [85.2, 52.5],
    [50, 90.9],
    [14.8, 52.5],
  ],
  5: [
    [50, 15.6],
    [80.8, 31.2],
    [80.8, 74.1],
    [19.2, 74.1],
    [19.2, 31.2],
  ],
  6: [
    [50, 15.6],
    [80.8, 31.2],
    [80.8, 74.1],
    [50, 90.9],
    [19.2, 74.1],
    [19.2, 31.2],
  ],
  7: [
    [50, 15.6],
    [78.7, 26.4],
    [85.2, 50.9],
    [80.8, 74.1],
    [19.2, 74.1],
    [14.8, 50.9],
    [21.3, 26.4],
  ],
  8: [
    [50, 15.6],
    [78.7, 26.4],
    [85.2, 50.9],
    [80.8, 74.1],
    [50, 90.9],
    [19.2, 74.1],
    [14.8, 50.9],
    [21.3, 26.4],
  ],
  9: [
    [33.9, 17.2],
    [66.1, 17.2],
    [82.5, 33.7],
    [85.2, 53.7],
    [79.8, 74.5],
    [50, 90.9],
    [20.2, 74.5],
    [14.8, 53.7],
    [17.5, 33.7],
  ],
}

export interface VerticalTableSeatSlot {
  seat: number
  x: number
  y: number
  user: RoomUser | null
}

export function getVerticalTableSeats(room: RoomRecord): VerticalTableSeatSlot[] {
  const rawCount = Math.floor(Number(room.seat_count) || 8)
  const seatCount = Math.min(9, Math.max(2, rawCount))
  const positions = VERTICAL_SEATS_BY_COUNT[seatCount] ?? VERTICAL_SEATS_BY_COUNT[8]!
  const users = Array.isArray(room.users) ? room.users : []
  const bySeat = new Map<number, RoomUser>()
  const overflow: RoomUser[] = []
  for (const user of users) {
    const seat = Number(user.seat)
    if (Number.isInteger(seat) && seat >= 1 && seat <= seatCount && !bySeat.has(seat)) {
      bySeat.set(seat, user)
    } else {
      overflow.push(user)
    }
  }
  return positions.map(([x, y], index) => {
    const seat = index + 1
    const user = bySeat.get(seat) ?? overflow.shift() ?? null
    return { seat, x, y, user }
  })
}

// 新稿锚点：1~7 固定；8 人桌最后一位居中，9 人桌 8/9 位沿顺时针拆至底部两侧。
const FIXED_SEATS = [
  [25, 81.8],
  [9.1, 61.2],
  [25, 33.5],
  [49.7, 26],
  [75.5, 33.5],
  [90.4, 61.2],
  [75.5, 81.8],
]
const SEATS_8 = [...FIXED_SEATS, [49.7, 83.9]]
const SEATS_9 = [...FIXED_SEATS, [59.1, 83.9], [42.1, 83.9]]

export function getOccupiedSeats(
  room: RoomRecord,
): Array<{ seat: number; user: RoomUser; x: number; y: number }> {
  const users = Array.isArray(room.users) ? room.users : []
  // 以桌位上限决定布局，9 人桌即使暂时无人坐 9 号位也保持拥挤布局。
  const isNineSeatTable =
    Number(room.seat_count) >= 9 || users.some((user) => Number(user.seat) === 9)
  const positions = isNineSeatTable ? SEATS_9 : SEATS_8
  const seen = new Set<number>()
  return users
    .flatMap((user) => {
      const seat = Number(user.seat)
      if (!Number.isInteger(seat) || seat < 1 || seat > positions.length || seen.has(seat))
        return []
      seen.add(seat)
      const [x, y] = positions[seat - 1]!
      return [{ seat, user, x: x!, y: y! }]
    })
    .sort((a, b) => a.seat - b.seat)
}
