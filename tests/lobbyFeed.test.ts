import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import type { MttIdInfoRecord, MttListRecord, RoomRecord } from '../src/api/models/roomcenter.ts'

const mockUrl = `data:text/javascript,${encodeURIComponent(`
  import { computed, reactive } from ${JSON.stringify(import.meta.resolve('vue'))};
  export const state = reactive({
    channel: false,
    officialB: false,
    lobbyLink: null,
    lobby: { result: undefined, loadingKey: '' },
    diamond: undefined,
    game: { isPartnerUser: false, partnerClubId: 0 },
    app: { globalConfig: {}, clubDisplayPlatformMtt: true },
    rooms: { records: [] },
    mtts: { records: [], mttIdMetaMap: {}, seriesList: [] },
    user: { clubList: [], currentClub: null, channelDefaultClub: null },
    casino: { gameRecords: [] },
  });
  export const useAppConfigStore = () => state.app;
  export const useGameStore = () => state.game;
  export const useRoomListStore = () => state.rooms;
  export const useMttListStore = () => state.mtts;
  export const useOfficialLobbyMttStore = () => ({ get result() { return state.lobby.result }, get loadingKey() { return state.lobby.loadingKey }, scopeKey: link => link ? String(link.lobby_wallet_tribe_id) : '', refresh() {} });
  export const useUserInfoStore = () => state.user;
  export const useCasinoStore = () => state.casino;
  export const isChannelPackageHost = () => state.channel;
  export const usePlatformDiamondVisibility = () => computed(() => state.diamond);
  export const useOfficialWebsite = () => ({ isOfficialVersionB: computed(() => state.officialB), lobbyContent: computed(() => state.lobbyLink) });
  export const foregroundRequestOptions = {};
  export const useForegroundRefresh = () => {};
  export const shouldRefreshForegroundLists = () => false;
`)}`
const aliases = new Map([
  ['@/features/officialLink/lobby', new URL('../src/features/officialLink/lobby.ts', import.meta.url).href],
  ['@/utils/roomVisibility', new URL('../src/utils/roomVisibility.ts', import.meta.url).href],
  ['@/utils/mttVisibility', new URL('../src/utils/mttVisibility.ts', import.meta.url).href],
  ['@/composables/useLobbyFeed', new URL('../src/composables/useLobbyFeed.ts', import.meta.url).href],
])
for (const name of [
  'stores/appConfig',
  'stores/game',
  'stores/roomList',
  'stores/mttList',
  'stores/userInfo',
  'stores/casino',
  'utils/channelPackage',
  'composables/usePlatformDiamondVisibility',
  'composables/useOfficialWebsite',
  'session/foregroundSync',
]) {
  aliases.set(`@/${name}`, mockUrl)
}
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const url = aliases.get(specifier)
    return url ? { url, shortCircuit: true } : nextResolve(specifier, context)
  },
})
const { useLobbyFeed } = await import('../src/composables/useLobbyFeed.ts')
const { useChannelCFeed } = await import('../src/composables/useChannelCFeed.ts')
const { checkIsShowForClubAndTribe } = await import('../src/utils/roomVisibility.ts')
const { isMttRecordVisible } = await import('../src/utils/mttVisibility.ts')
const { resolveOfficialLobbySection } = await import('../src/features/officialLink/lobby.ts')
const { state } = await import(mockUrl)
hooks.deregister()

const clubs = [
  { club_id: 10, tribe_id: 100, random_id: 10010, club_name: '光头协会' },
  { club_id: 20, tribe_id: 200, random_id: 10020 },
  { club_id: 30, tribe_id: 300, random_id: 10030 },
]

function room(rid: number, tribeId: number, clubIds = [0]): RoomRecord {
  return {
    rid,
    game_type: 0,
    poker_type: 0,
    sb: 100,
    origin_type: 2,
    relate_tribe_club_list: [{ tribe_id: tribeId, club_ids: clubIds }],
  }
}

function setRoomsAndMatches(records: RoomRecord[]): void {
  state.rooms.records = records
  // 赛事可见关系只放在 ID 元信息，验证实际接口的两段响应可以合并筛选。
  state.mtts.records = records.map((record) => ({
    match_id: record.rid,
    game_type: record.game_type,
    gold_type: record.gold_type,
    participants: 5,
  } as MttListRecord))
  state.mtts.mttIdMetaMap = Object.fromEntries(records.map((record) => [
    record.rid,
    {
      origin_type: record.origin_type,
      relate_club_ids: record.relate_club_ids,
      relate_tribe_club_list: record.relate_tribe_club_list,
    } as MttIdInfoRecord,
  ]))
}

test.beforeEach(() => {
  state.game.isPartnerUser = false
  state.game.partnerClubId = 0
  state.channel = false
  state.officialB = false
  state.lobbyLink = null
  state.lobby.result = undefined
  state.diamond = undefined
  state.app.clubDisplayPlatformMtt = true
  state.user.clubList = [...clubs]
  state.user.currentClub = clubs[0]
  state.user.channelDefaultClub = null
  setRoomsAndMatches([])
})

test('the API version matches page uses the ticket-bound club on an official host', () => {
  state.game.isPartnerUser = true
  state.game.partnerClubId = 20
  state.officialB = true
  state.lobbyLink = { lobby_wallet_tribe_id: 100 }
  state.user.channelDefaultClub = clubs[0]
  state.user.partnerClub = clubs[1]
  setRoomsAndMatches([room(101, 100), room(201, 200)])
  const feed = useChannelCFeed()
  assert.equal(feed.clubId.value, 20)
  assert.deepEqual(feed.visibleMatches.value.map(({ match_id }) => match_id), [201])
})

test('official zones aggregate joined alliances even when the selected alliance has no games', () => {
  setRoomsAndMatches([room(1, 200), room(2, 300), room(3, 999)])
  const feed = useLobbyFeed()

  assert.deepEqual(feed.visibleRooms.value.map((record) => record.rid), [1, 2])
  assert.deepEqual(feed.visibleMatches.value.map((record) => record.match_id), [1, 2])
  assert.equal(feed.visibleMatches.value.reduce((sum, record) => sum + Number(record.participants), 0), 10)

  state.user.currentClub = clubs[1]
  assert.deepEqual(feed.visibleRooms.value.map((record) => record.rid), [1, 2])
  assert.deepEqual(feed.visibleMatches.value.map((record) => record.match_id), [1, 2])
})

test('shared alliances appear once and club restrictions match the same joined membership', () => {
  state.user.clubList.push({ club_id: 40, tribe_id: 200 })
  setRoomsAndMatches([
    room(1, 200),
    room(2, 200, [20]),
    room(3, 200, [999]),
    room(4, 100, [20]),
    room(5, 0, [30]),
    { ...room(6, 0), origin_type: 3, relate_club_ids: [20] },
    { ...room(7, 0), origin_type: 3, relate_club_ids: [999] },
  ])
  const feed = useLobbyFeed()

  assert.deepEqual(feed.visibleRooms.value.map((record) => record.rid), [1, 2, 5])
  assert.deepEqual(feed.visibleMatches.value.map((record) => record.match_id), [1, 2, 5])
  assert.deepEqual(feed.visibleClubRooms.value.map((record) => record.rid), [6])
})

test('membership changes and incoming room and match updates recompute the shared feed', () => {
  setRoomsAndMatches([room(1, 200), room(2, 300)])
  const feed = useLobbyFeed()
  assert.equal(feed.visibleRooms.value.length, 2)
  assert.equal(feed.visibleMatches.value.length, 2)

  state.user.clubList.splice(1, 1)
  assert.deepEqual(feed.visibleRooms.value.map((record) => record.rid), [2])
  assert.deepEqual(feed.visibleMatches.value.map((record) => record.match_id), [2])

  state.user.clubList.push(clubs[1])
  state.rooms.records.push(room(3, 200))
  state.mtts.records.push({ match_id: 3, game_type: 0 })
  state.mtts.mttIdMetaMap[3] = room(3, 200)
  assert.deepEqual(feed.visibleRooms.value.map((record) => record.rid), [1, 2, 3])
  assert.deepEqual(feed.visibleMatches.value.map((record) => record.match_id), [1, 2, 3])
})

test('cross-alliance entry uses a matching joined club and retains the selected club when allowed', () => {
  const target = room(1, 200)
  const feed = useLobbyFeed()

  assert.equal(feed.resolveRoomClub(target)?.club_id, 20)
  assert.equal(feed.resolveRoomClub(target)?.random_id, 10020)
  assert.equal(state.user.currentClub.club_id, 10)
  state.user.clubList.push({ club_id: 40, tribe_id: 200, random_id: 10040 })
  state.user.currentClub = state.user.clubList[3]
  assert.equal(feed.resolveRoomClub(target)?.club_id, 40)
  assert.equal(feed.resolveRoomClub(room(2, 200, [20]))?.club_id, 20)
  assert.equal(feed.resolveRoomClub(room(3, 999)), null)
})

test('channel feeds remain scoped to the channel club with platform switches applied', () => {
  state.channel = true
  state.diamond = false
  state.user.channelDefaultClub = clubs[1]
  setRoomsAndMatches([
    room(1, 100),
    room(2, 200),
    room(3, 300),
    { ...room(4, 0), origin_type: 1, gold_type: 4 },
    { ...room(5, 0), origin_type: 1, gold_type: 1 },
  ])
  const feed = useLobbyFeed()
  const versionC = useChannelCFeed()

  assert.deepEqual(feed.visibleRooms.value.map((record) => record.rid), [2, 5])
  assert.deepEqual(feed.visibleMatches.value.map((record) => record.match_id), [2, 5])
  assert.deepEqual(versionC.visibleRooms.value, feed.visibleRooms.value)
  assert.deepEqual(versionC.visibleMatches.value, feed.visibleMatches.value)
  assert.equal(feed.resolveRoomClub(room(2, 200))?.club_id, 20)
  state.app.clubDisplayPlatformMtt = false
  assert.deepEqual(feed.visibleMatches.value.map((record) => record.match_id), [2])
  assert.deepEqual(versionC.visibleMatches.value, feed.visibleMatches.value)
})

test('official platform visibility and hidden mahjong matches retain their existing rules', () => {
  setRoomsAndMatches([
    { ...room(1, 0), origin_type: 1, gold_type: 4 },
    { ...room(2, 200), game_type: 6 },
  ])
  const feed = useLobbyFeed()

  assert.deepEqual(feed.visibleRooms.value.map((record) => record.rid), [1, 2])
  assert.deepEqual(feed.visibleMatches.value.map((record) => record.match_id), [1])
  state.app.clubDisplayPlatformMtt = false
  assert.equal(feed.visibleMatches.value.length, 0)
})

function scopeRecords(): RoomRecord[] {
  return [
    { ...room(1, 0), origin_type: 1, gold_type: 4 },
    room(2, 100),
    room(3, 200, [20]),
    { ...room(4, 0), origin_type: 3, relate_club_ids: [10] },
    { ...room(5, 0), origin_type: 3, relate_club_ids: [20] },
    room(6, 999),
    { ...room(7, 0), origin_type: 3, relate_club_ids: [999] },
    room(8, 200, [10]),
    room(9, 0, [20]),
  ]
}

test('official B tables and matches share A visibility across all joined clubs, independently of the selected club', () => {
  state.user.clubList = clubs.slice(0, 2)
  setRoomsAndMatches(scopeRecords())
  const versionA = useLobbyFeed()
  state.officialB = true
  const versionB = useChannelCFeed()
  const expected = [1, 2, 3, 9]
  for (const currentClub of clubs.slice(0, 2)) {
    state.user.currentClub = currentClub
    assert.deepEqual(versionB.visibleRooms.value.map(record => record.rid), expected)
    assert.deepEqual(versionB.visibleMatches.value.map(record => record.match_id), expected)
    assert.deepEqual(versionB.visibleRooms.value, versionA.visibleRooms.value)
    assert.deepEqual(versionB.visibleMatches.value, versionA.visibleMatches.value)
  }
  state.user.clubList.splice(1, 1)
  assert.deepEqual(versionB.visibleRooms.value.map(record => record.rid), [1, 2])
  assert.deepEqual(versionB.visibleMatches.value.map(record => record.match_id), [1, 2])
})

test('official lobbies exclude club, friend and unknown origins while channel visibility stays unchanged', () => {
  setRoomsAndMatches([
    { ...room(1, 0), origin_type: 1 },
    room(2, 100),
    { ...room(3, 0), origin_type: 3, relate_club_ids: [10], share_table: 1 },
    { ...room(4, 0), origin_type: 3, relate_club_ids: [10], share_table: 2 },
    { ...room(5, 0), origin_type: 4 },
    { ...room(6, 0), origin_type: 0 },
  ])
  const feed = useLobbyFeed()
  assert.deepEqual(feed.visibleRooms.value.map(record => record.rid), [1, 2])
  assert.deepEqual(feed.visibleMatches.value.map(record => record.match_id), [1, 2])
  assert.deepEqual(feed.visibleClubRooms.value.map(record => record.rid), [3, 4])
  state.channel = true
  state.user.channelDefaultClub = clubs[0]
  assert.deepEqual(feed.visibleRooms.value.map(record => record.rid), [1, 2, 3, 4, 6])
  assert.deepEqual(feed.visibleMatches.value.map(record => record.match_id), [1, 2, 3, 4, 6])
})

test('official match origins use ID metadata before detail fields and fall back when metadata is missing', () => {
  setRoomsAndMatches([room(1, 100), room(2, 100), room(3, 100), room(4, 100)])
  state.mtts.mttIdMetaMap[1] = { origin_type: 3, relate_club_ids: [10] }
  state.mtts.records[1].origin_type = 3
  state.mtts.mttIdMetaMap[2] = { origin_type: 1 }
  state.mtts.records[2] = { ...state.mtts.records[2], origin_type: 2, relate_tribe_club_list: [{ tribe_id: 100, club_ids: [10] }] }
  delete state.mtts.mttIdMetaMap[3]
  state.mtts.records[3].origin_type = 3
  delete state.mtts.mttIdMetaMap[4]
  assert.deepEqual(useLobbyFeed().visibleMatches.value.map(record => record.match_id), [2, 3])
})

test('club-detail visibility includes platform content and only the selected club relations', () => {
  setRoomsAndMatches(scopeRecords())
  for (const [club, expected] of [
    [clubs[0], [1, 2, 4]],
    [clubs[1], [1, 3, 5, 9]],
  ] as const) {
    const visibleRooms = state.rooms.records.filter(record =>
      checkIsShowForClubAndTribe(record, club!.club_id, club!.tribe_id, true),
    )
    const visibleMatches = state.mtts.records.filter(record =>
      isMttRecordVisible(record, state.mtts.mttIdMetaMap[record.match_id], club!.club_id, club!.tribe_id, true),
    )
    assert.deepEqual(visibleRooms.map(record => record.rid), expected)
    assert.deepEqual(visibleMatches.map(record => record.match_id), expected)
  }
})

test('no joined clubs or an unresolved club context never exposes other club and alliance content', () => {
  setRoomsAndMatches(scopeRecords())
  state.user.clubList = []
  // A stale selected/default club cannot grant membership to the official lobby.
  state.user.currentClub = clubs[1]
  state.user.channelDefaultClub = clubs[1]
  const versionA = useLobbyFeed()
  state.officialB = true
  const versionB = useChannelCFeed()
  for (const feed of [versionA, versionB]) {
    assert.deepEqual(feed.visibleRooms.value.map(record => record.rid), [1])
    assert.deepEqual(feed.visibleMatches.value.map(record => record.match_id), [1])
  }
  assert.deepEqual(state.rooms.records.filter(record =>
    checkIsShowForClubAndTribe(record, 0, 0, true),
  ).map(record => record.rid), [1])
  assert.deepEqual(state.mtts.records.filter(record =>
    isMttRecordVisible(record, state.mtts.mttIdMetaMap[record.match_id], 0, 0, true),
  ).map(record => record.match_id), [1])
})

test('a bound lobby uses scoped self-created and shared tables and matches instead of membership feeds', () => {
  state.officialB = true
  state.lobbyLink = { tribe_id: 277, lobby_wallet_tribe_id: 35 }
  state.user.clubList = []
  state.lobby.result = { key: '35', rooms: [room(10, 35)], records: [{ match_id: 20 }], series: [] }
  const feed = useChannelCFeed()
  assert.deepEqual(feed.visibleRooms.value.map(record => record.rid), [10])
  assert.deepEqual(feed.visibleMatches.value.map(record => record.match_id), [20])
  state.lobby.result.key = 'previous-alliance'
  assert.deepEqual(feed.visibleRooms.value, [])
  assert.deepEqual(feed.visibleMatches.value, [])
})

test('single-type official lobbies show the complete category even with a stale category link', () => {
  for (const query of [undefined, 'home', 'mtt', 'poker']) {
    assert.equal(resolveOfficialLobbySection(query, 0, 3), 'mtt')
    assert.equal(resolveOfficialLobbySection(query, 3, 0), 'poker')
    assert.equal(resolveOfficialLobbySection(query, 0, 0), 'home')
  }
  assert.equal(resolveOfficialLobbySection(undefined, 3, 3), 'home')
  assert.equal(resolveOfficialLobbySection('poker', 3, 3), 'poker')
  assert.equal(resolveOfficialLobbySection('mtt', 3, 3), 'mtt')
  assert.equal(resolveOfficialLobbySection(undefined, 0, 0), 'home')
})

test('official B categories follow incoming and removed content with and without a lobby wallet', () => {
  state.officialB = true
  for (const bound of [false, true]) {
    state.lobbyLink = bound ? { lobby_wallet_tribe_id: 35 } : null
    state.lobby.result = { key: '35', rooms: [], records: [], series: [] }
    setRoomsAndMatches([])
    const feed = useChannelCFeed()
    const section = () => resolveOfficialLobbySection('mtt', feed.visibleRooms.value.length, feed.visibleMatches.value.length)
    const addRoom = () => {
      if (bound) state.lobby.result.rooms.push(room(1, 35))
      else state.rooms.records.push(room(1, 100))
    }
    const addMatch = () => {
      if (bound) state.lobby.result.records.push({ match_id: 2 })
      else {
        state.mtts.records.push({ match_id: 2, game_type: 0 })
        state.mtts.mttIdMetaMap[2] = room(2, 100)
      }
    }
    assert.equal(section(), 'home')
    addRoom()
    assert.equal(section(), 'poker')
    addMatch()
    assert.equal(section(), 'mtt')
    assert.equal(resolveOfficialLobbySection(undefined, feed.visibleRooms.value.length, feed.visibleMatches.value.length), 'home')
    if (bound) state.lobby.result.rooms = []
    else state.rooms.records = []
    assert.equal(section(), 'mtt')
    if (bound) state.lobby.result.records = []
    else state.mtts.records = []
    assert.equal(section(), 'home')
  }
})
