import type { ExtendGameRecord } from '@/api/casino'
import type { MttListRecord, MttSeriesInfoRecord, RoomRecord } from '@/api/models/roomcenter'
import { sortRoomRecordsForDisplay } from '@/utils/roomListSort'
import { isMttRegistered } from '@/utils/mttRegistration'
import { toTimestampMs } from '@/utils/time'
import { getRoomBuyIn, roomDescription } from '@/features/channelC/pokerCard'

export type ChannelCSection = 'home' | 'poker' | 'mtt'
export type CardSize = 'large' | 'medium' | 'small'
export type GameCardSize = CardSize | 'xlarge'
export type PokerBaseKind = 'nlh' | 'plo' | 'short'
export type PokerFilter = PokerBaseKind | 'aof'
export type MttGameplayFilter = PokerBaseKind
export type MttFilter = 'free' | 'paid' | 'hunter' | 'snowball'
export type LobbyCard =
  | { key: string; kind: 'poker'; room: RoomRecord }
  | { key: string; kind: 'mtt'; match: MttListRecord; size: CardSize; seriesName?: string }
  | { key: string; kind: 'game'; game: ExtendGameRecord; size?: GameCardSize }

export const MTT_ARTWORK_HEIGHT: Record<CardSize, number> = { large: 225, medium: 152, small: 89 }
export const GAME_ARTWORK_HEIGHT: Record<GameCardSize, number> = {
  xlarge: 397.4,
  large: 198.7,
  medium: 152.7,
  small: 121.3,
}
const GAME_IMAGE_FIELDS = {
  xlarge: 'game_url_cd',
  large: 'game_url_ca',
  medium: 'game_url_cb',
  small: 'game_url_cc',
} as const satisfies Record<GameCardSize, keyof ExtendGameRecord>
const GAME_IMAGE_SIZES: readonly GameCardSize[] = ['xlarge', 'large', 'medium', 'small']
const WATERFALL_LOOKAHEAD = 6
const WATERFALL_MIN_STAGGER = 12

export function getGameImage(game: ExtendGameRecord, size?: GameCardSize): string {
  return size ? game[GAME_IMAGE_FIELDS[size]]?.trim() || '' : ''
}

function resolveGameSize(game: ExtendGameRecord): GameCardSize {
  return GAME_IMAGE_SIZES.find((size) => getGameImage(game, size)) ?? 'large'
}

function hasGameImage(game: ExtendGameRecord): boolean {
  return GAME_IMAGE_SIZES.some((size) => getGameImage(game, size))
}

export function mergeRelatedGameImages(
  games: readonly ExtendGameRecord[],
  related: readonly ExtendGameRecord[],
): ExtendGameRecord[] {
  const byId = new Map<number, ExtendGameRecord>()
  const children = new Map<number, Map<number, ExtendGameRecord>>()
  for (const record of [...related, ...games]) {
    const id = Number(record.id)
    const parentId = Number(record.parent_id)
    if (id > 0) byId.set(id, record)
    if (id > 0 && parentId > 0) {
      if (!children.has(parentId)) children.set(parentId, new Map())
      children.get(parentId)!.set(id, record)
    }
  }
  const onlyChild = (parentId: number) => {
    const siblings = children.get(parentId)
    return siblings?.size === 1 ? [...siblings.values()][0] : undefined
  }
  return games.map((game) => {
    if (hasGameImage(game)) return game
    const parentId = Number(game.parent_id)
    const source =
      onlyChild(Number(game.id)) ?? (onlyChild(parentId) ? byId.get(parentId) : undefined)
    if (!source || !hasGameImage(source)) return game
    return {
      ...game,
      game_url_ca: source.game_url_ca,
      game_url_cb: source.game_url_cb,
      game_url_cc: source.game_url_cc,
      game_url_cd: source.game_url_cd,
    }
  })
}

export const isRecommended = (record: { is_top?: unknown }): boolean =>
  record.is_top === 1

export function getCardSize(seriesType: unknown): CardSize {
  // C 版按系列配置直接展示；不随筛选结果数量提升卡片尺寸。
  const sizes: Record<number, CardSize> = { 1: 'large', 2: 'medium', 3: 'small' }
  return sizes[Number(seriesType)] || 'medium'
}

// 和现有牌桌分组一致：poker_type=2 是短牌，game_type=1/2/3 是奥马哈。
export function getPokerKind(record: { game_type?: number; poker_type?: number }): PokerBaseKind {
  return Number(record.poker_type) === 2
    ? 'short'
    : Number(record.game_type) >= 1 && Number(record.game_type) <= 3
      ? 'plo'
      : 'nlh'
}

export function isAofRoom(room: Pick<RoomRecord, 'limit_bet_type'>): boolean {
  return Number(room.limit_bet_type) === 2
}

export function matchesPokerGameplay(room: RoomRecord, gameplay: PokerFilter | null): boolean {
  if (!gameplay) return true
  if (gameplay === 'aof') return isAofRoom(room)
  return getPokerKind(room) === gameplay
}

export function matchesMttGameplay(
  match: MttListRecord,
  gameplay: MttGameplayFilter | null,
): boolean {
  if (!gameplay) return true
  return getPokerKind(match) === gameplay
}

export function getMttStage(
  match: MttListRecord,
  now = Date.now(),
): 'registered' | 'registering' | 'waiting' | 'running' | 'finished' {
  if (isMttRegistered(match)) return 'registered'
  if (Number(match.status) === 1) {
    const start = toTimestampMs(match.start_time)
    const intervals = Math.max(0, Number(match.max_delay_apply_bl || 0) - 1)
    const breakInterval = Number(match.break_interval || 0)
    const breakMs =
      breakInterval > 0
        ? Math.floor(intervals / breakInterval) * Number(match.break_duration || 0) * 60000
        : 0
    const lateEnd =
      start > 0 && intervals > 0
        ? start + Number(match.upblind_interval || 0) * intervals * 1000 + breakMs
        : 0
    return lateEnd > now ? 'registering' : 'running'
  }
  if (Number(match.status) >= 2) return 'finished'
  return toTimestampMs(match.apply_start_time) > now ? 'waiting' : 'registering'
}

export function sortChannelCMtt(records: MttListRecord[], now = Date.now()): MttListRecord[] {
  const rank = { registered: 0, registering: 1, waiting: 2, running: 3, finished: 4 }
  return [...records].sort(
    (a, b) =>
      rank[getMttStage(a, now)] - rank[getMttStage(b, now)] ||
      (toTimestampMs(a.start_time) || Infinity) - (toTimestampMs(b.start_time) || Infinity) ||
      Number(a.match_id || 0) - Number(b.match_id || 0),
  )
}

/** 先分别排序，3 桌 + 1 MTT；任一类型耗尽后保留另一类型所有剩余条目。 */
export function buildChannelCFeed(
  rooms: RoomRecord[],
  matches: MttListRecord[],
  section: ChannelCSection | 'search',
  now = Date.now(),
  series: readonly MttSeriesInfoRecord[] = [],
  games: readonly ExtendGameRecord[] = [],
  matchGroup = 1,
): LobbyCard[] {
  const seriesById = new Map(
    series.filter((item) => Number(item.id) > 0).map((item) => [Number(item.id), item]),
  )
  const tables: LobbyCard[] = sortRoomRecordsForDisplay(
    section === 'home' ? rooms.filter(isRecommended) : rooms,
  ).map((room) => ({ key: `poker-${room.rid}`, kind: 'poker', room }))
  const mtts: LobbyCard[] = sortChannelCMtt(
    section === 'home' ? matches.filter(isRecommended) : matches,
    now,
  ).map((match) => {
    const matchSeries = seriesById.get(Number(match.series_id))
    return {
      key: `mtt-${match.match_id}`,
      kind: 'mtt',
      match,
      size: getCardSize(matchSeries?.type),
      seriesName: matchSeries?.name?.trim(),
    }
  })
  if (section === 'poker') return tables
  if (section === 'mtt') return mtts
  const casino: LobbyCard[] =
    section === 'home'
      ? games.map((game, index) => ({
          key: `game-${game.id ?? game.game_id ?? index}`,
          kind: 'game',
          game,
          size: resolveGameSize(game),
        }))
      : []
  return interleaveChannelCCards(tables, mtts, casino, matchGroup)
}

export function buildCasinoCards(games: readonly ExtendGameRecord[]): LobbyCard[] {
  return games.map((game, index) => ({
    key: `casino-${game.id}-${index}`,
    kind: 'game',
    game,
    size: resolveGameSize(game),
  }))
}

/** 首页与搜索共用的 3 桌 + 1 MTT 混排；首页每组后跟 1 个游戏，保留不足一组的剩余牌桌和比赛；牌桌与赛事不足或耗尽后继续展示剩余小游戏，确保全部展示。 */
export function interleaveChannelCCards(
  tables: readonly LobbyCard[],
  mtts: readonly LobbyCard[],
  games: readonly LobbyCard[] = [],
  matchGroup = 1,
): LobbyCard[] {
  const feed: LobbyCard[] = []
  let tableIndex = 0
  let matchIndex = 0
  let gameIndex = 0
  while (tableIndex < tables.length || matchIndex < mtts.length) {
    if (tableIndex < tables.length) {
      feed.push(...tables.slice(tableIndex, tableIndex + 3))
      tableIndex += 3
    }
    if (matchIndex < mtts.length) {
      feed.push(...mtts.slice(matchIndex, matchIndex + matchGroup))
      matchIndex += matchGroup
    }
    if (gameIndex < games.length) feed.push(games[gameIndex++]!)
  }
  if (gameIndex < games.length) {
    feed.push(...games.slice(gameIndex))
  }
  return feed
}

export function matchesMttFilter(match: MttListRecord, filter: MttFilter): boolean {
  if (filter === 'free') return Number(match.apply_fee_pool || 0) === 0
  if (filter === 'paid') return Number(match.apply_fee_pool || 0) > 0
  if (filter === 'hunter') return Number(match.hunter_on) > 0
  if (filter === 'snowball') {
    if (match.snowball_on != null) return Number(match.snowball_on) > 0
    // 现有协议 100 表示不滚雪球，0~99 为滚雪球猎人赛；缺字段时不猜测。
    const bonus = Number(match.hunter_bonus)
    return Number(match.hunter_on) > 0 && match.hunter_bonus != null && bonus >= 0 && bonus < 100
  }
  return true
}

export function estimateCardHeight(card: LobbyCard, official = false, versionD = false): number {
  if (card.kind === 'game') return (card.size ? GAME_ARTWORK_HEIGHT[card.size] : 146.25) + 26.7
  if (card.kind === 'mtt') return MTT_ARTWORK_HEIGHT[card.size] + 60
  if (versionD) {
    const descCount = roomDescription(card.room).length
    return 264 + descCount * 17.5 + 56
  }
  return (
    92.5 +
    34 +
    roomDescription(card.room).length * 19 +
    (official && getRoomBuyIn(card.room) / 100 >= 1000 ? 15 : 0)
  )
}

function findStaggeredCard(
  queue: readonly LobbyCard[],
  neighborHeight: number,
  official: boolean,
  gameSlots: boolean,
  versionD: boolean,
): number {
  const window = queue.slice(0, WATERFALL_LOOKAHEAD)
  const firstGame = gameSlots ? window.findIndex((card) => card.kind === 'game') : -1
  const index = (firstGame >= 0 ? window.slice(0, firstGame) : window)
    .findIndex(
      (card) =>
        Math.abs(estimateCardHeight(card, official, versionD) - neighborHeight) >=
        WATERFALL_MIN_STAGGER,
    )
  return Math.max(index, 0)
}

/** 首排左右顶部对齐，之后按已排高度放入较短列；与相邻列同一水平线且等高时，就近换一张不同高度的卡片形成错落。 */
export function buildWaterfallColumns(
  cards: readonly LobbyCard[],
  columnCount = 2,
  official = false,
  gameSlots = false,
  versionD = false,
): LobbyCard[][] {
  const count = Math.max(1, Math.floor(columnCount))
  const columns: LobbyCard[][] = Array.from({ length: count }, () => [])
  const heights = Array.from({ length: count }, () => 0)
  const lastTop = Array.from({ length: count }, () => -1)
  const lastHeight = Array.from({ length: count }, () => 0)
  const queue = [...cards]
  while (queue.length) {
    const column = heights.indexOf(Math.min(...heights))
    const neighbor = column === 0 ? 1 : column - 1
    const aligned = count > 1 && Math.abs(lastTop[neighbor]! - heights[column]!) < 1
    const index = aligned
      ? findStaggeredCard(queue, lastHeight[neighbor]!, official, gameSlots, versionD)
      : 0
    const card = queue.splice(index, 1)[0]!
    const height = estimateCardHeight(card, official, versionD)
    columns[column]!.push(card)
    lastTop[column] = heights[column]!
    lastHeight[column] = height
    heights[column]! += height + 7
  }
  return columns
}
