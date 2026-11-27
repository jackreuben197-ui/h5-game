import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { normalizeOfficialLink, readOfficialChannel } from '../src/features/officialLink/config.ts'
import { getEntryLocation } from '../src/utils/entryLocation.ts'

const fixtureUrl = `data:text/javascript,${encodeURIComponent(`
  export const state = { response: { code: 0, data: {} }, calls: [], channel: false, writes: [] };
  export default { async post(...args) { state.calls.push(args); return { data: state.response }; } };
  export const PUBLIC_STORE_APP_CONFIG = 'app';
  export const PUBLIC_STORE_DIAMOND_CONFIG = 'diamond';
  export const PUBLIC_STORE_UC_CONFIG = 'uc';
  export async function readPublicCache() { return null; }
  export async function readPublicCacheEntries() { return []; }
  export async function replacePublicCacheEntries(...args) { state.writes.push(args); }
  export const localStore = { getItem: (_key, fallback) => fallback, removeItem() {} };
  export const CHANNEL_PACKAGE_UC_CHARGE_ENABLED = false;
  export const configurePlatformDomains = () => true;
  export const getPrivateUcChargeConfigs = () => [];
  export const isChannelPackageHost = () => state.channel;
`)}`
const aliases = new Map([
  ['@/utils/entryLocation', new URL('../src/utils/entryLocation.ts', import.meta.url).href],
  ['@/utils/channelHost', new URL('../src/utils/channelHost.ts', import.meta.url).href],
  ['@/utils/playerInvitation', new URL('../src/utils/playerInvitation.ts', import.meta.url).href],
  ['@/api/http', fixtureUrl],
  ['@/api/config', new URL('../src/api/config.ts', import.meta.url).href],
  ['@/stores/appConfig', new URL('../src/stores/appConfig.ts', import.meta.url).href],
  ['@/features/officialLink/config', new URL('../src/features/officialLink/config.ts', import.meta.url).href],
  ['@/utils/indexedDB', fixtureUrl],
  ['@/utils/localStore', fixtureUrl],
  ['@/utils/channelPackage', fixtureUrl],
  ['@/constants/storageKey', `data:text/javascript,export default {}`],
])
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  const url = aliases.get(specifier)
  return url ? { url, shortCircuit: true } : nextResolve(specifier, context)
} })
const { postBeforeLoginConfigApi } = await import('../src/api/config.ts')
const { useAppConfigStore } = await import('../src/stores/appConfig.ts')
const { useOfficialWebsite } = await import('../src/composables/useOfficialWebsite.ts')
const channelPackage = await import('../src/utils/channelPackage.ts')
const { state } = await import(fixtureUrl)
hooks.deregister()

test('channel prefers the hash-route query and accepts earlier links without shared storage', () => {
  assert.equal(readOfficialChannel('https://dahh.chdas12.com/#/?channel=0HbQqG'), '0HbQqG')
  assert.equal(readOfficialChannel('https://play.example.com/?channel=aB3x9Q#/home'), 'aB3x9Q')
  assert.equal(readOfficialChannel('https://play.example.com/#/home?channel=Ab0002'), 'Ab0002')
  assert.equal(readOfficialChannel('https://play.example.com/?channel=first#/home?channel=second'), 'second')
  assert.equal(readOfficialChannel('https://play.example.com/?channel=first#/home?channel='), 'first')
  assert.equal(readOfficialChannel('https://play.example.com/#/home'), '')
})

test('normalizes A/B branding, rejects script image URLs, and clears invalid configurations', () => {
  const brand = normalizeOfficialLink({ version: 'B', desktop_name: ' Cloud ', desktop_icon: 'https://assets.example.com/app.png', lobby_icon: 'https://assets.example.com/lobby.png' })
  assert.equal(brand.desktop_name, 'Cloud')
  assert.equal(brand.version, 'B')
  assert.equal(normalizeOfficialLink({ version: 'B', desktop_icon: 'javascript:alert(1)' }).desktop_icon, '')
  assert.equal(normalizeOfficialLink({ version: 'A', lobby_icon: brand.lobby_icon }).lobby_icon, '')
  assert.deepEqual(normalizeOfficialLink({ version: 'invalid', ...{ desktop_name: 'stale' } }), normalizeOfficialLink(null))
})

test('the temporary entry uses the custom main domain and its channel regardless of the browser URL', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', { configurable: true, value: { location: { href: 'https://play.example.com/?channel=aB3x9Q#/home' } } })
  try {
    channelPackage.configurePlatformDomains({
      plat_domain_main_info: JSON.stringify({ data: [{ id: 6, domain: 'dahh.chdas12.com', domain_type: 2, status: 'active' }] }),
      plat_domain_qrcode_info: JSON.stringify({ data: [] }),
    })
    assert.equal(getEntryLocation().hostname, 'dahh.chdas12.com')
    assert.equal(getEntryLocation().href, 'https://dahh.chdas12.com/#/?channel=0HbQqG')
    assert.equal(channelPackage.isChannelPackageHost(), false)
    assert.equal(channelPackage.resolveInviteCode(), '')
    const payload = { no_auth_api_list: [1], global_config_req: { last_update_time: 0 } }
    await postBeforeLoginConfigApi(payload)
    assert.deepEqual(state.calls.at(-1)?.slice(0, 2), ['/config/before/login/config', { ...payload, official_channel: '0HbQqG' }])
    assert.equal('official_channel' in payload, false)
    window.location.href = 'https://play.example.com/#/home'
    await postBeforeLoginConfigApi(payload)
    assert.deepEqual(state.calls.at(-1)?.[1], { ...payload, official_channel: '0HbQqG' })
  } finally {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  }
})

test('brand selection uses the same public response and never leaks through persistent global config', async () => {
  setActivePinia(createPinia())
  const app = useAppConfigStore()
  state.response = { code: 0, data: { official_link: { version: 'B', desktop_name: 'Galaxy', desktop_icon: 'https://assets.example.com/galaxy.png', lobby_icon: '' }, global_config_resp: { global_config: { unrelated: 123 } } } }
  await app.ensureGuestGlobalConfig()
  assert.equal(app.officialLink.version, 'B')
  assert.equal(app.officialLink.desktop_name, 'Galaxy')
  assert.equal(app.officialLinkReady, true)
  const website = useOfficialWebsite()
  assert.equal(website.isOfficialVersionB.value, true)
  state.channel = true
  app.globalConfig = { unrelated: 124 }
  assert.equal(website.isOfficialVersionB.value, false)
  state.channel = false
  state.response = { code: 0, data: { official_link: { version: 'A' } } }
  await app.ensureGuestGlobalConfig(true)
  assert.deepEqual(app.officialLink, normalizeOfficialLink(null))
  assert.equal(website.isOfficialVersionB.value, false)
  assert.equal(JSON.stringify(state.writes).includes('Galaxy'), false)
  setActivePinia(createPinia())
  assert.deepEqual(useAppConfigStore().officialLink, normalizeOfficialLink(null))
})
