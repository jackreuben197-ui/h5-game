import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test, { type TestContext } from 'node:test'
import { setPartnerBootstrapInProgress } from '../src/session/partnerParams.ts'

const fixtureUrl = `data:text/javascript,${encodeURIComponent(`
  export const useGameStore = () => ({
    isPartnerUser: state.isPartnerUser,
    isPartnerTableOnlyMode: state.partnerTable,
    isPartnerFeatureHidden: () => state.hideDownload,
  });
  export const useWebAppBranding = () => ({});
  export const useAppConfigStore = () => ({});
  export const useUserInfoStore = () => ({});
  export const t = key => key;
  export const state = { isPartnerUser: false, partnerTable: false, hideDownload: false,
    isClubEntry: false, today: '2026-12-04', storage: new Map(), calls: [], panels: [],
    response: { code: 0, data: {} },
  };
  export default { async post(...args) {
    state.calls.push(args);
    if (state.response instanceof Error) throw state.response;
    return { data: state.response };
  } };
  export const localStore = {
    getItem: (key, fallback) => state.storage.get(key) ?? fallback,
    setItem: (key, value) => state.storage.set(key, value),
  };
  export const isChannelPackageHost = () => state.isClubEntry;
  export const isPrivateDomainMode = () => state.isClubEntry;
  export const isTelegramClubContext = () => false;
  export const parseInviteParamsFromLocation = () => ({ inviteCode: '' });
  export const getLocalDateKey = () => state.today;
  export const openBridgePanel = payload => state.panels.push(payload);
  export const subscribeCocosMessages = () => () => {};
  export const createLogger = () => ({ warn() {} });
  export const BRIDGE_ACTION = { H5_SHOW: 'h5Show' };
  export const BRIDGE_MSG_TYPE = { H5: 'h5' };
`)}`
const mocked = new Set([
  '@/stores/game',
  '@/stores/appConfig',
  '@/stores/userInfo',
  '@/composables/useWebAppBranding',
  '@/i18n',
  '@/api/http',
  '@/utils/localStore',
  '@/utils/channelPackage',
  '@/utils/time',
  '@/bridge/channels/panelChannel',
  '@/bridge/core/cocosBridgeChannel',
  '@/utils/logger',
  '@bridge-protocol',
])
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (mocked.has(specifier)) return { url: fixtureUrl, shortCircuit: true }
    if (specifier.startsWith('@/')) {
      return nextResolve(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context)
    }
    return nextResolve(specifier, context)
  },
})
const { tryShowDailyH5DisplayPanel } = await import('../src/bridge/dailyH5DisplayPanel.ts')
const { useAppDownload } = await import('../src/composables/useAppDownload.ts')
const { state } = await import(fixtureUrl)
hooks.deregister()

const iPhoneUserAgent = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile'

function setBrowser(context: TestContext, userAgent: string, maxTouchPoints = 0, search = '') {
  const navigator = { userAgent, maxTouchPoints }
  context.mock.getter(globalThis, 'navigator', () => navigator)
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { navigator, location: { search, hash: '' } },
  })
  context.after(() => Reflect.deleteProperty(globalThis, 'window'))
}

test.beforeEach(() => {
  state.isPartnerUser = false
  state.partnerTable = false
  state.hideDownload = false
  state.isClubEntry = false
  state.today = '2026-12-04'
  state.storage.clear()
  state.calls = []
  state.panels = []
  state.response = { code: 0, data: {} }
})

test('both entries keep the original POST request and receive only matching popup records', async () => {
  state.response.data = {
    download_app: { id: 1, display_scope: 1 },
    popup_notices: [
      { id: 2, display_scope: 0 },
      { id: 3, display_scope: 1 },
      { id: 4, display_scope: 2 },
      { id: 5 },
    ],
    find_us: { id: 6, display_scope: 2 },
  }
  await tryShowDailyH5DisplayPanel()
  assert.deepEqual(
    state.panels[0].props.popup_notices.map((item: { id: number }) => item.id),
    [2, 3, 5],
  )
  assert.equal(state.panels[0].props.download_app.id, 1)
  assert.equal(state.panels[0].props.find_us, undefined)
  await tryShowDailyH5DisplayPanel()
  assert.equal(state.calls.length, 1)

  state.isClubEntry = true
  await tryShowDailyH5DisplayPanel()
  assert.deepEqual(
    state.panels[1].props.popup_notices.map((item: { id: number }) => item.id),
    [2, 4, 5],
  )
  assert.equal(state.panels[1].props.download_app, undefined)
  assert.equal(state.panels[1].props.find_us.id, 6)
  await tryShowDailyH5DisplayPanel()
  assert.equal(state.calls.length, 2)
  assert.deepEqual(state.calls, [
    ['/misc/h5/display', {}],
    ['/misc/h5/display', {}],
  ])
})

test('when filtering removes all data, no empty panel opens and that entry is checked only once a day', async () => {
  state.isClubEntry = true
  state.response.data = {
    download_app: { id: 1, display_scope: 1 },
    popup_notices: [{ id: 2, display_scope: 1 }],
    find_us: { id: 3, display_scope: 1 },
  }
  await tryShowDailyH5DisplayPanel()
  await tryShowDailyH5DisplayPanel()
  assert.equal(state.panels.length, 0)
  assert.equal(state.calls.length, 1)
  state.today = '2026-12-05'
  state.response.data = { download_app: { id: 4, display_scope: 2 } }
  await tryShowDailyH5DisplayPanel()
  assert.equal(state.panels.length, 1)
  assert.equal(state.panels[0].props.download_app.id, 4)
})

test('failed requests do not consume the day and legacy configurations display on club entries', async () => {
  state.isClubEntry = true
  state.response = { code: 90003, data: {} }
  await tryShowDailyH5DisplayPanel()
  assert.equal(state.storage.size, 0)
  state.response = new Error('offline')
  await assert.rejects(tryShowDailyH5DisplayPanel(), /offline/)
  assert.equal(state.storage.size, 0)
  state.response = {
    code: 0,
    data: {
      download_app: { id: 1 },
      popup_notices: [{ id: 2 }],
      find_us: { id: 3 },
    },
  }
  await tryShowDailyH5DisplayPanel()
  assert.equal(state.panels[0].props.download_app.id, 1)
  assert.equal(state.panels[0].props.popup_notices[0].id, 2)
  assert.equal(state.panels[0].props.find_us.id, 3)
})

test('partner table mode and download_app hide both suppress popup requests', async () => {
  state.partnerTable = true
  await tryShowDailyH5DisplayPanel()
  state.partnerTable = false
  state.hideDownload = true
  await tryShowDailyH5DisplayPanel()
  assert.deepEqual(state.calls, [])
  assert.deepEqual(state.panels, [])
})

test('API launches and active full-mode API sessions suppress all daily popups on mobile', async (context) => {
  setBrowser(context, iPhoneUserAgent, 5, '?ticket=fixture')
  await tryShowDailyH5DisplayPanel()

  window.location.search = ''
  setPartnerBootstrapInProgress(true)
  context.after(() => setPartnerBootstrapInProgress(false))
  await tryShowDailyH5DisplayPanel()

  setPartnerBootstrapInProgress(false)
  state.isPartnerUser = true
  await tryShowDailyH5DisplayPanel()
  assert.deepEqual(state.calls, [])
  assert.deepEqual(state.panels, [])
  assert.equal(state.storage.size, 0)
})

test('an API session that becomes active during the request prevents the popup', async () => {
  state.response.data = { download_app: { id: 1 } }
  const pending = tryShowDailyH5DisplayPanel()
  state.isPartnerUser = true
  await pending
  assert.equal(state.calls.length, 1)
  assert.deepEqual(state.panels, [])
  assert.equal(state.storage.size, 0)
})

const macUserAgent = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari/605.1.15'
const browserCases = [
  { name: 'Windows', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)', desktop: true },
  { name: 'macOS', userAgent: macUserAgent, desktop: true },
  { name: 'Linux', userAgent: 'Mozilla/5.0 (X11; Linux x86_64)', desktop: true },
  { name: 'iPhone', userAgent: iPhoneUserAgent, desktop: false, touch: 5, download: true },
  { name: 'iPadOS', userAgent: macUserAgent, desktop: false, touch: 5, download: true },
  {
    name: 'Android phone',
    userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Mobile Safari/537.36',
    desktop: false,
    touch: 5,
  },
  { name: 'Android tablet', userAgent: 'Mozilla/5.0 (Linux; Android 14)', desktop: false, touch: 5 },
]

for (const { name, userAgent, desktop, touch, download = false } of browserCases) {
  test(`${name} respects the popup and download entry visibility rules`, async (context) => {
    setBrowser(context, userAgent, touch)
    state.response.data = {
      download_app: { id: 1 },
      popup_notices: [{ id: 2 }],
      find_us: { id: 3 },
    }
    assert.equal(useAppDownload().canShowDownloadEntry.value, download)
    await tryShowDailyH5DisplayPanel()
    assert.equal(state.calls.length, desktop ? 0 : 1)
    assert.equal(state.panels.length, desktop ? 0 : 1)
  })
}
