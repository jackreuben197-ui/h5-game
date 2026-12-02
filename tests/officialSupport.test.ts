import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const fixtureUrl = `data:text/javascript,${encodeURIComponent(`
  export const state = { app: { officialLink: {} }, allowed: true, pendingLogin: null, calls: [], toasts: [], opened: [], language: 'zh_CN', response: null };
  export default { async post(...args) { state.calls.push(args); return { data: typeof state.response === 'function' ? await state.response() : state.response }; } };
  export const useAppConfigStore = () => state.app;
  export const requireRealUser = action => { if (!state.allowed) state.pendingLogin = action; return state.allowed; };
  export const showGameToast = message => state.toasts.push(message);
  export const t = key => key;
  export const toServerLang = () => state.language;
  export const promoteRoomDisplayFields = room => room;
`)}`
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === '@/api/cmsext') return { url: new URL('../src/api/cmsext.ts', import.meta.url).href, shortCircuit: true }
  if (['@/api/http', '@/stores/appConfig', '@/session/realUserGate', '@/components/Toast', '@/i18n', '@/utils/lobbyDisplayFields'].includes(specifier)) {
    return { url: fixtureUrl, shortCircuit: true }
  }
  return nextResolve(specifier, context)
} })
const { useOfficialSupport } = await import('../src/composables/useOfficialSupport.ts')
const { state } = await import(fixtureUrl)
hooks.deregister()

function reset() {
  state.app.officialLink = { tribe_id: 35, support_im_rid: 'help35', support_user_id: 302 }
  state.allowed = true
  state.pendingLogin = null
  state.calls = []
  state.toasts = []
  state.opened = []
  state.language = 'zh_CN'
  state.response = { code: 0, data: { im_link: 'https://support.example.com/chat?rid=help35' } }
  return useOfficialSupport()
}

const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { assign: url => state.opened.push(url) } } })
test.after(() => {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
  else Reflect.deleteProperty(globalThis, 'window')
})

test('opens the server link with type 5 and the exact internal alliance ID and language', async () => {
  const { openOfficialSupport } = reset()
  state.language = 'pt_BR'
  await openOfficialSupport()
  assert.deepEqual(state.calls, [[
    '/cmsext/im/service/link',
    { im_service_type: 5, tribe_id: 35, language: 'pt_BR' },
    { suppressBusinessToast: true },
  ]])
  assert.deepEqual(state.opened, ['https://support.example.com/chat?rid=help35'])
})

test('requires a real login and resumes the same action after login', async () => {
  const { openOfficialSupport } = reset()
  state.allowed = false
  await openOfficialSupport()
  assert.equal(state.calls.length, 0)
  assert.equal(state.pendingLogin, openOfficialSupport)
  state.allowed = true
  await state.pendingLogin()
  assert.equal(state.calls.length, 1)
})

test('unbound official links never request or fall back to the global official service', async () => {
  for (const config of [{ tribe_id: 0, support_im_rid: '' }, { tribe_id: 35, support_im_rid: '' }]) {
    const { openOfficialSupport } = reset()
    state.app.officialLink = config
    await openOfficialSupport()
    assert.equal(state.calls.length, 0)
    assert.equal(state.opened.length, 0)
    assert.deepEqual(state.toasts, ['UIGlobalCustomerServiceChat_AdminAgain'])
  }
})

test('reports the server error after support is unbound and refuses invalid links', async () => {
  const { openOfficialSupport } = reset()
  state.response = { code: 20001, message: '客服暂不可用', data: null }
  await openOfficialSupport()
  assert.deepEqual(state.toasts, ['客服暂不可用'])
  assert.equal(state.opened.length, 0)
  state.response = { code: 999999, data: null }
  await openOfficialSupport()
  assert.equal(state.toasts.at(-1), 'error999')
  for (const im_link of ['', 'javascript:alert(1)', 'not-a-url']) {
    state.response = { code: 0, data: { im_link } }
    await openOfficialSupport()
    assert.equal(state.opened.length, 0)
    assert.equal(state.toasts.at(-1), 'error999')
  }
})

test('serializes clicks and ignores a late response after switching alliances', async () => {
  const { openOfficialSupport, openingSupport } = reset()
  let finish: (value: unknown) => void = () => {}
  state.response = () => new Promise(resolve => { finish = resolve })
  const pending = openOfficialSupport()
  assert.equal(openingSupport.value, true)
  await openOfficialSupport()
  assert.equal(state.calls.length, 1)
  state.app.officialLink = { tribe_id: 36, support_im_rid: 'other' }
  finish({ code: 0, data: { im_link: 'https://support.example.com/old' } })
  await pending
  assert.equal(state.opened.length, 0)
  assert.equal(openingSupport.value, false)
})

test('a network failure releases the busy state so the user can retry', async () => {
  const { openOfficialSupport, openingSupport } = reset()
  state.response = () => Promise.reject(new Error('offline'))
  await openOfficialSupport()
  assert.equal(openingSupport.value, false)
  assert.equal(state.opened.length, 0)
  state.response = { code: 0, data: { im_link: 'https://support.example.com/retry' } }
  await openOfficialSupport()
  assert.deepEqual(state.opened, ['https://support.example.com/retry'])
})
