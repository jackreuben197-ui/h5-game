import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { readOfficialChannel } from '../src/features/officialLink/config.ts'
import { withPlayerInviter } from '../src/utils/playerInvitation.ts'

const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
const aliases = new Map([
  ['@/constants/storageKey', new URL('../src/constants/storageKey.ts', import.meta.url).href],
  ['@/utils/channelHost', new URL('../src/utils/channelHost.ts', import.meta.url).href],
  ['@/utils/channelPackage', new URL('../src/utils/channelPackage.ts', import.meta.url).href],
  ['@/utils/telegramStartParam', new URL('../src/utils/telegramStartParam.ts', import.meta.url).href],
  ['@/utils/appConfig', moduleUrl('export const appConfig = { channelMainDomain: "test2-game.awanptest.com" };')],
  ['@/utils/playerInvitation', new URL('../src/utils/playerInvitation.ts', import.meta.url).href],
  ['@/utils/entryLocation', new URL('./fixtures/entryLocation.ts', import.meta.url).href],
  ['@/utils/localStore', moduleUrl('export const localStore = { getItem: () => null, setItem() {}, removeItem() {} };')],
])
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    const url = aliases.get(specifier)
    return url ? { url, shortCircuit: true } : nextResolve(specifier, context)
  },
})
const channel = await import('../src/utils/channelPackage.ts')
const { extractInvitationLink } = await import('../src/utils/clubInvitation.ts')
hooks.deregister()
const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const mainDomains = ['one', 'two', 'three', 'four', 'five'].map(name => `${name}.example.com`)
test.beforeEach(() => {
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      location: new URL('https://one.example.com/#/club?channel=BrandA'),
      history: { state: null, replaceState(_state: unknown, _title: string, url: string) { window.location.href = url } },
    },
  })
  channel.configurePlatformDomains({
    plat_domain_main_info: { data: [
      { domain: 'legacy-main.example.com', domain_type: 2, status: 'active' },
    ] },
    plat_domain_official_info: { data: [
      ...mainDomains.map(domain => ({ domain, domain_type: 3, status: 'active' })),
      { domain: 'disabled.example.com', domain_type: 3, status: 'suspended' },
      { domain: 'wrong-type.example.com', domain_type: 2, status: 'active' },
    ] },
    plat_domain_qrcode_info: { data: [{ domain: 'qr.example.com', domain_type: 1, status: 'active' }] },
  })
})
test.after(() => {
  if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow)
  else Reflect.deleteProperty(globalThis, 'window')
})

for (const brand of ['BrandA', 'BrandB']) {
  test(`${brand} shares use every active main domain and retain club, partner and inviter`, t => {
    window.location.hash = `/club?channel=${brand}`
    const random = t.mock.method(Math, 'random')
    for (const [index, domain] of mainDomains.entries()) {
      random.mock.mockImplementation(() => (index + .1) / mainDomains.length)
      for (const agent of [false, true]) {
        const url = new URL(agent
          ? channel.buildChannelAgentInviteUrl('AgentCode', 'ClubCode', 'https://private.example.com', 123456)
          : channel.buildChannelPlayerInviteUrl(123456, 'ClubCode', 'https://private.example.com'))
        assert.equal(url.hostname, domain)
        assert.equal(readOfficialChannel(url.href), brand)
        const params = new URLSearchParams(url.hash.split('?')[1])
        assert.equal(params.get('invite_code'), 'ClubCode')
        assert.equal(params.get('random_id'), '123456')
        assert.equal(params.get('i'), agent ? 'AgentCode' : null)
        assert.equal(channel.isChannelPackageHost(url.hostname), false)
      }
    }
  })
}

test('empty official pool falls back to the current official origin while private sharing stays unchanged', () => {
  channel.configurePlatformDomains({ plat_domain_main_info: { data: [] }, plat_domain_qrcode_info: { data: [] } })
  window.location.href = 'https://test2-game.awanptest.com/#/club?channel=BrandB'
  assert.equal(new URL(channel.buildChannelClubInviteUrl('ClubCode', 'https://private.example.com')).origin, window.location.origin)
  window.location.href = 'https://private.example.com/#/club?channel=BrandB'
  assert.equal(channel.buildChannelClubInviteUrl('ClubCode', 'https://custom.example.com'), 'https://custom.example.com/#/home')
})

test('official invite context survives routing and refresh, then consumes only registration attribution', () => {
  window.location.href = channel.buildChannelAgentInviteUrl('AgentCode', 'ClubCode', undefined, 123456)
  channel.preserveTemporaryInviteParams()
  window.location.hash = '/mine?channel=BrandA'
  assert.equal(channel.resolveInviteCode(), 'ClubCode')
  assert.equal(channel.resolveAgentInviteCode(), 'AgentCode')
  assert.deepEqual(withPlayerInviter({ invite_code: channel.resolveAgentInviteCode() }, channel.resolveInviterRandomId('AgentCode')),
    { invite_code: 'AgentCode', inviter_random_id: 123456 })
  channel.clearAgentInviteCodeCache()
  assert.equal(channel.resolveAgentInviteCode(), '')
  assert.equal(channel.resolveInviterRandomId('ClubCode'), undefined)
  assert.equal(channel.resolveInviteCode(), 'ClubCode')
  assert.equal(readOfficialChannel(window.location.href), 'BrandA')
})

test('cached agent links are rebuilt for the current official partner and preserve the binding hash', () => {
  const url = new URL(extractInvitationLink({ invitation_link: 'https://private.example.com/#/?i=AgentCode&trace_hash=BindingHash' }, 'ClubCode'))
  const params = new URLSearchParams(url.hash.split('?')[1])
  assert.equal(readOfficialChannel(url.href), 'BrandA')
  assert.equal(params.get('invite_code'), 'ClubCode')
  assert.equal(params.get('i'), 'AgentCode')
  assert.equal(params.get('trace_hash'), 'BindingHash')
})

test('the temporary deployment also keeps a branded club invite in the official version', () => {
  window.location.href = 'https://invite.awanptest.com/#/?channel=BrandB&invite_code=ClubCode'
  assert.equal(channel.isChannelPackageHost(), false)
  assert.equal(channel.isChannelDiamondFreeMode(), false)
  assert.equal(readOfficialChannel(channel.buildChannelClubInviteUrl('OtherClub')), 'BrandB')
})

for (const field of ['plat_domain_main_info', 'plat_domain_qrcode_info', 'plat_domain_official_info', 'plat_domain_website_info']) {
  test(`official share domains accept type-3 records from ${field}, without mixing domain categories`, () => {
    channel.configurePlatformDomains({
      plat_domain_main_info: { data: [] },
      plat_domain_qrcode_info: { data: [] },
      [field]: { data: [
        { domain: 'legacy-main.example.com', domain_type: 2, status: 'active' },
        { domain: 'website.example.com', domain_type: 3, status: 'active' },
        { domain: 'qr.example.com', domain_type: 1, status: 'active' },
      ] },
    })
    window.location.href = 'https://website.example.com/#/club?channel=BrandB'
    assert.equal(channel.isChannelPackageHost(), false)
    assert.equal(new URL(channel.buildChannelClubInviteUrl('ClubCode')).hostname, 'website.example.com')
  })
}

test('an official share without a target club never reuses a different incoming club', () => {
  window.location.href = 'https://one.example.com/?invite_code=PreviousClub#/club?channel=BrandA'
  const url = new URL(channel.buildChannelClubInviteUrl())
  assert.equal(channel.parseInviteParamsFromLocation(url).inviteCode, '')
  assert.equal(readOfficialChannel(url.href), 'BrandA')
})
