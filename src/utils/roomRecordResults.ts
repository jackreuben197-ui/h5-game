type RoomPlayer = Record<string, unknown>

interface Leader {
  user: RoomPlayer
  value: number
}

function readAmount(value: unknown): number | null {
  if (typeof value !== 'number' && (typeof value !== 'string' || !value.trim())) return null
  const amount = Number(value)
  return Number.isFinite(amount) ? amount : null
}

/** /stats/room_detail 的金额保留接口单位，展示时再由 formatUC 换算。 */
export function summarizeRoomResults(users: RoomPlayer[]) {
  const leaders: { tuhao?: Leader; mvp?: Leader; fish?: Leader } = {}
  const rows = users.map((user) => {
    const buyIn = readAmount(user.bring_in)
    // 对齐 Unity UIRecordDetailListItem。缺失的结算金额不能当作真实的 0。
    const finalAmount = readAmount(user.finally_game_results)
    const net = buyIn !== null && finalAmount !== null ? finalAmount - buyIn : null
    if (buyIn !== null && (!leaders.tuhao || buyIn > leaders.tuhao.value)) {
      leaders.tuhao = { user, value: buyIn }
    }
    if (net !== null) {
      if (!leaders.mvp || net > leaders.mvp.value) leaders.mvp = { user, value: net }
      if (!leaders.fish || net < leaders.fish.value) leaders.fish = { user, value: net }
    }
    return { user, buyIn, net }
  })
  return { rows, leaders }
}
