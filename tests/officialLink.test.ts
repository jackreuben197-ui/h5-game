import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import { createPinia, setActivePinia } from 'pinia'
import { normalizeOfficialLink, officialActivityCacheKey, readOfficialChannel } from '../src/features/officialLink/config.ts'
import { getEntryLocation } from '../src/utils/entryLocation.ts'

const fixtureUrl = `data:text/javascript,${encodeURIComponent(`
  export const state = { response: { code: 0, data: {} }, calls: [], channel: false, writes: [], activityWrites: [], activityCache: new Map(), readActivity: null };
  export default { async post(...args) { state.calls.push(args); return { data: typeof state.response === 'function' ? await state.response() : state.response }; } };
  export const PUBLIC_STORE_APP_CONFIG = 'app';
  export const PUBLIC_STORE_DIAMOND_CONFIG = 'diamond';
  export const PUBLIC_STORE_UC_CONFIG = 'uc';
  export const PUBLIC_STORE_OFFICIAL_ACTIVITY = 'activity';
  export async function readPublicCache(store, key) {
    if (store !== 'activity') return null;
    return state.readActivity ? state.readActivity(key) : state.activityCache.get(key) ?? null;
  }
  export async function writePublicCache(store, value, key) {
    const copy = structuredClone(value);
    state.activityWrites.push({ store, key, value: copy });
    state.activityCache.set(key, copy);
  }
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

test('keeps the lobby wallet association only on version B with a bound club', () => {
  const association = {
    tribe_id: 10001,
    club_id: 20001,
    lobby_wallet_tribe_id: 10002,
    lobby_wallet_club_id: 20002,
    lobby_wallet_club_random_id: 320031,
    lobby_wallet_club_name: '远航俱乐部',
  }
  const brand = normalizeOfficialLink({ version: 'B', ...association })
  for (const [key, value] of Object.entries(association)) assert.equal(brand[key], value)
  for (const link of [{ ...association, version: 'A' }, { ...association, version: 'B', lobby_wallet_club_id: 0 }]) {
    const config = normalizeOfficialLink(link)
    assert.equal(config.lobby_wallet_club_id, 0)
    assert.equal(config.lobby_wallet_tribe_id, 0)
    assert.equal(config.lobby_wallet_club_name, '')
  }
})

test('each official URL sends its own channel without a hardcoded development override', async () => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const location = { href: 'https://play.example.com/?channel=aB3x9Q#/home' }
  Object.defineProperty(globalThis, 'location', { configurable: true, value: location })
  try {
    assert.equal(getEntryLocation().hostname, 'play.example.com')
    const payload = { global_config_req: { last_update_time: 0 } }
    await postBeforeLoginConfigApi(payload)
    assert.deepEqual(state.calls.at(-1)?.slice(0, 2), ['/config/before/login/config', { ...payload, official_channel: 'aB3x9Q' }])
    assert.equal('official_channel' in payload, false)
    location.href = 'https://other.example.com/#/?channel=New123'
    await postBeforeLoginConfigApi(payload)
    assert.equal(state.calls.at(-1)?.[1].official_channel, 'New123')
    location.href = 'https://play.example.com/#/home'
    await postBeforeLoginConfigApi(payload)
    assert.deepEqual(state.calls.at(-1)?.[1], payload)
  } finally {
    if (previous) Object.defineProperty(globalThis, 'location', previous)
    else Reflect.deleteProperty(globalThis, 'location')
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

test('normalizes alliance activity, preserves link order and clears unbound or absent data', () => {
  const activity = { tribe_id: 10001, activity_title: 'Weekend', activity_content: 'Line 1\nLine 2', activity_links: ['https://example.com/2', 'javascript:alert(1)', 'http://example.com/1'] }
  for (const version of ['A', 'B']) {
    const config = normalizeOfficialLink({ version, ...activity })
    assert.equal(config.tribe_id, 10001)
    assert.equal(config.activity_content, activity.activity_content)
    assert.deepEqual(config.activity_links, ['https://example.com/2', 'http://example.com/1'])
    assert.deepEqual(normalizeOfficialLink({ version, ...activity, activity_links: null }).activity_links, [])
    assert.equal(normalizeOfficialLink({ version, ...activity, tribe_id: 0 }).activity_title, '')
  }
})

test('refresh picks up a rebound alliance and an intentional announcement clear', async () => {
  setActivePinia(createPinia())
  const app = useAppConfigStore()
  for (const tribe_id of [10001, 10002]) {
    state.response = { code: 0, data: { official_link: { version: 'A', tribe_id, activity_title: String(tribe_id), activity_content: 'Body', activity_links: ['https://example.com'] } } }
    assert.equal(await app.ensureGuestGlobalConfig(true), true)
    assert.equal(app.officialLink.activity_title, String(tribe_id))
  }
  state.response = { code: 0, data: { official_link: { version: 'A', tribe_id: 10002, activity_title: '', activity_content: '', activity_links: null } } }
  await app.ensureGuestGlobalConfig(true)
  assert.equal(app.officialLink.activity_title, '')
  assert.equal(app.officialLink.activity_content, '')
  assert.deepEqual(app.officialLink.activity_links, [])
  state.response = { code: 90003, data: {} }
  assert.equal(await app.ensureGuestGlobalConfig(true), false)
})


async function withOfficialLocation(href: string, run: (location: { href: string }) => Promise<void>) {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'location')
  const location = { href }
  Object.defineProperty(globalThis, 'location', { configurable: true, value: location })
  try { await run(location) } finally {
    if (previous) Object.defineProperty(globalThis, 'location', previous)
    else Reflect.deleteProperty(globalThis, 'location')
  }
}

const cachedActivity = (title: string, tribe_id = 10001) => ({
  tribe_id, activity_title: title, activity_content: 'Body', activity_links: ['https://example.com/event'], activity_switch: 1,
})

test('announcement cache isolates origin and channel while sharing normal route navigation', () => {
  const key = officialActivityCacheKey('https://play.example.com/#/?channel=First1')
  assert.equal(key, officialActivityCacheKey('https://play.example.com/#/home?channel=First1&section=mtt'))
  assert.notEqual(key, officialActivityCacheKey('https://play.example.com/#/?channel=Other2'))
  assert.notEqual(key, officialActivityCacheKey('https://other.example.com/#/?channel=First1'))
  assert.notEqual(key, officialActivityCacheKey('https://play.example.com/#/home'))
})

test('a fresh app restores the announcement without restoring cached A/B branding', async () => {
  await withOfficialLocation('https://play.example.com/#/?channel=Cache1', async () => {
    state.activityCache.clear()
    setActivePinia(createPinia())
    state.response = { code: 0, data: { official_link: { version: 'B', desktop_name: 'Private Brand', ...cachedActivity('Cached event') } } }
    await useAppConfigStore().ensureGuestGlobalConfig(true)
    setActivePinia(createPinia())
    const app = useAppConfigStore()
    await app.restoreOfficialActivityCache()
    assert.equal(app.officialLink.activity_title, 'Cached event')
    assert.equal(app.officialLink.version, 'A')
    assert.equal(app.officialLink.desktop_name, '')
    assert.equal(app.officialLinkReady, false)
    const snapshot = state.activityCache.get(officialActivityCacheKey(location.href))
    assert.deepEqual(snapshot, cachedActivity('Cached event'))
  })
})

test('silent refresh keeps cached content visible, applies a rebound alliance and caches an intentional clear', async () => {
  await withOfficialLocation('https://play.example.com/#/?channel=Cache2', async () => {
    const key = officialActivityCacheKey(location.href)
    state.activityCache.set(key, cachedActivity('Cached event'))
    setActivePinia(createPinia())
    const app = useAppConfigStore()
    await app.restoreOfficialActivityCache()
    let finish: (value: unknown) => void = () => {}
    state.response = () => new Promise((resolve) => { finish = resolve })
    const refreshing = app.ensureGuestGlobalConfig(true, true)
    assert.equal(app.officialLink.activity_title, 'Cached event')
    assert.deepEqual(state.calls.at(-1)?.[2], { suppressBusinessToast: true, suppressErrorToast: true })
    finish({ code: 0, data: { official_link: { version: 'A', ...cachedActivity('New alliance event', 10002) } } })
    assert.equal(await refreshing, true)
    assert.equal(app.officialLink.activity_title, 'New alliance event')
    assert.equal(state.activityCache.get(key).tribe_id, 10002)
    state.response = { code: 90003, data: {} }
    assert.equal(await app.ensureGuestGlobalConfig(true, true), false)
    assert.equal(app.officialLink.activity_title, 'New alliance event')
    state.response = { code: 0, data: { official_link: { version: 'A', tribe_id: 10002, activity_title: '', activity_content: '', activity_links: null } } }
    await app.ensureGuestGlobalConfig(true, true)
    assert.equal(app.officialLink.activity_title, '')
    assert.deepEqual(state.activityCache.get(key).activity_links, [])
    setActivePinia(createPinia())
    const reopened = useAppConfigStore()
    await reopened.restoreOfficialActivityCache()
    assert.equal(reopened.officialLink.activity_content, '')
    assert.deepEqual(reopened.officialLink.activity_links, [])
  })
})

test('late disk reads never overwrite a fresh server announcement', async () => {
  await withOfficialLocation('https://play.example.com/#/?channel=Cache3', async () => {
    setActivePinia(createPinia())
    const app = useAppConfigStore()
    let finish: (value: unknown) => void = () => {}
    state.readActivity = () => new Promise((resolve) => { finish = resolve })
    try {
      const restoring = app.restoreOfficialActivityCache()
      state.response = { code: 0, data: { official_link: { version: 'A', ...cachedActivity('Fresh event') } } }
      await app.ensureGuestGlobalConfig(true, true)
      finish(cachedActivity('Stale event'))
      await restoring
      assert.equal(app.officialLink.activity_title, 'Fresh event')
    } finally { state.readActivity = null }
  })
})

test('switching links restores only the matching announcement and rejects late responses from another link', async () => {
  await withOfficialLocation('https://play.example.com/#/?channel=Cache4', async (location) => {
    const oldHref = location.href
    const oldKey = officialActivityCacheKey(oldHref)
    const newHref = 'https://play.example.com/#/?channel=Cache5'
    state.activityCache.set(oldKey, cachedActivity('First event'))
    state.activityCache.set(officialActivityCacheKey(newHref), cachedActivity('Second event', 10002))
    setActivePinia(createPinia())
    const app = useAppConfigStore()
    await app.restoreOfficialActivityCache()
    let finish: (value: unknown) => void = () => {}
    state.response = () => new Promise((resolve) => { finish = resolve })
    const oldRequest = app.ensureGuestGlobalConfig(true, true)
    location.href = newHref
    await app.restoreOfficialActivityCache()
    assert.equal(app.officialLink.activity_title, 'Second event')
    finish({ code: 0, data: { official_link: { version: 'A', ...cachedActivity('Late first event') } } })
    assert.equal(await oldRequest, false)
    assert.equal(app.officialLink.activity_title, 'Second event')
    assert.equal(state.activityCache.get(oldKey).activity_title, 'First event')
    location.href = 'https://play.example.com/#/?channel=Absent'
    await app.restoreOfficialActivityCache()
    assert.equal(app.officialLink.activity_title, '')
  })
})

test('A and B default to enabled, honor the activity switch and retain hidden announcement content', () => {
  for (const version of ['A', 'B']) {
    const source = { version, ...cachedActivity('Retained announcement') }
    assert.equal(normalizeOfficialLink({ ...source, activity_switch: undefined }).activity_switch, 1)
    const disabled = normalizeOfficialLink({ ...source, activity_switch: 2 })
    assert.equal(disabled.activity_switch, 2)
    assert.equal(disabled.activity_title, 'Retained announcement')
    assert.equal(disabled.activity_links.length, 1)
  }
})

test('support belongs to the official internal alliance ID and never survives an unbound or absent configuration', () => {
  for (const version of ['A', 'B']) {
    const source = { version, tribe_id: 10001, support_im_rid: ' help10001 ', support_user_id: 302 }
    const config = normalizeOfficialLink(source)
    assert.equal(config.tribe_id, 10001)
    assert.equal(config.support_im_rid, 'help10001')
    assert.equal(config.support_user_id, 302)
    assert.equal(normalizeOfficialLink({ ...source, tribe_id: 0 }).support_im_rid, '')
    assert.equal(normalizeOfficialLink({ ...source, tribe_id: 0 }).support_user_id, 0)
    assert.equal(normalizeOfficialLink({ ...source, support_user_id: -1 }).support_user_id, 0)
    assert.equal(normalizeOfficialLink({ version }).support_im_rid, '')
  }
})

test('activity cache restores disabled state and a server refresh re-enables the same announcement', async () => {
  await withOfficialLocation('https://play.example.com/#/?channel=Switch', async () => {
    const key = officialActivityCacheKey(location.href)
    state.activityCache.set(key, { ...cachedActivity('Retained'), activity_switch: 2 })
    setActivePinia(createPinia())
    const app = useAppConfigStore()
    const website = useOfficialWebsite()
    await app.restoreOfficialActivityCache()
    assert.equal(website.isOfficialActivityEnabled.value, false)
    assert.equal(app.officialLink.activity_title, 'Retained')
    state.response = { code: 0, data: { official_link: { version: 'B', ...cachedActivity('Retained') } } }
    await app.ensureGuestGlobalConfig(true, true)
    assert.equal(website.isOfficialActivityEnabled.value, true)
    assert.equal(state.activityCache.get(key).activity_switch, 1)
    assert.equal(app.officialLink.activity_title, 'Retained')
  })
})

test('switching official URLs clears the previous alliance support before restoring an announcement', async () => {
  await withOfficialLocation('https://play.example.com/#/?channel=Support1', async location => {
    setActivePinia(createPinia())
    const app = useAppConfigStore()
    state.response = { code: 0, data: { official_link: { version: 'B', ...cachedActivity('First'), support_im_rid: 'help1', support_user_id: 302 } } }
    await app.ensureGuestGlobalConfig(true, true)
    assert.equal(app.officialLink.support_im_rid, 'help1')
    location.href = 'https://play.example.com/#/?channel=Support2'
    state.activityCache.set(officialActivityCacheKey(location.href), cachedActivity('Other', 10002))
    await app.restoreOfficialActivityCache()
    assert.equal(app.officialLink.tribe_id, 10002)
    assert.equal(app.officialLink.support_im_rid, '')
    assert.equal(app.officialLink.support_user_id, 0)
  })
})
