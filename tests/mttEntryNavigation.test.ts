import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import ts from 'typescript'
import * as vue from 'vue'
import { compileScript, parse } from 'vue/compiler-sfc'
import { createMemoryHistory, createRouter } from 'vue-router'

const read = (file: string) => readFileSync(new URL('../src/' + file, import.meta.url), 'utf8')
const { descriptor } = parse(read('views/mtt/MttDetailView.vue'))
const detail = compileScript(descriptor, { id: 'mtt-entry' }).content
const channel = read('bridge/channels/uiChannel.ts')

function load(source: string, imports: Record<string, unknown>) {
  const code = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports: Record<string, any> = {}
  runInNewContext(code, {
    exports,
    require: (name: string) => imports[name] ?? {},
    setInterval: () => 0,
  })
  return exports
}

const address = '/mtt/detail?id=95744882'

async function fixture() {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { name: 'mtt-detail', path: '/mtt/detail', component: {} },
      { name: 'club', path: '/club/index', component: {} },
    ],
  })
  await router.replace(address)
  const store = { sessionToken: 'test' }
  const entries: Array<{ matchId: number; roomId?: number; isLookOn?: boolean }> = []
  const toasts: string[] = []
  const session = { EnsureWS: async () => 1234 }
  let receive!: (msg: unknown) => void
  let mount!: () => void
  let unmount!: () => void
  const imports = {
    '@/router': { __esModule: true, default: router },
    'vue-router': {
      useRouter: () => router,
      useRoute: () => new Proxy({}, { get: (_, key) => Reflect.get(router.currentRoute.value, key) }),
    },
    vue: {
      ...vue,
      onMounted: (fn: () => void) => { mount = fn },
      onUnmounted: (fn: () => void) => { unmount = fn },
    },
    '@bridge-protocol': { BRIDGE_ACTION: { H5_NAVIGATE: 'h5Navigate' }, BRIDGE_MSG_TYPE: {} },
    '../core/cocosBridgeChannel': {
      subscribeCocosMessages(fn: typeof receive) { receive = fn; return () => {} },
    },
    '@/utils/logger': { createLogger: () => ({ info() {}, warn() {} }) },
    '@/stores/game': { useGameStore: () => store },
    '@/stores/mttList': { useMttListStore: () => ({}), useOfficialLobbyMttStore: () => ({}) },
    '@/session/loginSession': { __esModule: true, default: session },
    '@/session/realUserGate': { requireRealUser: () => true },
    '@/session/partnerParams': {
      isPartnerBootstrapInProgress: () => false,
      peekPartnerLaunchParams: () => null,
    },
    '@/composables/useOfficialWebsite': {
      useOfficialWebsite: () => ({ lobbyWallet: vue.ref(null), lobbyContent: vue.ref(null) }),
    },
    '@/bridge/core': { subscribeCocosMessages() {}, enterMtt: (p: typeof entries[number]) => entries.push(p) },
    '@/api/models/roomcenter': { MttPlayerStatus: { CAN_JOIN: 7 } },
    '@/api/roomcenter': { postRoomcenterMttRanksApi: async () => ({ code: 0 }) },
    '@/utils/multiLanguageTemplate': { ensureMultiLanguageTemplateLoaded() {} },
    '@/utils/mttDetailHandoff': {
      takeMttDetailForNavigation: () => ({ mtt: { match_id: 95744882 }, state_code: 7 }),
    },
    '@/components/Toast': { showGameToast: (message: string) => toasts.push(message) },
    '@/i18n': { t: (key: string) => key },
  }
  load(channel, imports).setupH5VisibilityBridgeChannel()
  const page = load(detail, imports).default.setup({}, { expose() {} })
  mount()
  async function navigate(payload: unknown) {
    receive({ action: 'h5Navigate', payload })
    await new Promise<void>((resolve) => setImmediate(resolve))
    return router.currentRoute.value.fullPath
  }
  return { page, navigate, router, store, session, entries, toasts, unmount }
}

test('DX failure returns to the same match and a second spectator entry keeps its ID', async () => {
  const { page, navigate, entries } = await fixture()
  await page.handleEnterTable(3)
  assert.equal(await navigate({ path: address, replace: true, ensureVisible: true }), address)
  await page.handleEnterTable(3)
  await page.handleBtnClick()
  assert.deepEqual(entries.map(p => [p.matchId, p.roomId, p.isLookOn]), [
    [95744882, 3, true], [95744882, 3, true], [95744882, undefined, undefined],
  ])
})

test('string, mixed and named bridge routes preserve query and hash', async () => {
  const { navigate } = await fixture()
  const club = '/club/index?club=48&tab=a#row'
  assert.equal(await navigate(club), club)
  assert.equal(await navigate({ path: club, query: { tab: 'b' } }), '/club/index?club=48&tab=b#row')
  assert.equal(await navigate({ name: 'mtt-detail', query: { id: 95744882 } }), address)
})

test('only a matching loaded detail can restore a missing ID', async () => {
  const { page, router, entries, toasts } = await fixture()
  await router.replace('/mtt/detail?tab=table#row3')
  await page.handleEnterTable(3)
  assert.equal(router.currentRoute.value.fullPath, '/mtt/detail?tab=table&id=95744882#row3')
  await router.replace('/mtt/detail')
  page.detailData.value.mtt.match_id = 123
  await page.handleEnterTable(3)
  assert.equal(entries.length, 1)
  assert.deepEqual(toasts, ['curr_not_enter'])
})

for (const change of ['match', 'token', 'unmount', 'leave']) {
  test('pending entry is discarded after ' + change, async () => {
    const { page, router, store, session, entries, unmount } = await fixture()
    let connect!: (port: number) => void
    session.EnsureWS = () => new Promise(resolve => { connect = resolve })
    const pending = change === 'match' ? page.handleBtnClick() : page.handleEnterTable(3)
    if (change === 'match') await router.replace('/mtt/detail?id=123')
    if (change === 'token') store.sessionToken = 'changed'
    if (change === 'unmount') unmount()
    if (change === 'leave') await router.replace('/club/index')
    connect(1234)
    await pending
    assert.equal(entries.length, 0)
    assert.equal(page.btnLoading.value, false)
  })
}
