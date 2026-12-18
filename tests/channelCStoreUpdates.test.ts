import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { normalizeOfficialLink } from '../src/features/officialLink/config.ts'

const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
const stubUrl = moduleUrl(`
  export const state = { commits: [], matches: [], mtt: null, matchResponse: null, matchRequests: [], matchResponder: null, lobbyRequests: [], session: { loginUserId: '1', sessionToken: 'token', isRealUser: false, shouldSyncIdentity: () => false } };
  export const defineStore = (_id, options) => () => {
    if (typeof options === 'function') return options();
    const store = options.state();
    for (const [key, action] of Object.entries(options.actions)) store[key] = action.bind(store);
    return store;
  };
  export const useUserInfoStore = () => ({});
  export const isPrivateDomainMode = () => false;
  export const getRoomIdsApi = () => ({code:0,data:{records:[{rid:1},{rid:2}]}});
  export const getRoomsDetailApi = () => ({code:0,data:{records:[{rid:1,status:1},{rid:2,status:1}]}});
  export const postRoomcenterUserContrastRoomsApi = () => {};
  const lobbyIds = (mode, payload) => {
    if (!payload?.tribe_id) return;
    state.lobbyRequests.push([mode + '-ids', payload]);
    return { code: 0, data: { mtt_id_list: [{ match_id: 701 }] } };
  };
  const lobbyList = (mode, payload) => {
    state.lobbyRequests.push([mode + '-list', payload]);
    return { code: 0, data: { mtt_list: [{ match_id: 701 }] } };
  };
  export const getAllMttSngIdsApi = (payload) => lobbyIds('user', payload);
  export const getGuestAllMttSngIdsApi = (payload) => lobbyIds('guest', payload);
  export const postRoomCenterUserMatchListApi = async (payload) => {
    if (payload?.tribe_id) return lobbyList('user', payload);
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
const { state } = await import(stubUrl)
const { pauseLobbyStorage } = await import('../src/utils/lobbyStorage.ts')
hooks.deregister()

const walletLink = normalizeOfficialLink({
  version: 'B', tribe_id: 73, club_id: 49,
  lobby_wallet_tribe_id: 35, lobby_wallet_club_id: 48, lobby_wallet_club_random_id: 908776,
})

test('ordinary official club binding does not activate a lobby wallet request', async () => {
  state.lobbyRequests.length = 0
  const lobby = useOfficialLobbyMttStore()
  const link = normalizeOfficialLink({ version: 'B', tribe_id: 73, club_id: 49 })
  await lobby.refresh(link)
  assert.equal(lobby.scopeKey(link), '')
  assert.deepEqual(state.lobbyRequests, [])
})

test('lobby guest requests only the wallet alliance regardless of the random ID or experience session', async () => {
  const previousToken = state.session.sessionToken
  try {
    for (const clubRid of [908776, 0]) {
      for (const sessionToken of ['', 'experience-token']) {
        state.lobbyRequests.length = 0
        state.session.sessionToken = sessionToken
        const lobby = useOfficialLobbyMttStore()
        await lobby.refresh({ ...walletLink, lobby_wallet_club_random_id: clubRid })
        assert.deepEqual(state.lobbyRequests, [
          ['guest-ids', { tribe_id: 35 }],
          ['guest-list', { tribe_id: 35, mtt_ids: [701], sng_ids: [], room_type: 0 }],
        ])
        assert.deepEqual(lobby.result.value?.records.map(({ match_id }) => match_id), [701])
      }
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
      ['user-list', { tribe_id: 35, mtt_ids: [701], sng_ids: [], room_type: 0 }],
    ])
  } finally {
    state.session.isRealUser = false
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
  try {
    await rooms.bootstrapRoomList()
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
