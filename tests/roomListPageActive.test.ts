import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test, { type TestContext } from 'node:test'
import { effectScope, ref } from 'vue'

const fixtureUrl = `data:text/javascript,${encodeURIComponent(`
  import { reactive, ref, watch } from ${JSON.stringify(import.meta.resolve('vue'))};
  export { ref, watch };
  export const game = reactive({ isRealUser: true, loginUserId: '1', sessionToken: 'token-1' });
  export const useGameStore = () => game;
  export const requests = [];
  export const postOrgClubUserPageActiveApi = () => new Promise((resolve, reject) => requests.push({ resolve, reject }));
  export const roomRefreshes = [];
  export const subscriptions = [];
  export const foregroundRequestOptions = {};
  export const shouldRefreshForegroundLists = ({ reason, hiddenDurationMs }) => reason === 'ws-reconnected' || hiddenDurationMs >= 5000;
  export const useForegroundRefresh = (run, enabled) => subscriptions.push(event => enabled(event) && run(event));
  export const useRoomListStore = () => ({ bootstrapRoomList: options => { roomRefreshes.push(options); } });
  export const mounted = [], activated = [], deactivated = [], unmounted = [];
  export const onMounted = callback => mounted.push(callback);
  export const onActivated = callback => activated.push(callback);
  export const onDeactivated = callback => deactivated.push(callback);
  export const onBeforeUnmount = callback => unmounted.push(callback);
`)}`
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if ((specifier === 'vue' && context.parentURL?.endsWith('/useRoomListPageActive.ts')) ||
      specifier === '@/api/org' || specifier === '@/stores/game' || specifier === '@/stores/roomList' ||
      specifier === '@/session/foregroundSync') {
      return { url: fixtureUrl, shortCircuit: true }
    }
    return nextResolve(specifier, context)
  },
})
const { useRoomListPageActive } = await import('../src/composables/useRoomListPageActive.ts')
const { game, requests, mounted, activated, deactivated, unmounted, subscriptions, roomRefreshes } =
  await import(fixtureUrl)
hooks.deregister()

test('room recovery refreshes only a displayed list after a long pause or websocket reconnect', async (t) => {
  await withPage(t, async ({ enabled, settle }) => {
    mounted.forEach((callback: () => void) => callback())
    await settle(0)
    const notify = subscriptions[0]
    notify({ reason: 'visibility', hiddenDurationMs: 4999 })
    assert.equal(roomRefreshes.length, 0)
    notify({ reason: 'pageshow', hiddenDurationMs: 5000 })
    assert.equal(roomRefreshes.length, 1)
    notify({ reason: 'ws-reconnected', hiddenDurationMs: 0 })
    assert.equal(roomRefreshes.length, 2)
    assert.equal(requests.length, 2, 'reconnect renews the room push subscription')
    enabled.value = false
    notify({ reason: 'ws-reconnected', hiddenDurationMs: 0 })
    assert.equal(roomRefreshes.length, 2)
  })
})

async function withPage(t: TestContext, run: (page: {
  doc: EventTarget & { visibilityState: string }
  win: EventTarget & { __H5_VISIBLE__: boolean }
  enabled: ReturnType<typeof ref<boolean>>
  settle: (index: number, code?: number) => Promise<void>
}) => Promise<void>) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const win = Object.assign(new EventTarget(), { __H5_VISIBLE__: true })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win })
  game.isRealUser = true
  game.loginUserId = '1'
  game.sessionToken = 'token-1'
  for (const list of [requests, mounted, activated, deactivated, unmounted, subscriptions, roomRefreshes]) {
    list.length = 0
  }
  const scope = effectScope()
  const enabled = ref(true)
  try {
    scope.run(() => useRoomListPageActive(() => enabled.value))
    assert.equal(requests.length, 0, 'setup alone must not activate a cached or unmounted page')
    await run({ doc, win, enabled, settle: async (index, code = 0) => {
      requests[index].resolve({ code })
      await Promise.resolve()
    } })
  } finally {
    unmounted.forEach((callback: () => void) => callback())
    scope.stop()
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument)
    else Reflect.deleteProperty(globalThis, 'document')
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  }
}

test('entering calls once and sustained viewing renews before the server expires the five-minute subscription', async (t) => {
  await withPage(t, async ({ settle }) => {
    mounted.forEach((callback: () => void) => callback())
    activated.forEach((callback: () => void) => callback())
    assert.equal(requests.length, 1, 'KeepAlive initial activation must not duplicate the request')
    await settle(0)
    t.mock.timers.tick(4 * 60 * 1000 - 1)
    assert.equal(requests.length, 1)
    t.mock.timers.tick(1)
    assert.equal(requests.length, 2)
    await settle(1)
    t.mock.timers.tick(4 * 60 * 1000)
    assert.equal(requests.length, 3)
  })
})

test('background, home-screen restore, bfcache and Cocos visibility pause and immediately resume registration', async (t) => {
  await withPage(t, async ({ doc, win, settle }) => {
    mounted.forEach((callback: () => void) => callback())
    await settle(0)
    doc.visibilityState = 'hidden'
    doc.dispatchEvent(new Event('visibilitychange'))
    t.mock.timers.tick(6 * 60 * 1000)
    assert.equal(requests.length, 1)
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    assert.equal(requests.length, 2)
    await settle(1)
    win.dispatchEvent(new Event('pagehide'))
    t.mock.timers.tick(6 * 60 * 1000)
    assert.equal(requests.length, 2)
    win.dispatchEvent(new Event('pageshow'))
    assert.equal(requests.length, 3)
    await settle(2)
    win.__H5_VISIBLE__ = false
    win.dispatchEvent(new CustomEvent('h5:visibility-change', { detail: { visible: false } }))
    t.mock.timers.tick(6 * 60 * 1000)
    assert.equal(requests.length, 3)
    win.__H5_VISIBLE__ = true
    win.dispatchEvent(new CustomEvent('h5:visibility-change', { detail: { visible: true } }))
    assert.equal(requests.length, 4)
  })
})

test('cached pages, non-table tabs and logged-out users stop renewing; returning and changing sessions register again', async (t) => {
  await withPage(t, async ({ enabled, doc, win, settle }) => {
    game.isRealUser = false
    mounted.forEach((callback: () => void) => callback())
    t.mock.timers.tick(6 * 60 * 1000)
    assert.equal(requests.length, 0)
    game.isRealUser = true
    assert.equal(requests.length, 1)
    deactivated.forEach((callback: () => void) => callback())
    await settle(0)
    t.mock.timers.tick(6 * 60 * 1000)
    doc.dispatchEvent(new Event('visibilitychange'))
    win.dispatchEvent(new Event('pageshow'))
    assert.equal(requests.length, 1, 'a late response or resume event cannot reactivate the cached page')
    activated.forEach((callback: () => void) => callback())
    assert.equal(requests.length, 2)
    await settle(1)
    enabled.value = false
    t.mock.timers.tick(6 * 60 * 1000)
    assert.equal(requests.length, 2)
    enabled.value = true
    assert.equal(requests.length, 3)
    game.sessionToken = 'token-2'
    assert.equal(requests.length, 4)
    await settle(2)
    t.mock.timers.tick(6 * 60 * 1000)
    assert.equal(requests.length, 4, 'the old session response cannot schedule another request')
    game.isRealUser = false
    await settle(3)
    t.mock.timers.tick(6 * 60 * 1000)
    assert.equal(requests.length, 4)
  })
})

test('business and network failures retry after ten seconds, and unmount removes all resume triggers', async (t) => {
  await withPage(t, async ({ doc, win, settle }) => {
    t.mock.method(console, 'warn', () => {})
    mounted.forEach((callback: () => void) => callback())
    await settle(0, 1)
    t.mock.timers.tick(9999)
    assert.equal(requests.length, 1)
    t.mock.timers.tick(1)
    assert.equal(requests.length, 2)
    requests[1].reject(new Error('offline'))
    await Promise.resolve()
    t.mock.timers.tick(10000)
    assert.equal(requests.length, 3)
    unmounted.forEach((callback: () => void) => callback())
    await settle(2)
    t.mock.timers.tick(6 * 60 * 1000)
    doc.dispatchEvent(new Event('visibilitychange'))
    win.dispatchEvent(new Event('pageshow'))
    win.dispatchEvent(new CustomEvent('h5:visibility-change', { detail: { visible: true } }))
    assert.equal(requests.length, 3)
  })
})
