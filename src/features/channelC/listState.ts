import { localStore } from '@/utils/localStore'
import type { MttFilter, MttGameplayFilter, PokerFilter } from './model'

const FILTER_STORAGE_KEY = 'CHANNEL_C_LIST_FILTERS'
const SCROLL_STORAGE_PREFIX = 'CHANNEL_C_LIST_SCROLL_'

const POKER_FILTER_VALUES: readonly PokerFilter[] = ['nlh', 'plo', 'short', 'aof']
const MTT_GAMEPLAY_VALUES: readonly MttGameplayFilter[] = ['nlh', 'plo', 'short']
const MTT_FILTER_VALUES: readonly MttFilter[] = ['free', 'paid', 'hunter', 'snowball']

export interface ChannelCListFilters {
  poker: PokerFilter | null
  blind: number | null
  mttGameplay: MttGameplayFilter | null
  mtt: MttFilter | null
}

function emptyFilters(): ChannelCListFilters {
  return { poker: null, blind: null, mttGameplay: null, mtt: null }
}

function hasBrowserStorage(): boolean {
  return typeof window !== 'undefined' && typeof window.localStorage !== 'undefined'
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {}
}

function unwrapSingle(value: unknown): unknown {
  return Array.isArray(value) ? value[0] : value
}

function normalizePositiveNumber(value: unknown): number | null {
  const candidate = unwrapSingle(value)
  if (candidate === null || candidate === undefined || candidate === '') return null
  const num = Number(candidate)
  return Number.isFinite(num) && num > 0 ? num : null
}

function normalizeStringValue<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null {
  const candidate = unwrapSingle(value)
  return typeof candidate === 'string' && allowed.includes(candidate as T)
    ? (candidate as T)
    : null
}

function normalizeFilters(value: unknown): ChannelCListFilters {
  const source = asRecord(value)
  return {
    poker: normalizeStringValue(source.poker, POKER_FILTER_VALUES),
    blind: normalizePositiveNumber(source.blind),
    mttGameplay: normalizeStringValue(source.mttGameplay, MTT_GAMEPLAY_VALUES),
    mtt: normalizeStringValue(source.mtt, MTT_FILTER_VALUES),
  }
}

function cloneFilters(filters: ChannelCListFilters): ChannelCListFilters {
  return {
    poker: filters.poker,
    blind: filters.blind,
    mttGameplay: filters.mttGameplay,
    mtt: filters.mtt,
  }
}

// 内存态让 SPA 内组件重建立即可读；localStorage 让 WebView 重载后仍可恢复。
let memoryFiltersLoaded = false
const memoryFilters: ChannelCListFilters = emptyFilters()
const memoryScrollPositions = new Map<string, number>()

export function readChannelCListFilters(): ChannelCListFilters {
  if (!memoryFiltersLoaded) {
    const stored = hasBrowserStorage() ? localStore.getItem<unknown>(FILTER_STORAGE_KEY) : null
    Object.assign(memoryFilters, normalizeFilters(stored))
    memoryFiltersLoaded = true
  }
  return cloneFilters(memoryFilters)
}

export function saveChannelCListFilters(filters: ChannelCListFilters): void {
  const normalized = cloneFilters(normalizeFilters(filters))
  Object.assign(memoryFilters, cloneFilters(normalized))
  memoryFiltersLoaded = true
  if (hasBrowserStorage()) localStore.setItem(FILTER_STORAGE_KEY, normalized)
}

function scrollStorageKey(section: string): string {
  return `${SCROLL_STORAGE_PREFIX}${section}`
}

export function saveChannelCListScroll(section: string, scrollTop: number): void {
  const position = Math.max(0, Math.round(Number(scrollTop) || 0))
  memoryScrollPositions.set(section, position)
  if (hasBrowserStorage()) localStore.setItem(scrollStorageKey(section), position)
}

export function readChannelCListScroll(section: string): number {
  const cached = memoryScrollPositions.get(section)
  if (cached !== undefined) return cached
  if (!hasBrowserStorage()) return 0

  const stored = localStore.getItem<unknown>(scrollStorageKey(section))
  const position = Number(stored)
  return Number.isFinite(position) && position > 0 ? Math.floor(position) : 0
}
