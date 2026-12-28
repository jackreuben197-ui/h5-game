import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const fixture = `data:text/javascript,${encodeURIComponent(`
  export const game = { isRealUser: true, sessionToken: 'test-session', loginUserId: 'test-user' };
  export const useGameStore = () => game;
  export const peekPartnerLaunchParams = () => null;
  export const pinia = {};
  export const requests = [];
  const fetch = (path) => new Promise(resolve => requests.push({ path, resolve }));
  export const getUserInfoApi = () => fetch('profile');
  export const getUserClubApi = () => fetch('clubs');
  const listeners = new Set();
  export const subscribeH5WsReconnected = callback => {
    listeners.add(callback);
    return () => listeners.delete(callback);
  };
  export const reconnect = () => listeners.forEach(callback => callback());
  export const createLogger = () => ({ warn() {} });
`)}`
const aliases = new Set([
  '@/api/user', '@/bridge/ws/wsProxy', '@/session/partnerParams',
  '@/stores/game', '@/stores/pinia', '@/utils/logger',
])
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    return aliases.has(specifier)
      ? { url: fixture, shortCircuit: true }
      : nextResolve(specifier, context)
  },
})
const { h5InForeground, setupForegroundSync, subscribeForegroundSync } =
  await import('../src/session/foregroundSync.ts')
const { refreshAccountBalances } = await import('../src/session/balanceSync.ts')
const { game, reconnect, requests } = await import(fixture)
hooks.deregister()

test('foreground recovery coalesces wake events and retries once after transport recovers', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 10_000 })
  const doc = Object.assign(new EventTarget(), {
    visibilityState: 'visible',
    documentElement: { hasAttribute: () => false },
  })
  const win = Object.assign(new EventTarget(), { setTimeout, clearTimeout })
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win })
  const stopLifecycle = setupForegroundSync()
  const events: string[] = []
  let finish!: () => void
  const inFlight = new Promise<void>((resolve) => { finish = resolve })
  const stop = subscribeForegroundSync((event) => {
    events.push(event.reason)
    if (events.length === 1) return inFlight
  })

  try {
    win.dispatchEvent(new Event('pagehide'))
    assert.equal(h5InForeground.value, false)
    reconnect()
    t.mock.timers.tick(15_000)
    win.dispatchEvent(new Event('pageshow'))
    doc.dispatchEvent(new Event('visibilitychange'))
    reconnect()
    win.dispatchEvent(new Event('online'))
    await Promise.resolve()
    assert.deepEqual(events, ['pageshow'])
    assert.equal(h5InForeground.value, true)
    t.mock.timers.tick(3000)
    await Promise.resolve()
    assert.deepEqual(events, ['pageshow'])

    finish()
    await new Promise<void>((resolve) => setImmediate(resolve))
    t.mock.timers.tick(1)
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.deepEqual(events, ['pageshow', 'online'])

    win.dispatchEvent(new CustomEvent('h5:visibility-change', { detail: { visible: false } }))
    assert.equal(h5InForeground.value, false)
    t.mock.timers.tick(3000)
    reconnect()
    await Promise.resolve()
    assert.equal(events.length, 2)
    win.dispatchEvent(new CustomEvent('h5:visibility-change', { detail: { visible: true } }))
    await Promise.resolve()
    assert.deepEqual(events, ['pageshow', 'online', 'h5-show'])
  } finally {
    stop()
    stopLifecycle()
    Reflect.deleteProperty(globalThis, 'document')
    Reflect.deleteProperty(globalThis, 'window')
  }
})

test('an order audit schedules one fresh balance read behind an earlier request', async () => {
  const initial = refreshAccountBalances()
  assert.equal(refreshAccountBalances(), initial)
  const afterAudit = refreshAccountBalances(true)
  assert.equal(refreshAccountBalances(true), afterAudit)
  assert.deepEqual(requests.map(({ path }) => path), ['profile', 'clubs'])

  requests[0].resolve()
  requests[1].resolve()
  await initial
  assert.deepEqual(requests.map(({ path }) => path), ['profile', 'clubs', 'profile', 'clubs'])
  requests[2].resolve()
  requests[3].resolve()
  await afterAudit
  await refreshAccountBalances()
  assert.equal(requests.length, 4)
  game.isRealUser = false
  await refreshAccountBalances(true)
  assert.equal(requests.length, 4)
})

test('balance recovery retries if the same user renews their token mid-request', async () => {
  requests.length = 0
  game.isRealUser = true
  game.sessionToken = 'before-renewal'
  const refresh = refreshAccountBalances()
  game.sessionToken = 'after-renewal'
  requests[0].resolve()
  requests[1].resolve()
  await Promise.resolve()
  await Promise.resolve()
  assert.deepEqual(requests.map(({ path }) => path), ['profile', 'clubs', 'profile', 'clubs'])
  requests[2].resolve()
  requests[3].resolve()
  await refresh
})
