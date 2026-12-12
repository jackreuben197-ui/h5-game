import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const fixtureUrl = `data:text/javascript,${encodeURIComponent(`
  import { reactive } from 'vue';
  export const app = reactive({
    platformDomainsReady: true, officialLinkReady: true, globalConfig: {},
    officialLink: { version: 'A', desktop_name: '', desktop_icon: '' },
    async ensurePlatformDomainsReady() { return this.platformDomainsReady; },
  });
  export const user = reactive({
    channelDefaultClub: null,
    async ensureChannelDefaultClub() { return this.channelDefaultClub; },
  });
  export const state = reactive({ channel: false });
  export const useAppConfigStore = () => app;
  export const useUserInfoStore = () => user;
  export const isChannelPackageHost = () => state.channel;
`)}`
const aliases = new Map([
  ['@/stores/appConfig', fixtureUrl],
  ['@/stores/userInfo', fixtureUrl],
  ['@/utils/channelPackage', fixtureUrl],
  ['@/utils/safariWebApp', new URL('../src/utils/safariWebApp.ts', import.meta.url).href],
  ['vue', import.meta.resolve('vue')],
])
const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  const url = aliases.get(specifier)
  return url ? { url, shortCircuit: true } : nextResolve(specifier, context)
} })
const { useWebAppBranding } = await import('../src/composables/useWebAppBranding.ts')
const { app, user, state } = await import(fixtureUrl)
hooks.deregister()

test('official A/B and club entries share reactive display and installation branding without mixing sources', async context => {
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'window')
  Object.defineProperty(globalThis, 'window', {
    configurable: true, value: { location: { href: 'https://example.com/#/download?channel=BrandA' } },
  })
  context.after(() => {
    if (previous) Object.defineProperty(globalThis, 'window', previous)
    else Reflect.deleteProperty(globalThis, 'window')
  })
  const { branding, prepareWebClip } = useWebAppBranding()
  user.channelDefaultClub = { safari_label: 'Other club', safari_icon_url: 'https://assets.example.com/club.png' }
  for (const version of ['A', 'B']) {
    app.officialLink = { version, desktop_name: `Official ${version}`, desktop_icon: `https://assets.example.com/${version}.png` }
    assert.equal(branding.value.label, `Official ${version}`)
    const options = await prepareWebClip()
    assert.equal(options.label, branding.value.label)
    assert.equal(options.iconUrl, branding.value.iconUrl)
    assert.equal(options.url, 'https://example.com/?channel=BrandA')
  }
  state.channel = true
  assert.equal(branding.value.label, 'Other club')
  assert.equal((await prepareWebClip()).iconUrl, user.channelDefaultClub.safari_icon_url)
  user.channelDefaultClub = { safari_label: 'Updated club', safari_icon_url: 'https://assets.example.com/updated.png' }
  assert.equal(branding.value.label, 'Updated club')
  assert.equal((await prepareWebClip()).label, 'Updated club')
  user.channelDefaultClub.safari_label = 'Renamed club'
  assert.equal(branding.value.label, 'Renamed club')
  app.platformDomainsReady = false
  await assert.rejects(prepareWebClip(), /configuration is unavailable/)
  app.platformDomainsReady = true
  user.channelDefaultClub = null
  await assert.rejects(prepareWebClip(), /configuration is unavailable/)
  state.channel = false
  app.officialLink = { version: 'A', desktop_name: '', desktop_icon: '' }
  assert.equal(branding.value.label, 'Newpkr')
})
