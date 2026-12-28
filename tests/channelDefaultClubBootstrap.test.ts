import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { createPinia, setActivePinia } from 'pinia'

const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
const mockUrl = moduleUrl(`
  export const useGameStore = () => ({ isPartnerUser: false, isPartnerFeatureHidden: () => false });
  export const peekPartnerLaunchParams = () => null;
  export const isPartnerVersionD = () => false;
  export const state = {
    configRequests: [], defaultRequests: [], globalRequests: 0, cachedConfig: null,
    ios: true, safari: false, legacyActions: [],
    configResponse: async () => ({ code: 0, data: null }),
    globalResponse: async () => ({ code: 0, data: null }),
    defaultResponse: async () => ({ code: 0, data: { club: { club_id: 97 } } }),
  };
  export const ensureH5DownloadApp = async () => null;
  export const getCachedH5DownloadApp = () => null;
  export const useWebAppBranding = () => ({ prepareWebClip: async () => ({}) });
  export const installIosWebClip = async () => { state.legacyActions.push('webclip'); };
  export const isIos = () => state.ios;
  export const isIosNativeSafari = () => state.safari;
  export const isAndroid = () => !state.ios;
  export const isDesktopBrowser = () => false;
  export const isStandaloneDisplay = () => false;
  export const recordDebugEvent = () => {};
  export const t = key => key;
  export const showToast = () => { state.legacyActions.push('toast'); };
  export const showFailToast = () => { state.legacyActions.push('fail'); };
  export const showLoadingToast = () => ({ close() {} });
  export async function postBeforeLoginConfigApi(payload) {
    state.configRequests.push(payload);
    return state.configResponse();
  }
  export async function postGlobalConfigApi() {
    state.globalRequests++;
    return state.globalResponse();
  }
  export async function postOrgClubDefaultApi(payload) {
    state.defaultRequests.push(payload);
    return state.defaultResponse();
  }
  export const PUBLIC_STORE_APP_CONFIG = 'app_config';
  export const PUBLIC_STORE_DIAMOND_CONFIG = 'diamond_config';
  export const PUBLIC_STORE_UC_CONFIG = 'uc_config';
  export const PUBLIC_STORE_OFFICIAL_ACTIVITY = 'official_activity';
  export async function writePublicCache() {}
  export async function readPublicCache() { return null; }
  export async function readPublicCacheEntries(store) {
    return store === 'app_config' && state.cachedConfig
      ? Object.entries(state.cachedConfig).map(([key, value]) => ({ key, value }))
      : [];
  }
  export async function replacePublicCacheEntries() {}
  export const localStore = { getItem: (_key, fallback) => fallback, setItem() {}, removeItem() {} };
  export const dzpkPersistStorage = { getItem: () => null, setItem() {}, removeItem() {} };
`)
const aliases = new Map([
  [
    '@/features/officialLink/config',
    new URL('../src/features/officialLink/config.ts', import.meta.url).href,
  ],
  ['@/stores/appConfig', new URL('../src/stores/appConfig.ts', import.meta.url).href],
  ['@/utils/channelPackage', new URL('../src/utils/channelPackage.ts', import.meta.url).href],
  ['@/utils/channelHost', new URL('../src/utils/channelHost.ts', import.meta.url).href],
  ['@/utils/playerInvitation', new URL('../src/utils/playerInvitation.ts', import.meta.url).href],
  ['@/stores/userInfo', new URL('../src/stores/userInfo.ts', import.meta.url).href],
  ['@/constants/storageKey', moduleUrl('export default {};')],
  ['vant', mockUrl],
])
for (const name of [
  'api/config',
  'api/org',
  'utils/indexedDB',
  'utils/localStore',
  'stores/game',
  'session/partnerParams',
  'bridge/dailyH5DisplayPanel',
  'composables/useWebAppBranding',
  'utils/debugCapture',
  'utils/environment',
  'utils/iosWebClip',
  'i18n',
]) {
  aliases.set(`@/${name}`, mockUrl)
}
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@/utils/entryLocation') {
      return {
        url: new URL('./fixtures/entryLocation.ts', import.meta.url).href,
        shortCircuit: true,
      }
    }
    const url = aliases.get(specifier)
    return url ? { url, shortCircuit: true } : nextResolve(specifier, context)
  },
})
const { useUserInfoStore } = await import('../src/stores/userInfo.ts')
const { useAppConfigStore } = await import('../src/stores/appConfig.ts')
const { useAppDownload } = await import('../src/composables/useAppDownload.ts')
const { configurePlatformDomains, isChannelPackageHost, getPlatformQrCodeDomains } =
  await import('../src/utils/channelPackage.ts')
const { state } = await import(mockUrl)
hooks.deregister()

const invitationUrl =
  'https://ksgubmmk.nsh.cjsjd.com/#/home?mode=register&i=nvEDgGfw&random_id=92625674'
const officialDomain = 'fbdgqp.tet982m32.com'
const channelUrl = `https://rhswehjy.${officialDomain}/`
const domainConfig = {
  plat_domain_main_info: JSON.stringify({
    data: ['fanuf.maintest71.com', `official.${officialDomain}`].map((domain) => ({
      domain,
      domain_type: 2,
      status: 'active',
    })),
  }),
  plat_domain_qrcode_info: JSON.stringify({
    data: ['nsh.cjsjd.com', officialDomain].map((domain) => ({
      domain,
      domain_type: 1,
      status: 'active',
    })),
  }),
}
const configResponse = (config: object = domainConfig) => ({
  code: 0,
  data: { global_config_resp: { global_config: config } },
})
const nextTurn = () => new Promise<void>((resolve) => setImmediate(resolve))
const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')

test.beforeEach(() => {
  setActivePinia(createPinia())
  useUserInfoStore().clearInfo()
  configurePlatformDomains(null)
  state.configRequests.length = 0
  state.defaultRequests.length = 0
  state.cachedConfig = null
  state.ios = true
  state.safari = false
  state.legacyActions.length = 0
  state.configResponse = async () => configResponse()
  state.defaultResponse = async () => ({ code: 0, data: { club: { club_id: 97 } } })
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location: new URL(invitationUrl) },
  })
})

test.after(() => {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
  else Reflect.deleteProperty(globalThis, 'window')
})

test('only the founder sees the lobby wallet club in cached and refreshed member lists', () => {
  configurePlatformDomains(domainConfig)
  window.location.href = 'https://fanuf.maintest71.com/#/?channel=Fixture'
  const user = useUserInfoStore()
  const app = useAppConfigStore()
  app.officialLink = {
    ...app.officialLink,
    version: 'B',
    lobby_wallet_club_id: 48,
    lobby_wallet_club_random_id: 908776,
  }
  const ordinaryClub = { club_id: 49, random_id: 908777, user_level: 1 }
  for (const userLevel of [1, 2, 3, 4, 5, undefined]) {
    const walletClub = { club_id: 48, random_id: 908776, user_level: userLevel }
    const clubs = [walletClub, ordinaryClub]
    const visible = userLevel === 1 ? clubs : [ordinaryClub]
    user.clubList = clubs
    user.currentClubId = '48'
    assert.deepEqual(user.visibleClubList, visible)
    assert.deepEqual(user.currentClub, userLevel === 1 ? walletClub : null)
    assert.equal(user.setCurrentClubById(48), userLevel === 1)

    user.setClubList(clubs)
    assert.deepEqual(user.clubList, visible)
    assert.equal(user.currentClubId, userLevel === 1 ? '48' : '49')
  }
})

test('first visit waits for platform domains, deduplicates callers and sends the subdomain club code', async () => {
  window.location.href = `${channelUrl}#/?invite_code=OtherClub`
  let resolveConfig!: (response: ReturnType<typeof configResponse>) => void
  state.configResponse = () =>
    new Promise((resolve) => {
      resolveConfig = resolve
    })
  const user = useUserInfoStore()
  const first = user.ensureChannelDefaultClub()
  const second = user.ensureChannelDefaultClub()
  const authCode = user.resolveAuthInviteCode()
  await nextTurn()

  assert.equal(state.configRequests.length, 1)
  assert.deepEqual(state.defaultRequests, [])
  resolveConfig(configResponse())
  const clubs = await Promise.all([first, second])
  assert.deepEqual(
    clubs.map((club) => club?.club_id),
    [97, 97],
  )
  assert.equal(await authCode, 'rhswehjy')
  assert.deepEqual(state.defaultRequests, [{ invite_code: 'rhswehjy' }])
  await user.ensureChannelDefaultClub()
  assert.equal(await useAppConfigStore().ensurePlatformDomainsReady(), true)
  assert.equal(state.configRequests.length, 1)
  assert.equal(state.defaultRequests.length, 1)
})

test('stale cached domains cannot authorize a base_url request before a fresh domain list arrives', async () => {
  state.cachedConfig = {
    ...domainConfig,
    plat_domain_qrcode_info:
      '{"data":[{"domain":"old.example.com","domain_type":1,"status":"active"}]}',
  }
  const app = useAppConfigStore()
  await app.restorePublicConfigCache()
  assert.equal(app.platformDomainsReady, false)
  assert.deepEqual(getPlatformQrCodeDomains(), [])

  await useUserInfoStore().ensureChannelDefaultClub()
  assert.equal(state.configRequests.length, 1)
  assert.deepEqual(state.defaultRequests, [{ invite_code: 'ksgubmmk' }])
})

test('cache restoration during an existing config request cannot discard the fresh domain list', async () => {
  let resolveConfig!: (response: ReturnType<typeof configResponse>) => void
  state.configResponse = () =>
    new Promise((resolve) => {
      resolveConfig = resolve
    })
  const app = useAppConfigStore()
  const existingConfigRequest = app.ensureGuestGlobalConfig()
  state.cachedConfig = { ...domainConfig, plat_domain_qrcode_info: '{"data":[]}' }
  await app.restorePublicConfigCache()
  const clubReady = useUserInfoStore().ensureChannelDefaultClub()
  await nextTurn()
  assert.equal(state.configRequests.length, 1)
  assert.deepEqual(state.defaultRequests, [])

  resolveConfig(configResponse())
  await Promise.all([existingConfigRequest, clubReady])
  assert.equal(app.platformDomainsReady, true)
  assert.deepEqual(state.defaultRequests, [{ invite_code: 'ksgubmmk' }])
})

test('fresh global config already received in this session does not need another config request', async () => {
  useAppConfigStore().setGlobalConfig(domainConfig)
  await useUserInfoStore().ensureChannelDefaultClub()
  assert.deepEqual(state.configRequests, [])
  assert.deepEqual(state.defaultRequests, [{ invite_code: 'ksgubmmk' }])
})

test('home startup shares the first authenticated config result, and a later refresh can retry', async () => {
  const app = useAppConfigStore()
  const token = 'restored-session'
  state.globalRequests = 0
  state.globalResponse = async () => ({ code: 1, data: null })
  const sync = app.ensureFreshGlobalConfig(token)
  const home = app.waitForFreshGlobalConfig(token)
  assert.deepEqual(await Promise.all([sync, home]), [false, false])
  assert.equal(await app.waitForFreshGlobalConfig(token), false)
  assert.equal(state.globalRequests, 1)

  state.globalResponse = async () => ({ code: 0, data: domainConfig })
  assert.equal(await app.ensureFreshGlobalConfig(token), true)
  assert.equal(await app.waitForFreshGlobalConfig(token), true)
  assert.equal(state.globalRequests, 2)
})

test('a real custom domain still sends its full hostname after platform domains load', async () => {
  window.location.href =
    'https://club.example.com/#/home?mode=register&i=nvEDgGfw&random_id=92625674'
  await useUserInfoStore().ensureChannelDefaultClub()
  assert.equal(state.configRequests.length, 1)
  assert.deepEqual(state.defaultRequests, [{ base_url: 'club.example.com' }])
})

test('an explicit club invite on a custom domain takes the invite lookup path', async () => {
  window.location.href = 'https://club.example.com/#/?invite_code=ClubCode&i=AgentCode'
  await useUserInfoStore().ensureChannelDefaultClub()
  assert.deepEqual(state.defaultRequests, [{ invite_code: 'ClubCode' }])
})

test('the temporary main host loads its channel by code and selects the returned club ID', async () => {
  window.location.href = 'https://invite.awanptest.com/#/?invite_code=ClubCode&i=AgentCode'
  state.defaultResponse = async () => ({ code: 0, data: { club: { club_id: 97, h5_menu: 3 } } })
  const user = useUserInfoStore()
  assert.equal(isChannelPackageHost(), true)
  assert.equal(await user.resolveAuthInviteCode(), 'AgentCode')
  await user.ensureChannelDefaultClub()
  assert.deepEqual(state.defaultRequests, [{ invite_code: 'ClubCode' }])
  user.setClubList([{ club_id: 98 }, { club_id: 97 }])
  assert.equal(user.currentClubId, '97')
  assert.equal(user.channelDefaultClub?.h5_menu, 3)
})

test('the temporary main host without a club code remains official', async () => {
  window.location.href = 'https://invite.awanptest.com/#/home'
  const user = useUserInfoStore()
  assert.equal(isChannelPackageHost(), false)
  assert.equal(await user.ensureChannelDefaultClub(), null)
  assert.deepEqual(state.defaultRequests, [])
})

test('an invalid temporary invite cannot fall back to a previously persisted club', async (t) => {
  t.mock.method(console, 'warn', () => {})
  window.location.href = 'https://invite.awanptest.com/#/?invite_code=InvalidClub'
  const user = useUserInfoStore()
  user.setChannelDefaultClub({ club_id: 98, invitation_code: 'OldClub' })
  state.defaultResponse = async () => ({ code: 1, msg: 'invalid invitation' })
  assert.equal(await user.ensureChannelDefaultClub(), null)
  assert.equal(user.channelDefaultClub, null)
})

test('a late temporary club response cannot overwrite a newer invitation on the same origin', async () => {
  window.location.href = 'https://invite.awanptest.com/#/?invite_code=FirstClub'
  useAppConfigStore().setGlobalConfig(domainConfig)
  let resolveFirst!: (response: object) => void
  state.defaultResponse = () =>
    new Promise((resolve) => {
      resolveFirst = resolve
    })
  const user = useUserInfoStore()
  const first = user.ensureChannelDefaultClub()
  await nextTurn()
  window.location.href = 'https://invite.awanptest.com/#/?invite_code=SecondClub'
  state.defaultResponse = async () => ({ code: 0, data: { club: { club_id: 98 } } })
  assert.equal((await user.ensureChannelDefaultClub())?.club_id, 98)
  resolveFirst({ code: 0, data: { club: { club_id: 97 } } })
  assert.equal(await first, null)
  assert.equal(user.channelDefaultClub?.club_id, 98)
  assert.equal((await user.ensureChannelDefaultClub())?.club_id, 98)
  assert.deepEqual(state.defaultRequests, [
    { invite_code: 'FirstClub' },
    { invite_code: 'SecondClub' },
  ])
})

test('explicit agent invites still wait for the official domain lists', async () => {
  const user = useUserInfoStore()
  state.configResponse = async () => configResponse({})
  await assert.rejects(user.resolveAuthInviteCode(), /域名配置加载失败/)
  assert.deepEqual(state.defaultRequests, [])

  state.configResponse = async () => configResponse()
  assert.equal(await user.resolveAuthInviteCode(), 'nvEDgGfw')
})

test('an incomplete authenticated config cannot replace the loaded official domains', async () => {
  window.location.href = `https://${officialDomain}/`
  const app = useAppConfigStore()
  app.setGlobalConfig(domainConfig)
  app.setGlobalConfig({ plat_domain_main_info: domainConfig.plat_domain_main_info })

  assert.equal(await app.ensurePlatformDomainsReady(), true)
  assert.equal(isChannelPackageHost(), false)
  assert.deepEqual(state.configRequests, [])
})

test('auth uses the default club code on a custom domain and honors agent links', async () => {
  window.location.href = 'https://club.example.com/'
  state.defaultResponse = async () => ({
    code: 0,
    data: { club: { club_id: 97, invitation_code: 'ClubCode' } },
  })
  const user = useUserInfoStore()

  assert.equal(await user.resolveAuthInviteCode(), 'ClubCode')
  assert.deepEqual(state.defaultRequests, [{ base_url: 'club.example.com' }])
  window.location.hash = '/?i=AgentCode&invite_code=LinkCode'
  assert.equal(await user.resolveAuthInviteCode(), 'AgentCode')
})

test('private download waits for the entry club, ignores cached membership URLs, and honors a live clear', async () => {
  window.location.href = 'https://club.example.com/#/?invite_code=FirstClub'
  const url = 'https://apps.example.com/get?token=A%2fb+X&src=h5#install'
  const user = useUserInfoStore()
  const { triggerAppDownload } = useAppDownload()
  const destinations: string[] = []
  Object.assign(window.location, { assign: (url: string) => destinations.push(url) })
  let finish!: (response: object) => void
  state.defaultResponse = () => new Promise((resolve) => { finish = resolve })
  const pending = triggerAppDownload({ download_url: 'https://legacy.example.com/default.apk' })
  await nextTurn()
  await triggerAppDownload()
  assert.deepEqual(destinations, [])
  finish({ code: 0, data: { club: { club_id: 97, app_download_url: url } } })
  await pending
  assert.deepEqual(state.legacyActions, [])
  assert.deepEqual(destinations, [url])

  window.location.hash = '/mine'
  user.setClubList([{ club_id: 97, app_download_url: 'https://cached.example.com' }], true)
  user.setClubList([{ club_id: 97 }, { club_id: 98, app_download_url: 'https://other.example.com' }])
  assert.equal(await user.ensureChannelAppDownloadUrl(), url)
  user.setClubList([{ club_id: 97, app_download_url: '' }])
  state.safari = true
  await triggerAppDownload()
  assert.deepEqual(state.legacyActions, ['webclip'])
  assert.deepEqual(destinations, [url])

  window.location.hash = '/?invite_code=SecondClub'
  state.defaultResponse = async () => ({ code: 0, data: { club: { club_id: 98 } } })
  assert.equal(await user.ensureChannelAppDownloadUrl(), '')
  assert.deepEqual(state.defaultRequests, [{ invite_code: 'FirstClub' }, { invite_code: 'SecondClub' }])
})

test('official downloads resolve each channel, and the landing page uses its own fallback', async () => {
  const url = 'http://apps.example.com:80/install?x=%2f+x#step-1'
  window.location.href = `https://${officialDomain}/#/?channel=First1`
  const destinations: string[] = []
  Object.assign(window.location, { assign: (url: string) => destinations.push(url) })
  state.ios = false
  state.configResponse = async () => ({
    code: 0,
    data: { ...configResponse().data, official_link: { version: 'B', app_download_url: url } },
  })
  const { downloadWithEntryConfig, triggerAppDownload } = useAppDownload()
  let landingFallbacks = 0
  const downloadFromLanding = () => downloadWithEntryConfig(() => { landingFallbacks++ })
  await downloadFromLanding()
  assert.deepEqual(destinations, [url])
  assert.equal(landingFallbacks, 0)

  window.location.hash = '/download?channel=Empty2'
  state.configResponse = async () => ({
    code: 0,
    data: { ...configResponse().data, official_link: { version: 'A', app_download_url: 'javascript:alert(1)' } },
  })
  await downloadFromLanding()
  assert.deepEqual(destinations, [url])
  assert.equal(landingFallbacks, 1)
  assert.equal(state.configRequests.length, 2)
  assert.deepEqual(state.defaultRequests, [])

  const opened: string[] = []
  Object.assign(window, { open: (url: string) => opened.push(url) })
  const legacyUrl = 'https://legacy.example.com/default.apk'
  await triggerAppDownload({ download_url: legacyUrl })
  assert.deepEqual(opened, [legacyUrl])
})

for (const url of [channelUrl, 'https://club.example.com/']) {
  test(`restored sessions stay on ${url} and select the channel club by ID`, async () => {
    window.location.href = url
    state.defaultResponse = async () => ({
      code: 0,
      data: { club: { club_id: 97, invitation_code: 'rhswehjy', h5_menu: 3 } },
    })
    const user = useUserInfoStore()
    await user.ensureChannelDefaultClub()

    // The cache or account can lack the channel membership when startup sync begins.
    user.setClubList([{ club_id: 98 }])
    assert.equal(window.location.href, url)
    assert.equal(user.currentClubId, '')
    assert.equal(user.channelDefaultClub?.club_id, 97)

    user.setClubList([{ club_id: 98 }, { club_id: 97 }])
    assert.equal(window.location.href, url)
    assert.equal(user.currentClubId, '97')
    assert.equal(user.channelDefaultClub?.invitation_code, 'rhswehjy')
    assert.equal(user.channelDefaultClub?.h5_menu, 3)
  })
}

for (const hostname of [
  'fanuf.maintest71.com',
  'nsh.cjsjd.com',
  officialDomain,
  `official.${officialDomain}`,
]) {
  test(`an official platform hostname does not query the channel default after config resolves: ${hostname}`, async () => {
    window.location.href = `https://${hostname}/#/home`
    const user = useUserInfoStore()
    assert.equal(await user.resolveAuthInviteCode(), '')
    assert.equal(await user.ensureChannelDefaultClub(), null)
    assert.deepEqual(state.defaultRequests, [])
  })
}

const unavailableConfigs = [
  ['network failure', () => Promise.reject(new Error('domain list unavailable'))],
  ['business failure', async () => ({ code: 1, data: null })],
  ['missing global config', async () => ({ code: 0, data: null })],
  ['missing domain lists', async () => configResponse({})],
  [
    'missing QR domain list',
    async () =>
      configResponse({
    plat_domain_main_info: domainConfig.plat_domain_main_info,
      }),
  ],
  [
    'invalid QR domain JSON',
    async () =>
      configResponse({
        ...domainConfig,
        plat_domain_qrcode_info: '{invalid',
      }),
  ],
] as const

for (const [reason, response] of unavailableConfigs) {
  test(`unavailable domain lists block /default and allow a later retry: ${reason}`, async (t) => {
    t.mock.method(console, 'warn', () => {})
    state.configResponse = response
    const user = useUserInfoStore()
    assert.equal(await user.ensureChannelDefaultClub(), null)
    assert.deepEqual(state.defaultRequests, [])
    assert.equal(useAppConfigStore().platformDomainsReady, false)

    state.configResponse = async () => configResponse()
    await user.ensureChannelDefaultClub()
    assert.equal(state.configRequests.length, 2)
    assert.deepEqual(state.defaultRequests, [{ invite_code: 'ksgubmmk' }])
  })
}

test('a valid empty QR domain list still supports custom domains when main domains are available', async () => {
  state.configResponse = async () =>
    configResponse({
      ...domainConfig,
      plat_domain_qrcode_info: '{"data":[]}',
  })
  window.location.href = 'https://club.example.com/#/home'
  await useUserInfoStore().ensureChannelDefaultClub()
  assert.equal(useAppConfigStore().platformDomainsReady, true)
  assert.deepEqual(state.defaultRequests, [{ base_url: 'club.example.com' }])
})

test('an empty platform list still recognizes the built-in official domain and its subdomain', async () => {
  state.configResponse = async () =>
    configResponse({
      plat_domain_main_info: '{"data":[]}',
      plat_domain_qrcode_info: '{"data":[]}',
  })
  window.location.href = 'https://test2-game.awanptest.com/'
  const user = useUserInfoStore()
  assert.equal(await user.ensureChannelDefaultClub(), null)
  assert.deepEqual(state.defaultRequests, [])

  window.location.href = 'https://rhswehjy.test2-game.awanptest.com/'
  await user.ensureChannelDefaultClub()
  assert.deepEqual(state.defaultRequests, [{ invite_code: 'rhswehjy' }])
})

test('a failed /default can retry using the ready domain list', async (t) => {
  t.mock.method(console, 'warn', () => {})
  state.defaultResponse = async () => ({ code: 1, msg: 'temporary failure' })
  const user = useUserInfoStore()
  assert.equal(await user.ensureChannelDefaultClub(), null)
  state.defaultResponse = async () => ({ code: 0, data: { club: { club_id: 97 } } })
  assert.equal((await user.ensureChannelDefaultClub())?.club_id, 97)
  assert.equal(state.configRequests.length, 1)
  assert.deepEqual(state.defaultRequests, [
    { invite_code: 'ksgubmmk' },
    { invite_code: 'ksgubmmk' },
  ])
})
