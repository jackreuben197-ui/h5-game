import type { MttListRecord, RoomRecord } from '@/api/models/roomcenter'
import {
  matchesMttFilter,
  matchesMttGameplay,
  matchesPokerGameplay,
  type MttFilter,
  type MttGameplayFilter,
  type PokerFilter,
} from './model'

export interface ChannelCFilterOption<T extends string | number> {
  value: T
  label: string
}

export const POKER_GAMEPLAY_ORDER: readonly PokerFilter[] = ['nlh', 'plo', 'short', 'aof']
export const MTT_GAMEPLAY_ORDER: readonly MttGameplayFilter[] = ['nlh', 'plo', 'short']
export const MTT_CATEGORY_ORDER: readonly MttFilter[] = ['free', 'paid', 'hunter', 'snowball']

export interface BlindWidthItem {
  value: number
  width: number
}

export interface CollapsedBlindsLayout {
  overflow: boolean
  visibleBlinds: number[]
}

/** 只有当可选值超过 1 个，且至少一个选项能产生不同于全量的子集时，才展示该筛选行。 */
function hasDistinctFilterOptions<Item, Option>(
  items: readonly Item[],
  options: readonly Option[],
  predicate: (item: Item, option: Option) => boolean,
): boolean {
  return (
    options.length > 1 &&
    options.some((option) => items.some((item) => !predicate(item, option)))
  )
}

export function getAvailablePokerGameplays(rooms: readonly RoomRecord[]): PokerFilter[] {
  return POKER_GAMEPLAY_ORDER.filter((gameplay) =>
    rooms.some((room) => matchesPokerGameplay(room, gameplay)),
  )
}

export function shouldShowPokerGameplayRow(rooms: readonly RoomRecord[]): boolean {
  const options = getAvailablePokerGameplays(rooms)
  return hasDistinctFilterOptions(rooms, options, matchesPokerGameplay)
}

/** 小盲金额沿用服务端的百分之一单位；仅列出所选玩法下的盲注，按数值升序排列。 */
export function getRoomBlindOptions(
  rooms: readonly RoomRecord[],
  gameplay: PokerFilter | null = null,
): number[] {
  const scoped = gameplay ? rooms.filter((room) => matchesPokerGameplay(room, gameplay)) : rooms
  return [
    ...new Set(scoped.map((room) => Number(room.sb)).filter((sb) => Number.isFinite(sb) && sb > 0)),
  ].sort((a, b) => a - b)
}

export function formatRoomBlind(sb: number): string {
  return `${Number((sb / 100).toFixed(8))}/${Number((sb / 50).toFixed(8))}`
}

export function matchesPokerFilters(
  room: RoomRecord,
  gameplay: PokerFilter | null,
  blind: number | null,
): boolean {
  return matchesPokerGameplay(room, gameplay) && (blind === null || Number(room.sb) === blind)
}

export function getAvailableMttGameplays(matches: readonly MttListRecord[]): MttGameplayFilter[] {
  return MTT_GAMEPLAY_ORDER.filter((gameplay) =>
    matches.some((match) => matchesMttGameplay(match, gameplay)),
  )
}

export function shouldShowMttGameplayRow(matches: readonly MttListRecord[]): boolean {
  return getAvailableMttGameplays(matches).length > 1
}

export function getAvailableMttCategories(
  matches: readonly MttListRecord[],
  gameplay: MttGameplayFilter | null = null,
): MttFilter[] {
  const scoped = gameplay ? matches.filter((match) => matchesMttGameplay(match, gameplay)) : matches
  return MTT_CATEGORY_ORDER.filter((category) =>
    scoped.some((match) => matchesMttFilter(match, category)),
  )
}

export function shouldShowMttCategoryRow(
  matches: readonly MttListRecord[],
  gameplay: MttGameplayFilter | null = null,
): boolean {
  const scoped = gameplay ? matches.filter((match) => matchesMttGameplay(match, gameplay)) : matches
  const options = getAvailableMttCategories(scoped)
  return hasDistinctFilterOptions(scoped, options, matchesMttFilter)
}

export function matchesTournamentFilters(
  match: MttListRecord,
  gameplay: MttGameplayFilter | null,
  category: MttFilter | null,
): boolean {
  return matchesMttGameplay(match, gameplay) && (category === null || matchesMttFilter(match, category))
}

/**
 * 计算盲注行默认收起时的可见级别列表：
 * - 一行放得下时不显示「更多」；
 * - 放不下时显示「更多」，并保证已选级别始终留在可见行内。
 */
export function computeCollapsedBlindsLayout(
  containerWidth: number,
  allWidth: number,
  moreWidth: number,
  gap: number,
  items: readonly BlindWidthItem[],
  selectedBlind: number | null,
): CollapsedBlindsLayout {
  if (!items.length || containerWidth <= 0) {
    return { overflow: false, visibleBlinds: items.map((item) => item.value) }
  }

  const totalWidth = items.reduce((sum, item) => sum + gap + item.width, allWidth)
  if (totalWidth <= containerWidth + 0.5) {
    return { overflow: false, visibleBlinds: items.map((item) => item.value) }
  }

  const budget = Math.max(0, containerWidth - allWidth - gap - moreWidth - gap)
  const leading: BlindWidthItem[] = []
  let used = 0
  for (const item of items) {
    const next = leading.length ? used + gap + item.width : item.width
    if (leading.length > 0 && next > budget + 0.5) break
    leading.push(item)
    used = next
  }

  if (selectedBlind === null || leading.some((item) => item.value === selectedBlind)) {
    return { overflow: true, visibleBlinds: leading.map((item) => item.value) }
  }

  const selectedItem = items.find((item) => item.value === selectedBlind)
  if (!selectedItem) {
    return { overflow: true, visibleBlinds: leading.map((item) => item.value) }
  }

  const packed: BlindWidthItem[] = []
  let packedWidth = 0
  const remainingBudget = budget - selectedItem.width - gap
  for (const item of items) {
    if (item.value === selectedBlind) continue
    const next = packed.length ? packedWidth + gap + item.width : item.width
    if (next > remainingBudget + 0.5) break
    packed.push(item)
    packedWidth = next
  }
  packed.push(selectedItem)
  return { overflow: true, visibleBlinds: packed.map((item) => item.value) }
}
