import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
const mockUrl = moduleUrl(`
  export const state = {
    calls: [], synced: '', serverClubs: [],
    defaultResponse: async () => ({ club_id: 97 }),
    joinResponse: async () => ({ code: 0 }),
    clubResponse: async () => state.serverClubs,
  };
  export const game = {
    sessionToken: '', isGuestAccount: false, loginUserId: '', loginAccount: 'player',
    shouldSyncIdentity: token => token !== state.synced,
    setLoginUser(user) { this.loginUserId = user.userId },
    markIdentitySynced: token => { state.synced = token },
  };
  export const user = {
    clubList: [], channelDefaultClub: null, currentClubId: '',
    setClubList(clubs) {
      this.clubList = clubs;
      this.currentClubId = clubs.some(club => Number(club.club_id) === 97) ? '97' : '';
    },
    async ensureChannelDefaultClub() {
      state.calls.push({ type: 'default' });
      const club = await state.defaultResponse();
      this.channelDefaultClub = club;
      return club;
    },
  };
  export const pinia = {};
  export const useGameStore = () => game;
  export const useUserInfoStore = () => user;
  export const useAppConfigStore = () => ({
    privateUcChargeConfig: [], restorePublicConfigCache: async () => {},
    ensureFreshGlobalConfig: async () => false,
  });
  export async function postOrgClubJoinApi(payload, token) {
    state.calls.push({ type: 'join', payload, token });
    return state.joinResponse();
  }
  export async function postOrgClubDefaultApi(payload) {
    state.calls.push({ type: 'official-default', payload });
    return { code: 0, data: { club: await state.defaultResponse() } };
  }
  export async function getUserClubApi(token = game.sessionToken) {
    state.calls.push({ type: 'clubs', token });
    const clubs = await state.clubResponse();
    if (token === game.sessionToken) user.setClubList(clubs);
    return { code: 0, data: clubs };
  }
  export const getUserInfoApi = async () => ({ user: { p_u_id: 'player-id', nickname: 'Player' } });
  export const postDiamondConfigApi = async () => ({ code: 0 });
  export const postPrivateUcConfigApi = async () => ({ code: 0 });
  export const readClubListCache = async () => [];
  export const localStore = { getItem: (_key, fallback) => fallback, setItem() {}, removeItem() {} };
  export const isH5OnlyDevMode = () => true;
  export const setLocale = () => {};
  export const ensureMultiLanguageTemplateLoaded = async () => {};
  export const forwardDiamondConfigToCocos = () => {};
  export const forwardGlobalConfigToCocos = () => {};
  export const forwardPrivateUcChargeConfigToCocos = () => {};
  export const forwardUserClubToCocos = () => {};
`)
const aliases = new Map([
  ['@/session/temporaryClubInvitation', new URL('../src/session/temporaryClubInvitation.ts', import.meta.url).href],
  ['@/session/loginSession', moduleUrl('export default { EnsureWS: async () => {} };')],
  ['@/utils/channelPackage', new URL('../src/utils/channelPackage.ts', import.meta.url).href],
  ['@/utils/telegramStartParam', new URL('../src/utils/telegramStartParam.ts', import.meta.url).href],
  ['@/utils/appConfig', moduleUrl('export const appConfig = { channelMainDomain: "" };')],
  ['@/utils/channelHost', new URL('../src/utils/channelHost.ts', import.meta.url).href],
  ['@/utils/playerInvitation', new URL('../src/utils/playerInvitation.ts', import.meta.url).href],
  ['@/constants/storageKey', moduleUrl('export default {};')],
])
for (const name of [
  'api/org', 'api/user', 'api/config', 'stores/game', 'stores/userInfo', 'stores/pinia',
  'stores/appConfig', 'utils/localStore', 'utils/h5OnlyDev', 'utils/userClubListCache',
  'utils/multiLanguageTemplate', 'bridge/sync/h5BusinessSync', 'i18n',
]) aliases.set(`@/${name}`, mockUrl)
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@/utils/entryLocation') {
      return { url: new URL('./fixtures/entryLocation.ts', import.meta.url).href, shortCircuit: true }
    }
    const url = aliases.get(specifier)
    return url ? { url, shortCircuit: true } : nextResolve(specifier, context)
  },
})
const { ensureTemporaryInvitedClubMembership: ensureMembership } =
  await import('../src/session/temporaryClubInvitation.ts')
const { syncPostAuthData } = await import('../src/session/postAuthSync.ts')
const { game, user, state } = await import(mockUrl)
const { configurePlatformDomains } = await import('../src/utils/channelPackage.ts')
hooks.deregister()

const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
let account = 0
test.beforeEach(() => {
  configurePlatformDomains({
    plat_domain_main_info: { data: [{ domain: 'main.example.com', domain_type: 2, status: 'active' }] },
    plat_domain_qrcode_info: { data: [] },
  })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: new URL('https://invite.awanptest.com/?invite_code=ClubCode#/home') },
  })
  Object.assign(game, { sessionToken: `test-account-${++account}`, isGuestAccount: false, loginUserId: '' })
  Object.assign(user, { clubList: [], channelDefaultClub: null, currentClubId: '' })
  Object.assign(state, {
    calls: [], synced: '', serverClubs: [],
    defaultResponse: async () => ({ club_id: 97 }),
    joinResponse: async () => ({ code: 0 }),
    clubResponse: async () => state.serverClubs,
  })
})
test.after(() => {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
  else Reflect.deleteProperty(globalThis, 'window')
})
const joins = () => state.calls.filter((call: { type: string }) => call.type === 'join')
const clubReads = () => state.calls.filter((call: { type: string }) => call.type === 'clubs')

test('post-auth sync checks real membership before applying and refreshes the server result', async () => {
  state.joinResponse = async () => {
    state.serverClubs = [{ club_id: 97 }]
    return { code: 0 }
  }
  const result = await syncPostAuthData()
  assert.equal(result.userClubSynced, true)
  assert.equal(result.userInfoSynced, true)
  assert.equal(clubReads().length, 2)
  assert.deepEqual(joins(), [{ type: 'join', payload: { club_id: 97 }, token: game.sessionToken }])
  assert.equal(user.currentClubId, '97')
})

test('an existing member is never sent another application', async () => {
  state.serverClubs = [{ club_id: 97 }]
  await syncPostAuthData()
  assert.equal(joins().length, 0)
  assert.equal(clubReads().length, 1)
})

test('a pending approval stays outside the joined list and is not submitted again', async () => {
  await syncPostAuthData()
  assert.equal(joins().length, 1)
  assert.deepEqual(user.clubList, [])
  assert.equal(user.currentClubId, '')
  await syncPostAuthData()
  assert.equal(joins().length, 1)
  assert.equal(state.synced, game.sessionToken)
})

test('concurrent callers share a single application and membership refresh', async () => {
  await Promise.all([ensureMembership(game.sessionToken), ensureMembership(game.sessionToken)])
  assert.equal(joins().length, 1)
  assert.equal(clubReads().length, 1)
})

test('a failed application can retry after identity has already synchronized', async (t) => {
  t.mock.method(console, 'warn', () => {})
  state.joinResponse = async () => ({ code: 1, message: 'temporary failure' })
  const first = await syncPostAuthData()
  assert.equal(first.userInfoSynced, true)
  assert.equal(state.synced, game.sessionToken)
  state.joinResponse = async () => ({ code: 0 })
  await syncPostAuthData()
  assert.equal(joins().length, 2)
})

test('an accepted application is not repeated if refreshing membership fails', async () => {
  state.clubResponse = async () => { throw new Error('read unavailable') }
  await assert.rejects(ensureMembership(game.sessionToken), /read unavailable/)
  state.clubResponse = async () => []
  await ensureMembership(game.sessionToken)
  assert.equal(joins().length, 1)
})

for (const href of [
  'https://invite.awanptest.com/#/home',
  'https://invite.awanptest.com/#/?i=AgentCode',
  'https://main.example.com/?invite_code=ClubCode#/home',
  'https://custom.example.com/?invite_code=ClubCode#/home',
  'https://ClubCode.invite.awanptest.com/#/home',
]) {
  test(`automatic membership is limited to the explicit temporary main-host invite: ${href}`, async () => {
    window.location.href = href
    await ensureMembership(game.sessionToken)
    assert.deepEqual(state.calls, [])
  })
}

test('guests and superseded accounts cannot send membership requests', async () => {
  game.isGuestAccount = true
  await ensureMembership(game.sessionToken)
  game.isGuestAccount = false
  await ensureMembership('superseded-account')
  assert.deepEqual(state.calls, [])
})

test('an unavailable club lookup cannot apply using a stale club ID', async () => {
  user.channelDefaultClub = { club_id: 98 }
  state.defaultResponse = async () => null
  await ensureMembership(game.sessionToken)
  assert.equal(joins().length, 0)
})

test('changing invitation or account while the club lookup is pending cancels the old application', async () => {
  for (const change of ['invitation', 'account']) {
    window.location.href = 'https://invite.awanptest.com/?invite_code=ClubCode#/home'
    const token = game.sessionToken
    let resolveClub!: (club: object) => void
    state.defaultResponse = () => new Promise((resolve) => { resolveClub = resolve })
    const pending = ensureMembership(token)
    if (change === 'invitation') window.location.search = '?invite_code=OtherClub'
    else game.sessionToken = 'different-account'
    resolveClub({ club_id: 97 })
    await pending
  }
  assert.equal(joins().length, 0)
})

test('a late application response cannot refresh or mutate the replacement account', async () => {
  const token = game.sessionToken
  let resolveJoin!: (response: object) => void
  state.joinResponse = () => new Promise((resolve) => { resolveJoin = resolve })
  const pending = ensureMembership(token)
  await new Promise<void>((resolve) => setImmediate(resolve))
  game.sessionToken = 'replacement-account'
  resolveJoin({ code: 0 })
  await pending
  assert.equal(clubReads().length, 0)
  assert.equal(user.currentClubId, '')
  assert.equal(joins()[0].token, token)
})

for (const host of ['main.example.com', 'invite.awanptest.com']) {
  test(`official club invitation auto-joins without replacing channel settings: ${host}`, async () => {
    window.location.href = `https://${host}/?invite_code=ClubCode#/home?channel=BrandB`
    user.channelDefaultClub = { club_id: 98, h5_menu: 3 }
    state.joinResponse = async () => {
      state.serverClubs = [{ club_id: 97 }]
      return { code: 0 }
    }
    await syncPostAuthData()
    assert.deepEqual(state.calls.find(call => call.type === 'official-default')?.payload, { invite_code: 'ClubCode' })
    assert.deepEqual(joins(), [{ type: 'join', payload: { club_id: 97 }, token: game.sessionToken }])
    assert.equal(state.calls.some(call => call.type === 'default'), false)
    assert.deepEqual(user.channelDefaultClub, { club_id: 98, h5_menu: 3 })
    await syncPostAuthData()
    assert.equal(joins().length, 1)
  })
}

test('a late official club lookup cannot join after switching partner or account', async () => {
  for (const changed of ['partner', 'account']) {
    window.location.href = 'https://main.example.com/?invite_code=ClubCode#/home?channel=BrandA'
    const token = game.sessionToken
    let finish!: (club: object) => void
    state.defaultResponse = () => new Promise(resolve => { finish = resolve })
    const pending = ensureMembership(token)
    if (changed === 'partner') window.location.hash = '/home?channel=BrandB'
    else game.sessionToken = 'replacement-account'
    finish({ club_id: 97 })
    await pending
  }
  assert.equal(joins().length, 0)
})
