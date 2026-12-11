import assert from 'node:assert/strict'
import test from 'node:test'
import { applySafariWebAppConfig, resolveSafariWebAppConfig, resolveWebAppStartUrl } from '../src/utils/safariWebApp.ts'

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
    { label: 'Newpkr', iconUrl: clubIcon, hasCustomIcon: true },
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

test('browser title, home-screen metadata and favicon update together and clear the previous brand', context => {
  const elements = new Map<string, { setAttribute(name: string, value: string): void; [key: string]: unknown }>()
  const document = {
    title: '',
    querySelector: (selector: string) => elements.get(selector) ?? null,
    createElement: () => ({ setAttribute(name: string, value: string) { this[name] = value } }),
    head: { appendChild(element: { name?: string; rel?: string }) {
      elements.set(element.name ? `meta[name="${element.name}"]` : `link[rel="${element.rel}"]`, element as never)
    } },
  }
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'document')
  Object.defineProperty(globalThis, 'document', { configurable: true, value: document })
  context.after(() => {
    if (previous) Object.defineProperty(globalThis, 'document', previous)
    else Reflect.deleteProperty(globalThis, 'document')
  })
  applySafariWebAppConfig({ safari_label: 'Configured name', safari_icon_url: clubIcon })
  assert.equal(document.title, 'Configured name')
  assert.equal(elements.get('meta[name="application-name"]')?.content, 'Configured name')
  assert.equal(elements.get('meta[name="apple-mobile-web-app-title"]')?.content, 'Configured name')
  assert.equal(elements.get('link[rel="apple-touch-icon"]')?.href, clubIcon)
  assert.equal(elements.get('link[rel="icon"]')?.href, clubIcon)
  applySafariWebAppConfig(null)
  assert.equal(document.title, 'Newpkr')
  assert.equal(elements.get('link[rel="icon"]')?.href, '/favicon.svg')
})
