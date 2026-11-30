const UTC_DAY_MS = 24 * 60 * 60 * 1000

export function utcRewardDay(now = Date.now()): number {
  return Math.floor(now / UTC_DAY_MS)
}

export function millisecondsUntilNextUtcRewardDay(now = Date.now()): number {
  return (utcRewardDay(now) + 1) * UTC_DAY_MS - now
}
