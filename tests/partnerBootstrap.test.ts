import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'

const fixture = `data:text/javascript,${encodeURIComponent(`
  export const state = { ticketCalls: 0, syncCalls: 0, roomCalls: 0, enters: [], returns: [], bridge: [], requests: [], listeners: new Set(),
    identity: { userInfoSynced:true, userClubSynced:true, websocketRequired:true, websocketSynced:true },
    configReady:true, apiBaseUrl:'', wsPort:1234, rooms:[{rid:501,club_id:49,room_type:1,name:'Fixture'}],
    fetchTask:null, ticketTask:null, syncTask:null, response:null };
  export const game = {
    sessionToken:'', partnerId:0, partnerClubId:0, partnerEntryMode:0, partnerRoomId:0, partnerMatchId:0, partnerReturnUrl:'', partnerFeatureMap:{},
    get isPartnerUser(){return this.partnerId>0}, get isPartnerTableOnlyMode(){return this.partnerId>0&&this.partnerEntryMode===2},
    clearLogin(){this.sessionToken='';this.partnerId=0;this.partnerFeatureMap={}}, setGuestAccount(){},
    setSessionToken(token){this.sessionToken=token}, setLoginUser(user){this.loginNickname=user.nickname;this.loginUserId=user.userId},
    setPartnerFeatures(rules){this.partnerFeatureMap=rules}, setLastEnterTable(){},
    setPartnerSession(p){Object.assign(this,{partnerId:p.partnerId,partnerUserId:p.partnerUserId,partnerClubId:p.clubId,
      partnerEntryMode:p.entryMode,partnerRoomId:p.roomId,partnerMatchId:p.matchId,partnerReturnUrl:p.returnUrl,partnerContainer:p.container,partnerUiFlags:p.uiFlags})},
  };
  export const useGameStore=()=>game;
  export const pinia={};
  export const useUserInfoStore=()=>({setCurrentClubById(){}});
  export const useLoginModalStore=()=>({close(){}});
  export const useAppConfigStore=()=>({globalConfig:{},ensureFreshGlobalConfig:async()=>state.configReady});
  export const configReady=Promise.resolve({});
  export const resolveApiBaseUrl=()=>state.apiBaseUrl;
  export const syncPostAuthData=async()=>state.identity;
  export const suspendExperienceSessionInitialization=()=>()=>{};
  export const setLocale=()=>{};
  export const t=key=>key;
  export const createLogger=()=>({warn(){}});
  export const forwardGlobalConfigToCocos=()=>{};
  export const handlePartnerFeatureAction=()=>false;
  export const syncPartnerModeToCocos=()=>state.bridge.push({partnerId:game.partnerId,token:game.sessionToken});
  export const postPartnerTicketLoginApi=async()=>{state.ticketCalls++;return state.ticketTask?await state.ticketTask:state.response};
  export const postPartnerSyncOutApi=async()=>{state.syncCalls++;return state.syncTask?await state.syncTask:{code:0,data:{}}};
  export const getRoomsDetailApi=async()=>{state.roomCalls++;return {data:{records:state.rooms}}};
  export const postRoomcenterRoomInfoApi=async()=>({data:{}});
  export const enterTable=p=>{state.enters.push(p);return p};
  export const isBridgeHandshakeDone=()=>true;
  export const onBridgeHandshakeDone=f=>{f();return ()=>{}};
  export const subscribeCocosMessages=f=>{state.listeners.add(f);return ()=>state.listeners.delete(f)};
  export const router={replace:async()=>{}};
  export const loginSession={EnsureWS:async()=>state.wsPort,ClearWS(){}};
`)} `.trim()

const mocks = new Set(
  [
    'api/user',
    'api/roomcenter',
    'bridge/core/cocosBridgeChannel',
    'i18n',
    'stores/appConfig',
    'bridge/sync/h5BusinessSync',
    'bridge/sync/partnerSync',
    'session/experienceSession',
    'session/postAuthSync',
    'stores/pinia',
    'stores/game',
    'stores/loginModal',
    'stores/userInfo',
    'utils/appConfig',
    'utils/logger',
  ].map((name) => `@/${name}`),
)
const resolver: Parameters<typeof registerHooks>[0] = {
  resolve(specifier, context, next) {
    if (mocks.has(specifier) || specifier === './partnerFeatures')
      return { url: fixture, shortCircuit: true }
    if (specifier === '@/router')
      return {
        url: `data:text/javascript,${encodeURIComponent(`export {router as default} from ${JSON.stringify(fixture)}`)}`,
        shortCircuit: true,
      }
    if (specifier === '@/session/loginSession')
      return {
        url: `data:text/javascript,${encodeURIComponent(`export {loginSession as default} from ${JSON.stringify(fixture)}`)}`,
        shortCircuit: true,
      }
    if (specifier === './partnerPolicy' || specifier === './partnerParams')
      return {
        url: new URL(`../src/session/${specifier.slice(2)}.ts`, import.meta.url).href,
        shortCircuit: true,
      }
    return next(specifier, context)
  },
}
const hooks = registerHooks(resolver)
const session = await import('../src/session/partnerSession.ts')
const { state, game } = await import(fixture)
hooks.deregister()

class Element {
  id = ''
  dataset: Record<string, string> = {}
  style = {}
  textContent = ''
  type = ''
  onclick?: () => void
  parentElement: Element | null = null
  children: Element[] = []
  appendChild(child: Element) {
    child.parentElement = this
    this.children.push(child)
    return child
  }
  append(...children: Element[]) {
    children.forEach((child) => this.appendChild(child))
  }
  setAttribute() {}
  removeAttribute() {}
  remove() {
    if (this.parentElement)
      this.parentElement.children = this.parentElement.children.filter((child) => child !== this)
    this.parentElement = null
  }
  querySelector(selector: string): Element | null {
    return this.find((node) => selector.includes(node.dataset.role || 'not-a-role'))
  }
  find(match: (node: Element) => boolean): Element | null {
    for (const child of this.children) {
      if (match(child)) return child
      const nested = child.find(match)
      if (nested) return nested
    }
    return null
  }
}

let sequence = 0
test.beforeEach(() => {
  sequence++
  const root = new Element(),
    head = new Element()
  root.id = 'app'
  const doc = {
    head,
    body: root,
    documentElement: new Element(),
    createElement: () => new Element(),
    getElementById: (id: string) =>
      id === 'app'
        ? root
        : root.find((node) => node.id === id) || head.find((node) => node.id === id),
  }
  const location = {
    href: `https://club.test2-game.awanptest.com/?ticket=fixture-${sequence}&mode=table&room_id=501`,
    search: `?ticket=fixture-${sequence}&mode=table&room_id=501`,
    hash: '',
    hostname: 'club.test2-game.awanptest.com',
    origin: 'https://club.test2-game.awanptest.com',
    replace: (url: string) => state.returns.push(url),
  }
  Object.assign(globalThis, {
    document: doc,
    window: {
      location,
      history: {
        state: null,
        replaceState(_a: unknown, _b: unknown, url: string) {
          const clean = new URL(url)
          Object.assign(location, { href: url, search: clean.search, hash: clean.hash })
        },
      },
      close() {},
      dispatchEvent() {},
    },
  })
  state.ticketCalls = 0
  state.syncCalls = 0
  state.roomCalls = 0
  state.enters = []
  state.returns = []
  state.bridge = []
  state.listeners.clear()
  state.identity = {
    userInfoSynced: true,
    userClubSynced: true,
    websocketRequired: true,
    websocketSynced: true,
  }
  state.configReady = true
  state.apiBaseUrl = ''
  state.wsPort = 1234
  state.rooms = [{ rid: 501, club_id: 49, room_type: 1, name: 'Fixture' }]
  state.fetchTask = null
  state.requests = []
  state.ticketTask = null
  state.syncTask = null
  state.response = {
    code: 0,
    data: {
      token: `token-${sequence}`,
      user_id: 7,
      partner_id: 1,
      partner_user_id: 'fixture',
      club_id: 49,
      entry_mode: 2,
      room_id: 501,
      match_id: 0,
      lang: 'en',
      return_url: 'https://partner.example/lobby',
      ui_flags: {},
    },
  }
  globalThis.fetch = (async (url: string, options: RequestInit) => {
    state.requests.push({ url, options })
    return state.fetchTask
      ? await state.fetchTask
      : {
          ok: true,
          json: async () => ({ code: 0, data: { partner_id: 1, features: [] } }),
        }
  }) as typeof fetch
})

test('the public merchant feature response supplies the session bottom navigation count', async () => {
  state.apiBaseUrl = 'https://test2.awanptest.com/api'
  state.fetchTask = Promise.resolve({
    ok: true,
    json: async () => ({ code: 0, data: { partner_id: 1, bottom_nav_count: 4, features: [] } }),
  })
  assert.ok(await session.bootstrapPartnerSession())
  assert.equal(game.partnerBottomNavCount, 4)
  const [{ url, options }] = state.requests
  assert.equal(url, 'https://test2.awanptest.com/open/v1/h5/features?partner_id=1')
  assert.equal(options.method, 'GET')
  assert.equal(options.credentials, 'omit')
  for (const [value, expected] of [[3, 3], [null, null], [5, null]]) {
    state.fetchTask = Promise.resolve({
      ok: true,
      json: async () => ({ code: 0, data: { partner_id: 1, bottom_nav_count: value } }),
    })
    await session.fetchPartnerH5Features({ partnerId: 1 })
    assert.equal(game.partnerBottomNavCount, expected)
  }
})

test('the public merchant feature request uses the runtime config API origin', async () => {
  state.apiBaseUrl = 'https://api.recognitionway.com/api'
  window.location.hostname = 'ufpnyqnm.dsakk.csahj1.com'
  window.location.origin = 'https://ufpnyqnm.dsakk.csahj1.com'
  game.partnerId = 3
  state.fetchTask = Promise.resolve({
    ok: true,
    json: async () => ({ code: 0, data: { partner_id: 3, bottom_nav_count: 4, features: [] } }),
  })
  await session.fetchPartnerH5Features({ partnerId: 3 })
  const [{ url, options }] = state.requests
  assert.equal(url, 'https://api.recognitionway.com/open/v1/h5/features?partner_id=3')
  assert.equal(options.method, 'GET')
  assert.equal(options.credentials, 'omit')
})

test('when runtime config API base is relative or empty, feature request falls back to current origin without hardcoded domains', async () => {
  state.apiBaseUrl = '/api'
  window.location.hostname = 'club.test2-game.awanptest.com'
  window.location.origin = 'https://club.test2-game.awanptest.com'
  game.partnerId = 1
  state.fetchTask = Promise.resolve({
    ok: true,
    json: async () => ({ code: 0, data: { partner_id: 1, features: [] } }),
  })
  await session.fetchPartnerH5Features({ partnerId: 1 })
  assert.equal(
    state.requests[0].url,
    'https://club.test2-game.awanptest.com/open/v1/h5/features?partner_id=1',
  )
})

test('failed identity initialization never enters; retry reuses the issued token without consuming the ticket twice', async () => {
  state.identity.userInfoSynced = false
  assert.equal(await session.bootstrapPartnerSession(), null)
  assert.equal(state.enters.length, 0)
  assert.equal(state.ticketCalls, 1)
  state.identity.userInfoSynced = true
  assert.ok(await session.bootstrapPartnerSession())
  assert.equal(state.ticketCalls, 1)
  assert.equal(state.enters.length, 1)
  assert.equal(state.enters[0].websocketPort, 1234)
  assert.ok(state.bridge.some((message: { partnerId: number }) => message.partnerId === 1))
})

test('WS failure and missing room data do not fabricate an entry payload', async () => {
  state.wsPort = 0
  assert.equal(await session.bootstrapPartnerSession(), null)
  assert.equal(state.enters.length, 0)
  state.wsPort = 1234
  state.rooms = []
  assert.equal(await session.bootstrapPartnerSession(), null)
  assert.equal(state.enters.length, 0)
  assert.equal(state.roomCalls, 2)
})

test('canceling after a successful ticket attempts wallet sync once and clears the local session', async () => {
  state.identity.userInfoSynced = false
  await session.bootstrapPartnerSession()
  const actions = document
    .getElementById('partner-mode2-mask')!
    .querySelector('[data-role="actions"]') as unknown as Element
  const back = actions.children.find((button) => button.textContent === 'UIHappyShop_Return')!
  back.onclick!()
  back.onclick!()
  await new Promise((done) => setImmediate(done))
  assert.equal(state.ticketCalls, 1)
  assert.equal(state.syncCalls, 1)
  assert.equal(game.sessionToken, '')
  assert.deepEqual(state.returns, ['https://partner.example/lobby'])
})

test('simultaneous startup calls share one ticket exchange and rejected tickets are not replayed', async () => {
  let resolve!: (value: unknown) => void
  state.ticketTask = new Promise((done) => {
    resolve = done
  })
  const first = session.bootstrapPartnerSession(),
    second = session.bootstrapPartnerSession()
  assert.equal(first, second)
  resolve({ code: 1 })
  await first
  await session.bootstrapPartnerSession()
  assert.equal(state.ticketCalls, 1)
  assert.equal(state.enters.length, 0)
})

test('a late feature response cannot change a replacement account or enter its old table', async () => {
  let resolve!: (value: unknown) => void
  state.fetchTask = new Promise((done) => {
    resolve = done
  })
  const task = session.bootstrapPartnerSession()
  await new Promise((done) => setImmediate(done))
  game.sessionToken = 'ordinary'
  game.partnerId = 0
  game.partnerFeatureMap = { custom: { key: 'custom', action: 'show' } }
  game.partnerBottomNavCount = 3
  resolve({
    ok: true,
    json: async () => ({
      code: 0,
      data: { partner_id: 1, bottom_nav_count: 4, features: [{ key: 'shop', action: 'hide' }] },
    }),
  })
  await task
  assert.deepEqual(game.partnerFeatureMap, { custom: { key: 'custom', action: 'show' } })
  assert.equal(game.partnerBottomNavCount, 3)
  assert.equal(state.enters.length, 0)
  assert.deepEqual(state.returns, [])
})

test('showing support is not an exit; duplicate real exits transfer and return once', async () => {
  await session.bootstrapPartnerSession()
  const stop = session.setupPartnerExitLifecycle()
  const emit = (action: string, payload?: unknown) => {
    for (const listener of state.listeners) listener({ action, payload })
  }
  emit('h5Show', { reason: 'supportChat' })
  assert.equal(state.syncCalls, 0)
  let resolve!: (value: unknown) => void
  state.syncTask = new Promise((done) => {
    resolve = done
  })
  emit('h5Show', { reason: 'tableHidden', roomId: 501 })
  emit('h5Show', { reason: 'tableHidden', roomId: 501 })
  const pending = session.syncPartnerWalletOutOnExit()
  assert.equal(state.syncCalls, 1)
  resolve({ code: 0, data: {} })
  await pending
  assert.deepEqual(state.returns, ['https://partner.example/lobby'])
  await session.syncPartnerWalletOutOnExit()
  assert.equal(state.syncCalls, 1)
  stop()
})

test('the old exit cannot redirect a newly authenticated account', async () => {
  await session.bootstrapPartnerSession()
  let resolve!: (value: unknown) => void
  state.syncTask = new Promise((done) => {
    resolve = done
  })
  const pending = session.syncPartnerWalletOutOnExit()
  game.sessionToken = 'new-account'
  game.partnerId = 2
  resolve({ code: 0, data: {} })
  await pending
  assert.deepEqual(state.returns, [])
})

test('a late ticket response does not replace an account that signed in while it was pending', async () => {
  let resolve!: (value: unknown) => void
  state.ticketTask = new Promise((done) => {
    resolve = done
  })
  const task = session.bootstrapPartnerSession()
  game.sessionToken = 'ordinary-new-account'
  game.partnerId = 0
  resolve(state.response)
  assert.equal(await task, null)
  assert.equal(game.sessionToken, 'ordinary-new-account')
  assert.equal(game.partnerId, 0)
  assert.equal(state.enters.length, 0)
})

test('a reload initializes the authenticated partner snapshot without exchanging its consumed ticket', async () => {
  await session.bootstrapPartnerSession()
  state.ticketCalls = 0
  state.enters = []
  // A fresh module models the new page lifetime; persisted store data and the scrubbed URL remain.
  const reloadHooks = registerHooks(resolver)
  const reloadUrl = new URL('../src/session/partnerSession.ts', import.meta.url)
  reloadUrl.search = 'reload'
  const reloaded = await import(reloadUrl.href)
  reloadHooks.deregister()
  await reloaded.bootstrapPartnerSession()
  assert.equal(state.ticketCalls, 0)
  assert.equal(state.enters.length, 1)
  assert.equal(state.enters[0].token, game.sessionToken)
  assert.equal(state.enters[0].clubId, 49)
})
