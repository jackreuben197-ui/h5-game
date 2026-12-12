import assert from 'node:assert/strict'
import test from 'node:test'
import { DEFAULT_CLUB_NAME, resolveSafariWebAppConfig, resolveWebAppStartUrl } from '../src/utils/safariWebApp.ts'

const platformIcon = 'https://example.com/icon-192.png'
const clubIcon = 'https://example.com/club.png'

test('Safari branding uses server-resolved club fields, then platform defaults', () => {
  assert.deepEqual(
    resolveSafariWebAppConfig({
      safari_label: 'Server resolved label',
      safari_icon_url: clubIcon,
    }, platformIcon),
    { label: 'Server resolved label', iconUrl: clubIcon, hasCustomIcon: true },
  )
  assert.deepEqual(
    resolveSafariWebAppConfig({
      safari_label: '  ',
      safari_icon_url: clubIcon,
    }, platformIcon),
    { label: DEFAULT_CLUB_NAME, iconUrl: clubIcon, hasCustomIcon: true },
  )
  assert.deepEqual(
    resolveSafariWebAppConfig({
      safari_label: 'Server resolved label',
      safari_icon_url: 'javascript:alert(1)',
    }, platformIcon),
    { label: 'Server resolved label', iconUrl: platformIcon, hasCustomIcon: false },
  )
  assert.deepEqual(resolveSafariWebAppConfig(null, platformIcon, 'Platform'), {
    label: 'Platform', iconUrl: platformIcon, hasCustomIcon: false,
  })
})

test('installed links keep official channel and club identity across root and subpath deployments', () => {
  for (const entry of [
    'https://example.com/game/#/download?channel=BrandA&invite_code=club1&token=private',
    'https://example.com/game/?channel=BrandA&invite_code=club1#/home',
  ]) {
    assert.equal(resolveWebAppStartUrl('/game/', entry), 'https://example.com/game/?channel=BrandA&invite_code=club1')
  }
  assert.equal(
    resolveWebAppStartUrl('/', 'https://example.com/?channel=old&invite_code=first#/download?channel=BrandB&invite_code=second'),
    'https://example.com/?channel=BrandB&invite_code=first',
  )
  assert.equal(resolveWebAppStartUrl('/', 'https://club.example.com/#/home'), 'https://club.example.com/')
})
