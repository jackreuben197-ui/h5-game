import { CATEGORY_API_TYPES, type CategoryKey, type ExtendGameRecord } from '../../api/casino'

export type CasinoShortcutKey = 'hot' | 'mtt' | 'zhenren' | 'dianzi' | 'tiyu' | 'buyu' | 'minigame'
export type CasinoCategoryTabKey = 'hot' | Exclude<CategoryKey, 'lottery'>
export type CategoryPermissionStatus = 'enabled' | 'loading' | 'disabled'

const API_TYPE_TO_CATEGORY = new Map<string, CategoryKey>()
for (const [category, apiTypes] of Object.entries(CATEGORY_API_TYPES) as Array<[CategoryKey, string[]]>) {
  for (const apiType of apiTypes) {
    API_TYPE_TO_CATEGORY.set(apiType, category)
  }
}

/** Map a backend `game_api_type` string to its UI category key. */
export function getCategoryByGameApiType(gameApiType: string | undefined | null): CategoryKey | null {
  if (!gameApiType) return null
  return API_TYPE_TO_CATEGORY.get(gameApiType) ?? null
}

/** Resolve underlying API category keys for a UI tab (Channel C merges `board` into `minigame`). */
export function resolveCategoryApiKeys(category: string, mergeBoardIntoMinigame: boolean): CategoryKey[] {
  if (mergeBoardIntoMinigame && category === 'minigame') {
    return ['minigame', 'board']
  }
  return category in CATEGORY_API_TYPES ? [category as CategoryKey] : []
}

export interface CategoryAvailabilityInput {
  popularRecords?: readonly ExtendGameRecord[]
  popularByType?: Readonly<Record<string, readonly ExtendGameRecord[]>>
  getCachedCategoryGames: (category: CategoryKey) => readonly ExtendGameRecord[] | undefined
  isCategorySettled: (category: CategoryKey) => boolean
  mergeBoardIntoMinigame?: boolean
}

function hasUsableBoardGames(games: readonly ExtendGameRecord[]): boolean {
  // Standalone CasinoView slices index 0 (`catGames.slice(1)`) to skip the parent `go_poker` entry.
  return games.length > 1
}

function dedupeGames(games: readonly ExtendGameRecord[]): ExtendGameRecord[] {
  const seenIds = new Set<number>()
  const seenKeys = new Set<string>()
  const result: ExtendGameRecord[] = []
  for (const game of games) {
    const id = Number(game.id || game.game_id || 0)
    if (id > 0) {
      if (seenIds.has(id)) continue
      seenIds.add(id)
      result.push(game)
      continue
    }
    const key = `${game.game_api_type || ''}_${game.game_name || game.game_code || ''}`
    if (seenKeys.has(key)) continue
    seenKeys.add(key)
    result.push(game)
  }
  return result
}

/**
 * Determine whether a third-party game category is enabled, still loading, or disabled for the
 * current club/global scope.
 */
export function getCategoryPermissionStatus(
  category: Exclude<CategoryKey, 'lottery'>,
  input: CategoryAvailabilityInput,
): CategoryPermissionStatus {
  const mergeBoard = Boolean(input.mergeBoardIntoMinigame)
  const keys = resolveCategoryApiKeys(category, mergeBoard)
  if (!keys.length) return 'disabled'

  const matchingGames: ExtendGameRecord[] = []

  if (input.popularRecords) {
    for (const game of input.popularRecords) {
      const mapped = getCategoryByGameApiType(game.game_api_type)
      if (mapped && keys.includes(mapped)) {
        matchingGames.push(game)
      }
    }
  }

  if (input.popularByType) {
    for (const [apiType, games] of Object.entries(input.popularByType)) {
      const mapped = getCategoryByGameApiType(apiType)
      if (mapped && keys.includes(mapped) && Array.isArray(games) && games.length > 0) {
        matchingGames.push(...games)
      }
    }
  }

  for (const key of keys) {
    const cached = input.getCachedCategoryGames(key)
    if (cached && cached.length > 0) {
      matchingGames.push(...cached)
    }
  }

  const unique = dedupeGames(matchingGames)
  if (category === 'board' && !mergeBoard) {
    if (hasUsableBoardGames(unique)) return 'enabled'
  } else if (unique.length > 0) {
    return 'enabled'
  }

  const allSettled = keys.every(
    (key) => input.getCachedCategoryGames(key) !== undefined || input.isCategorySettled(key),
  )
  return allSettled ? 'disabled' : 'loading'
}

/**
 * Pick the next active category when the current selection becomes hidden after a club switch or
 * permission update. Returns `null` while the current category is still loading or if no fallback exists.
 */
export function resolveFallbackCategory<T extends string>(
  currentCategory: T,
  currentStatus: CategoryPermissionStatus,
  visibleCategories: readonly T[],
): T | null {
  if (visibleCategories.includes(currentCategory)) return null
  if (currentStatus === 'loading') return null
  return visibleCategories[0] ?? null
}

/**
 * Whether the category tab bar should be displayed. The synthetic `hot` tab is excluded from the
 * category count, so at least two real game categories must be visible.
 */
export function shouldShowCategoryTabs(categoryKeys: readonly string[]): boolean {
  let count = 0
  for (const key of categoryKeys) {
    if (key !== 'hot') {
      count += 1
      if (count > 1) return true
    }
  }
  return false
}
