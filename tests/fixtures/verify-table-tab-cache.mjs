// 用 H5_AUDIT_BASE 指向本地 H5 预览。仅模拟 DX 消息，不连接真实牌桌。
import assert from 'node:assert/strict'
import process from 'node:process'

const { chromium } = await import(process.env.H5_PLAYWRIGHT_MODULE || 'playwright-core')
const base = new URL(process.env.H5_AUDIT_BASE || 'http://127.0.0.1:5186')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH, args: ['--mute-audio'] })

try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block',
  })
  await context.routeWebSocket('**/*', socket => socket.close())
  await context.route('**/*', route => {
    const url = new URL(route.request().url())
    if (url.origin !== base.origin || url.pathname.startsWith('/api/')) return route.abort()
    if (['/src/settings.js', '/main.js', '/cocos2d-js-min.js'].includes(url.pathname)) {
      return route.fulfill({ contentType: 'application/javascript', body: '' })
    }
    return route.continue()
  })
  const page = await context.newPage()
  const errors = []
  page.on('pageerror', error => errors.push(error.message))
  await page.goto(new URL('/?theme=dark#/home', base).href, { waitUntil: 'domcontentloaded' })
  await verify(page)
  assert.deepEqual(errors, [])
} finally {
  await browser.close()
}

async function verify(page) {
  const panes = page.locator('[data-tab-pane]')
  const current = page.locator('[data-tab-pane]:not([inert])')
  const count = n => page.waitForFunction(
    num => document.querySelectorAll('[data-tab-pane]').length === num, n,
  )
  const send = (action, payload = {}) => page.evaluate(([name, data]) => {
    window.H5Bridge.onMessageRecv(name, data, 1, undefined, Date.now(), 'cc')
  }, [action, payload])
  const enter = () => send('setHeartbeatMode', { mode: 'in-gameplay' })
  const exit = async () => {
    await send('h5Show')
    await send('setHeartbeatMode', { mode: 'normal' })
  }

  await count(5)
  const paths = await panes.evaluateAll(items => items.map(el => el.dataset.tabPane))
  // 进桌失败、迟到的确认消息都不能清空大厅。
  await send('h5Hide')
  await page.waitForTimeout(150)
  assert.equal(await panes.count(), 5)
  await exit()
  await enter()
  await page.waitForTimeout(150)
  assert.equal(await panes.count(), 5)

  for (const path of paths) {
    await page.evaluate(route => { location.hash = route }, path)
    await page.waitForFunction(route =>
      document.querySelector('[data-tab-pane]:not([inert])')?.dataset.tabPane === route, path)
    const original = await current.elementHandle()
    const samePage = () => original.evaluate(el =>
      el === document.querySelector('[data-tab-pane]:not([inert])'))
    await send('h5Hide')
    await enter()
    await count(1)
    assert.ok(await samePage())
    assert.equal(await page.locator('#app').isVisible(), false)

    // 游戏内临时显示 H5 面板，不应恢复后台预加载。
    await send('showPanel', { panelType: 'audit', ensureVisible: true })
    await page.waitForFunction(() => window.__H5_VISIBLE__ === true)
    await page.waitForTimeout(250)
    assert.equal(await panes.count(), 1)
    await send('closePanel')
    await send('h5Hide')
    await exit()
    assert.ok(await samePage())
    await count(5)
    assert.ok(await samePage())
    assert.equal(await current.isVisible(), true)
    await original.dispose()
    console.log('OK', path)
  }
  // 退桌预加载未完成时再次进入。
  await send('h5Hide')
  await enter()
  await count(1)
  await exit()
  await page.waitForFunction(() => {
    const n = document.querySelectorAll('[data-tab-pane]').length
    return n > 1 && n < 5
  }, undefined, { polling: 10 })
  await send('h5Hide')
  await enter()
  await page.waitForTimeout(350)
  assert.equal(await panes.count(), 1)
  await exit()
  await count(5)
}
