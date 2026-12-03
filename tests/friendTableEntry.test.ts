import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const fixture = `data:text/javascript,${encodeURIComponent(`
  export const state = { real: true, channel: false, requests: [], entered: [], saved: [], toasts: [], response: null, connect: null };
  export const game = { sessionToken: 'token', loginUserId: '12', loginNickname: 'Player', setLastEnterTable: payload => state.saved.push(payload) };
  export const useGameStore = () => game;
  export const useUserInfoStore = () => ({ channelDefaultClub: { club_id: 8, random_id: 800 } });
  export const requireRealUser = () => state.real;
  export const isChannelDiamondFreeMode = () => state.channel;
  export const postRoomcenterInvitationRoomApi = async payload => { state.requests.push(payload); return state.response; };
  export const enterTable = payload => state.entered.push(payload);
  export const showGameToast = message => state.toasts.push(message);
  export const t = key => key;
  export default { EnsureWS: async () => state.connect ? state.connect() : 19000 };
`)}`
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  return specifier.startsWith('@/')
    ? { url: fixture, shortCircuit: true }
    : nextResolve(specifier, context)
} })
const { useFriendTableEntry } = await import('../src/composables/useFriendTableEntry.ts')
const { state, game } = await import(fixture)
hooks.deregister()

test.beforeEach(() => {
  Object.assign(state, { real: true, channel: false, requests: [], entered: [], saved: [], toasts: [], connect: null,
    response: { code: 0, data: { data: { rid: 42, name: 'Friends', private_room: 0 } } } })
  game.sessionToken = 'token'
})

test('keeps leading zeroes and waits for the socket before emitting a single official friend-table entry', async () => {
  let connected!: () => void
  state.connect = () => new Promise<number>(resolve => { connected = () => resolve(19001) })
  const entry = useFriendTableEntry()
  const pending = entry.joinByInvitationCode('0012345')
  await Promise.resolve()
  assert.deepEqual(state.requests, [{ code: '0012345' }])
  assert.equal(entry.joinLoading.value, true)
  assert.equal(state.entered.length, 0)
  assert.equal(await entry.joinByInvitationCode('0012345'), false)
  assert.equal(state.requests.length, 1)
  connected()
  assert.equal(await pending, true)
  assert.equal(entry.joinLoading.value, false)
  assert.equal(state.entered.length, 1)
  assert.equal(state.entered[0].websocketPort, 19001)
  assert.equal(state.entered[0].roomId, '42')
  assert.equal(state.entered[0].clubId, 0)
  assert.equal(state.entered[0].clubRandomId, 0)
  assert.deepEqual(state.saved, state.entered)
})

test('manual invitation entry forwards the server creator name and avatar for another user unchanged', async () => {
  const room = { rid: 42, name: '周末朋友桌', origin_type: 4, private_room: 0, creator_name: '其他创建者', creator_avatar: '/other-creator.png' }
  state.response = { code: 0, data: { data: room } }
  const entry = useFriendTableEntry()
  assert.equal(await entry.joinByInvitationCode('0012345'), true)
  assert.deepEqual(state.requests, [{ code: '0012345' }])
  assert.equal(state.entered[0].userId, '12')
  assert.equal(state.entered[0].roomInfo, room)
  assert.equal(state.saved[0].roomInfo.creator_name, '其他创建者')
  assert.equal(state.saved[0].roomInfo.creator_avatar, '/other-creator.png')
})

test('rejects incomplete or nonnumeric invitations, guest accounts and missing sessions before requesting', async () => {
  const entry = useFriendTableEntry()
  for (const code of ['', '123456', '12345678', 'abc1234']) assert.equal(await entry.joinByInvitationCode(code), false)
  state.real = false
  assert.equal(await entry.joinByInvitationCode('1234567'), false)
  state.real = true
  game.sessionToken = ''
  assert.equal(await entry.joinByInvitationCode('1234567'), false)
  assert.equal(state.requests.length, 0)
  assert.equal(state.entered.length, 0)
})

test('invalid, private and event invitations retain the existing failure behavior without entering a table', async () => {
  const entry = useFriendTableEntry()
  for (const data of [{}, { data: { rid: 42, private_room: 1 } }, { mtt_data: { match_id: 8 } }, { data: { rid: 0 } }]) {
    state.response = { code: 0, data }
    assert.equal(await entry.joinByInvitationCode('1234567'), false)
    assert.equal(entry.joinLoading.value, false)
  }
  assert.equal(state.entered.length, 0)
  assert.equal(state.toasts.length, 4)
})

test('channel friend-table entry preserves its original club context and can retry a socket failure', async () => {
  state.channel = true
  state.connect = async () => { throw new Error('socket unavailable') }
  const entry = useFriendTableEntry()
  assert.equal(await entry.joinByInvitationCode('0000000'), false)
  assert.equal(entry.joinLoading.value, false)
  assert.equal(state.entered.length, 0)
  state.connect = null
  assert.equal(await entry.joinByInvitationCode('0000000'), true)
  assert.equal(state.entered[0].clubId, 8)
  assert.equal(state.entered[0].clubRandomId, 800)
})

test('entering a club table sends the matched membership and retains the friend-table default context', async () => {
  const entry = useFriendTableEntry()
  const room = { rid: 99, origin_type: 3, name: 'Club table' }
  await entry.enterFriendRoom(room, 99, { club_id: 20, random_id: 20020 })
  assert.equal(state.entered[0].clubId, 20)
  assert.equal(state.entered[0].clubRandomId, 20020)
  assert.equal(state.entered[0].from, 'h5-club-table')
  assert.equal(state.entered[0].roomInfo, room)
  await entry.enterFriendRoom({ rid: 100 }, 100)
  assert.equal(state.entered[1].clubId, 0)
  assert.equal(state.entered[1].from, 'h5-friends-table')
})
