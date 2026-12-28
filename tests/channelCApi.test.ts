import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { withPlayerInviter } from '../src/utils/playerInvitation.ts'

const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
const stubUrl = moduleUrl(`
  export const state = { calls: [], data: null, pathData: null, game: { sessionToken: 'api-account', setGuestAccount() {} }, app: { officialLink: {} }, clubs: [], userInfo: null, beforeResponse: null };
  export default { async post(...args) { state.calls.push(args); await state.beforeResponse?.(); return { data: { code: 0, data: state.pathData ? state.pathData[args[0]] : state.data } }; } };
  export const forwardUserClubToCocos = () => {};
  export const forwardUserInfoToCocos = () => {};
  export const wsBalanceRevisions = { latest: 0, userGold: 0, userDiamonds: 0, clubGold: new Map() };
  export const useGameStore = () => state.game;
  export const useAppConfigStore = () => state.app;
  export const pinia = {};
  export const useUserInfoStore = () => ({ userInfo: state.userInfo, clubList: state.clubs, setUserInfo(data) { state.userInfo = data; }, setClubList(clubs) { state.clubs = clubs; } });
  export const writeClubListCache = () => {};
  export const isExperienceUserInfo = () => false;
`)
const aliases = new Map([
  ['@/api/org', new URL('../src/api/org.ts', import.meta.url).href],
  ['@/features/officialLink/config', new URL('../src/features/officialLink/config.ts', import.meta.url).href],
  ['@/utils/entryLocation', new URL('../src/utils/entryLocation.ts', import.meta.url).href],
  [
    '@/utils/lobbyDisplayFields',
    new URL('../src/utils/lobbyDisplayFields.ts', import.meta.url).href,
  ],
])
const stubbed = new Set([
  '@/api/http',
  '@/bridge/sync',
  '@/stores/game',
  '@/stores/appConfig',
  '@/stores/pinia',
  '@/stores/userInfo',
  '@/utils/userClubListCache',
  '@/session/experienceIdentity',
])
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const url = aliases.get(specifier) ?? (stubbed.has(specifier) ? stubUrl : null)
    return url ? { url, shortCircuit: true } : nextResolve(specifier, context)
  },
})
const misc = await import('../src/api/misc.ts')
const cmsext = await import('../src/api/cmsext.ts')
const user = await import('../src/api/user.ts')
const org = await import('../src/api/org.ts')
const { state, wsBalanceRevisions } = await import(stubUrl)
hooks.deregister()

test('official login and registration forward the active URL channel', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const location = { href: 'https://play.example.com/#/login?channel=Ab0123' }
  Object.defineProperty(globalThis, 'location', { configurable: true, value: location })
  try {
    state.calls = []
    state.data = { token: 'auth-fixture' }
    await user.loginApi({} as never)
    await user.loginV2Api({} as never)
    await user.postUserRegisterApi({} as never)
    await user.postUserInviteRegisterApi({} as never)
    assert.deepEqual(state.calls.map(([path, body]) => [path, body.official_channel]), [
      ['/user/login', 'Ab0123'],
      ['/user/login2', 'Ab0123'],
      ['/user/register', 'Ab0123'],
      ['/user/invite_register', 'Ab0123'],
    ])
    location.href = 'https://play.example.com/#/login'
    await user.loginV2Api({} as never)
    assert.deepEqual(state.calls.at(-1)?.[1], {})
  } finally {
    if (previous) Object.defineProperty(globalThis, 'location', previous)
    else Reflect.deleteProperty(globalThis, 'location')
  }
})

test('invited membership requests retain their captured account token and omit club headers when applying', async () => {
  state.calls = []
  state.data = []
  await org.postOrgClubJoinApi({ club_id: 97 }, 'api-account')
  await user.getUserClubApi('api-account')
  assert.equal(state.calls[0][0], '/org/club/user/join/apply')
  assert.deepEqual(state.calls[0][1], { club_id: 97 })
  assert.equal(state.calls[0][2].xClub, false)
  assert.equal(state.calls[0][2].authToken, 'api-account')
  assert.equal(state.calls[1][0], '/org/club/user_club')
  assert.equal(state.calls[1][2].authToken, 'api-account')
})

test('wallet club omitted by the member list is recovered only for its verified founder', async () => {
  const ordinaryClub = { club_id: 49, user_level: 1 }
  state.game.isRealUser = true
  try {
    for (const clubRid of [908776, 0]) {
      for (const userLevel of [1, 2, 3, 4, 5, undefined]) {
        state.calls = []
        state.app.officialLink = { lobby_wallet_club_id: 48, lobby_wallet_club_random_id: clubRid }
        const walletClub = { club_id: 48, random_id: 908776, user_level: userLevel }
        state.pathData = {
          '/org/club/user_club': [ordinaryClub],
          '/org/club/48': { random_id: 908776 },
          '/org/club/info': walletClub,
        }
        await user.getUserClubApi('api-account')
        assert.deepEqual(state.clubs, userLevel === 1 ? [ordinaryClub, walletClub] : [ordinaryClub])
        assert.deepEqual(state.calls.at(-1)?.slice(0, 2), ['/org/club/info', { club_random_id: 908776 }])
      }
    }
  } finally {
    state.game.isRealUser = false
    state.app.officialLink = {}
    state.pathData = null
  }
})

test('a delayed account snapshot preserves balances pushed while it was in flight', async () => {
  state.pathData = {
    '/user/info': { user: { gold: 100, diamonds: 79 } },
    '/org/club/user_club': [{ club_id: 49, user_gold: 100 }, { club_id: 50, user_gold: 900 }],
  }
  let respond!: () => void
  const responseReady = new Promise<void>((resolve) => { respond = resolve })
  state.beforeResponse = () => responseReady
  try {
    const profile = user.getUserInfoApi()
    const clubs = user.getUserClubApi()
    state.userInfo = { user: { gold: 500, goldLock: 10, diamonds: 11 } }
    state.clubs = [{ club_id: 49, user_gold: 500 }, { club_id: 50, user_gold: 13 }]
    wsBalanceRevisions.latest = 1
    wsBalanceRevisions.userGold = 1
    wsBalanceRevisions.clubGold.set(49, 1)
    respond()

    assert.deepEqual((await profile).user, { gold: 500, goldLock: 10, diamonds: 79 })
    await clubs
    assert.deepEqual(state.clubs, [{ club_id: 49, user_gold: 500 }, { club_id: 50, user_gold: 900 }])
  } finally {
    state.beforeResponse = null
    state.pathData = null
    state.userInfo = null
    state.clubs = []
  }
})

test('existing extension-service room APIs preserve nested responses and send new fields at the body root', async () => {
  state.calls = []
  state.data = { data: { id: 5, is_top: 0, room_intro: '', room_features: '' } }
  const payload = {
    name: 'real template',
    room_config: { sb: 100, is_top: 0, room_intro: '', room_features: '' },
  }
  const created = await cmsext.postOrgCreateTemplateApi(payload)
  await cmsext.postOrgUpdateTemplateApi({ ...payload, id: 5 })
  await cmsext.postOrgRoomClubCreateApi(payload)
  assert.deepEqual(created.data, state.data)
  assert.equal(created.data?.data?.is_top, 0)
  for (const [, body] of state.calls) {
    assert.equal(body.is_top, 0)
    assert.equal(body.room_intro, '')
    assert.equal(body.room_features, '')
    assert.deepEqual(body.room_config, { sb: 100 })
    assert.equal(body.name, 'real template')
  }
})

test('Banner lobby and Banner list call their separate existing endpoints with the shared H5 scene', async () => {
  state.calls = []
  state.data = { lobby: { image_url_c: 'c.png', display_scene: 1 } }
  const response = await misc.postMiscBannerLobbyApi({ club_id: 5, display_scene: 1 })
  await misc.postMiscBannerListApi({ club_id: 5, type: 1, display_scene: 1 })
  assert.equal(response.data?.lobby?.image_url_c, 'c.png')
  assert.deepEqual(
    state.calls.map((call: unknown[]) => call[0]),
    ['/misc/banner_lobby', '/misc/banner/list'],
  )
  assert.equal(state.calls[0][1].display_scene, 1)
  assert.equal(state.calls[1][1].display_scene, 1)
})

for (const { role, inviteCode, traceHash } of [
  { role: 'administrator', inviteCode: 'club-code', traceHash: '' },
  { role: 'agent', inviteCode: 'nvEDgGfw', traceHash: 'nvEDgGfw' },
  { role: 'player', inviteCode: 'club-code', traceHash: '' },
]) {
  test(`both registration endpoints retain ${role} invite_code and inviter_random_id`, async () => {
    state.calls = []
    const payload = withPlayerInviter(
      {
        email: 'player@example.com',
        password: 'hashed',
        invite_code: inviteCode,
        ...(traceHash ? { trace_hash: traceHash } : {}),
      },
      123456,
    )
    state.data = { token: 'registered-token' }
    const registered = await user.postUserRegisterApi(payload)
    assert.equal(registered.data?.token, 'registered-token')
    state.data = 'player@example.com'
    const invited = await user.postUserInviteRegisterApi(payload)
    assert.equal(invited.data, 'player@example.com')
    assert.equal(state.calls[0][0], '/user/register')
    assert.equal(state.calls[1][0], '/user/invite_register')
    for (const [, body] of state.calls) {
      assert.equal(body.inviter_random_id, 123456)
      assert.equal('random_id' in body, false)
      assert.equal(body.email, 'player@example.com')
      assert.equal(body.password, 'hashed')
      assert.equal(body.invite_code, inviteCode)
      assert.equal(body.trace_hash, traceHash || undefined)
    }
  })
}
