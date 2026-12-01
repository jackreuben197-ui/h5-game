import assert from 'node:assert/strict'
import test from 'node:test'
import { createMemoryHistory, createRouter } from 'vue-router'
import { createOfficialChannelGuard } from '../src/features/officialLink/navigation.ts'
import { readOfficialChannel } from '../src/features/officialLink/config.ts'

function createOfficialRouter(entryHref = '') {
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/', redirect: '/home' },
      ...['/home', '/official/news', '/mine'].map(path => ({ path, component: {} })),
    ],
  })
  router.beforeEach(createOfficialChannelGuard(() => entryHref || (
    `https://dahh.chdas12.com/#${router.currentRoute.value.fullPath}`
  )))
  return router
}

test('hash channel survives the home redirect, navigation, history back and a deep-link refresh', async () => {
  const router = createOfficialRouter()
  await router.push('/?channel=0HbQqG')
  assert.equal(router.currentRoute.value.path, '/home')
  assert.equal(router.currentRoute.value.query.channel, '0HbQqG')
  await router.push('/official/news?source=shortcut')
  assert.deepEqual(router.currentRoute.value.query, { source: 'shortcut', channel: '0HbQqG' })
  const deepLink = `https://dahh.chdas12.com/#${router.currentRoute.value.fullPath}`
  const reloaded = createOfficialRouter(deepLink)
  await reloaded.push(new URL(deepLink).hash.slice(1))
  assert.equal(readOfficialChannel(deepLink), reloaded.currentRoute.value.query.channel)
  const returned = new Promise<void>(resolve => {
    const stop = router.afterEach(() => { stop(); resolve() })
  })
  router.back()
  await returned
  assert.equal(router.currentRoute.value.path, '/home')
  assert.equal(router.currentRoute.value.query.channel, '0HbQqG')
})

test('links without a channel keep their original routes and query', async () => {
  const router = createOfficialRouter()
  await router.push('/home')
  await router.push('/mine?source=menu')
  assert.deepEqual(router.currentRoute.value.query, { source: 'menu' })
})
