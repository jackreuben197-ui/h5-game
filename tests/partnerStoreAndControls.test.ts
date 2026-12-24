import test from 'node:test'
import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import { createPinia, setActivePinia } from 'pinia'
import { nextTick } from 'vue'

const pinia = createPinia()
setActivePinia(pinia)
;(globalThis as Record<string, unknown>).__partnerTestPinia = pinia
const fixture = `data:text/javascript,${encodeURIComponent(`
  export const pinia = globalThis.__partnerTestPinia;
  export const calls = [];
  export const localStore = { getItem: (_key,fallback) => fallback, setItem(){}, removeItem(){} };
  export const dzpkPersistStorage = { getItem:()=>null,setItem(){} };
  export const useRoomListStore = () => ({clearRoomList(){},bootstrapRoomList(){}});
  export const useMttListStore = () => ({bootstrapMttList(){}});
  export const useCasinoStore = () => ({$reset(){}});
  export const useUserInfoStore = () => ({clearPrivateInfo(){},clearInfo(){}});
  export const isChannelPackageHost = () => false;
  export const pushTokenToCocos = () => {};
  export const pushTokenClearToCocos = () => {};
  export const showGameToast = text => calls.push(text);
  export const t = key => key;
`)} `.trim()
const aliases = new Set(
  [
    'utils/localStore',
    'stores/pinia',
    'stores/roomList',
    'stores/mttList',
    'stores/casino',
    'stores/userInfo',
    'utils/channelPackage',
    'bridge/sync/tokenSync',
    'components/Toast',
    'i18n',
  ].map((name) => `@/${name}`),
)
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (aliases.has(specifier)) return { url: fixture, shortCircuit: true }
    if (specifier.startsWith('@/'))
      return {
        url: new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href,
        shortCircuit: true,
      }
    if (specifier === './partnerPolicy')
      return {
        url: new URL('../src/session/partnerPolicy.ts', import.meta.url).href,
        shortCircuit: true,
      }
    return next(specifier, context)
  },
})
const { useGameStore } = await import('../src/stores/game.ts')
const { partnerFeatureDirective } = await import('../src/directives/partnerFeature.ts')
const { handlePartnerFeatureAction } = await import('../src/session/partnerFeatures.ts')
const { calls } = await import(fixture)
hooks.deregister()
const store = useGameStore(pinia)
const directive = partnerFeatureDirective as {
  mounted: (el: unknown, binding: unknown) => void
  beforeUnmount: (el: unknown) => void
}

function login() {
  store.setSessionToken('partner-token')
  store.setPartnerSession({
    partnerId: 1,
    partnerUserId: 'fixture',
    clubId: 49,
    entryMode: 2,
    roomId: 501,
    matchId: 0,
    returnUrl: 'https://partner.example',
    uiFlags: {
      hide_recharge: true,
      hide_withdraw: true,
      hide_account_modify: true,
      hide_club_switch: true,
      hide_lobby: true,
    },
  })
}
test.beforeEach(() => {
  store.$reset()
  calls.length = 0
  Object.assign(globalThis, {
    window: {
      location: { assign: (url: string) => calls.push(url) },
      open: (...args: unknown[]) => calls.push(args),
      dispatchEvent: () => true,
    },
  })
})

test('logout clears persisted partner identity and flags; renewal preserves the same account policy', () => {
  login()
  store.setPartnerFeatures([{ key: 'customer_service', action: 'hide' }])
  store.partnerBottomNavCount = 4
  store.setSessionToken('renewed-token')
  assert.equal(store.partnerSessionToken, 'renewed-token')
  assert.equal(store.isPartnerFeatureHidden('customer_service'), true)
  assert.equal(store.partnerBottomNavCount, 4)
  store.clearLogin()
  assert.equal(store.isPartnerUser, false)
  assert.equal(store.partnerSessionToken, '')
  assert.equal(store.partnerReturnUrl, '')
  assert.deepEqual(store.partnerFeatureMap, {})
  assert.equal(store.partnerBottomNavCount, undefined)
  assert.equal(store.isPartnerFeatureHidden('recharge'), false)
})

test('profile hydration may change the game-visible user ID without discarding the ticket identity', () => {
  login()
  store.setLoginUser({ account: 'fixture', nickname: 'fixture', userId: '7' })
  store.setLoginUser({ account: 'fixture', nickname: 'fixture', userId: '91252818' })
  assert.equal(store.isPartnerUser, true)
  assert.equal(store.partnerId, 1)
})

test('controls hide, restore, redirect and release their subscriptions', async () => {
  login()
  const element = new EventTarget() as EventTarget & { style: { display: string } }
  element.style = { display: 'inline-flex' }
  directive.mounted(element, { value: 'recharge' })
  assert.equal(element.style.display, 'none')
  const hiddenClick = new Event('click', { cancelable: true })
  element.dispatchEvent(hiddenClick)
  assert.equal(hiddenClick.defaultPrevented, true)
  store.setPartnerFeatures([
    { key: 'recharge', action: 'redirect', url: 'https://partner.example/deposit' },
  ])
  await nextTick()
  assert.equal(element.style.display, 'inline-flex')
  const redirectClick = new Event('click', { cancelable: true })
  element.dispatchEvent(redirectClick)
  assert.equal(redirectClick.defaultPrevented, true)
  assert.deepEqual(calls, ['https://partner.example/deposit'])
  store.clearLogin()
  await nextTick()
  const ordinaryClick = new Event('click', { cancelable: true })
  element.dispatchEvent(ordinaryClick)
  assert.equal(ordinaryClick.defaultPrevented, false)
  directive.beforeUnmount(element)
  login()
  await nextTick()
  assert.equal(element.style.display, 'inline-flex')
})

test('native redirects dispatch the documented host event and never silently navigate the current page', () => {
  login()
  store.setPartnerFeatures([
    {
      key: 'recharge',
      action: 'redirect',
      url: 'https://partner.example/deposit',
      open_mode: 'native',
    },
  ])
  const received: unknown[] = []
  window.dispatchEvent = ((event: CustomEvent) => {
    received.push(event.detail)
    event.preventDefault()
    return false
  }) as typeof window.dispatchEvent
  assert.equal(handlePartnerFeatureAction('recharge'), true)
  assert.deepEqual(received, [
    { key: 'recharge', url: 'https://partner.example/deposit', openMode: 'native' },
  ])
  assert.deepEqual(calls, [])
  window.dispatchEvent = () => true
  handlePartnerFeatureAction('recharge')
  assert.deepEqual(calls, ['UIClub_Fail'])
})
