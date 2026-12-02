import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { withPlayerInviter } from '../src/utils/playerInvitation.ts'

const moduleUrl = (source: string) => `data:text/javascript,${encodeURIComponent(source)}`
const storageUrl = moduleUrl(`
  export const storage = new Map();
  export const localStore = {
    getItem: (key, fallback) => storage.get(key) ?? fallback,
    setItem: (key, value) => storage.set(key, value),
    removeItem: key => storage.delete(key),
  };
`)
const aliases = new Map([
  ['@/constants/storageKey', new URL('../src/constants/storageKey.ts', import.meta.url).href],
  ['@/utils/localStore', storageUrl],
  ['@/utils/channelHost', new URL('../src/utils/channelHost.ts', import.meta.url).href],
  ['@/utils/channelPackage', new URL('../src/utils/channelPackage.ts', import.meta.url).href],
  ['@/utils/playerInvitation', new URL('../src/utils/playerInvitation.ts', import.meta.url).href],
])
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@/utils/entryLocation') {
      return { url: new URL('./fixtures/entryLocation.ts', import.meta.url).href, shortCircuit: true }
    }
    const url = aliases.get(specifier)
    return url ? { url, shortCircuit: true } : nextResolve(specifier, context)
  },
})
const channel = await import('../src/utils/channelPackage.ts')
const { extractInvitationLink } = await import('../src/utils/clubInvitation.ts')
const { storage } = await import(storageUrl)
hooks.deregister()

const previousWindow = Object.getOwnPropertyDescriptor(globalThis, 'window')
const setLocation = (href: string) => Object.defineProperty(globalThis, 'window', {
  configurable: true,
  value: {
    location: new URL(href),
    history: {
      state: { navigation: 1 },
      replaceState(_state: unknown, _title: string, url: string) {
        window.location.href = url
      },
    },
  },
})
test.beforeEach(() => {
  setLocation('https://invite.awanptest.com/#/club')
  storage.clear()
  channel.configurePlatformDomains({
    plat_domain_main_info: { data: [{ domain: 'main.example.com', domain_type: 2, status: 'active' }] },
    plat_domain_qrcode_info: { data: [{ domain: 'old-qr.example.com', domain_type: 1, status: 'active' }] },
  })
})
test.after(() => {
  if (previousWindow) Object.defineProperty(globalThis, 'window', previousWindow)
  else Reflect.deleteProperty(globalThis, 'window')
})

test('the temporary root is official without a club code, including an agent-only link', () => {
  assert.equal(channel.isChannelPackageHost(), false)
  window.location.hash = '/?mode=register&i=AgentCode'
  assert.equal(channel.isChannelPackageHost(), false)
  assert.equal(channel.buildChannelClubInviteUrl(), window.location.origin)
})

for (const href of [
  'https://invite.awanptest.com/#/?invite_code=ClubCode',
  'https://invite.awanptest.com/?invite_code=ClubCode#/home',
  'https://INVITE.AWANPTEST.COM./#/?invite_code=ClubCode',
]) {
  test(`the exact temporary host accepts an explicit channel code: ${href}`, () => {
    window.location.href = href
    channel.configurePlatformDomains(null)
    assert.equal(channel.isChannelPackageHost(), true)
    assert.equal(channel.resolveInviteCode(), 'ClubCode')
    assert.equal(channel.isChannelDiamondFreeMode(), true)
    assert.equal(channel.isChannelPackageHost('test2-game.awanptest.com'), false)
  })
}

test('temporary shares ignore both stale safari URLs and the legacy QR-domain pool', () => {
  for (const safariBaseUrl of [undefined, 'ClubCode.invite.awanptest.com', 'https://custom.example.com']) {
    const url = new URL(channel.buildChannelClubInviteUrl('ClubCode', safariBaseUrl))
    assert.equal(url.origin, 'https://invite.awanptest.com')
    assert.equal(channel.parseInviteParamsFromLocation(url).inviteCode, 'ClubCode')
    assert.equal(channel.extractInviteCodeFromSubdomain(url.hostname), '')
  }
})

test('temporary player and agent QR links retain their separate club, agent and inviter values', () => {
  for (const agent of [false, true]) {
    const href = agent
      ? channel.buildChannelAgentInviteUrl('AgentCode', 'ClubCode', 'old.invite.awanptest.com', 123456)
      : channel.buildChannelPlayerInviteUrl(123456, 'ClubCode', 'old.invite.awanptest.com')
    const url = new URL(href)
    const parsed = channel.parseInviteParamsFromLocation(url)
    assert.equal(url.hostname, 'invite.awanptest.com')
    assert.equal(parsed.inviteCode, 'ClubCode')
    assert.equal(parsed.agentInviteCode, agent ? 'AgentCode' : '')
    assert.equal(parsed.inviterRandomId, 123456)
    assert.equal(parsed.mode, 'register')
  }
})

test('temporary invitation context survives route changes and authentication consumes only attribution', () => {
  window.location.href = channel.buildChannelAgentInviteUrl('AgentCode', 'ClubCode', undefined, 123456)
  channel.preserveTemporaryInviteParams()
  channel.cacheAgentInviteCodeIfPresent()
  assert.equal(window.location.search.includes('invite_code=ClubCode'), true)
  window.location.hash = '/mine?source=qr'
  assert.equal(channel.isChannelPackageHost(), true)
  assert.equal(channel.resolveInviteCode(), 'ClubCode')
  const inviteCode = channel.resolveAgentInviteCode()
  assert.deepEqual(
    withPlayerInviter(
      { invite_code: inviteCode, trace_hash: channel.resolveTraceHash() },
      channel.resolveInviterRandomId(inviteCode),
    ),
    { invite_code: 'AgentCode', trace_hash: 'AgentCode', inviter_random_id: 123456 },
  )
  channel.clearAgentInviteCodeCache()
  assert.equal(channel.resolveAgentInviteCode(), '')
  assert.equal(channel.resolveTraceHash(), '')
  assert.equal(channel.resolveInviterRandomId('AgentCode'), undefined)
  assert.equal(channel.isChannelPackageHost(), true)
  assert.equal(channel.resolveInviteCode(), 'ClubCode')
  assert.equal(window.location.hash, '#/mine?source=qr')
  window.location.href = 'https://invite.awanptest.com/#/home'
  assert.equal(channel.isChannelPackageHost(), false)
})

for (const entry of [
  {
    name: 'a club invite in the hash',
    href: 'https://invite.awanptest.com/#/home?invite_code=ksGuBmMk',
    inviteCode: 'ksGuBmMk',
    agentInviteCode: '',
    hash: '#/home',
  },
  {
    name: 'an agent invite with unrelated route parameters',
    href: 'https://invite.awanptest.com/#/home?invite_code=ClubCode&mode=register&i=AgentCode&trace_hash=BindingHash&random_id=123456&source=qr',
    inviteCode: 'ClubCode',
    agentInviteCode: 'AgentCode',
    hash: '#/home?source=qr',
  },
  {
    name: 'an already duplicated club invite',
    href: 'https://invite.awanptest.com/?invite_code=ClubCode#/home?invite_code=ClubCode&source=qr',
    inviteCode: 'ClubCode',
    agentInviteCode: '',
    hash: '#/home?source=qr',
  },
]) {
  test(`Vue initial navigation and later routes retain only one invitation context: ${entry.name}`, async () => {
    const { createRouter, createWebHashHistory } = await import('vue-router')
    const previousDocument = Object.getOwnPropertyDescriptor(globalThis, 'document')
    const previousLocation = Object.getOwnPropertyDescriptor(globalThis, 'location')
    const previousHistory = Object.getOwnPropertyDescriptor(globalThis, 'history')
    window.location.href = entry.href
    const browser = window as any
    browser.scrollX = browser.scrollY = 0
    browser.addEventListener = browser.removeEventListener = () => {}
    browser.history = {
      length: 1, state: {},
      replaceState(state: unknown, _title: string, href?: string) {
        this.state = state
        if (href) window.location.href = new URL(href, window.location.href).href
      },
      pushState(state: unknown, title: string, href: string) {
        this.replaceState(state, title, href)
        this.length++
      },
    }
    Object.defineProperty(globalThis, 'location', { configurable: true, value: window.location })
    Object.defineProperty(globalThis, 'history', { configurable: true, value: browser.history })
    Object.defineProperty(globalThis, 'document', {
      configurable: true,
      value: { querySelector: () => null, addEventListener() {}, removeEventListener() {} },
    })
    channel.preserveTemporaryInviteParams()
    const routerHistory = createWebHashHistory()
    try {
      const router = createRouter({
        history: routerHistory,
        routes: [{ path: '/:pathMatch(.*)*', component: {} }],
      })
      await router.replace(routerHistory.location)
      assert.equal(window.location.hash, entry.hash)
      assert.equal(router.currentRoute.value.fullPath, entry.hash.slice(1))
      assert.equal(new URL(window.location.href).searchParams.get('invite_code'), entry.inviteCode)
      assert.equal(channel.resolveAgentInviteCode(), entry.agentInviteCode)
      if (entry.agentInviteCode) {
        assert.equal(channel.resolveTraceHash(), 'BindingHash')
        assert.equal(channel.resolveInviterRandomId(entry.agentInviteCode), 123456)
        assert.equal(channel.shouldOpenRegisterMode(), true)
      }
      await router.push('/mine?source=qr')
      assert.equal(window.location.hash, '#/mine?source=qr')
      assert.equal(channel.isChannelPackageHost(), true)
      assert.equal(channel.resolveInviteCode(), entry.inviteCode)
      assert.equal(channel.resolveAgentInviteCode(), entry.agentInviteCode)
      channel.clearAgentInviteCodeCache()
      await router.replace('/home')
      assert.equal(window.location.hash, '#/home')
      assert.equal(channel.resolveInviteCode(), entry.inviteCode)
      assert.equal(channel.resolveAgentInviteCode(), '')
      assert.equal(channel.resolveTraceHash(), '')
      assert.equal(channel.resolveInviterRandomId(entry.agentInviteCode || entry.inviteCode), undefined)
    } finally {
      routerHistory.destroy()
      for (const [key, descriptor] of [
        ['document', previousDocument], ['location', previousLocation], ['history', previousHistory],
      ] as const) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor)
        else Reflect.deleteProperty(globalThis, key)
      }
    }
  })
}

test('a temporary player invite does not inherit an agent cached by a different club', () => {
  storage.set('AGENT_INVITE_CODE', 'PreviousAgent')
  window.location.href = 'https://invite.awanptest.com/#/?invite_code=NewClub&random_id=123456'
  channel.preserveTemporaryInviteParams()
  channel.cacheAgentInviteCodeIfPresent()
  window.location.hash = '/home'
  assert.equal(channel.resolveAgentInviteCode(), '')
  assert.equal(channel.resolveInviterRandomId('NewClub'), 123456)
})

test('a temporary invite without an inviter ID cannot reuse an old referral from the same club', () => {
  storage.set('PLAYER_INVITATION', { id: 123456, inviteCode: 'ClubCode' })
  window.location.href = 'https://invite.awanptest.com/#/?invite_code=ClubCode'
  channel.preserveTemporaryInviteParams()
  assert.equal(channel.resolveInviterRandomId('ClubCode'), undefined)
})

test('a temporary channel account awaiting membership never migrates back to the old official host', () => {
  window.location.href = 'https://invite.awanptest.com/?invite_code=ClubCode#/home'
  const href = window.location.href
  channel.copyStorageToMainDomain()
  assert.equal(window.location.href, href)
  assert.equal(channel.isChannelPackageHost(), true)
})

test('cached downline agent links are rebuilt on the temporary root with the selected club code', () => {
  const href = extractInvitationLink({
    invitation_link: 'https://OldClub.invite.awanptest.com/#/?mode=register&i=AgentCode',
  }, 'SelectedClub')
  const url = new URL(href)
  assert.equal(url.hostname, 'invite.awanptest.com')
  assert.equal(channel.parseInviteParamsFromLocation(url).inviteCode, 'SelectedClub')
  assert.equal(channel.parseInviteParamsFromLocation(url).agentInviteCode, 'AgentCode')
})

test('rebuilding a cached temporary agent link preserves an explicit binding hash separately from its agent code', () => {
  const href = extractInvitationLink({
    invitation_link: 'https://OldClub.invite.awanptest.com/#/?i=AgentCode&trace_hash=BindingHash',
  }, 'SelectedClub')
  const parsed = channel.parseInviteParamsFromLocation(new URL(href))
  assert.equal(parsed.inviteCode, 'SelectedClub')
  assert.equal(parsed.agentInviteCode, 'AgentCode')
  assert.equal(parsed.traceHash, 'BindingHash')
})

test('all other hosts retain their original official, custom-domain and QR-pool behavior', () => {
  for (const [href, channelPackage] of [
    ['https://main.example.com/#/?invite_code=ClubCode', false],
    ['https://custom.example.com/#/?invite_code=ClubCode', true],
    ['https://ClubCode.old-qr.example.com/#/', true],
    ['https://ClubCode.invite.awanptest.com/#/', true],
  ] as const) {
    window.location.href = href
    channel.preserveTemporaryInviteParams()
    assert.equal(window.location.href, new URL(href).href)
    assert.equal(channel.isChannelPackageHost(), channelPackage)
    assert.equal(channel.buildChannelClubInviteUrl('ClubCode'), 'https://ClubCode.old-qr.example.com')
    assert.equal(channel.buildChannelClubInviteUrl('ClubCode', 'custom.example.com'), 'https://custom.example.com')
    channel.clearAgentInviteCodeCache()
    assert.equal(window.location.href, new URL(href).href)
  }
})
