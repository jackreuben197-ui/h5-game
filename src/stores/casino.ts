import { defineStore } from 'pinia'
import { useGameStore } from '@/stores/game'
import { shouldPauseSessionPreview } from '@/session/previewSession'
import { useUserInfoStore } from '@/stores/userInfo'
import { isPrivateDomainMode } from '@/utils/channelPackage'
import {
  type CategoryKey,
  type ExtendGameRecord,
  CATEGORY_API_TYPES,
  getDeviceType,
  getGamesByCategoryHome,
  getGamesByCategoryClub,
  getPopularGamesHome,
  getPopularGamesClub,
  getPopularBannerGamesHome,
  getPopularBannerGamesClub,
} from '@/api/casino'

const BANNER_STORAGE_KEY = 'casino_popular_banner_v1'

function toSafeInt(value: unknown): number {
  const num = Number(value)
  return Number.isFinite(num) ? Math.floor(num) : 0
}

function buildPopularScopeKey(token: string, clubId: number, isGlobalMode: boolean): string {
  return `${token}|${isGlobalMode || clubId <= 0 ? 'global' : clubId}`
}

async function resolveCasinoContext(
  clubId?: number,
  isGlobalMode: boolean = true,
): Promise<{ effectiveClubId: number; effectiveGlobalMode: boolean }> {
  const isPrivate = isPrivateDomainMode()
  const explicitClubId = toSafeInt(clubId)

  if (!isPrivate && isGlobalMode && explicitClubId <= 0) {
    return { effectiveClubId: 0, effectiveGlobalMode: true }
  }

  const userInfoStore = useUserInfoStore()
  let resolvedClubId = toSafeInt(
    explicitClubId ||
    userInfoStore.currentClubId ||
    userInfoStore.currentClub?.club_id ||
    userInfoStore.channelDefaultClub?.club_id,
  )

  if (isPrivate && resolvedClubId <= 0) {
    try {
      const defaultClub = await userInfoStore.ensureChannelDefaultClub()
      if (defaultClub?.club_id) {
        resolvedClubId = toSafeInt(defaultClub.club_id)
      }
    } catch {
      // ignore
    }
  }

  const effectiveGlobalMode = isPrivate ? false : (resolvedClubId > 0 ? false : isGlobalMode)
  return { effectiveClubId: resolvedClubId, effectiveGlobalMode }
}

function loadBannerFromStorage(): ExtendGameRecord[] {
  try {
    const raw = localStorage.getItem(BANNER_STORAGE_KEY)
    if (raw) {
      const parsed = JSON.parse(raw)
      if (Array.isArray(parsed)) return parsed as ExtendGameRecord[]
    }
  } catch {
    // ignore
  }
  return []
}

interface PopularGamesSnapshot {
  gameRecords: ExtendGameRecord[]
  popularGamesByType: Record<string, ExtendGameRecord[]>
}

interface CasinoState {
  selectedTab: 'wheel' | 'mahjong'
  popularBannerGames: ExtendGameRecord[]
  gameRecords: ExtendGameRecord[]
  popularGamesByType: Record<string, ExtendGameRecord[]>
  hasFetchedInitialData: boolean
  popularScopeKey: string
  popularGamesCache: Record<string, PopularGamesSnapshot>
  popularSettled: Record<string, boolean>
  categoryGamesCache: Record<string, ExtendGameRecord[]>
  categorySettled: Record<string, boolean>
}

function categoryCacheKey(
  cat: CategoryKey,
  clubId: number | undefined,
  isGlobalMode: boolean,
  token: string,
): string {
  const safeClubId = toSafeInt(clubId)
  return `${token}|${isGlobalMode || safeClubId <= 0 ? 'global' : safeClubId}|${cat}`
}

const categoryRequests = new Map<string, Promise<ExtendGameRecord[] | null>>()
const popularRequests = new Map<string, Promise<void>>()
const preloadRequests = new Map<string, Promise<void>>()

export const useCasinoStore = defineStore('casino', {
  state: (): CasinoState => ({
    selectedTab: 'wheel',
    popularBannerGames: loadBannerFromStorage(),
    gameRecords: [],
    popularGamesByType: {},
    hasFetchedInitialData: false,
    popularScopeKey: '',
    popularGamesCache: {},
    popularSettled: {},
    categoryGamesCache: {},
    categorySettled: {},
  }),

  actions: {
    setSelectedTab(tab: 'wheel' | 'mahjong') {
      this.selectedTab = tab
    },

    setPopularBannerGames(games: ExtendGameRecord[]) {
      this.popularBannerGames = games
      try {
        localStorage.setItem(BANNER_STORAGE_KEY, JSON.stringify(games))
      } catch {
        // quota exceeded or private mode – silently ignore
      }
    },
    setGameRecords(records: ExtendGameRecord[]) {
      this.gameRecords = records
    },
    setPopularGamesByType(gamesByType: Record<string, ExtendGameRecord[]>) {
      this.popularGamesByType = gamesByType
    },
    setHasFetchedInitialData(val: boolean) {
      this.hasFetchedInitialData = val
    },

    /** Synchronize active popular state with the target scope without keeping stale data from another club. */
    activatePopularScope(scopeKey: string) {
      if (this.popularScopeKey === scopeKey) return
      this.popularScopeKey = scopeKey
      const cached = this.popularGamesCache[scopeKey]
      if (cached) {
        this.gameRecords = cached.gameRecords
        this.popularGamesByType = cached.popularGamesByType
        this.hasFetchedInitialData = true
      } else {
        this.gameRecords = []
        this.popularGamesByType = {}
        this.hasFetchedInitialData = false
      }
    },

    isPopularSettledFor(clubId?: number, isGlobalMode: boolean = true): boolean {
      const token = useGameStore().sessionToken
      const key = buildPopularScopeKey(token, toSafeInt(clubId), isGlobalMode)
      return Boolean(this.popularSettled[key])
    },

    syncPopularScope(clubId?: number, isGlobalMode: boolean = true): void {
      const token = useGameStore().sessionToken
      const key = buildPopularScopeKey(token, toSafeInt(clubId), isGlobalMode)
      this.activatePopularScope(key)
    },

    async fetchPopularGames(clubId?: number, isGlobalMode: boolean = true) {
      const token = useGameStore().sessionToken
      if (shouldPauseSessionPreview(token)) return
      const { effectiveClubId, effectiveGlobalMode } = await resolveCasinoContext(clubId, isGlobalMode)
      const scopeKey = buildPopularScopeKey(token, effectiveClubId, effectiveGlobalMode)
      this.activatePopularScope(scopeKey)

      const pending = popularRequests.get(scopeKey)
      if (pending) return pending

      const request = (async () => {
        try {
          const payload = { device_type: getDeviceType(), search: '' }
          const res = effectiveGlobalMode || effectiveClubId <= 0
            ? await getPopularGamesHome(payload)
            : await getPopularGamesClub(payload, effectiveClubId)

          if (token !== useGameStore().sessionToken || shouldPauseSessionPreview(token)) return

          if (res.code === 0 && res.data) {
            const listData = res.data.list ?? res.data.records ?? []
            const gamesByType: Record<string, ExtendGameRecord[]> = {}
            let allGames: ExtendGameRecord[] = []

            if (listData && typeof listData === 'object' && !Array.isArray(listData)) {
              Object.keys(listData).forEach((gameApiType) => {
                const games = (listData as Record<string, unknown>)[gameApiType]
                if (Array.isArray(games)) {
                  gamesByType[gameApiType] = games as ExtendGameRecord[]
                  const popularGames = games.filter(
                    (game: ExtendGameRecord) =>
                      game.is_popular === 1 || (game.is_popular_p || 0) > 0,
                  )
                  allGames.push(...(popularGames as ExtendGameRecord[]))
                }
              })
            } else {
              const recordsArray = Array.isArray(listData)
                ? listData
                : Array.isArray(res.data.records)
                  ? res.data.records
                  : []
              allGames = recordsArray as ExtendGameRecord[]
              recordsArray.forEach((game: ExtendGameRecord) => {
                if (game.game_api_type) {
                  const apiType = game.game_api_type
                  if (!gamesByType[apiType]) {
                    gamesByType[apiType] = []
                  }
                  gamesByType[apiType].push(game)
                }
              })
            }

            this.popularGamesCache[scopeKey] = {
              gameRecords: allGames,
              popularGamesByType: gamesByType,
            }
            this.popularSettled[scopeKey] = true

            if (this.popularScopeKey === scopeKey) {
              this.setPopularGamesByType(gamesByType)
              this.setGameRecords(allGames)
              this.setHasFetchedInitialData(true)
            }
          }
        } catch (error) {
          console.error('Failed to fetch popular games:', error)
        } finally {
          if (token === useGameStore().sessionToken && !shouldPauseSessionPreview(token)) {
            this.popularSettled[scopeKey] = true
            if (this.popularScopeKey === scopeKey) {
              this.setHasFetchedInitialData(true)
            }
          }
          popularRequests.delete(scopeKey)
        }
      })()

      popularRequests.set(scopeKey, request)
      return request
    },

    async fetchPopularBannerGames(clubId?: number, isGlobalMode: boolean = true) {
      const token = useGameStore().sessionToken
      try {
        const { effectiveClubId, effectiveGlobalMode } = await resolveCasinoContext(clubId, isGlobalMode)
        const scopeKey = buildPopularScopeKey(token, effectiveClubId, effectiveGlobalMode)
        if (this.popularScopeKey !== scopeKey || !this.popularSettled[scopeKey]) {
          await this.fetchPopularGames(effectiveClubId || undefined, effectiveGlobalMode)
        }

        let apiGames: ExtendGameRecord[] = []
        try {
          const res = effectiveGlobalMode || effectiveClubId <= 0
            ? await getPopularBannerGamesHome({ device_type: getDeviceType(), game_type: '', search: '' })
            : await getPopularBannerGamesClub({ device_type: getDeviceType(), game_type: '', search: '' }, effectiveClubId)
          if (res.code === 0 && res.data && res.data.list) {
            apiGames = res.data.list as ExtendGameRecord[]
          }
        } catch {
          // ignore
        }

        if (token !== useGameStore().sessionToken || shouldPauseSessionPreview(token)) return
        const allSources = [...this.gameRecords, ...apiGames]

        const targets = [
          {
            id: 'cowboy',
            check: (g: ExtendGameRecord) => g.game_type === 'cow_boy' || g.game_api_type === 'cow_boy' || g.game_name === '德州牛仔',
            fallback: null
          },
          {
            id: 'db_video',
            check: (g: ExtendGameRecord) => g.game_name?.includes('DB视讯') || g.game_name === 'DB真人',
            fallback: null
          },
          {
            id: 'fb_sports',
            check: (g: ExtendGameRecord) => g.game_api_type === 'fb_sports' || g.game_name === 'FB体育',
            fallback: null
          },
          {
            id: 'mj_2',
            check: (g: ExtendGameRecord) => g.game_name === '麻将胡了2',
            fallback: null
          },
          {
            id: 'mj_1',
            check: (g: ExtendGameRecord) => g.game_name === '麻将胡了',
            fallback: null
          },
          {
            id: 'leg',
            check: (g: ExtendGameRecord) => g.game_api_type === 'leg_poker' || g.game_name?.includes('乐游'),
            fallback: { id: 'manual_leg' as unknown as number, game_name: '乐游棋牌', game_api_type: 'leg_poker' } as ExtendGameRecord
          },
          {
            id: 'ky',
            check: (g: ExtendGameRecord) => g.game_api_type === 'ky_poker' || g.game_name?.includes('开元'),
            fallback: { id: 'manual_ky' as unknown as number, game_name: '开元棋牌', game_api_type: 'ky_poker' } as ExtendGameRecord
          }
        ]

        const finalGames: ExtendGameRecord[] = []
        const usedIds = new Set()

        targets.forEach(target => {
          let found = allSources.find(g => target.check(g))
          if (!found && target.fallback) {
            found = target.fallback
          }
          if (found) {
            const uniqueKey = found.id || found.game_api_type || found.game_type
            if (!usedIds.has(uniqueKey)) {
              finalGames.push(found)
              usedIds.add(uniqueKey)
            }
          }
        })

        if (finalGames.length >= 3) {
          this.setPopularBannerGames(finalGames)
        } else {
          const manualIds = new Set(finalGames.map(g => g.id))
          const textIds = new Set(finalGames.map(g => g.game_name))
          const additional = apiGames.filter(g =>
            !manualIds.has(g.id) && !textIds.has(g.game_name)
          )
          const merged = [...finalGames, ...additional]
          if (merged.length >= 5) {
            this.setPopularBannerGames(merged)
          }
        }
      } catch (error) {
        console.error('Failed to fetch popular banner games:', error)
      }
    },

    getCachedCategoryGames(cat: CategoryKey, clubId: number | undefined, isGlobalMode: boolean) {
      const token = useGameStore().sessionToken
      return this.categoryGamesCache[categoryCacheKey(cat, clubId, isGlobalMode, token)]
    },

    isCategorySettled(cat: CategoryKey, clubId: number | undefined, isGlobalMode: boolean): boolean {
      const token = useGameStore().sessionToken
      return Boolean(this.categorySettled[categoryCacheKey(cat, clubId, isGlobalMode, token)])
    },

    async fetchCategoryGames(cat: CategoryKey, clubId: number | undefined, isGlobalMode: boolean) {
      const token = useGameStore().sessionToken
      if (shouldPauseSessionPreview(token)) return null

      let targetClubId = toSafeInt(clubId)
      let targetGlobal = isGlobalMode
      if (!targetGlobal && targetClubId <= 0) {
        const resolved = await resolveCasinoContext(clubId, isGlobalMode)
        targetClubId = resolved.effectiveClubId
        targetGlobal = resolved.effectiveGlobalMode
      }

      const key = categoryCacheKey(cat, targetClubId || undefined, targetGlobal, token)
      if (!targetGlobal && targetClubId <= 0) {
        this.categorySettled[key] = true
        return null
      }

      const pending = categoryRequests.get(key)
      if (pending) return pending

      const payload = {
        game_api_type: CATEGORY_API_TYPES[cat],
        device_type: 4,
        search: '',
        limit: 300,
        offset: 0,
        id: 10,
      }
      const request = (async () => {
        try {
          const res = targetGlobal
            ? await getGamesByCategoryHome(payload)
            : await getGamesByCategoryClub(payload, targetClubId)
          if (res.code !== 0 || !res.data) return null
          const list = (res.data.list ?? res.data.records ?? []) as ExtendGameRecord[]
          this.categoryGamesCache[key] = list
          return list
        } catch {
          return null
        } finally {
          if (token === useGameStore().sessionToken && !shouldPauseSessionPreview(token)) {
            this.categorySettled[key] = true
          }
          categoryRequests.delete(key)
        }
      })()
      categoryRequests.set(key, request)
      return request
    },

    async prefetchCategoryGames(clubId: number | undefined, isGlobalMode: boolean): Promise<void> {
      const tasks: Promise<ExtendGameRecord[] | null>[] = []
      for (const cat of Object.keys(CATEGORY_API_TYPES) as CategoryKey[]) {
        if (!this.getCachedCategoryGames(cat, clubId, isGlobalMode)) {
          tasks.push(this.fetchCategoryGames(cat, clubId, isGlobalMode))
        }
      }
      if (tasks.length > 0) {
        await Promise.allSettled(tasks)
      }
    },

    async preloadCasinoData(clubId?: number, isGlobalMode: boolean = true): Promise<void> {
      const token = useGameStore().sessionToken
      if (shouldPauseSessionPreview(token)) return
      const { effectiveClubId, effectiveGlobalMode } = await resolveCasinoContext(clubId, isGlobalMode)
      const scopeKey = buildPopularScopeKey(token, effectiveClubId, effectiveGlobalMode)
      this.activatePopularScope(scopeKey)
      if (this.popularSettled[scopeKey]) return

      const pending = preloadRequests.get(scopeKey)
      if (pending) return pending

      const request = (async () => {
        await Promise.allSettled([
          this.fetchPopularGames(effectiveClubId || undefined, effectiveGlobalMode),
          this.fetchPopularBannerGames(effectiveClubId || undefined, effectiveGlobalMode),
        ])
      })().finally(() => {
        preloadRequests.delete(scopeKey)
      })
      preloadRequests.set(scopeKey, request)
      return request
    },
  },
})
