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
  let fail = false, failFile = false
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
      if (failFile) return route.fulfill({ json: { code: 1 } })
      return ok('https://example.invalid/log' + files.length)
    }
    if (url.pathname.endsWith('/misc/report/feedback_question')) {
      reports.push(req.postDataJSON())
      if (fail) return route.fulfill({ json: { code: 1 } })
      // An event appended after the upload must survive acknowledgement.
      if (reports.length === 1) await req.frame().page().evaluate(() => document.dispatchEvent(new Event('webglcontextlost')))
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
  assert.ok((await page.evaluate(() => window.inspectLogs())).state.firstWindow)
  await bridge('h5Hide')
  await bridge('setHeartbeatMode', { mode: 'in-gameplay' })
  await page.clock.fastForward(remaining + 10000)
  assert.equal(files.length, 0)
  await bridge('h5Show')
  await page.clock.fastForward(6000)
  await wait(async () => {
    const { state } = await window.inspectLogs()
    return !state.firstWindow && !state.lease && state.dailyAt > Date.now()
  })
  assert.equal(reports[0].title, 'H5游戏日志(每日)')
  const raw = gunzipSync(files[0].subarray(files[0].indexOf('\r\n\r\n') + 4, files[0].lastIndexOf('\r\n--'))).toString()
  assert.match(raw, /"session":"prior"/)
  assert.doesNotMatch(raw, /test-secret|private-|fixtureA/)
  assert.equal(files.length, 1)
  assert.match(raw, /"event":"table.enter"/)
  assert.equal(reports.length, 1)
  const after = await page.evaluate(() => window.inspectLogs())
  assert.ok(after.rows.some(r => r.owner === 'other'))
  assert.ok(after.rows.some(r => r.event === 'contextlost'))
  assert.ok(!after.rows.some(r => r.event === 'table.enter'))
  console.log('OK first login, table deferral, daily and exact cleanup')
  const interrupt = async (background = 0) => {
    await page.evaluate(bg => sessionStorage.setItem('h5-table-active:fixtureA', JSON.stringify([Date.now() - 2000, 120, 4, bg])), background)
    await page.reload()
    await settings.waitFor()
    await page.waitForTimeout(600)
    await page.clock.fastForward(6000)
  }
  await interrupt()
  await interrupt()
  await page.clock.fastForward(1801000)
  const local = await page.evaluate(() => window.inspectLogs())
  assert.equal(local.rows.filter(row => row.event === 'table.interrupted').length, 2)
  assert.ok(local.state.protectedWindow)
  assert.ok(local.state.alert)
  assert.equal(local.state.dailyAt, after.state.dailyAt)
  assert.equal(files.length, 1)
  assert.equal(reports.length, 1)
  // Old clients could leave an incident file uploaded but not yet registered.
  await page.evaluate(() => {
    const time = Date.now()
    return window.inspectLogs({
      incident: { time, from: time - 900000 }, cooldown: time + 1800000, retryAt: time + 300000,
      pending: { url: 'https://example.invalid/old-incident', incidentTime: time,
        snapshot: { lastTime: time, sequences: {} } },
    })
  })
  await page.reload()
  await settings.waitFor()
  await page.waitForTimeout(600)
  await page.clock.fastForward(6000)
  await wait(async () => !(await window.inspectLogs()).state.pending)
  await page.clock.fastForward(301000)
  const migrated = await page.evaluate(() => window.inspectLogs())
  assert.ok(migrated.state.dailyAt >= after.state.dailyAt)
  assert.equal(migrated.state.cooldown, undefined)
  assert.equal(migrated.state.retryAt, undefined)
  assert.equal(migrated.state.incident, undefined)
  assert.equal(files.length, 1)
  assert.equal(reports.length, 1)
  console.log('OK repeated interruptions share daily quota, legacy file is not retried')
  const advanceTo = async deadline => {
    const interval = deadline - await page.evaluate(() => Date.now())
    assert.ok(interval > 0)
    await page.clock.fastForward(interval)
  }
  await advanceTo(migrated.state.dailyAt - 20000)
  assert.equal(files.length, 1)
  const peer = await context.newPage()
  await peer.clock.install({ time: new Date(await page.evaluate(() => Date.now())) })
  const duplicate = await page.evaluate(() => JSON.stringify([Date.now() - 2000, 300, 8, 0, ...Array(17).fill(0), 77]))
  await peer.goto(new URL('/diagnostic-origin.html', base).href)
  await Promise.all([page, peer].map(tab => tab.evaluate(raw =>
    sessionStorage.setItem('h5-table-active:fixtureA', raw), duplicate)))
  await Promise.all([page.reload(), peer.goto(page.url())])
  await Promise.all([settings.waitFor(), peer.locator('.settings-page').waitFor()])
  await page.waitForTimeout(800)
  await Promise.all([page.clock.fastForward(25000), peer.clock.fastForward(25000)])
  await wait(async () => {
    const { state } = await window.inspectLogs()
    return !state.alert && !state.lease && state.dailyAt > Date.now()
  })
  await page.waitForTimeout(300)
  assert.equal(files.length, 2)
  assert.equal(reports.length, 2)
  assert.equal(reports[1].title, 'H5游戏日志(异常中断)')
  assert.ok(reports.every(r => !r.log_url.includes('old-incident')))
  const daily = gunzipSync(files[1].subarray(files[1].indexOf('\r\n\r\n') + 4, files[1].lastIndexOf('\r\n--'))).toString()
  assert.equal(daily.match(/"event":"table.interrupted"/g)?.length, 3)
  assert.equal(daily.match(/"event":"table.context"/g)?.length, 1)
  await peer.close()
  console.log('OK v1 events migrated, private fields excluded, two tabs share one automatic delivery')

  const due = (await page.evaluate(() => window.inspectLogs())).state.dailyAt
  await page.goto(new URL('/?lang=cn#/mine/message-board', base).href)
  const input = page.locator('.board-input')
  for (const text of ['feedback A', 'feedback B']) {
    await input.fill(text, { timeout: 8000 })
    await page.locator('.board-page .submit-btn').click()
    await page.waitForFunction(() => !document.querySelector('.board-input').value)
    assert.equal(reports.at(-1).description, text)
    assert.ok(reports.at(-1).log_url)
  }
  assert.equal(files.length, 4)
  assert.equal((await page.evaluate(() => window.inspectLogs())).state.dailyAt, due)
  console.log('OK two manual attachments bypass quota without changing it')

  await load()
  // Simulate a fresh first window, with no previous automatic request.
  await page.evaluate(() => window.inspectLogs({ firstWindow: true, dailyAt: Date.now() + 86400000 }))
  await interrupt(1)
  await page.waitForTimeout(300)
  assert.equal(files.length, 4)
  assert.equal((await page.evaluate(() => window.inspectLogs())).state.alert, undefined)
  fail = true
  await interrupt()
  const settled = () => wait(async () => {
    const { state } = await window.inspectLogs()
    return !state.lease && !state.firstWindow && state.dailyAt > Date.now() + 86300000
  })
  await settled()
  assert.equal(files.length, 5)
  assert.equal(reports[4].title, 'H5游戏日志(异常中断)')
  fail = false
  await interrupt()
  await page.clock.fastForward(301000)
  const blocked = await page.evaluate(() => window.inspectLogs())
  assert.ok(blocked.state.alert && blocked.rows.some(r => r.event === 'table.interrupted'))
  assert.equal(files.length, 5)
  assert.equal(reports.length, 5)
  console.log('OK first foreground interruption expedited, background ignored, failed registration not retried')

  failFile = true
  await advanceTo(blocked.state.dailyAt + 6000)
  await settled()
  assert.equal(files.length, 6)
  assert.equal(reports.length, 5)
  failFile = false
  await interrupt()
  await page.clock.fastForward(301000)
  const failedFile = await page.evaluate(() => window.inspectLogs())
  assert.ok(failedFile.state.alert && failedFile.rows.some(r => r.event === 'table.interrupted'))
  assert.equal(files.length, 6)
  await advanceTo(failedFile.state.dailyAt + 6000)
  await settled()
  assert.equal(files.length, 7)
  assert.equal(reports.length, 6)
  assert.equal(reports.at(-1).title, 'H5游戏日志(异常中断)')
  assert.equal((await page.evaluate(() => window.inspectLogs())).state.alert, undefined)
  console.log('OK failed file transfer preserves logs, next window resumes once')

  // A stuck entry emits a real screen.fault. Do not transfer while entering,
  // even when the daily quota rolls over. On return, prefer the incident.
  const deadline = (await page.evaluate(() => window.inspectLogs())).state.dailyAt
  await advanceTo(deadline - 20000)
  await bridge('h5Hide')
  await page.clock.fastForward(36000)
  await wait(async () => !!(await window.inspectLogs()).state.alert)
  assert.equal(files.length, 7)
  await bridge('h5Show')
  await page.clock.fastForward(6000)
  await settled()
  assert.equal(files.length, 8)
  assert.equal(reports.at(-1).title, 'H5游戏日志(渲染异常)')
  const fault = gunzipSync(files[7].subarray(files[7].indexOf('\r\n\r\n') + 4, files[7].lastIndexOf('\r\n--'))).toString()
  assert.match(fault, /"event":"screen.persistent"/)
  assert.match(fault, /"event":"screen.fault"/)
  console.log('OK stalled table entry stays local until lobby, then replaces daily delivery')
  await bridge('h5Hide')
  await bridge('setHeartbeatMode', { mode: 'in-gameplay' })
  await page.evaluate(() => {
    const root = document.createElement('div')
    root.className = 'mx-table'
    root.style.cssText = 'display:block;width:300px;height:400px'
    document.body.prepend(root)
    window.dispatchEvent(new Event('dx:table-render'))
    window.dispatchEvent(new Event('dx:table-update'))
  })
  await page.clock.runFor(16000)
  await wait(async () => (await window.inspectLogs()).rows.some(r => r.event === 'screen.fault' && r.values[0] === 32))
  await page.evaluate(() => window.dispatchEvent(new Event('dx:table-render')))
  await page.clock.runFor(36000)
  const recovered = await page.evaluate(() => window.inspectLogs())
  assert.ok(recovered.rows.some(r => r.event === 'screen.recovered' && r.values[0] === 32))
  assert.equal(recovered.state.alert, undefined)
  assert.equal(files.length, 8)
  console.log('OK transient render wait recovered without queuing an upload')
  await page.evaluate(() => window.dispatchEvent(new Event('dx:table-update')))
  await page.clock.runFor(40000)
  assert.equal((await page.evaluate(() => window.inspectLogs())).state.alert, undefined)
  await page.clock.runFor(15000)
  await wait(async () => (await window.inspectLogs()).state.alert?.kind === 'render')
  const longWait = await page.evaluate(() => window.inspectLogs())
  assert.deepEqual(longWait.rows.filter(r => r.event === 'screen.persistent').map(r => r.values[0]), [32])
  assert.equal(files.length, 8)
  await bridge('h5Show')
  console.log('OK persistent wait escalated once, with a fresh 30s grace period')

  // Use a new first window in the fake database for each remaining title.
  const fresh = () => page.evaluate(() => window.inspectLogs({
    firstWindow: true, dailyAt: Date.now() + 86400000, alert: undefined, protectedWindow: undefined,
  }))
  await fresh()
  // Leave the hash router before seeding a different document's checkpoint.
  await page.goto(new URL('/diagnostic-origin.html', base).href)
  await page.evaluate(() => localStorage.setItem('h5-table-guard:fixtureA:81',
    JSON.stringify([Date.now() - 3000, 80, 4, 0, 21, 2, 4, 20, 10, 500, 0, 81])))
  await load()
  await page.clock.runFor(17000)
  assert.equal(await page.evaluate(() => localStorage.getItem('h5-table-guard:fixtureA:81')), null)
  await wait(async () => (await window.inspectLogs()).state.alert?.kind === 'orphan')
  await page.clock.fastForward(6000)
  await settled()
  assert.equal(reports.at(-1).title, 'H5游戏日志(跨窗口残留)')
  await fresh()
  await page.evaluate(() => {
    window.WebSocket = class {
      static CONNECTING = 0
      static OPEN = 1
      readyState = 0
      constructor() {
        setTimeout(() => { this.readyState = 3; this.onclose?.(new CloseEvent('close', { code: 1006 })) }, 10)
      }
      close() {}
    }
    window.H5Bridge.onMessageRecv('wsConnect', { url: 'ws://127.0.0.1/mock-room', force: true },
      0, undefined, Date.now(), 'cc')
  })
  await page.clock.runFor(30000)
  assert.equal((await page.evaluate(() => window.inspectLogs())).state.alert, undefined)
  await page.clock.runFor(46000)
  await settled()
  assert.equal(reports.at(-1).title, 'H5游戏日志(网络异常)')
  assert.equal(files.length, 10)
  assert.ok(reports.filter(r => r.title?.startsWith('H5游戏日志(')).every(r => r.title === r.description))
  console.log('OK orphan and exhausted reconnect use distinct titles, routine retries stay local')
} finally {
  await browser.close()
}
