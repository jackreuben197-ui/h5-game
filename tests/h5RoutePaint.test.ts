import assert from 'node:assert/strict'
import test from 'node:test'
import { nextTick, ref } from 'vue'
import type { Router } from 'vue-router'
import { markH5HomeMounted, waitForH5RoutePaint } from '../src/utils/firstPaint.ts'

test('the first route paints before deferred resources may load', async (t) => {
  const frames: FrameRequestCallback[] = []
  const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { requestAnimationFrame: (callback: FrameRequestCallback) => frames.push(callback) },
  })
  t.after(() => {
    if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
    else Reflect.deleteProperty(globalThis, 'window')
  })

  const currentRoute = ref({ name: 'lobby' })
  const router = { currentRoute, isReady: async () => {} } as unknown as Router
  const painted = waitForH5RoutePaint(router)
  await nextTick()
  assert.equal(frames.length, 0, 'route readiness alone does not mount the async home layout')

  markH5HomeMounted()
  await nextTick()
  assert.equal(frames.length, 1)
  frames.shift()!(0)
  assert.equal(frames.length, 1, 'a second frame lets the browser paint the mounted page')
  frames.shift()!(16)
  await painted
})
