import test from 'node:test'
import assert from 'node:assert/strict'
import {
  normalizePartnerContainer,
  normalizePartnerLocale,
  extractPartnerLaunchParams,
  redactPartnerTicket,
} from '../src/session/partnerParams.ts'

test('startup route logs redact both normal and encoded ticket parameter names', () => {
  for (const route of ['#/home?ticket=secret&mode=table', '#/home?%74icket=secret']) {
    assert.equal(redactPartnerTicket(route).includes('secret'), false)
  }
  assert.equal(redactPartnerTicket('#/home?section=poker'), '#/home?section=poker')
})

test('normalizePartnerContainer maps container values with browser fallback', () => {
  assert.equal(normalizePartnerContainer('webview'), 'webview')
  assert.equal(normalizePartnerContainer('PWA'), 'pwa')
  assert.equal(normalizePartnerContainer('browser'), 'browser')
  assert.equal(normalizePartnerContainer(''), 'browser')
  assert.equal(normalizePartnerContainer('unknown'), 'browser')
})

test('normalizePartnerLocale maps partner language tags to H5 LocaleCode', () => {
  assert.equal(normalizePartnerLocale('pt-BR'), 'pt')
  assert.equal(normalizePartnerLocale('pt_PT'), 'pt')
  assert.equal(normalizePartnerLocale('en-US'), 'en')
  assert.equal(normalizePartnerLocale('en'), 'en')
  assert.equal(normalizePartnerLocale('zh-CN'), 'cn')
  assert.equal(normalizePartnerLocale('zh-TW'), 'zh')
  assert.equal(normalizePartnerLocale(''), null)
  assert.equal(normalizePartnerLocale('fr-FR'), null)
})

test('extractPartnerLaunchParams extracts ticket/mode/lang/room_id and scrubs ticket from URL', () => {
  let replacedUrl = ''
  const mockWindow = {
    location: {
      href: 'https://h5.example.com/?ticket=tk_secret123&mode=table&lang=pt-BR&room_id=50001&return_url=https%3A%2F%2Fpartner.test%2Flobby',
      search:
        '?ticket=tk_secret123&mode=table&lang=pt-BR&room_id=50001&return_url=https%3A%2F%2Fpartner.test%2Flobby',
      hash: '',
    },
    history: {
      state: null,
      replaceState(_state: unknown, _title: string, url: string) {
        replacedUrl = url
      },
    },
  }
  const prevWindow = (globalThis as Record<string, unknown>).window
  ;(globalThis as Record<string, unknown>).window = mockWindow
  try {
    const params = extractPartnerLaunchParams()
    assert.ok(params)
    assert.equal(params.ticket, 'tk_secret123')
    assert.equal(params.mode, 'table')
    assert.equal(params.lang, 'pt-BR')
    assert.equal(params.roomId, 50001)
    assert.equal(params.returnUrl, 'https://partner.test/lobby')
    assert.equal(replacedUrl.includes('ticket='), false, 'ticket must be scrubbed from browser URL')
  } finally {
    ;(globalThis as Record<string, unknown>).window = prevWindow
  }
})
