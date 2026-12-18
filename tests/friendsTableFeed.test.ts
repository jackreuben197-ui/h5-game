import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { effectScope } from 'vue'
import type { RoomRecord } from '../src/api/models/roomcenter.ts'

const fixture = `data:text/javascript,${encodeURIComponent(`
  import { reactive } from ${JSON.stringify(import.meta.resolve('vue'))};
  export const state = reactive({
    game: { isRealUser: false, loginUserId: '1', sessionToken: 'token' },
    rooms: { records: [], bootstrapRoomList: async () => {} },
    user: { clubList: [{ club_id: 10, tribe_id: 100 }, { club_id: 20, tribe_id: 200 }], currentClub: { club_id: 10 }, channelDefaultClub: null },
    app: { globalConfig: {}, clubDisplayPlatformMtt: true },
    mtts: { records: [], mttIdMetaMap: {} },
  });
  export const pending = [];
  export const postRoomcenterFriendRoomsApi = payload => new Promise(resolve => pending.push({ payload, resolve }));
  export const useGameStore = () => state.game;
  export const useRoomListStore = () => state.rooms;
  export const useUserInfoStore = () => state.user;
  export const useAppConfigStore = () => state.app;
  export const useMttListStore = () => state.mtts;
  export const isChannelPackageHost = () => false;
  export const usePlatformDiamondVisibility = () => ({ value: undefined });
  export const getLocale = () => 'en';
  export const toIntlLocale = () => 'en-US';
`)}`
const files = [
  'utils/roomVisibility', 'utils/roomListSort', 'utils/time', 'utils/mttVisibility', 'utils/lobbyDisplayFields',
  'composables/useLobbyFeed', 'features/friendsTable/feed',
]
const aliases = new Map(files.map(path => [`@/${path}`, new URL(`../src/${path}.ts`, import.meta.url).href]))
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier.startsWith('@/')) return { url: aliases.get(specifier) ?? fixture, shortCircuit: true }
  return nextResolve(specifier, context)
} })
const { useFriendsTableFeed } = await import('../src/composables/useFriendsTableFeed.ts')
const { activeFriendsTableRooms, mergeFriendsTableRooms, filterClubFriendsTableRooms } = await import('../src/features/friendsTable/feed.ts')
const { state, pending } = await import(fixture)
hooks.deregister()

function room(rid: number, origin_type: number, extra = {}): RoomRecord {
  return { rid, origin_type, game_type: 0, poker_type: 0, sb: 100, ...extra }
}
test.beforeEach(() => {
  state.game.isRealUser = false
  state.game.loginUserId = '1'
  state.user.clubList = [{ club_id: 10, tribe_id: 100 }, { club_id: 20, tribe_id: 200 }]
  state.rooms.records = []
  pending.length = 0
})

test('friends page includes friend rooms and both club table types with membership changes applied immediately', () => {
  state.game.isRealUser = true
  state.rooms.records = [
    room(1, 1), room(2, 2, { relate_tribe_club_list: [{ tribe_id: 100, club_ids: [0] }] }),
    room(3, 3, { relate_club_ids: [10], share_table: 1 }),
    room(4, 3, { relate_club_ids: [20], share_table: 2 }), room(5, 4),
    room(6, 3, { relate_club_ids: [999] }), room(7, 3, { relate_club_ids: [0] }),
  ]
  const scope = effectScope()
  const feed = scope.run(() => useFriendsTableFeed())!
  assert.deepEqual(feed.visibleRooms.value.map(room => room.rid), [7, 5, 4, 3])
  assert.equal(feed.resolveRoomClub(state.rooms.records[3])?.club_id, 20)
  state.user.clubList.splice(1, 1)
  assert.deepEqual(feed.visibleRooms.value.map(room => room.rid), [7, 5, 3])
  state.user.clubList = []
  assert.deepEqual(feed.visibleRooms.value.map(room => room.rid), [5])
  state.game.isRealUser = false
  assert.deepEqual(feed.visibleRooms.value, [])
  scope.stop()
})

test('official B includes visible alliance tables and resolves a club with access for entry', () => {
  state.game.isRealUser = true
  const allianceRoom = room(2, 2, { share_table: 2, relate_tribe_club_list: [{ tribe_id: 200, club_ids: [20] }] })
  state.rooms.records = [room(1, 1), allianceRoom, room(3, 4, { private_room: 1 })]
  const scope = effectScope()
  const feed = scope.run(() => useFriendsTableFeed({ includeUnionRooms: true }))!
  assert.deepEqual(feed.visibleRooms.value.map(room => room.rid), [3, 2])
  assert.equal(feed.resolveRoomClub(allianceRoom)?.club_id, 20)
  state.user.clubList.splice(1, 1)
  assert.deepEqual(feed.visibleRooms.value.map(room => room.rid), [3])
  assert.equal(feed.resolveRoomClub(allianceRoom), null)
  scope.stop()
})

test('merging API and WS rooms deduplicates numeric/string IDs, preserves participation and excludes other origins', () => {
  const merged = mergeFriendsTableRooms(
    [{ rid: 9, name: 'Old', participation_status: 1 }, { rid: 0 }, { rid: 8, origin_type: 1 }],
    [room(9, 4, { rid: '9', name: 'Live', participation_status: 0 }), room(8, 1)],
    [room(7, 3, { share_table: 1 }), room(6, 3, { share_table: 2 }), room(5, 2), room(4, 1)],
  )
  assert.deepEqual(merged.map(room => String(room.rid)), ['9', '7', '6', '5'])
  assert.equal(merged[0]?.name, 'Live')
  assert.equal(merged[0]?.participation_status, 1)
  assert.equal(merged[0]?.origin_type, 4)
})

test('live records without creator fields preserve the name and avatar from the friend-room API', () => {
  for (const fields of [{}, { creator_name: undefined, creator_avatar: undefined }]) {
    const merged = mergeFriendsTableRooms(
      [{ rid: 9, creator_name: '小林', creator_avatar: '/lin.png' }],
      [room(9, 4, fields)],
      [],
    )
    assert.equal(merged[0]?.creator_name, '小林')
    assert.equal(merged[0]?.creator_avatar, '/lin.png')
  }
})

test('server creator updates and explicit clears replace old friend-room fields by room ID', () => {
  for (const fields of [{ creator_name: '新昵称', creator_avatar: '/new.png' }, { creator_name: '', creator_avatar: '' }]) {
    const merged = mergeFriendsTableRooms(
      [{ rid: 9, creator_name: '旧昵称', creator_avatar: '/old.png' }],
      [room(9, 4, fields)],
      [],
    )
    assert.equal(merged[0]?.creator_name, fields.creator_name)
    assert.equal(merged[0]?.creator_avatar, fields.creator_avatar)
  }
})

test('account changes and disposal discard late friend-room responses without clearing the active request state', async () => {
  state.game.isRealUser = true
  const scope = effectScope()
  const feed = scope.run(() => useFriendsTableFeed())!
  assert.equal(pending.length, 1)
  state.game.loginUserId = '2'
  assert.equal(pending.length, 2)
  pending[0].resolve({ code: 0, data: { records: [{ rid: 1 }] } })
  await Promise.resolve()
  assert.deepEqual(feed.visibleRooms.value, [])
  assert.equal(feed.loading.value, true)
  pending[1].resolve({ code: 0, data: { records: [{ rid: 2 }] } })
  await Promise.resolve()
  assert.deepEqual(feed.visibleRooms.value.map(room => room.rid), [2])
  assert.equal(feed.loading.value, false)
  const refresh = feed.refresh()
  scope.stop()
  pending[2].resolve({ code: 0, data: { records: [{ rid: 3 }] } })
  await refresh
  assert.deepEqual(feed.visibleRooms.value.map(room => room.rid), [2])
})

test('club tabs include two of each club and alliance table type that the club can see', () => {
  const records = [
    room(1, 4), room(2, 4, { private_room: 1 }),
    room(3, 3, { relate_club_ids: [10], share_table: 1 }),
    room(4, 3, { relate_club_ids: [10], share_table: 1 }),
    room(5, 3, { relate_club_ids: [10, 20], share_table: 2, private_room: 1 }),
    room(6, 3, { relate_club_ids: [0], share_table: 2 }),
    room(7, 2, { share_table: 1, relate_tribe_club_list: [{ tribe_id: 100, club_ids: [0] }] }),
    room(8, 2, { share_table: 1, relate_tribe_club_list: [{ tribe_id: 100, club_ids: [10] }] }),
    room(9, 2, { share_table: 2, relate_tribe_club_list: [{ tribe_id: 100, club_ids: [10] }] }),
    room(10, 2, { share_table: 2, relate_tribe_club_list: [{ tribe_id: 100, club_ids: [10] }] }),
    room(11, 2, { share_table: 2, relate_tribe_club_list: [{ tribe_id: 100, club_ids: [20] }] }),
    room(12, 2, { share_table: 1, relate_tribe_club_list: [{ tribe_id: 200, club_ids: [10] }] }),
  ]
  assert.deepEqual(filterClubFriendsTableRooms(records, { club_id: 10, tribe_id: 100 }).map(room => room.rid), [3, 4, 5, 6, 7, 8, 9, 10])
  assert.deepEqual(filterClubFriendsTableRooms(records, { club_id: 20, tribe_id: 100 }).map(room => room.rid), [5, 6, 7, 11])
  assert.deepEqual(filterClubFriendsTableRooms(records, { club_id: 10 }).map(room => room.rid), [3, 4, 5, 6])
  assert.deepEqual(filterClubFriendsTableRooms(records, { club_id: 0, tribe_id: 100 }), [])
})

test('lobby alliance and wallet club tables are excluded while dating tables remain in friend lists', () => {
  const link = { tribe_id: 200, lobby_wallet_tribe_id: 100, lobby_wallet_club_id: 48 }
  const relation = [{ tribe_id: 100, club_ids: [10] }, { tribe_id: 200, club_ids: [20] }]
  const rooms = [
    room(1, 2, { tribe_id: '100', share_table: 1, relate_tribe_club_list: relation }),
    room(2, 2, { tribe_id: 100, share_table: 2, relate_tribe_club_list: relation }),
    room(3, 3, { club_id: '48', share_table: 1, relate_club_ids: [0] }),
    room(4, 3, { club_id: 48, share_table: 2, relate_club_ids: [10] }),
    room(5, 3, { club_id: 49, tribe_id: 100, relate_club_ids: [10, 48] }),
    room(6, 2, { tribe_id: 200, relate_tribe_club_list: relation }),
    room(7, 4, { club_id: 48, tribe_id: 100, private_room: 1 }),
  ]
  assert.deepEqual(activeFriendsTableRooms(rooms), rooms)
  const active = activeFriendsTableRooms(rooms, link)
  assert.deepEqual(active.map(room => room.rid), [5, 6, 7])
  assert.deepEqual(filterClubFriendsTableRooms(active, { club_id: 10, tribe_id: 100 }).map(room => room.rid), [5, 6])
})

test('closed rooms and unsupported games do not appear in the list or inflate club counts', () => {
  const records = activeFriendsTableRooms([
    room(1, 3, { relate_club_ids: [10], status: 1 }),
    room(2, 3, { relate_club_ids: [10], status: 2 }),
    room(3, 3, { relate_club_ids: [10], status: 3 }),
    room(4, 3, { relate_club_ids: [10], status: 4 }),
    room(5, 3, { relate_club_ids: [10], status: 5 }),
    room(6, 3, { relate_club_ids: [10], game_type: 5 }),
    room(7, 4),
  ])
  assert.deepEqual(records.map(room => room.rid), [1, 2, 4, 7])
  assert.equal(filterClubFriendsTableRooms(records, { club_id: 10 }).length, 3)
})
