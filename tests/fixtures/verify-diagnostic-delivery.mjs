// Local production preview only. All business requests are intercepted in a new profile.
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'
const { chromium } = await import(process.env.H5_PLAYWRIGHT_MODULE || 'playwright-core')
const base = new URL(process.env.H5_AUDIT_BASE || 'http://127.0.0.1:5186')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
try {
  const context = await browser.newContext({ viewport: { width: 375, height: 710 }, isMobile: true, serviceWorkers: 'block' })
  const reports = [], files = []
  let fail = false
  await context.routeWebSocket('**/*', socket => socket.close())
  await context.route('**/*', async route => {
    const req = route.request()
    const url = new URL(req.url())
    const ok = data => route.fulfill({ json: { code: 0, data } })
    if (url.origin === base.origin && url.pathname === '/diagnostic-origin.html') {
      return route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Storage fixture</title>' })
    }
    if (url.pathname.endsWith('/user/info')) return ok({ user: { p_u_id: 'fixtureA', user_type: 1, nickname: 'private-test' } })
    if (url.pathname.endsWith('/org/club/user_club')) return ok([])
    if (url.pathname.endsWith('/oss/upload/log')) {
      files.push(req.postDataBuffer())
      return ok('https://example.invalid/log' + files.length)
    }
    if (url.pathname.endsWith('/misc/report/feedback_question')) {
      reports.push(req.postDataJSON())
      if (fail) return route.fulfill({ json: { code: 1 } })
      // An event appended after the upload must survive acknowledgement.
      if (reports.length === 2) await req.frame().page().evaluate(() => document.dispatchEvent(new Event('webglcontextlost')))
      return ok({})
    }
    if (url.origin !== base.origin || url.pathname.startsWith('/api/')) return route.abort()
    if (['/src/settings.js', '/main.js', '/cocos2d-js-min.js'].includes(url.pathname)) {
      return route.fulfill({ contentType: 'application/javascript', body: '' })
    }
    return route.continue()
  })
  await context.addInitScript(() => {
    localStorage.setItem('dzpk_h5_TOKEN', JSON.stringify('test-secret'))
    localStorage.setItem('dzpk_h5_LOGIN_DATA', JSON.stringify({
      loginUserId: 'fixtureA', loginNickname: 'private-test', sessionToken: 'test-secret', isGuestAccount: false,
    }))
    window.inspectLogs = async (patch, seed) => {
      const db = await new Promise((resolve, reject) => {
        const r = indexedDB.open('h5-table-diagnostics')
        r.onsuccess = () => resolve(r.result)
        r.onerror = reject
      })
      const tx = db.transaction(['events', 'delivery'], 'readwrite')
      const states = tx.objectStore('delivery'), rows = tx.objectStore('events')
      const read = states.get('fixtureA')
      const all = rows.getAll()
      read.onsuccess = () => {
        if (patch) states.put({ ...read.result, ...patch }, 'fixtureA')
        if (seed) rows.put({ owner: 'other', event: 'winner', values: [], seq: 1, session: 'private-other', time: Date.now() })
      }
      await new Promise((resolve, reject) => { tx.oncomplete = resolve; tx.onabort = reject })
      db.close()
      return { state: read.result, rows: all.result }
    }
  })
  const page = await context.newPage()
  await page.clock.install()
  await page.goto(new URL('/diagnostic-origin.html', base).href)
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const r = indexedDB.open('h5-table-diagnostics', 1)
      r.onupgradeneeded = () => {
        const rows = r.result.createObjectStore('events', { keyPath: ['time', 'session', 'seq'] })
        rows.createIndex('account', ['owner', 'time'])
        rows.put({ owner: 'fixtureA', time: Date.now() - 3600000, session: 'prior', seq: 1, event: 'winner', values: [] })
      }
      r.onsuccess = () => resolve(r.result)
      r.onerror = reject
    })
    db.close()
  })
  const settings = page.locator('.settings-page')
  const wait = async condition => {
    for (let i = 0; i < 100; i++) {
      if (await page.evaluate(condition)) return
      await page.waitForTimeout(100)
    }
    throw new Error('Timed out: ' + condition)
  }
  const bridge = (action, payload = {}) => page.evaluate(([name, data]) =>
    window.H5Bridge.onMessageRecv(name, data, 1, undefined, Date.now(), 'cc'), [action, payload])
  const load = async () => {
    await page.goto(new URL('/?lang=cn#/mine/settings', base).href)
    await settings.waitFor({ timeout: 12000 })
    await page.waitForTimeout(550)
  }
  await load()
  assert.equal(await settings.locator('.diagnostic-toggle, #auto-log-details').count(), 0)
  assert.doesNotMatch(await settings.textContent(), /UIMineSettings_AutoLogs|自动上传诊断日志|为排查白屏/)
  await page.clock.fastForward(6000)
  await wait(async () => !!(await window.inspectLogs()).state?.dailyAt)
  assert.equal(files.length, 0)
  const remaining = await page.evaluate(async () => (await window.inspectLogs(null, true)).state.dailyAt - Date.now())
  assert.ok(remaining > 22 * 3600000 && remaining < 23 * 3600000)
  await bridge('h5Hide')
  await bridge('setHeartbeatMode', { mode: 'in-gameplay' })
  await page.clock.fastForward(remaining + 10000)
  assert.equal(files.length, 0)
  await bridge('h5Show')
  fail = true
  await page.clock.fastForward(6000)
  await wait(async () => !!(await window.inspectLogs()).state?.retryAt)
  assert.equal(reports[0].title, 'H5游戏日志(每日)')
  const raw = gunzipSync(files[0].subarray(files[0].indexOf('\r\n\r\n') + 4, files[0].lastIndexOf('\r\n--'))).toString()
  assert.match(raw, /"session":"prior"/)
  assert.doesNotMatch(raw, /test-secret|private-|fixtureA/)
  assert.equal(files.length, 1)
  assert.ok((await page.evaluate(() => window.inspectLogs())).rows.some(r => r.event === 'table.enter'))
  fail = false
  await page.clock.fastForward(301000)
  await wait(async () => !(await window.inspectLogs()).state.pending)
  assert.equal(files.length, 1)
  assert.equal(reports.length, 2)
  assert.equal(reports[0].log_url, reports[1].log_url)
  const after = await page.evaluate(() => window.inspectLogs())
  assert.ok(after.rows.some(r => r.owner === 'other'))
  assert.ok(after.rows.some(r => r.event === 'contextlost'))
  assert.ok(!after.rows.some(r => r.event === 'table.enter'))
  console.log('OK first login, table deferral, daily, retry without file duplication and exact cleanup')
  const interrupt = async () => {
    await page.evaluate(() => sessionStorage.setItem('h5-table-active:fixtureA', JSON.stringify([Date.now() - 2000, 120, 4, 0])))
    await page.reload()
    await settings.waitFor()
    await page.waitForTimeout(600)
    await page.clock.fastForward(6000)
  }
  await interrupt()
  await wait(async () => !!(await window.inspectLogs()).state?.cooldown)
  assert.equal(reports.at(-1).title, 'H5游戏日志(异常中断)')
  assert.equal(files.length, 2)
  await interrupt()
  assert.equal(files.length, 2)
  await page.clock.fastForward(1801000)
  await wait(async () => !(await window.inspectLogs()).state?.incident)
  assert.equal(files.length, 3)
  assert.equal(reports.length, 4)
  console.log('OK automatic delivery without settings UI, incident priority, cooldown and resumption')
  await page.evaluate(() => window.inspectLogs({ dailyAt: Date.now() - 100 }))
  const peer = await context.newPage()
  await peer.clock.install({ time: new Date(await page.evaluate(() => Date.now())) })
  await Promise.all([page.reload(), peer.goto(page.url())])
  await Promise.all([settings.waitFor(), peer.locator('.settings-page').waitFor()])
  await page.waitForTimeout(800)
  await Promise.all([page.clock.fastForward(6000), peer.clock.fastForward(6000)])
  await wait(async () => (await window.inspectLogs()).state.dailyAt > Date.now())
  await page.waitForTimeout(300)
  assert.equal(files.length, 4)
  assert.equal(reports.length, 5)
  await peer.close()
  console.log('OK v1 events migrated, private fields excluded, two tabs share one automatic delivery')
} finally {
  await browser.close()
}
