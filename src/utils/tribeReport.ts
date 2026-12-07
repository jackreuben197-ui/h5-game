export interface ReportPlayer {
  userId: number
  randomId: number
  name: string
  onTable: boolean
}
/** Never substitute a display ID for an internal user ID. */
export function normalizeReportPlayers(raw: unknown, selfRandomId: number): ReportPlayer[] {
  if (!Array.isArray(raw)) return []
  const players = new Map<number, ReportPlayer>()
  for (const row of raw) {
    if (!row || typeof row !== 'object') continue
    const randomId = Number(row.randomId)
    if (!Number.isSafeInteger(randomId) || randomId <= 0 || randomId === selfRandomId) continue
    const userId = Number(row.userId)
    const next = {
      randomId,
      userId: Number.isSafeInteger(userId) && userId > 0 ? userId : 0,
      name: String(row.name || ''),
      onTable: row.onTable === true,
    }
    const previous = players.get(randomId)
    players.set(randomId, previous ? { ...next, userId: next.userId || previous.userId, onTable: next.onTable || previous.onTable } : next)
  }
  return [...players.values()]
}
export function createReportRequestId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID()
  const bytes = crypto.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6]! & 15) | 64
  bytes[8] = (bytes[8]! & 63) | 128
  const hex = [...bytes].map((value) => value.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}
export function mergeReportRecords<T extends { id: number; date: string; create_time: number }>(previous: T[], incoming: T[]): T[] {
  const records = new Map(previous.map((record) => [record.id, record]))
  incoming.forEach((record) => records.set(record.id, record))
  return [...records.values()].sort((a, b) => b.create_time - a.create_time || b.id - a.id)
}
export function groupReportRecords<T extends { date: string }>(records: T[]): Array<{ date: string; items: T[] }> {
  const days = new Map<string, T[]>()
  records.forEach((record) => {
    const items = days.get(record.date) || []
    items.push(record)
    days.set(record.date, items)
  })
  return [...days].sort(([a], [b]) => b.localeCompare(a)).map(([date, items]) => ({ date, items }))
}
