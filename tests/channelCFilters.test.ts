import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { nextTick, ref } from 'vue'
import type { MttListRecord, RoomRecord } from '../src/api/models/roomcenter.ts'

const i18nMockUrl = `data:text/javascript,${encodeURIComponent(`
  export const t = (key) => key;
  export const getLocale = () => 'zh';
  export const toIntlLocale = (locale) => locale || 'zh-CN';
`)}`

const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@/i18n') {
      return { url: i18nMockUrl, shortCircuit: true }
    }
    if (specifier.startsWith('@/') || specifier.startsWith('.')) {
      const base = specifier.startsWith('@/')
        ? new URL(`../src/${specifier.slice(2)}`, import.meta.url)
        : new URL(specifier, context.parentURL)
      const file = new URL(`${base.href}.ts`)
      if (existsSync(file)) return nextResolve(file.href, context)
    }
    return nextResolve(specifier, context)
  },
})
const {
  computeCollapsedBlindsLayout,
  formatRoomBlind,
  getAvailableMttCategories,
  getAvailableMttGameplays,
  getAvailablePokerGameplays,
  getRoomBlindOptions,
  matchesPokerFilters,
  matchesTournamentFilters,
  shouldShowMttCategoryRow,
  shouldShowMttGameplayRow,
  shouldShowPokerGameplayRow,
} = await import('../src/features/channelC/filters.ts')
const { useChannelCFilters } = await import('../src/composables/useChannelCFilters.ts')
const listState = await import('../src/features/channelC/listState.ts')
hooks.deregister()

function room(rid: number, sb: number, extra: Partial<RoomRecord> = {}): RoomRecord {
  return { rid, sb, game_type: 0, poker_type: 0, limit_bet_type: 0, ...extra }
}

test('blind options are scoped to selected gameplay, deduplicated, and sorted numerically', () => {
  const rooms = [
    room(1, 2500),
    room(2, 100),
    room(3, 20),
    room(4, 500, { game_type: 1 }),
    room(5, 100, { game_type: 1 }),
    room(6, 1000, { limit_bet_type: 2 }),
    room(7, NaN),
    room(8, 0),
    room(9, -100),
  ]
  assert.deepEqual(getRoomBlindOptions(rooms), [20, 100, 500, 1000, 2500])
  assert.deepEqual(getRoomBlindOptions(rooms, 'nlh'), [20, 100, 1000, 2500])
  assert.deepEqual(getRoomBlindOptions(rooms, 'plo'), [100, 500])
  assert.deepEqual(getRoomBlindOptions(rooms, 'aof'), [1000])
  assert.equal(formatRoomBlind(20), '0.2/0.4')
  assert.equal(formatRoomBlind(100), '1/2')
  assert.equal(formatRoomBlind(1000), '10/20')
})

test('AOF tables appear under all, their base gameplay, and AOF without duplicating in all', () => {
  const rooms = [
    room(1, 100),
    room(2, 200, { limit_bet_type: 2 }), // 德州 AOF
    room(3, 500, { game_type: 1, limit_bet_type: 2 }), // 奥马哈 AOF
    room(4, 1000, { poker_type: 2, limit_bet_type: 2 }), // 短牌 AOF
  ]
  assert.deepEqual(getAvailablePokerGameplays(rooms), ['nlh', 'plo', 'short', 'aof'])
  assert.deepEqual(
    rooms.filter((item) => matchesPokerFilters(item, null, null)).map((item) => item.rid),
    [1, 2, 3, 4],
  )
  assert.deepEqual(
    rooms.filter((item) => matchesPokerFilters(item, 'nlh', null)).map((item) => item.rid),
    [1, 2],
  )
  assert.deepEqual(
    rooms.filter((item) => matchesPokerFilters(item, 'plo', null)).map((item) => item.rid),
    [3],
  )
  assert.deepEqual(
    rooms.filter((item) => matchesPokerFilters(item, 'short', null)).map((item) => item.rid),
    [4],
  )
  assert.deepEqual(
    rooms.filter((item) => matchesPokerFilters(item, 'aof', null)).map((item) => item.rid),
    [2, 3, 4],
  )
  assert.deepEqual(
    rooms.filter((item) => matchesPokerFilters(item, 'aof', 200)).map((item) => item.rid),
    [2],
  )
})

test('poker filter rows follow the 4 visibility combinations and hide redundant AOF-only row', () => {
  // 多种玩法 + 多个盲注 -> 两行都显示
  const both = [room(1, 100), room(2, 200, { game_type: 1 })]
  assert.equal(shouldShowPokerGameplayRow(both), true)
  assert.equal(getRoomBlindOptions(both).length > 1, true)

  // 仅一种玩法 + 多个盲注 -> 只显示盲注行
  const blindOnly = [room(1, 100), room(2, 200)]
  assert.equal(shouldShowPokerGameplayRow(blindOnly), false)
  assert.equal(getRoomBlindOptions(blindOnly).length > 1, true)

  // 多种玩法 + 仅一个盲注 -> 只显示玩法行
  const gameplayOnly = [room(1, 100), room(2, 100, { game_type: 1 })]
  assert.equal(shouldShowPokerGameplayRow(gameplayOnly), true)
  assert.equal(getRoomBlindOptions(gameplayOnly).length > 1, false)

  // 仅一种玩法 + 仅一个盲注 -> 两行都隐藏
  const none = [room(1, 100), room(2, 100)]
  assert.equal(shouldShowPokerGameplayRow(none), false)
  assert.equal(getRoomBlindOptions(none).length > 1, false)

  // 只剩德州 AOF（nlh 和 aof 结果完全一致）-> 隐藏玩法行
  const onlyNlhAof = [room(1, 100, { limit_bet_type: 2 })]
  assert.equal(shouldShowPokerGameplayRow(onlyNlhAof), false)
})

test('collapsed blinds layout hides more when all fit and keeps selected blind visible when overflowing', () => {
  const items = [
    { value: 10, width: 52 },
    { value: 20, width: 52 },
    { value: 50, width: 52 },
    { value: 100, width: 52 },
    { value: 250, width: 52 },
    { value: 1000, width: 56 },
    { value: 5000, width: 60 },
  ]

  // 一行放得下 -> 不显示更多
  const fits = computeCollapsedBlindsLayout(450, 44, 54, 6, items.slice(0, 4), null)
  assert.deepEqual(fits, { overflow: false, visibleBlinds: [10, 20, 50, 100] })

  // 一行放不下，默认收起 -> 前 3 个 + 更多（44 + 6 + 52 + 6 + 52 + 6 + 52 + 6 + 54 = 278 <= 300）
  const collapsed = computeCollapsedBlindsLayout(300, 44, 54, 6, items, null)
  assert.deepEqual(collapsed, { overflow: true, visibleBlinds: [10, 20, 50] })

  // 已选级别已在可见行内 -> 保持自然顺序
  const selectedInVisible = computeCollapsedBlindsLayout(300, 44, 54, 6, items, 20)
  assert.deepEqual(selectedInVisible, { overflow: true, visibleBlinds: [10, 20, 50] })

  // 已选级别在溢出区（10/20 = 1000）-> 始终留在可见行末尾
  const selectedOverflow = computeCollapsedBlindsLayout(300, 44, 54, 6, items, 1000)
  assert.deepEqual(selectedOverflow, { overflow: true, visibleBlinds: [10, 20, 1000] })
})

test('MTT filters scope categories to gameplay and hide category row when all options match the same set', () => {
  const matches: MttListRecord[] = [
    { match_id: 1, game_type: 0, poker_type: 0, apply_fee_pool: 0 },
    { match_id: 2, game_type: 0, poker_type: 0, apply_fee_pool: 100, hunter_on: 1, hunter_bonus: 50 },
    { match_id: 3, game_type: 1, poker_type: 0, apply_fee_pool: 0 },
    { match_id: 4, game_type: 1, poker_type: 0, apply_fee_pool: 200 },
  ]
  assert.deepEqual(getAvailableMttGameplays(matches), ['nlh', 'plo'])
  assert.equal(shouldShowMttGameplayRow(matches), true)
  assert.deepEqual(getAvailableMttCategories(matches), ['free', 'paid', 'hunter', 'snowball'])
  assert.deepEqual(getAvailableMttCategories(matches, 'plo'), ['free', 'paid'])
  assert.equal(shouldShowMttCategoryRow(matches, 'plo'), true)

  // 收费猎人赛在收费赛和猎人赛下都能找到，全部里只出现一次
  assert.deepEqual(
    matches.filter((item) => matchesTournamentFilters(item, null, 'paid')).map((item) => item.match_id),
    [2, 4],
  )
  assert.deepEqual(
    matches.filter((item) => matchesTournamentFilters(item, null, 'hunter')).map((item) => item.match_id),
    [2],
  )
  assert.deepEqual(
    matches.filter((item) => matchesTournamentFilters(item, null, 'snowball')).map((item) => item.match_id),
    [2],
  )

  // 仅此一场收费猎人赛 -> 两个类型结果完全相同 -> 隐藏类型行
  const singlePaidHunter: MttListRecord[] = [
    { match_id: 9, game_type: 0, poker_type: 0, apply_fee_pool: 100, hunter_on: 1, hunter_bonus: 100 },
  ]
  assert.deepEqual(getAvailableMttCategories(singlePaidHunter), ['paid', 'hunter'])
  assert.equal(shouldShowMttCategoryRow(singlePaidHunter), false)
  assert.equal(shouldShowMttGameplayRow(singlePaidHunter), false)

  // 一场收费猎人赛 + 一场普通收费赛 -> 类型结果不同 -> 显示类型行
  const mixedPaid: MttListRecord[] = [
    { match_id: 9, game_type: 0, poker_type: 0, apply_fee_pool: 100, hunter_on: 1, hunter_bonus: 100 },
    { match_id: 10, game_type: 0, poker_type: 0, apply_fee_pool: 100, hunter_on: 0 },
  ]
  assert.deepEqual(getAvailableMttCategories(mixedPaid), ['paid', 'hunter'])
  assert.equal(shouldShowMttCategoryRow(mixedPaid), true)
})

test('snowball filter respects hunter_on and hunter_bonus 0..99 vs 100 and missing values', () => {
  assert.equal(matchesTournamentFilters({ hunter_on: 1, hunter_bonus: 50 }, null, 'snowball'), true)
  assert.equal(matchesTournamentFilters({ hunter_on: 1, hunter_bonus: 0 }, null, 'snowball'), true)
  assert.equal(matchesTournamentFilters({ hunter_on: 1, hunter_bonus: 99 }, null, 'snowball'), true)
  assert.equal(
    matchesTournamentFilters({ hunter_on: 1, hunter_bonus: 100 }, null, 'snowball'),
    false,
  )
  assert.equal(
    matchesTournamentFilters({ hunter_on: 0, hunter_bonus: 50 }, null, 'snowball'),
    false,
  )
  assert.equal(matchesTournamentFilters({ hunter_on: 1 }, null, 'snowball'), false)
  assert.equal(
    matchesTournamentFilters({ snowball_on: 0, hunter_on: 1, hunter_bonus: 50 }, null, 'snowball'),
    false,
  )
})

test('switching gameplay resets obsolete blind/category and hides single-option rows', async () => {
  const rooms = ref([
    room(1, 100),
    room(2, 200),
    room(3, 500, { game_type: 1 }),
  ])
  const matches = ref<MttListRecord[]>([
    { match_id: 1, game_type: 0, apply_fee_pool: 0 },
    { match_id: 2, game_type: 0, apply_fee_pool: 100, hunter_on: 1, hunter_bonus: 50 },
    { match_id: 3, game_type: 1, apply_fee_pool: 0 },
    { match_id: 4, game_type: 1, apply_fee_pool: 200 },
  ])
  const filters = useChannelCFilters(rooms, matches)

  filters.blindFilter.value = 100
  filters.pokerFilter.value = 'plo'
  await nextTick()
  // 奥马哈只有 500 一个盲注，原选中的 100 失效自动回退到全部，且盲注行隐藏
  assert.deepEqual(filters.blinds.value, [500])
  assert.equal(filters.showBlindRow.value, false)
  assert.equal(filters.blindFilter.value, null)
  assert.deepEqual(
    filters.filteredRooms.value.map((item) => item.rid),
    [3],
  )

  filters.mttFilter.value = 'snowball'
  filters.mttGameplayFilter.value = 'plo'
  await nextTick()
  // 奥马哈没有滚雪球赛，自动回退到全部
  assert.deepEqual(filters.mttCategories.value, ['free', 'paid'])
  assert.equal(filters.mttFilter.value, null)
  assert.deepEqual(
    filters.filteredMatches.value.map((item) => item.match_id),
    [3, 4],
  )

  filters.resetFilters()
  assert.equal(filters.pokerFilter.value, null)
  assert.equal(filters.blindFilter.value, null)
  assert.equal(filters.mttGameplayFilter.value, null)
  assert.equal(filters.mttFilter.value, null)
})

test('channel C single-select filters and scroll survive a component remount', async () => {
  listState.saveChannelCListFilters({ poker: null, blind: null, mttGameplay: null, mtt: null })
  const rooms = ref([room(1, 100), room(2, 500, { game_type: 1 }), room(3, 100, { game_type: 1 })])
  const matches = ref<MttListRecord[]>([
    { match_id: 1, game_type: 0, apply_fee_pool: 0 },
    { match_id: 2, game_type: 1, apply_fee_pool: 0 },
    { match_id: 3, game_type: 1, apply_fee_pool: 100 },
  ])

  const beforeNavigation = useChannelCFilters(rooms, matches, true)
  beforeNavigation.pokerFilter.value = 'plo'
  beforeNavigation.blindFilter.value = 100
  beforeNavigation.mttGameplayFilter.value = 'plo'
  beforeNavigation.mttFilter.value = 'free'
  listState.saveChannelCListScroll('mtt', 320)
  await nextTick()

  const afterBack = useChannelCFilters(rooms, matches, true)
  assert.equal(afterBack.pokerFilter.value, 'plo')
  assert.equal(afterBack.blindFilter.value, 100)
  assert.equal(afterBack.mttGameplayFilter.value, 'plo')
  assert.equal(afterBack.mttFilter.value, 'free')
  assert.equal(listState.readChannelCListScroll('mtt'), 320)

  afterBack.resetFilters()
  assert.deepEqual(listState.readChannelCListFilters(), {
    poker: null,
    blind: null,
    mttGameplay: null,
    mtt: null,
  })
})
