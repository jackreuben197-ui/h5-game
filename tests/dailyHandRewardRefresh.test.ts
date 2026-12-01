import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { effectScope, nextTick, ref } from 'vue'
import {
  millisecondsUntilNextUtcRewardDay,
  utcRewardDay,
} from '../src/features/tribeReward/daily.ts'

const fixtureUrl = `data:text/javascript,${encodeURIComponent(`
  import { createRequire } from 'node:module';
  const vue = createRequire(${JSON.stringify(import.meta.url)})('vue');
  export const watch = vue.watch;
  export const mounted = [];
  export const unmounted = [];
  export const onMounted = callback => mounted.push(callback);
  export const onBeforeUnmount = callback => unmounted.push(callback);
`)}`
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const url = specifier === 'vue' && context.parentURL?.endsWith('/useDailyHandRewardRefresh.ts')
      ? fixtureUrl
      : specifier === '@/features/tribeReward/daily'
        ? new URL('../src/features/tribeReward/daily.ts', import.meta.url).href
        : specifier
    return nextResolve(url, context)
  },
})
const { useDailyHandRewardRefresh } = await import('../src/composables/useDailyHandRewardRefresh.ts')
const { mounted, unmounted } = await import(fixtureUrl)
hooks.deregister()

test('reward days follow UTC settlement dates across month/year boundaries, regardless of timezone offsets', () => {
  const before = Date.parse('2026-11-30T23:59:59Z')
  const after = Date.parse('2026-12-01T00:00:00Z')
  assert.equal(utcRewardDay(after), utcRewardDay(before) + 1)
  assert.equal(utcRewardDay(Date.parse('2026-12-01T08:00:00+08:00')), utcRewardDay(after))
  assert.equal(millisecondsUntilNextUtcRewardDay(before), 1000)
  assert.equal(millisecondsUntilNextUtcRewardDay(after), 86_400_000)
  assert.equal(millisecondsUntilNextUtcRewardDay(Date.parse('2026-12-31T23:59:59.999Z')), 1)
})

test('open popup refreshes at UTC midnight and after resume; closing and unmounting stop refreshes', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date('2026-11-30T23:59:59Z') })
  const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' })
  const win = new EventTarget()
  Object.defineProperty(globalThis, 'document', { configurable: true, value: doc })
  Object.defineProperty(globalThis, 'window', { configurable: true, value: win })
  const scope = effectScope()
  const open = ref(true)
  let refreshes = 0
  mounted.length = 0
  unmounted.length = 0
  try {
    scope.run(() => useDailyHandRewardRefresh(() => open.value, () => refreshes++))
    mounted.forEach((callback) => callback())
    t.mock.timers.tick(999)
    assert.equal(refreshes, 0)
    t.mock.timers.tick(1)
    assert.equal(refreshes, 1)
    t.mock.timers.tick(86_400_000)
    assert.equal(refreshes, 2)

    doc.visibilityState = 'hidden'
    t.mock.timers.tick(86_400_000)
    assert.equal(refreshes, 2)
    doc.visibilityState = 'visible'
    doc.dispatchEvent(new Event('visibilitychange'))
    assert.equal(refreshes, 3)
    win.dispatchEvent(new Event('pageshow'))
    assert.equal(refreshes, 4)
    win.dispatchEvent(new CustomEvent('h5:visibility-change', { detail: { visible: false } }))
    assert.equal(refreshes, 4)
    win.dispatchEvent(new CustomEvent('h5:visibility-change', { detail: { visible: true } }))
    assert.equal(refreshes, 5)

    open.value = false
    await nextTick()
    t.mock.timers.tick(86_400_000)
    doc.dispatchEvent(new Event('visibilitychange'))
    assert.equal(refreshes, 5)

    open.value = true
    await nextTick()
    unmounted.forEach((callback) => callback())
    t.mock.timers.tick(86_400_000)
    win.dispatchEvent(new Event('pageshow'))
    assert.equal(refreshes, 5)
  } finally {
    unmounted.forEach((callback) => callback())
    scope.stop()
    if (previousDocument) Object.defineProperty(globalThis, 'document', previousDocument)
    else Reflect.deleteProperty(globalThis, 'document')
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})
