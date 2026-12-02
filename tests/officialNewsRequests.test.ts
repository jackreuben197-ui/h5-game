import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { effectScope, nextTick, reactive } from 'vue'

const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
const stateUrl = moduleUrl(`export const state = {
  pending: [], calls: [], game: null, locale: null,
  cache: new Map(), reads: [], writes: [], pendingReads: [], deferCache: false,
};`)
const apiMock = moduleUrl(`
  import { state } from '${stateUrl}';
  export function postMiscArtiClePushListApi(payload) {
    state.calls.push(payload);
    return new Promise((resolve, reject) => state.pending.push({ resolve, reject }));
  }
`)
const httpMock = moduleUrl(`
  export const calls = [];
  export default { async post(...args) { calls.push(args); return { data: { code: 0, data: {} } }; } };
`)
const cacheMock = moduleUrl(`
  import { state } from '${stateUrl}';
  export const toPlain = value => JSON.parse(JSON.stringify(value));
  export const userCache = userId => ({
    async get(store, key) {
      state.reads.push({ userId, store, key });
      if (state.deferCache) return new Promise(resolve => state.pendingReads.push(resolve));
      return state.cache.get(JSON.stringify([userId, store, key])) ?? null;
    },
    async put(store, key, value) {
      if (!userId) return;
      const plain = structuredClone(value);
      state.writes.push({ userId, store, key, value: plain });
      state.cache.set(JSON.stringify([userId, store, key]), plain);
    },
  });
`)
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const mocks = new Map([
      ['@/api/misc', apiMock],
      ['@/api/http', httpMock],
      ['@/utils/userCache', cacheMock],
      ['@/stores/game', moduleUrl(`import { state } from '${stateUrl}'; export const useGameStore = () => state.game;`)],
      ['@/i18n', moduleUrl(`import { state } from '${stateUrl}'; export const toServerLang = () => state.locale.value; export const t = key => key;`)],
    ])
    if (mocks.has(specifier)) return { url: mocks.get(specifier)!, shortCircuit: true }
    if (specifier.startsWith('@/')) return nextResolve(new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href, context)
    return nextResolve(specifier, context)
  },
})
const { useOfficialNews } = await import('../src/composables/useOfficialNews.ts')
const misc = await import('../src/api/misc.ts')
const { state } = await import(stateUrl)
const { calls: httpCalls } = await import(httpMock)
hooks.deregister()

test.beforeEach(() => {
  state.pending = []
  state.calls = []
  state.cache.clear()
  state.reads = []
  state.writes = []
  state.pendingReads = []
  state.deferCache = false
  state.locale = reactive({ value: 'zh_CN' })
})

function openFeed() {
  const scope = effectScope()
  const feed = scope.run(() => useOfficialNews())!
  return { scope, feed }
}

async function complete(index: number, ids: number[], total = ids.length) {
  state.pending[index].resolve({
    code: 0,
    data: { list: ids.map(id => ({ article_list: [{ id, title: `Article ${id}` }] })), total },
  })
  await nextTick()
}

function seedCache(userId: string, lang: string, id: number) {
  const cached = {
    groups: [{ key: `:${id}`, publishedAt: '', main: { id, title: `Cached ${id}`, cover: '' }, children: [] }],
    offset: 1,
    finished: true,
  }
  state.cache.set(JSON.stringify([userId, 'official_news', lang]), cached)
  return cached
}

test('paging retries at the same offset and refresh wins against a late page or previous language/session', async () => {
  state.game = reactive({ sessionToken: 'guest-session' })
  state.locale = reactive({ value: 'zh_CN' })
  const scope = effectScope()
  const feed = scope.run(() => useOfficialNews())!
  const complete = async (index: number, id: number, total = 40) => {
    state.pending[index].resolve({ code: 0, data: { list: [{ article_list: [{ id }] }], total } })
    await nextTick()
  }
  try {
    assert.deepEqual(state.calls[0], { types: [1], lang: 'zh_CN', limit: 20, offset: 0 })
    await complete(0, 1)
    const second = feed.loadMore()
    assert.equal(state.calls[1].offset, 1)
    state.pending[1].reject(new Error('network failure'))
    await second
    assert.equal(feed.groups.value[0]!.main.id, 1)
    assert.equal(feed.error.value, 'network failure')

    const retry = feed.loadMore()
    assert.equal(state.calls[2].offset, 1)
    const refresh = feed.refresh()
    await complete(3, 8, 1)
    await refresh
    await complete(2, 2)
    await retry
    assert.deepEqual(feed.groups.value.map(group => group.main.id), [8])
    assert.equal(feed.finished.value, true)

    state.locale.value = 'en_US'
    await nextTick()
    assert.equal(state.calls[4].lang, 'en_US')
    assert.equal(state.calls[4].offset, 0)
    assert.deepEqual(feed.groups.value, [])
    state.game.sessionToken = 'new-user-session'
    await nextTick()
    await complete(5, 9, 1)
    await complete(4, 10, 1)
    assert.deepEqual(feed.groups.value.map(group => group.main.id), [9])

    state.game.sessionToken = ''
    await nextTick()
    assert.deepEqual(feed.groups.value, [])
    assert.equal(feed.loading.value, false)
    assert.equal(state.calls.length, 6)
  } finally { scope.stop() }
})

test('reopening restores every cached page synchronously and revalidates without loading flashes', async () => {
  state.game = reactive({ sessionToken: 'runtime-cache-session', loginUserId: '' })
  const first = openFeed()
  await complete(0, Array.from({ length: 20 }, (_, index) => index + 1), 40)
  const nextPage = first.feed.loadMore()
  await complete(1, [21, 22, 23, 24, 25], 40)
  await nextPage
  first.scope.stop()

  const second = openFeed()
  try {
    assert.equal(second.feed.groups.value.length, 25)
    assert.equal(second.feed.loading.value, false)
    assert.equal(second.feed.revalidating.value, true)
    assert.deepEqual(state.calls[2], { types: [1], lang: 'zh_CN', limit: 25, offset: 0 })
    await second.feed.loadMore()
    assert.equal(state.calls.length, 3)

    state.pending[2].reject(new Error('offline'))
    await nextTick()
    assert.equal(second.feed.groups.value.length, 25)
    assert.equal(second.feed.error.value, '')
    assert.equal(second.feed.revalidating.value, false)
    const more = second.feed.loadMore()
    assert.equal(state.calls[3].offset, 25)
    await complete(3, [26], 26)
    await more
    assert.equal(second.feed.groups.value.length, 26)
    assert.equal(second.feed.finished.value, true)
  } finally { second.scope.stop() }
})

test('persistent cache is scoped to the user and language and stale requests cannot repopulate it', async () => {
  state.game = reactive({ sessionToken: 'persistent-cache-session', loginUserId: 'user-a' })
  seedCache('user-a', 'zh_CN', 1)
  seedCache('user-a', 'en_US', 2)
  const { scope, feed } = openFeed()
  try {
    await nextTick()
    assert.equal(feed.groups.value[0]!.main.id, 1)
    assert.equal(feed.loading.value, false)
    assert.equal(feed.revalidating.value, true)

    state.locale.value = 'en_US'
    await nextTick()
    await nextTick()
    assert.equal(feed.groups.value[0]!.main.id, 2)
    assert.equal(state.calls[1].lang, 'en_US')
    await complete(0, [10])
    assert.equal(feed.groups.value[0]!.main.id, 2)

    state.game.loginUserId = 'user-b'
    await nextTick()
    await nextTick()
    assert.deepEqual(feed.groups.value, [])
    await complete(1, [20])
    assert.deepEqual(feed.groups.value, [])
    await complete(2, [30])
    assert.equal(feed.groups.value[0]!.main.id, 30)
    assert.deepEqual(state.writes.map(({ userId, store, key }) => [userId, store, key]), [
      ['user-b', 'official_news', 'en_US'],
    ])
    assert.equal(state.writes[0].value.offset, 1)
    assert.equal(state.writes[0].value.finished, true)
    assert.equal(state.writes[0].value.groups[0].main.id, 30)

    state.game.sessionToken = ''
    await nextTick()
    assert.deepEqual(feed.groups.value, [])
    assert.equal(feed.loading.value, false)
  } finally { scope.stop() }
})

test('manual refresh wins over late cache hydration and disposed requests never overwrite saved data', async () => {
  state.game = reactive({ sessionToken: 'cache-hydration-session', loginUserId: 'hydration-user' })
  const cached = seedCache('hydration-user', 'zh_CN', 1)
  state.deferCache = true
  const { scope, feed } = openFeed()
  try {
    assert.equal(feed.loading.value, true)
    await feed.loadMore()
    assert.equal(state.calls.length, 0)
    const refresh = feed.refresh()
    await complete(0, [2])
    await refresh
    state.pendingReads[0](cached)
    await nextTick()
    assert.equal(feed.groups.value[0]!.main.id, 2)
    assert.equal(state.calls.length, 1)

    const late = feed.refresh()
    scope.stop()
    await complete(1, [3])
    await late
    assert.equal(state.writes.length, 1)
    assert.equal(state.writes[0].value.groups[0].main.id, 2)
  } finally { scope.stop() }
})

test('failed pull refresh retains cards and can retry even when the cached list was finished', async () => {
  state.game = reactive({ sessionToken: 'refresh-cache-session', loginUserId: '' })
  const { scope, feed } = openFeed()
  try {
    await complete(0, [1])
    const refresh = feed.refresh()
    assert.equal(feed.groups.value[0]!.main.id, 1)
    assert.equal(feed.refreshing.value, true)
    state.pending[1].reject(new Error('refresh failed'))
    await refresh
    assert.equal(feed.groups.value[0]!.main.id, 1)
    assert.equal(feed.finished.value, true)
    assert.equal(feed.refreshing.value, false)
    assert.equal(feed.error.value, 'refresh failed')

    const retry = feed.loadMore()
    assert.equal(state.calls[2].offset, 0)
    await complete(2, [])
    await retry
    assert.deepEqual(feed.groups.value, [])
    assert.equal(feed.finished.value, true)
    assert.equal(feed.error.value, '')
  } finally { scope.stop() }

  const reopened = openFeed()
  try {
    assert.deepEqual(reopened.feed.groups.value, [])
    assert.equal(reopened.feed.finished.value, true)
    assert.equal(reopened.feed.loading.value, false)
    assert.equal(reopened.feed.revalidating.value, true)
    await complete(3, [4])
    assert.equal(reopened.feed.groups.value[0]!.main.id, 4)
  } finally { reopened.scope.stop() }
})

test('article list, detail and read increments accept guest sessions and preserve the existing API contract', async () => {
  await misc.postMiscArtiClePushListApi({ types: [1], lang: 'zh_CN', offset: 0, limit: 20 })
  await misc.postMiscArtiCleIdApi({ offset: 0, limit: 0 }, { id: 42 })
  await misc.postMiscArtiClenumSetApi({ id: 42, read_num: 1, repost_num: 0, like_num: 0 })
  assert.deepEqual(httpCalls.map((call: unknown[]) => call[0]), [
    '/misc/article/push/list', '/misc/article/42', '/misc/article/num/set',
  ])
  httpCalls.forEach((call: unknown[]) => assert.equal((call[2] as { allowGuestAccount: boolean }).allowGuestAccount, true))
  assert.deepEqual(httpCalls[2][1], { id: 42, read_num: 1, repost_num: 0, like_num: 0 })
})
