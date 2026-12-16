import assert from 'node:assert/strict'
import { log } from 'node:console'
import { mkdir } from 'node:fs/promises'
import process from 'node:process'
import { URL } from 'node:url'

const { chromium } = await import(process.env.H5_PLAYWRIGHT_MODULE || 'playwright-core')
const browser = await chromium.launch({
  executablePath: process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  args: ['--mute-audio'],
})
const base = process.env.H5_AUDIT_BASE || 'http://127.0.0.1:5186'
const output = process.env.H5_AUDIT_OUTPUT || '/tmp/h5-startup-screen'
await mkdir(output, { recursive: true })
const cacheKey = 'dzpk_h5_OFFICIAL_STARTUP_BRAND'
const gate = () => {
  let release
  const promise = new Promise(resolve => { release = resolve })
  return { promise, release }
}

try {
  for (const [version, theme, width, height] of [
    ['B', 'light', 375, 812], ['B', 'dark', 375, 812],
    ['A', 'light', 768, 1024], ['A', 'dark', 1024, 768],
    ['B', 'light', 1366, 768], ['B', 'dark', 1440, 1024],
    ['A', 'light', 1920, 1080],
  ]) {
    const context = await browser.newContext({ viewport: { width, height }, locale: 'zh-CN' })
    const page = await context.newPage()
    const errors = []
    page.on('pageerror', error => errors.push(error.message))
    const entry = gate()
    const config = gate()
    const layout = gate()
    const channel = `Brand${version}`
    const label = `星帆联盟 ${version}`
    const url = `${base}/#/?channel=${channel}&theme=${theme}`
    let holdEntry = true
    let holdLayout = true
    let holdConfig = true

    await page.route('**/src/entry/cocos-h5-entry.ts', async route => {
      if (holdEntry) await entry.promise
      await route.continue()
    })
    await page.route('**/src/views/main/MainLayoutView.vue*', async route => {
      if (holdLayout) await layout.promise
      await route.continue()
    })
    // 独立 H5 调试没有 Cocos 构建产物，屏蔽其静态脚本请求。
    for (const path of ['/src/settings.js', '/main.js', '/cocos2d-js-min.js']) {
      await page.route(`${base}${path}`, route => route.fulfill({ contentType: 'application/javascript', body: '' }))
    }
    await page.route(`${base}/api/**`, async route => {
      if (route.request().url().includes('/config/before/login/config')) {
        if (holdConfig) await config.promise
        assert.equal(route.request().postDataJSON().official_channel, channel)
        return route.fulfill({ json: { code: 0, data: {
          official_link: { version, desktop_name: label, desktop_icon: `${base}/icon.png?${channel}` },
          global_config_resp: { global_config: { plat_domain_qrcode_info: '[]', plat_domain_main_info: '[]' } },
        } } })
      }
      return route.fulfill({ json: { code: 0, data: [] } })
    })
    await page.goto(url, { waitUntil: 'commit' })
    const screen = page.locator('#h5-startup-screen')
    await screen.waitFor({ state: 'visible' })
    assert.equal(await page.locator('html').getAttribute('data-theme'), theme)
    assert.equal(await page.locator('.h5-startup-screen__name').isVisible(), false)
    assert.equal(await page.locator('.h5-startup-screen__label').textContent(), '正在加载')
    entry.release()
    await page.waitForRequest('**/api/config/before/login/config')
    assert.equal(await screen.isVisible(), true, 'pending configuration stays covered')
    config.release()
    await page.locator('.h5-startup-screen__name').filter({ hasText: label }).waitFor()
    assert.equal(await screen.isVisible(), true, 'pending route stays covered')
    await page.locator('.h5-startup-screen__logo').evaluate(async image => {
      if (!image.complete) await new Promise(resolve => image.addEventListener('load', resolve, { once: true }))
    })
    await page.screenshot({ path: `${output}/${version}-${theme}-${width}.png` })
    layout.release()
    await screen.waitFor({ state: 'hidden' })
    assert.equal(await page.locator('.bottom-tab .tab-button').count(), version === 'B' ? 4 : 5)
    assert.equal(await page.locator('.bottom-tab--official-a').count(), version === 'A' ? 1 : 0)
    assert.ok(await page.locator('.bottom-tab .tabbar-fill').getAttribute('d'))
    const cached = await page.evaluate(key => JSON.parse(globalThis.localStorage.getItem(key)), cacheKey)
    assert.deepEqual(cached, {
      key: JSON.stringify([new URL(base).origin, channel]), label, iconUrl: `${base}/icon.png?${channel}`,
    })
    assert.equal('version' in cached, false)

    // 再次打开时先暂停 Vue 入口，验证缓存只显示当前链接的品牌。
    holdEntry = true
    holdLayout = false
    holdConfig = false
    const cachedEntry = gate()
    await page.unroute('**/src/entry/cocos-h5-entry.ts')
    await page.route('**/src/entry/cocos-h5-entry.ts', async route => {
      await cachedEntry.promise
      await route.continue()
    })
    await page.reload({ waitUntil: 'commit' })
    await screen.waitFor({ state: 'visible' })
    assert.equal(await page.locator('.h5-startup-screen__name').textContent(), label)
    assert.equal(await page.locator('.h5-startup-screen__name').isVisible(), true)
    cachedEntry.release()
    await screen.waitFor({ state: 'hidden' })

    // 同源另一条官网链接不能闪出上一个品牌。
    const otherEntry = gate()
    await page.unroute('**/src/entry/cocos-h5-entry.ts')
    await page.route('**/src/entry/cocos-h5-entry.ts', async route => {
      await otherEntry.promise
      await route.abort()
    })
    await page.goto(`${base}/?channel=OtherLink#/?theme=${theme}`, { waitUntil: 'commit' })
    await screen.waitFor({ state: 'visible' })
    assert.equal(await page.locator('.h5-startup-screen__name').isVisible(), false)
    assert.deepEqual(errors, [])
    otherEntry.release()
    await context.close()
    log(`${version} ${theme} ${width}×${height}: startup, navigation and brand isolation passed`)
  }

  const context = await browser.newContext({ locale: 'en-US', viewport: { width: 375, height: 812 } })
  const page = await context.newPage()
  let failLayout = true
  await page.route('**/src/views/main/MainLayoutView.vue*', route => failLayout ? route.abort() : route.continue())
  for (const path of ['/src/settings.js', '/main.js', '/cocos2d-js-min.js']) {
    await page.route(`${base}${path}`, route => route.fulfill({ contentType: 'application/javascript', body: '' }))
  }
  await page.route(`${base}/api/**`, route => route.fulfill({ json: { code: 0, data: {
    official_link: { version: 'B', desktop_name: 'Retry brand' },
    global_config_resp: { global_config: { plat_domain_qrcode_info: '[]', plat_domain_main_info: '[]' } },
  } } }))
  await page.goto(`${base}/?channel=RetryBrand#/?theme=light`)
  const retry = page.locator('.h5-startup-screen__retry')
  await retry.waitFor({ state: 'visible' })
  assert.equal(await page.locator('#h5-startup-screen').getAttribute('aria-busy'), 'false')
  assert.equal(await page.locator('.h5-startup-screen__spinner').isVisible(), false)
  assert.ok(await retry.textContent())
  failLayout = false
  await Promise.all([page.waitForEvent('load'), retry.click()])
  await page.locator('#h5-startup-screen').waitFor({ state: 'hidden' })
  await page.locator('.bottom-tab').waitFor({ state: 'visible' })
  assert.equal(await page.locator('.bottom-tab .tab-button').count(), 4)
  await context.close()
  log('initial route failure: retry restores the official B page')
} finally {
  await browser.close()
}
