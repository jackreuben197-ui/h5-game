export interface WalletClubLike {
  club_id?: unknown
  user_gold?: unknown
}

function normalizeClubId(value: unknown): string {
  if (Array.isArray(value)) {
    return normalizeClubId(value[0])
  }

  if (value === undefined || value === null) {
    return ''
  }

  const normalized = String(value).trim()
  const numeric = Number(normalized)
  return normalized && Number.isInteger(numeric) && numeric > 0 ? String(numeric) : ''
}

/**
 * Resolve the wallet club strictly from /user_club-derived records.
 * A directed route club takes precedence over the globally selected club.
 */
export function resolveWalletClub<T extends WalletClubLike>(
  clubList: readonly T[],
  currentClubId: unknown,
  channelDefaultClub: T | null | undefined,
  directedClubId?: unknown,
): T | null {
  const directedId = normalizeClubId(directedClubId)
  const selectedId = directedId || normalizeClubId(currentClubId)

  if (selectedId) {
    const joinedClub = clubList.find((club) => normalizeClubId(club.club_id) === selectedId)
    if (joinedClub) {
      return joinedClub
    }

    if (normalizeClubId(channelDefaultClub?.club_id) === selectedId) {
      return channelDefaultClub ?? null
    }

    // An explicit club context must never silently display another club's balance.
    return null
  }

  return clubList[0] ?? channelDefaultClub ?? null
}

export function resolveWalletClubId(club: WalletClubLike | null | undefined): number | undefined {
  const clubId = Number(club?.club_id)
  return Number.isFinite(clubId) && clubId > 0 ? clubId : undefined
}

export function resolveWalletClubGold(club: WalletClubLike | null | undefined): number {
  const gold = Number(club?.user_gold)
  return Number.isFinite(gold) ? gold : 0
}

function padTwoDigits(value: number): string {
  return String(value).padStart(2, '0')
}

function isValidMonthDayHourMinute(
  month: number,
  day: number,
  hour: number,
  minute: number,
): boolean {
  return (
    month >= 1 &&
    month <= 12 &&
    day >= 1 &&
    day <= 31 &&
    hour >= 0 &&
    hour <= 23 &&
    minute >= 0 &&
    minute <= 59
  )
}

/**
 * Format club wallet transaction create_time as `MM-DD HH:mm` (24-hour, zero-padded),
 * preserving the timezone already encoded in the server datetime string.
 */
export function formatWalletDetailTime(raw?: string | number | null): string {
  if (raw === undefined || raw === null) return '-'
  const text = String(raw).trim()
  if (!text) return '-'

  const fullMatch = text.match(/^\d{4}[-/](\d{1,2})[-/](\d{1,2})[T\s]+(\d{1,2}):(\d{1,2})/)
  const shortMatch = fullMatch
    ? null
    : text.match(/^(\d{1,2})[-/](\d{1,2})[T\s]+(\d{1,2}):(\d{1,2})/)
  const matched = fullMatch ?? shortMatch
  if (matched) {
    const month = Number(matched[1])
    const day = Number(matched[2])
    const hour = Number(matched[3])
    const minute = Number(matched[4])
    if (isValidMonthDayHourMinute(month, day, hour, minute)) {
      return `${padTwoDigits(month)}-${padTwoDigits(day)} ${padTwoDigits(hour)}:${padTwoDigits(minute)}`
    }
    return '-'
  }

  let timestampMs = 0
  if (/^\d+(?:\.\d+)?$/.test(text)) {
    const numeric = Number(text)
    if (Number.isFinite(numeric) && numeric > 0) {
      timestampMs = numeric < 1e12 ? Math.floor(numeric * 1000) : Math.floor(numeric)
    }
  } else {
    const parsed = Date.parse(text)
    if (!Number.isNaN(parsed) && parsed > 0) {
      timestampMs = parsed
    }
  }

  if (timestampMs > 0) {
    const date = new Date(timestampMs)
    return `${padTwoDigits(date.getMonth() + 1)}-${padTwoDigits(date.getDate())} ${padTwoDigits(date.getHours())}:${padTwoDigits(date.getMinutes())}`
  }

  return '-'
}
