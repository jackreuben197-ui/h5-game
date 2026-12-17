import test from 'node:test'
import assert from 'node:assert/strict'
import {
  buildPartnerModePayload,
  normalizePartnerFeatures,
  partnerFeatureForRoute,
  resolvePartnerFeature,
  safePartnerUrl,
  resolvePartnerReturnUrl,
} from '../src/session/partnerPolicy.ts'

test('only authenticated server return URLs or same-origin referrer fallbacks are accepted', () => {
  assert.equal(
    resolvePartnerReturnUrl('https://merchant.example/lobby'),
    'https://merchant.example/lobby',
  )
  assert.equal(
    resolvePartnerReturnUrl('', 'https://merchant.example/lobby', 'https://merchant.example/start'),
    'https://merchant.example/lobby',
  )
  assert.equal(
    resolvePartnerReturnUrl('', 'https://attacker.example', 'https://merchant.example/start'),
    '',
  )
  assert.equal(resolvePartnerReturnUrl('', 'https://attacker.example'), '')
  assert.equal(
    resolvePartnerReturnUrl(
      'javascript:alert(1)',
      'https://merchant.example',
      'https://merchant.example',
    ),
    '',
  )
})

const state = () => ({
  partnerId: 1,
  partnerClubId: 49,
  partnerEntryMode: 1,
  sessionToken: 'session-a',
  partnerUiFlags: {},
  partnerFeatureMap: normalizePartnerFeatures([]),
})

test('partner defaults restrict only the configured families, including the diamond system', () => {
  const partner = state()
  for (const key of ['recharge', 'withdraw', 'account_modify', 'club_switch', 'diamond'])
    assert.equal(resolvePartnerFeature(partner, key)?.action, 'hide', key)
  for (const key of ['shop', 'customer_service', 'invite', 'activity', 'lobby'])
    assert.equal(resolvePartnerFeature(partner, key)?.action, 'show', key)
  partner.partnerEntryMode = 2
  assert.equal(resolvePartnerFeature(partner, 'lobby')?.action, 'hide')
})

test('explicit rules override legacy flags independently and do not leak to normal accounts', () => {
  const partner = state()
  partner.partnerFeatureMap = normalizePartnerFeatures([
    { key: 'RECHARGE', action: 'redirect', url: 'https://partner.example/deposit' },
    { key: 'withdraw', action: 'show' },
    { key: 'custom.feature', action: 'hide' },
  ])
  assert.equal(resolvePartnerFeature(partner, 'recharge')?.action, 'redirect')
  assert.equal(resolvePartnerFeature(partner, 'withdraw')?.action, 'show')
  assert.equal(resolvePartnerFeature(partner, 'custom.feature')?.action, 'hide')
  partner.partnerId = 0
  assert.equal(resolvePartnerFeature(partner, 'custom.feature'), null)
  assert.equal(resolvePartnerFeature(partner, 'recharge'), null)
})

test('invalid redirects are blocked and arbitrary object properties are never treated as rules', () => {
  const partner = state()
  partner.partnerFeatureMap = normalizePartnerFeatures({
    recharge: { action: 'redirect', url: 'javascript:alert(1)' },
    invite: { action: 'hide' },
    shop: { action: 'other' },
  })
  assert.equal(resolvePartnerFeature(partner, 'recharge')?.action, 'hide')
  assert.equal(resolvePartnerFeature(partner, 'invite')?.action, 'hide')
  assert.equal(resolvePartnerFeature(partner, 'shop')?.action, 'show')
  assert.equal(
    resolvePartnerFeature({ ...partner, partnerFeatureMap: {} }, 'constructor')?.action,
    'show',
  )
})

test('wallet history, shop, withdrawal and account routes have independent policies', () => {
  assert.equal(partnerFeatureForRoute('/wallet'), 'recharge')
  assert.equal(partnerFeatureForRoute('/wallet', 'withdraw'), 'withdraw')
  assert.equal(partnerFeatureForRoute('/wallet/details'), null)
  assert.equal(partnerFeatureForRoute('/wallet/orders'), null)
  assert.equal(partnerFeatureForRoute('/mine/shop'), 'shop')
  assert.equal(partnerFeatureForRoute('/mine/settings/account/reset-password'), 'account_modify')
  assert.equal(partnerFeatureForRoute('/mine/settings/language'), null)
  assert.equal(partnerFeatureForRoute('/club/create'), 'club_switch')
  assert.equal(partnerFeatureForRoute('/club/index'), null)
  assert.equal(partnerFeatureForRoute('/mtt/detail'), null)
})

test('bridge payload carries effective restrictions and emits a full reset after logout', () => {
  const partner = state()
  partner.partnerFeatureMap = normalizePartnerFeatures([
    { key: 'recharge', action: 'show' },
    { key: 'diamond', action: 'show' },
  ])
  const payload = buildPartnerModePayload(partner)
  assert.equal(payload.hideRecharge, false)
  assert.equal(payload.hideDiamond, false)
  assert.equal(payload.clubId, 49)
  assert.equal(buildPartnerModePayload({ ...partner, syncedIdentityToken: '' }).initializing, true)
  assert.equal(
    buildPartnerModePayload({ ...partner, syncedIdentityToken: partner.sessionToken }).initializing,
    false,
  )
  partner.sessionToken = ''
  assert.deepEqual(buildPartnerModePayload(partner), {
    partnerId: 0,
    entryMode: 0,
    clubId: 0,
    token: '',
    initializing: false,
    hideRecharge: false,
    hideDiamond: false,
    features: {},
  })
})

test('return and redirect URLs accept only explicit HTTP(S) destinations without credentials', () => {
  for (const url of [
    'javascript:alert(1)',
    'data:text/html,test',
    '//partner.example',
    '/relative',
    'https://user:pass@example.com',
    'https://exa\nmple.com',
    'https:\\evil.example',
  ])
    assert.equal(safePartnerUrl(url), '', url)
  assert.equal(
    safePartnerUrl(' https://partner.example/lobby?q=1#top '),
    'https://partner.example/lobby?q=1#top',
  )
})
