import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { effectScope, nextTick, reactive } from 'vue'

const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
const stateUrl = moduleUrl(`export const state = { pending: [], calls: [], game: null, locale: null };`)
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
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const mocks = new Map([
      ['@/api/misc', apiMock],
      ['@/api/http', httpMock],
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
