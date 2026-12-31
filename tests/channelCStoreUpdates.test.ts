import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { normalizeOfficialLink } from '../src/features/officialLink/config.ts'

const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
const stubUrl = moduleUrl(`
  export const state = { commits: [], matches: [], mtt: null, matchResponse: null, matchRequests: [], matchResponder: null, lobbyRequests: [], lobbyOwned: null, lobbyShared: null, lobbyRooms: null, lobbyMatchIds: [], lobbyDetails: {}, session: { loginUserId: '1', sessionToken: 'token', isRealUser: false, shouldSyncIdentity: () => false } };
  export const defineStore = (_id, options) => () => {
    if (typeof options === 'function') return options();
    const store = options.state();
    for (const [key, action] of Object.entries(options.actions)) store[key] = action.bind(store);
    return store;
  };
  export const useUserInfoStore = () => ({});
  export const isPrivateDomainMode = () => false;
  export const getRoomIdsApi = (payload) => {
    state.lobbyRequests.push(['user-room-ids', payload]);
    return { code: 0, data: { records: state.lobbyRooms ?? [] } };
  };
  const lobbyRoomList = (mode, payload) => {
    state.lobbyRequests.push([mode + '-rooms', payload]);
    return { code: 0, data: { records: state.lobbyRooms ?? [] } };
  };
  export const getRoomsDetailApi = (payload) => lobbyRoomList('user', payload);
  export const getGuestRoomsDetailApi = (payload) => lobbyRoomList('guest', payload);
  export const getGuestRoomIdsApi = (payload) => {
    state.lobbyRequests.push(['guest-room-ids', payload]);
    return { code: 0, data: { records: state.lobbyRooms ?? [] } };
  };
  export const postRoomcenterUserContrastRoomsApi = () => {};
  const lobbyIds = (mode, payload) => {
    state.lobbyRequests.push([mode + '-ids', payload]);
    const records = (payload.tribe_id ? state.lobbyOwned : state.lobbyShared) ?? [{ match_id: 701, origin_type: 2 }];
    state.lobbyMatchIds.push(...records.map(record => record.match_id));
    return { code: 0, data: { mtt_id_list: records, sng_id_list: [{ sng_id: 900 }] } };
  };
  const lobbyList = (mode, payload) => {
    state.lobbyRequests.push([mode + '-list', payload]);
    return { code: 0, data: { mtt_list: payload.mtt_ids.map(match_id => ({ match_id, game_type: 0, ...state.lobbyDetails[match_id] })) } };
  };
  export const getAllMttSngIdsApi = (payload) => lobbyIds('user', payload);
  export const getGuestAllMttSngIdsApi = (payload) => lobbyIds('guest', payload);
  export const postRoomCenterUserMatchListApi = async (payload) => {
    if (payload.mtt_ids?.some(id => state.lobbyMatchIds.includes(id))) return lobbyList('user', payload);
    state.matchRequests.push(payload);
    return state.matchResponder ? state.matchResponder(payload) : state.matchResponse;
  };
  export const postRoomCenterGuestMatchListApi = async (payload) => lobbyList('guest', payload);
  export const Code = {};
  export const subscribeH5WsCode = () => {};
  export const subscribeH5WsCodes = () => {};
  export const decodeRoomChangeNotifyFromRawPacket = () => null;
  export const ROOM_CHANGE_TYPE = { ADD: 1, UPDATE: 2 };
  export const decodeHoldemPacket = () => null;
  export const useGameStore = () => state.session;
  export const commitRoomList = async (scope,meta,entries,ready) => {
    if(!ready()) return false;
    state.commits.push([scope,entries.map(([rid,r])=>[rid,r.hand_num])]);
    return true;
  };
  export const loadRoomsByRids = () => {};
  export const readScopeMeta = () => {};
  export const scopeForUser = (uid) => 'user_' + uid;
  export const ROOM_LIST_DATA_VERSION = 1;
  export const SCOPE_GUEST = 'guest';
  export const isRoomParticipated = () => false;
  export const sortRoomRecordsForDisplay = (records) => records;
  export const createLogger = () => ({ debug() {}, warn() {} });
  export const ServerMessageSeated = {};
  export const localStore = { getItem: () => null, setItem(_k,v) { state.matches.push(v) }, removeItem() {} };
  export const decodeMttSeriesNotifyFromRawPacket = () => null;
  export const decodeUserMttChangeNotifyFromRawPacket = () => state.mtt;
  export const decodeUserSngChangeNotifyFromRawPacket = () => null;
  export const GAME_ROOM_DATA_CHANGE_TYPE = { ADD: 1, UPDATE: 2, REMOVE: 3 };
  export const MTT_MATCH_STATUS = { CREATED: 0, RUNNING: 1, CLOSED: 2, CANCEL: 3 };
  export default {};
`)
const stubbed = new Set([
  'pinia',
  '@/api/roomcenter',
  '@/bridge/ws',
  '@/bridge/ws/roomChangeNotify',
  '@/bridge/ws/holdemPacket',
  '@/stores/game',
  '@/stores/userInfo',
  '@/utils/channelPackage',
  '@/utils/roomListCache',
  '@/utils/roomListSort',
  '@/utils/logger',
  '@silenthill/agreement-web',
  '@/bridge/ws/mttNotify',
  '@/constants/storageKey',
  '@/utils/localStore',
])
const helpers = new Map([
  ['@/utils/lobbyStorage', new URL('../src/utils/lobbyStorage.ts', import.meta.url).href],
  [
    '@/utils/lobbyDisplayFields',
    new URL('../src/utils/lobbyDisplayFields.ts', import.meta.url).href,
  ],
  ['@/features/officialLink/lobby', new URL('../src/features/officialLink/lobby.ts', import.meta.url).href],
  ['@/utils/roomVisibility', new URL('../src/utils/roomVisibility.ts', import.meta.url).href],
  ['@/utils/mttListMerge', new URL('../src/utils/mttListMerge.ts', import.meta.url).href],
])
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const url = helpers.get(specifier) ?? (stubbed.has(specifier) ? stubUrl : null)
    return url ? { url, shortCircuit: true } : nextResolve(specifier, context)
  },
})
const { useRoomListStore } = await import('../src/stores/roomList.ts')
const { useMttListStore, useOfficialLobbyMttStore } = await import('../src/stores/mttList.ts')
const { isMttRecordVisible } = await import('../src/utils/mttVisibility.ts')
const { state } = await import(stubUrl)
const { pauseLobbyStorage } = await import('../src/utils/lobbyStorage.ts')
hooks.deregister()

const walletLink = normalizeOfficialLink({
  version: 'B', tribe_id: 277, club_id: 49,
  lobby_wallet_tribe_id: 35, lobby_wallet_club_id: 48, lobby_wallet_club_random_id: 908776,
})

test('a dating alliance without a lobby binding cannot activate the lobby request', async () => {
  state.lobbyRequests.length = 0
  const lobby = useOfficialLobbyMttStore()
  const link = normalizeOfficialLink({ version: 'B', tribe_id: 277, club_id: 92 })
  await lobby.refresh(link)
  assert.equal(lobby.scopeKey(link), '')
  assert.deepEqual(state.lobbyRequests, [])
})

test('guest previews use lobby alliance and club visibility, ignoring an experience token', async () => {
  const previousToken = state.session.sessionToken
  try {
    for (const sessionToken of ['', 'experience-token']) {
      state.lobbyRequests.length = 0
      state.session.sessionToken = sessionToken
      const lobby = useOfficialLobbyMttStore()
      await lobby.refresh(walletLink)
      assert.deepEqual(state.lobbyRequests, [
        ['guest-ids', { tribe_id: 35 }],
        ['guest-ids', { club_rid: 908776 }],
        ['guest-room-ids', { club_rid: 908776 }],
        ['guest-list', { club_rid: 908776, mtt_ids: [701], sng_ids: [], room_type: 0 }],
      ])
    }
  } finally {
    state.session.sessionToken = previousToken
  }
})

test('lobby authenticated requests are scoped to the alliance', async () => {
  state.lobbyRequests.length = 0
  state.session.isRealUser = true
  try {
    const lobby = useOfficialLobbyMttStore()
    await lobby.refresh(walletLink)
    assert.deepEqual(state.lobbyRequests, [
      ['user-ids', { tribe_id: 35 }],
      ['guest-ids', { club_rid: 908776 }],
      ['guest-room-ids', { club_rid: 908776 }],
      ['user-list', { club_rid: 908776, mtt_ids: [701], sng_ids: [], room_type: 0 }],
    ])
  } finally {
    state.session.isRealUser = false
  }
})

test('lobby merges and deduplicates self-created and shared matches and tables, excluding unrelated content', async () => {
  const related = (tribe_id, club_ids = []) => [{ tribe_id, club_ids }]
  state.lobbyOwned = [{ match_id: 701, origin_type: 2 }]
  state.lobbyShared = [
    { match_id: 701, origin_type: 2 },
    { match_id: 702, origin_type: 2, relate_tribe_club_list: related(35) },
    { match_id: 703, origin_type: 2, relate_tribe_club_list: related(35, [999]) },
    { match_id: 704, origin_type: 1 },
    { match_id: 705, origin_type: 2, relate_tribe_club_list: related(77) },
    { match_id: 706, origin_type: 2, relate_tribe_club_list: related(35, [48]) },
  ]
  const table = (rid, tribe_id, relations, extra = {}) => ({
    rid, tribe_id, game_type: 0, origin_type: 2, relate_tribe_club_list: relations, ...extra,
  })
  state.lobbyRooms = [
    table(1, 35, []),
    table(2, 5, related(35)),
    table(3, 5, related(35, [999])),
    table(4, 35, [], { status: 5 }),
    table(5, 35, [], { game_type: 6 }),
    table(6, 77, related(77)),
  ]
  try {
    state.session.isRealUser = true
    state.lobbyRequests.length = 0
    const lobby = useOfficialLobbyMttStore()
    await lobby.refresh(walletLink)
    assert.deepEqual(lobby.result.value.records.map(record => record.match_id), [701, 702, 703, 706])
    assert.deepEqual(lobby.result.value.rooms.map(record => record.rid), [1, 2, 3])
    const detail = state.lobbyRequests.find(([kind]) => kind === 'user-list')[1]
    assert.deepEqual(detail.mtt_ids, [701, 702, 703, 706])
    assert.deepEqual(detail.sng_ids, [])
  } finally {
    state.session.isRealUser = false
    state.lobbyOwned = state.lobbyShared = state.lobbyRooms = null
  }
})

test('incomplete ID metadata falls back to full details before excluding a shared match', async () => {
  state.session.isRealUser = true
  state.lobbyOwned = []
  state.lobbyShared = [{ match_id: 707, origin_type: 2 }, { match_id: 708 }]
  state.lobbyDetails = Object.fromEntries([707, 708].map(id => [id, {
    origin_type: 2, relate_tribe_club_list: [{ tribe_id: 35, club_ids: [0] }],
  }]))
  try {
    const lobby = useOfficialLobbyMttStore()
    await lobby.refresh(walletLink)
    assert.deepEqual(lobby.result.value.records.map(record => record.match_id), [707, 708])
  } finally {
    state.session.isRealUser = false
    state.lobbyOwned = state.lobbyShared = null
    state.lobbyDetails = {}
  }
})

test('CMS match 92341498 shared from alliance 5 to lobby alliance 35 survives the lobby merge', async () => {
  state.lobbyOwned = [{ match_id: 90641306, origin_type: 2,
    relate_tribe_club_list: [{ tribe_id: 35, club_ids: [] }] }]
  state.lobbyShared = [
    ...state.lobbyOwned,
    { match_id: 92341498, origin_type: 2, relate_tribe_club_list: [
      { tribe_id: 35, club_ids: [0] }, { tribe_id: 5, club_ids: [] },
    ] },
  ]
  try {
    state.session.isRealUser = true
    state.lobbyRequests.length = 0
    const lobby = useOfficialLobbyMttStore()
    await lobby.refresh(walletLink)
    assert.deepEqual(lobby.result.value.records.map(record => record.match_id), [90641306, 92341498])
    const detail = state.lobbyRequests.find(([kind]) => kind === 'user-list')[1]
    assert.equal(detail.tribe_id, undefined)
    assert.equal(detail.club_rid, 908776)
    assert.ok(detail.mtt_ids.includes(92341498))
  } finally {
    state.session.isRealUser = false
    state.lobbyOwned = state.lobbyShared = null
  }
})

test('lobby alliance 340 and dating alliance 277 stay separate, including shared content', async () => {
  const link = normalizeOfficialLink({ version: 'B', tribe_id: 277, club_id: 92,
    lobby_wallet_tribe_id: 340, lobby_wallet_club_id: 1601, lobby_wallet_club_random_id: 997596 })
  state.lobbyOwned = [{ match_id: 340001, origin_type: 2 }]
  const datingShared = { match_id: 90341498, origin_type: 2, relate_tribe_club_list: [
    { tribe_id: 31, club_ids: [] }, { tribe_id: 277, club_ids: [0] },
  ] }
  const lobbyShared = { match_id: 340002, origin_type: 2,
    relate_tribe_club_list: [{ tribe_id: 31, club_ids: [] }, { tribe_id: 340, club_ids: [0] }] }
  assert.equal(isMttRecordVisible(datingShared, undefined, 92, 277, true), true)
  assert.equal(isMttRecordVisible(lobbyShared, undefined, 92, 277, true), false)
  state.lobbyShared = [...state.lobbyOwned, datingShared, lobbyShared]
  state.lobbyRooms = [
    { rid: 1, tribe_id: 277, origin_type: 2, game_type: 0 },
    { rid: 2, tribe_id: 31, origin_type: 2, game_type: 0, relate_tribe_club_list: datingShared.relate_tribe_club_list },
    { rid: 3, tribe_id: 340, origin_type: 2, game_type: 0 },
    { rid: 4, tribe_id: 31, origin_type: 2, game_type: 0, relate_tribe_club_list: lobbyShared.relate_tribe_club_list },
  ]
  try {
    for (const realUser of [false, true]) {
      state.session.isRealUser = realUser
      state.lobbyRequests.length = 0
      const lobby = useOfficialLobbyMttStore()
      await lobby.refresh(link)
      assert.deepEqual(lobby.result.value.records.map(record => record.match_id), [340001, 340002])
      assert.deepEqual(lobby.result.value.rooms.map(record => record.rid), [3, 4])
      assert.deepEqual(state.lobbyRequests[0], [realUser ? 'user-ids' : 'guest-ids', { tribe_id: 340 }])
      const withoutWallet = normalizeOfficialLink({ version: 'B', tribe_id: 277, club_id: 92 })
      assert.equal(lobby.scopeKey(withoutWallet), '')
      assert.equal(lobby.scopeKey(link), lobby.scopeKey({ ...link, tribe_id: 35 }))
      assert.notEqual(lobby.scopeKey(link), lobby.scopeKey({ ...link, lobby_wallet_tribe_id: 35 }))
    }
  } finally {
    state.session.isRealUser = false
    state.lobbyOwned = state.lobbyShared = state.lobbyRooms = null
  }
})

const originalRoom = () => ({
  rid: 1,
  name: 'real table',
  status: 1,
  sb: 100,
  is_top: 1,
  room_intro: 'old intro',
  room_features: 'old features',
})

test('room HTTP cache contrast applies recommendation off and both text clears', () => {
  const store = useRoomListStore()
  store.records = [originalRoom()]
  store.applyContrastPatch({ rid: 1, status: 1, is_top: 0, room_intro: '', room_features: '' })
  assert.equal(store.records[0]?.is_top, 0)
  assert.equal(store.records[0]?.room_intro, '')
  assert.equal(store.records[0]?.room_features, '')
  assert.equal(store.records[0]?.sb, 100)
})

test('HTTP room contrast merges creator fields without an origin type and distinguishes omission from empty strings', () => {
  const store = useRoomListStore()
  store.records = [{ ...originalRoom(), origin_type: 4, creator_name: '小林', creator_avatar: '/lin.png' }]
  store.applyContrastPatch({ rid: 1, status: 1, creator_name: '新昵称' })
  assert.equal(store.records[0]?.creator_name, '新昵称')
  assert.equal(store.records[0]?.creator_avatar, '/lin.png')
  assert.equal(store.records[0]?.origin_type, 4)
  store.applyContrastPatch({ rid: 1, status: 1, creator_avatar: undefined })
  assert.equal(store.records[0]?.creator_avatar, '/lin.png')
  store.applyContrastPatch({ rid: 1, status: 1, creator_name: '', creator_avatar: '' })
  assert.equal(store.records[0]?.creator_name, '')
  assert.equal(store.records[0]?.creator_avatar, '')
})

test('full detail and legacy WebSocket room records preserve omitted creator data and apply explicit changes', () => {
  const store = useRoomListStore()
  store.upsertRoomRecordInternal({ ...originalRoom(), origin_type: 4, creator_name: '小林', creator_avatar: '/lin.png' })
  store.upsertRoomRecordInternal({ ...originalRoom(), creator_name: undefined, creator_avatar: undefined })
  assert.equal(store.records[0]?.creator_name, '小林')
  assert.equal(store.records[0]?.creator_avatar, '/lin.png')
  store.persistRoomListCache = () => {}
  store.applyRoomUpdateChange({ changeType: 2, sendTimestamp: 20, roomChange: {
    rid: 1, status: 1, empty_seat: 8, hand_num: 0, users: [], relate_club_ids: [], relate_tribe_club_list: [],
  } })
  assert.equal(store.records[0]?.creator_name, '小林')
  assert.equal(store.records[0]?.creator_avatar, '/lin.png')
  store.upsertRoomRecordInternal({ ...originalRoom(), creator_name: '新昵称', creator_avatar: '/new.png' })
  assert.equal(store.records[0]?.creator_name, '新昵称')
  assert.equal(store.records[0]?.creator_avatar, '/new.png')
  store.upsertRoomRecordInternal({ ...originalRoom(), creator_name: '', creator_avatar: '' })
  assert.equal(store.records[0]?.creator_name, '')
  assert.equal(store.records[0]?.creator_avatar, '')
})

test('room WebSocket update clears new fields and persists the updated cache', () => {
  const store = useRoomListStore()
  let saved = false
  store.persistRoomListCache = () => {
    saved = true
  }
  store.records = [originalRoom()]
  store.applyRoomUpdateChange({
    changeType: 2,
    sendTimestamp: 20,
    roomChange: {
      rid: 1,
      status: 1,
      empty_seat: 8,
      hand_num: 0,
      users: [],
      relate_club_ids: [],
      relate_tribe_club_list: [],
      is_top: 0,
      room_intro: '',
      room_features: '',
    },
  })
  assert.equal(store.records[0]?.is_top, 0)
  assert.equal(store.records[0]?.room_intro, '')
  assert.equal(store.records[0]?.room_features, '')
  assert.equal(saved, true)
})

test('MTT WebSocket update clears only C artwork and recommendation, and persists them', () => {
  const store = useMttListStore()
  let saved = false
  store.persistMttListCache = () => {
    saved = true
  }
  store.records = [
    { match_id: 1, status: 0, is_top: 1, mtt_banner_url_c: 'c.png', mtt_banner_url: 'ab.png' },
  ]
  state.mtt = {
    changeType: 2,
    sendTimestamp: 20,
    mttChange: {
      match_id: 1,
      status: 0,
      participants: 2,
      series_id: 3,
      pinned_time: 0,
      is_top: 0,
      mtt_banner_url_c: '',
    },
  }
  store.applyUserMttChangeNotify(new ArrayBuffer(0))
  assert.equal(store.records[0]?.is_top, 0)
  assert.equal(store.records[0]?.mtt_banner_url_c, '')
  assert.equal(store.records[0]?.mtt_banner_url, 'ab.png')
  assert.equal(store.records[0]?.participants, 2)
  assert.equal(saved, true)
})

test('MTT WebSocket ADD preserves hunter_on and hunter_bonus including 0 and 100', () => {
  const store = useMttListStore()
  store.persistMttListCache = () => {}
  store.records = []
  state.mtt = {
    changeType: 1,
    sendTimestamp: 100,
    mtt: {
      is_top: 0,
      gold_type: 1,
      match_id: 501,
      start_time: 1700000000,
      status: 0,
      upblind_interval: 300,
      apply_fee_pool: 100,
      prize_base_pool: 1000,
      name: 'Snowball Hunter',
      game_type: 0,
      poker_type: 0,
      hunter_on: 1,
      hunter_bonus: 0,
      participants: 0,
      apply_start_time: 0,
      max_delay_apply_bl: 0,
      rebuy_times: 0,
      addon_begin_bl: 0,
      addon_end_bl: 0,
      prize_type: 0,
      anti_cheat_type: 0,
      mtt_banner_url: '',
      game_icon: '',
      origin_type: 2,
      series_id: 1,
      pinned_time: 0,
      limit_participants: 0,
      create_time: 0,
      relate_club_ids: [],
      relate_tribe_club_list: [],
    },
  }
  store.applyUserMttChangeNotify(new ArrayBuffer(0))
  assert.equal(store.records[0]?.hunter_on, 1)
  assert.equal(store.records[0]?.hunter_bonus, 0)

  state.mtt = {
    ...state.mtt,
    sendTimestamp: 101,
    mtt: { ...state.mtt.mtt, match_id: 502, hunter_on: 1, hunter_bonus: 100 },
  }
  store.applyUserMttChangeNotify(new ArrayBuffer(0))
  assert.equal(store.records[1]?.hunter_on, 1)
  assert.equal(store.records[1]?.hunter_bonus, 100)
})

test('a registration refresh reads the list API without waiting for 151 or a detail page', async () => {
  const store = useMttListStore()
  store.records = [{ match_id: 1, mtt_buy: 1, participants: 0, name: 'match' }, { match_id: 2, participants: 9 }]
  state.matchRequests = []
  state.matchResponder = null
  state.matchResponse = { code: 0, data: { mtt_change_list: [{ match_id: 1, participants: 5, mtt_buy: 1 }] } }
  assert.equal(await store.refreshMttRecord(1), true)
  assert.deepEqual(state.matchRequests, [{ mtt_ids: [1], sng_ids: [], room_type: 0 }])
  assert.equal(store.records[0]?.participants, 5)
  assert.equal(store.records[0]?.mtt_buy, 1)
  assert.equal(store.records[0]?.name, 'match')
  assert.equal(store.records[1]?.participants, 9)

  store.setMttRegistered(1, false)
  state.matchResponse = { code: 0, data: { mtt_change_list: [{ match_id: 1, participants: 0, mtt_buy: 0 }] } }
  await store.refreshMttRecord(1)
  assert.equal(store.records[0]?.participants, 0)
  assert.equal(store.records[0]?.mtt_buy, 0)
})

test('single-match refresh preserves fields omitted by a partial response', async () => {
  const store = useMttListStore()
  store.records = [{ match_id: 1, participants: 0, mtt_buy: 1, name: 'match', status: 0 }]
  state.matchRequests = []
  state.matchResponder = null
  state.matchResponse = { code: 0, data: { mtt_change_list: [{ match_id: 1, participants: 1 }] } }
  await store.refreshMttRecord(1)
  assert.deepEqual(state.matchRequests, [{ mtt_ids: [1], sng_ids: [], room_type: 0 }])
  assert.equal(store.records[0]?.participants, 1)
  assert.equal(store.records[0]?.mtt_buy, 1)
  state.matchResponse = { code: 0, data: { mtt_change_list: [{ match_id: 1, mtt_buy: 0 }] } }
  await store.refreshMttRecord(1)
  assert.equal(store.records[0]?.participants, 1)
  assert.equal(store.records[0]?.mtt_buy, 0)
})

test('a delayed HTTP response cannot overwrite a newer participant notification', async () => {
  const store = useMttListStore()
  store.records = [{ match_id: 1, status: 0, participants: 0 }]
  let finish
  state.matchResponder = () => new Promise((resolve) => { finish = resolve })
  const refresh = store.refreshMttRecord(1)
  state.mtt = { changeType: 2, sendTimestamp: 200, mttChange: { match_id: 1, status: 0, participants: 8 } }
  store.applyUserMttChangeNotify(new ArrayBuffer(0))
  finish({ code: 0, data: { mtt_list: [{ match_id: 1, status: 0, participants: 0 }] } })
  await refresh
  assert.equal(store.records[0]?.participants, 8)
  state.matchResponder = null
})

test('table hides room/MTT writes including a pending timer, then commits only the latest changed room', async () => {
  const rooms = useRoomListStore()
  const mtt = useMttListStore()
  const wait = () => new Promise(resolve => setTimeout(resolve, 280))
  const update = (hand: number) => rooms.applyRoomUpdateChange({
    sendTimestamp: hand, changeType: 2, roomChange: {rid:1,status:1,hand_num:hand,users:[]},
  })
  state.lobbyRooms = [{rid:1,status:1},{rid:2,status:1}]
  try {
    await rooms.bootstrapRoomList()
    state.lobbyRooms = null
    assert.equal(state.commits.at(-1)[1].length, 2)
    state.commits.length = state.matches.length = 0
    update(1)
    pauseLobbyStorage(true)
    await wait()
    update(2)
    update(3)
    mtt.records = [{match_id:1}]
    mtt.persistMttListCache()
    mtt.records = [{match_id:2}]
    mtt.persistMttListCache()
    await wait()
    assert.equal(rooms.records[0].hand_num, 3)
    assert.equal(state.commits.length + state.matches.length, 0)
    pauseLobbyStorage(false)
    await wait()
    assert.deepEqual(state.commits, [['user_1', [['1',3]]]])
    assert.equal(state.matches.length, 1)
    assert.equal(state.matches[0].records[0].match_id, 2)
    update(3)
    await wait()
    assert.equal(state.commits.length, 1)
    pauseLobbyStorage(true)
    update(4)
    mtt.persistMttListCache()
    rooms.clearRoomList()
    mtt.clearMttList()
    state.session.loginUserId = '2'
    pauseLobbyStorage(false)
    await wait()
    assert.equal(state.commits.length, 1)
    assert.equal(state.matches.length, 1)
  } finally {
    state.session.loginUserId = '1'
    rooms.clearRoomList()
    mtt.clearMttList()
    pauseLobbyStorage(false)
  }
})

test('a participant response from the previous account is discarded', async () => {
  const store = useMttListStore()
  store.records = [{ match_id: 1, participants: 0 }]
  let finish
  state.matchResponder = () => new Promise((resolve) => { finish = resolve })
  const refresh = store.refreshMttRecord(1)
  state.session.loginUserId = '2'
  finish({ code: 0, data: { mtt_list: [{ match_id: 1, participants: 6 }] } })
  assert.equal(await refresh, false)
  assert.equal(store.records[0]?.participants, 0)
  state.session.loginUserId = '1'
  state.matchResponder = null
})
