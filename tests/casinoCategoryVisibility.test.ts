import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'

const stubUrl = `data:text/javascript,${encodeURIComponent(`
  export const state = {
    token: 'tok-a',
    currentClubId: '',
    isPrivate: true,
    popularByClub: {},
    categoryByClub: {},
    calls: [],
  };
  export default {
    async post(url, body, config) {
      state.calls.push({ url, body, clubId: config?.headers?.['X-Club'] || 'global' });
      const clubKey = config?.headers?.['X-Club'] || 'global';
      if (url === '/extend/extend/game/record/list/popular' || url === '/extend/extend/game/record/list/popular/home') {
        return { data: { code: 0, data: { list: state.popularByClub[clubKey] ?? {} } } };
      }
      if (url === '/extend/extend/game/record/list' || url === '/extend/extend/game/record/list/home') {
        const clubCats = state.categoryByClub[clubKey] ?? {};
        const requested = new Set(body?.game_api_type ?? []);
        const list = Object.entries(clubCats)
          .filter(([apiType]) => requested.has(apiType))
          .flatMap(([, games]) => games);
        return { data: { code: 0, data: { list } } };
      }
      return { data: { code: 0, data: { list: [] } } };
    },
  };
  export const useGameStore = () => ({ sessionToken: state.token });
  export const shouldPauseSessionPreview = () => false;
  export const useUserInfoStore = () => ({
    currentClubId: state.currentClubId,
    currentClub: state.currentClubId ? { club_id: Number(state.currentClubId) } : null,
    channelDefaultClub: null,
    ensureChannelDefaultClub: async () => null,
  });
  export const isPrivateDomainMode = () => state.isPrivate;
`)}`

const stubbed = new Set([
  '@/api/http',
  '@/stores/game',
  '@/session/previewSession',
  '@/stores/userInfo',
  '@/utils/channelPackage',
])

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (stubbed.has(specifier)) {
      return { url: stubUrl, shortCircuit: true }
    }
    if (specifier.startsWith('@/')) {
      const base = new URL(`../src/${specifier.slice(2)}`, import.meta.url)
      const file = new URL(`${base.href}.ts`)
      return nextResolve(existsSync(file) ? file.href : base.href, context)
    }
    if (specifier.startsWith('.') && context.parentURL?.includes('/src/') && !specifier.endsWith('.ts')) {
      const base = new URL(specifier, context.parentURL)
      const file = new URL(`${base.href}.ts`)
      if (existsSync(file)) return nextResolve(file.href, context)
    }
    return nextResolve(specifier, context)
  },
})

const {
  getCategoryByGameApiType,
  getCategoryPermissionStatus,
  resolveFallbackCategory,
  shouldShowCategoryTabs,
} = await import('../src/features/casino/categories.ts')
const { useCasinoStore } = await import('../src/stores/casino.ts')
const { state } = await import(stubUrl)
hooks.deregister()

test('maps every configured third-party game_api_type to its category', () => {
  assert.equal(getCategoryByGameApiType('real_pa'), 'zhenren')
  assert.equal(getCategoryByGameApiType('fb_live'), 'zhenren')
  assert.equal(getCategoryByGameApiType('slots_pgsoft'), 'dianzi')
  assert.equal(getCategoryByGameApiType('slotsb_jdb'), 'dianzi')
  assert.equal(getCategoryByGameApiType('shaba_sport_new'), 'tiyu')
  assert.equal(getCategoryByGameApiType('sea_jdb'), 'buyu')
  assert.equal(getCategoryByGameApiType('go_poker'), 'board')
  assert.equal(getCategoryByGameApiType('ky_poker'), 'minigame')
  assert.equal(getCategoryByGameApiType('cow_boy'), null)
})

test('determines category availability from popular and category cache without premature disabling', () => {
  const cached = new Map<string, unknown[]>()
  const settled = new Set<string>()
  const input = {
    popularRecords: [{ id: 1, game_api_type: 'slots_pgsoft' }],
    popularByType: { sea_jdb: [{ id: 2, game_api_type: 'sea_jdb' }] },
    getCachedCategoryGames: (cat: string) => cached.get(cat) as never,
    isCategorySettled: (cat: string) => settled.has(cat),
    mergeBoardIntoMinigame: true,
  }

  assert.equal(getCategoryPermissionStatus('dianzi', input), 'enabled')
  assert.equal(getCategoryPermissionStatus('buyu', input), 'enabled')
  assert.equal(getCategoryPermissionStatus('tiyu', input), 'loading')

  cached.set('tiyu', [])
  settled.add('tiyu')
  assert.equal(getCategoryPermissionStatus('tiyu', input), 'disabled')

  // Channel C merges board into minigame.
  cached.set('minigame', [])
  settled.add('minigame')
  assert.equal(getCategoryPermissionStatus('minigame', input), 'loading')
  cached.set('board', [{ id: 9, game_api_type: 'go_poker' }])
  settled.add('board')
  assert.equal(getCategoryPermissionStatus('minigame', input), 'enabled')

  // Standalone board skips parent entry at index 0.
  assert.equal(
    getCategoryPermissionStatus('board', { ...input, mergeBoardIntoMinigame: false }),
    'disabled',
  )
  cached.set('board', [
    { id: 9, game_api_type: 'go_poker' },
    { id: 10, game_api_type: 'go_poker', parent_id: 9 },
  ])
  assert.equal(
    getCategoryPermissionStatus('board', { ...input, mergeBoardIntoMinigame: false }),
    'enabled',
  )
})

test('hides disabled categories in order and falls back to the first visible category when hidden', () => {
  const order = ['hot', 'mtt', 'zhenren', 'dianzi', 'tiyu', 'buyu', 'minigame'] as const
  const enabled = new Set(['dianzi', 'buyu', 'minigame'])
  const visible = order.filter((key) => key === 'hot' || key === 'mtt' || enabled.has(key))
  assert.deepEqual(visible, ['hot', 'mtt', 'dianzi', 'buyu', 'minigame'])

  assert.equal(resolveFallbackCategory('tiyu', 'loading', visible), null)
  assert.equal(resolveFallbackCategory('tiyu', 'disabled', visible), 'hot')
  assert.equal(resolveFallbackCategory('dianzi', 'enabled', visible), null)
  assert.equal(resolveFallbackCategory('hot', 'disabled', ['dianzi', 'buyu']), 'dianzi')
})

test('casinoStore isolates popular and category permissions when switching clubs and accounts', async () => {
  setActivePinia(createPinia())
  const store = useCasinoStore()

  state.token = 'tok-a'
  state.isPrivate = true
  state.popularByClub = {
    '10': {
      fb_sports: [{ id: 101, game_api_type: 'fb_sports', is_popular: 1 }],
      slots_pgsoft: [{ id: 102, game_api_type: 'slots_pgsoft', is_popular: 1 }],
    },
    '20': {
      slots_pgsoft: [{ id: 202, game_api_type: 'slots_pgsoft', is_popular: 1 }],
    },
  }
  state.categoryByClub = {
    '10': {
      fb_sports: [{ id: 101, game_api_type: 'fb_sports' }],
      slots_pgsoft: [{ id: 102, game_api_type: 'slots_pgsoft' }],
    },
    '20': {
      slots_pgsoft: [{ id: 202, game_api_type: 'slots_pgsoft' }],
    },
  }

  await store.preloadCasinoData(10, false)
  await store.prefetchCategoryGames(10, false)
  assert.equal(store.gameRecords.length, 2)
  assert.equal(store.getCachedCategoryGames('tiyu', 10, false)?.length, 1)

  // Switch to club 20 where Sports is disabled: preload must NOT keep club 10's stale games.
  await store.preloadCasinoData(20, false)
  await store.prefetchCategoryGames(20, false)
  assert.deepEqual(
    store.gameRecords.map((g) => g.id),
    [202],
  )
  assert.deepEqual(store.getCachedCategoryGames('tiyu', 20, false), [])
  assert.equal(store.isCategorySettled('tiyu', 20, false), true)

  // Switch token: category cache is isolated per session token.
  state.token = 'tok-b'
  assert.equal(store.getCachedCategoryGames('dianzi', 20, false), undefined)
})

test('hides category tab bar when fewer than two real game categories are visible', () => {
  // Synthetic `hot` tab does not count as a game category.
  assert.equal(shouldShowCategoryTabs([]), false)
  assert.equal(shouldShowCategoryTabs(['hot']), false)
  assert.equal(shouldShowCategoryTabs(['hot', 'mtt']), false)
  assert.equal(shouldShowCategoryTabs(['hot', 'dianzi']), false)
  assert.equal(shouldShowCategoryTabs(['mtt']), false)

  // Show tabs only when two or more real game categories exist.
  assert.equal(shouldShowCategoryTabs(['hot', 'mtt', 'zhenren']), true)
  assert.equal(shouldShowCategoryTabs(['hot', 'zhenren', 'dianzi']), true)
  assert.equal(shouldShowCategoryTabs(['mtt', 'dianzi']), true)
})
