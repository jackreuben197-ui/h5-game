import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const fixtureUrl = `data:text/javascript,${encodeURIComponent(`
  export const useGameStore = () => ({ isPartnerTableOnlyMode: state.partnerTable, isPartnerFeatureHidden: () => state.hideDownload });
  export const isPartnerBootstrapInProgress = () => false;
  export const peekPartnerLaunchParams = () => null;
  export const state = { partnerTable: false, hideDownload: false,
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
  export const getLocalDateKey = () => state.today;
  export const openBridgePanel = payload => state.panels.push(payload);
  export const subscribeCocosMessages = () => () => {};
  export const createLogger = () => ({ warn() {} });
  export const BRIDGE_ACTION = { H5_SHOW: 'h5Show' };
  export const BRIDGE_MSG_TYPE = { H5: 'h5' };
`)}`
const mocked = new Set([
  '@/stores/game',
  '@/session/partnerParams',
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
const { state } = await import(fixtureUrl)
hooks.deregister()

test.beforeEach(() => {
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
