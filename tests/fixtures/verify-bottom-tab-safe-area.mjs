/* global document, getComputedStyle, innerHeight, navigator, window */
import assert from 'node:assert/strict'
import { log } from 'node:console'
import { mkdir } from 'node:fs/promises'
import process from 'node:process'

const { chromium } = await import(process.env.H5_PLAYWRIGHT_MODULE || 'playwright-core')
const base = process.env.H5_AUDIT_BASE || 'http://127.0.0.1:5193'
const output = process.env.H5_AUDIT_OUTPUT || '/tmp/h5-bottom-tab-safe-area'
const ios = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'
const android = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/132.0 Mobile Safari/537.36'
const near = (actual, expected, label) => assert.ok(Math.abs(actual - expected) < 0.15, `${label}: ${actual} / ${expected}`)
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--mute-audio'],
})
await mkdir(output, { recursive: true })

try {
  for (const [name, mode, version, theme, width, height, screenHeight, safeBottom] of [
    ['home-screen', 'native', 'official-B', 'dark', 393, 852, 852, 34],
    ['safari', 'browser', 'official-A', 'light', 393, 852, 852, 34],
    ['club-A', 'native', 'club-A', 'light', 393, 852, 852, 34],
    ['club-B', 'native', 'club-B', 'dark', 393, 852, 852, 34],
    ['media-detection', 'media', 'club-C', 'light', 393, 852, 852, 34],
    ['short-window', 'native', 'official-B', 'dark', 393, 759, 852, 34],
    ['landscape', 'native', 'club-C', 'light', 852, 393, 393, 21],
    ['ipad', 'native', 'official-B', 'dark', 768, 1024, 1024, 20],
    ['android', 'android', 'club-C', 'light', 393, 852, 852, 24],
  ]) {
    const installedIOS = mode === 'native' || mode === 'media'
    const context = await browser.newContext({
      viewport: { width, height }, screen: { width, height: screenHeight },
      userAgent: mode === 'android' ? android : ios,
      isMobile: true, hasTouch: true, locale: 'zh-CN',
    })
    await context.addInitScript(mode => {
      Object.defineProperty(navigator, 'standalone', { value: mode === 'native', configurable: true })
      if (mode === 'media' || mode === 'android') {
        const original = window.matchMedia.bind(window)
        window.matchMedia = query => {
          const result = original(query)
          if (query === '(display-mode: standalone)') Object.defineProperty(result, 'matches', { value: true })
          return result
        }
      }
    }, mode)
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const session = await context.newCDPSession(page)
    const safeTop = width > height ? 0 : 59
    const safeLeft = width > height ? 59 : 0
    await session.send('Emulation.setSafeAreaInsetsOverride', {
      insets: { top: safeTop, right: 0, bottom: safeBottom, left: safeLeft },
    })
    for (const path of ['/src/settings.js', '/main.js', '/cocos2d-js-min.js']) {
      await page.route(`${base}${path}`, route => route.fulfill({ contentType: 'application/javascript', body: '' }))
    }
    const official = version.startsWith('official')
    const menu = version === 'club-B' ? 1 : version === 'club-C' ? 3 : 2
    await page.route(`${base}/api/**`, route => {
      const url = route.request().url()
      let data = []
      if (url.includes('/config/before/login/config')) data = {
        official_link: { version: version === 'official-B' ? 'B' : 'A' },
        global_config_resp: { global_config: { plat_domain_qrcode_info: '[]', plat_domain_main_info: '[]' } },
      }
      else if (url.includes('/org/club/default')) data = { club: { club_id: 97, club_name: 'Safe-area fixture', h5_menu: menu } }
      else if (url.includes('/user/experience/login')) data = { token: 'safe-area-fixture-guest' }
      else if (url.includes('/user/info')) data = { user: { user_type: 6, un_id: 123, nickname: 'Guest' } }
      return route.fulfill({ json: { code: 0, data } })
    })
    await page.goto(`${base}/#/?${official ? 'channel=SafeAreaFixture' : 'invite_code=SafeAreaFixture'}&theme=${theme}`)
    const count = official ? version === 'official-B' ? 4 : 5 : menu === 3 ? 5 : menu === 1 ? 3 : 4
    await page.waitForFunction(count => document.querySelectorAll('.bottom-tab .tab-button').length === count, count)
    await page.locator('#h5-startup-screen').waitFor({ state: 'hidden' })
    await page.waitForTimeout(400)
    const nav = page.locator('.bottom-tab')
    const actual = await page.evaluate(() => {
      const nav = document.querySelector('.bottom-tab')
      const rect = nav.getBoundingClientRect()
      const content = document.querySelector('.main-layout-content')
      return {
        gap: innerHeight - rect.bottom, left: rect.left,
        width: rect.width, height: rect.height,
        hostHeight: parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--app-viewport-height')),
        safeTop: parseFloat(getComputedStyle(content).paddingTop),
        installed: document.documentElement.dataset.iosStandalone === '1',
        backdropFilter: getComputedStyle(nav.querySelector('.tabbar-material')).backdropFilter,
        hit: [...nav.querySelectorAll('button')].every(button => {
          const r = button.getBoundingClientRect()
          return button.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2))
        }),
      }
    })
    await page.screenshot({ path: `${output}/${name}.png` })
    const scale = width < 600 ? width / 375 : 1
    near(actual.gap, 18 * scale + (installedIOS ? 0 : safeBottom), `${name}: bottom gap`)
    near(actual.width, 329 * scale, `${name}: navigation width`)
    near(actual.height, 63 * scale, `${name}: navigation height`)
    assert.equal(actual.installed, installedIOS, `${name}: iOS installation detection`)
    assert.equal(actual.hostHeight, installedIOS ? screenHeight : height, `${name}: preserve legacy host height`)
    assert.ok(actual.safeTop >= safeTop && actual.left >= safeLeft, `${name}: keep top and side safe areas`)
    assert.ok(actual.hit, `${name}: menu remains clickable`)
    assert.match(actual.backdropFilter, /^url\(/, `${name}: Chromium still refracts with the emulated user agent`)

    await page.locator('.module-slot').evaluate(el => {
      const content = document.createElement('div')
      content.style.height = '2400px'
      el.append(content)
    })
    await page.locator('.main-layout-content').evaluate(el => { el.scrollTop = 180 })
    await page.waitForFunction(() => document.querySelector('.bottom-tab--compact'))
    await page.waitForTimeout(350)
    const compactBox = await nav.boundingBox()
    near(height - compactBox.y - compactBox.height, actual.gap, `${name}: compact bottom anchor`)
    await nav.locator('.is-active').click()
    await page.waitForFunction(() => !document.querySelector('.bottom-tab--compact'))
    assert.deepEqual(errors, [])
    await context.close()
    log(`${name}: safe-area positioning, viewport, menu clicks and scroll passed`)
  }
} finally {
  await browser.close()
}
