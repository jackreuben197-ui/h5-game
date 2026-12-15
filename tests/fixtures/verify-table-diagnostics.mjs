// Run against a local production preview. All external traffic and business APIs are intercepted.
import assert from 'node:assert/strict'
import { gunzipSync } from 'node:zlib'

const { chromium } = await import(process.env.H5_PLAYWRIGHT_MODULE || 'playwright-core')
const base = new URL(process.env.H5_AUDIT_BASE || 'http://127.0.0.1:5186')
assert.ok(['localhost', '127.0.0.1', '[::1]'].includes(base.hostname))
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH })
try {
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 }, isMobile: true, serviceWorkers: 'block',
  })
  let wire
  await context.routeWebSocket('**/*', socket => {
    if (new URL(socket.url()).pathname === '/mock-room') wire = socket
    else socket.close()
  })
  const uploads = []
  const reports = []
  const logUrl = 'https://example.invalid/report.gz'
  let rejectUpload = false
  await context.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.pathname.endsWith('/oss/upload/log')) {
      uploads.push(req.postDataBuffer())
      return route.fulfill({ json: { code: rejectUpload ? 1 : 0, data: logUrl } })
    }
    if (url.pathname.endsWith('/misc/report/feedback_question')) {
      reports.push(req.postDataJSON())
      return route.fulfill({ json: { code: 0, data: {} } })
    }
    if (url.origin !== base.origin || url.pathname.startsWith('/api/')) return route.abort()
    if (['/src/settings.js', '/main.js', '/cocos2d-js-min.js'].includes(url.pathname)) {
      return route.fulfill({ contentType: 'application/javascript', body: '' })
    }
    return route.continue()
  })
  await context.addInitScript(() => {
    const userId = localStorage.getItem('test_user') || 'fixtureA'
    localStorage.setItem('dzpk_h5_TOKEN', JSON.stringify('test-secret'))
    localStorage.setItem('dzpk_h5_LOGIN_DATA', JSON.stringify({
      loginUserId: userId, loginNickname: 'private-name', sessionToken: 'test-secret', isGuestAccount: false,
    }))
  })
  const page = await context.newPage()
  page.setDefaultTimeout(9000)
  const box = page.locator('.attach-logs input')
  const send = (action, payload = {}, type = 1) => page.evaluate(([name, data, msgtype]) => {
    window.H5Bridge.onMessageRecv(name, data, msgtype, undefined, Date.now(), 'cc')
  }, [action, payload, type])
  await page.goto(new URL('/?theme=dark#/mine/message-board', base).href, { waitUntil: 'domcontentloaded' })
  await box.waitFor()
  assert.equal(await box.isChecked(), false)
  const input = page.locator('.board-input')
  const submit = page.locator('.board-page .submit-btn')
  await input.fill('normal feedback')
  await submit.click()
  await page.waitForFunction(() => !document.querySelector('.board-input').value)
  assert.equal(uploads.length, 0)
  assert.equal(reports[0].log_url, undefined)
  console.log('OK feedback without attachment')
  await send('h5Hide')
  await send('setHeartbeatMode', { mode: 'in-gameplay' })
  await send('wsConnect', { url: 'ws://127.0.0.1/mock-room', force: true }, 0)
  for (let i = 0; !wire && i < 50; i++) await page.waitForTimeout(50)
  assert.ok(wire)
  function serverPacket(code) {
    const packet = Buffer.alloc(75)
    packet.writeUInt16BE(code)
    packet.write('BQMN', 2)
    packet.write('test-secret', 6)
    packet.write('private-cards', 55)
    wire.send(packet)
  }
  for (const code of [1112, 1119, 1103]) serverPacket(code)
  await page.waitForTimeout(350)
  await page.evaluate(() => {
    window.dispatchEvent(new ErrorEvent('error', { message: 'private-chat', error: new TypeError('private-chat') }))
    document.dispatchEvent(new Event('webglcontextlost'))
  })
  await page.waitForTimeout(350)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await box.check()
  rejectUpload = true
  await input.fill('keep on failure')
  await submit.click()
  await page.waitForFunction(() => !document.querySelector('.board-page .submit-btn').disabled)
  assert.equal(uploads.length, 1)
  assert.equal(reports.length, 1)
  assert.equal(await input.inputValue(), 'keep on failure')
  assert.ok(await box.isChecked())
  console.log('OK failed upload preserves draft')
  rejectUpload = false
  await input.fill('')
  await submit.click()
  await page.waitForFunction(() => !document.querySelector('.attach-logs input').checked)
  assert.equal(reports[1].log_url, logUrl)
  function readLog(form) {
    assert.ok(form.includes('name="file"'))
    assert.ok(form.includes('application/gzip'))
    const gz = form.subarray(form.indexOf('\r\n\r\n') + 4, form.lastIndexOf('\r\n--'))
    const raw = gunzipSync(gz).toString()
    assert.doesNotMatch(raw, /fixtureA|fixtureB|private-|test-secret|https?:|normal feedback/)
    const rows = raw.trim().split('\n').map(line => JSON.parse(line))
    console.log('rows, raw bytes, gzip bytes', rows.length, raw.length, gz.length)
    return rows
  }
  const log = readLog(uploads[1])
  assert.ok(new Set(log.map(row => row.session)).size >= 2)
  const events = log.map(row => row.event)
  console.log(events.join(' '))
  for (const event of ['boot', 'table.enter', 'winner', 'clear', 'deal', 'contextlost']) {
    assert.ok(events.includes(event), event)
  }
  await page.evaluate(() => localStorage.setItem('test_user', 'fixtureB'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await box.check()
  await submit.click()
  await page.waitForFunction(() => !document.querySelector('.attach-logs input').checked)
  assert.ok(!readLog(uploads[2]).some(row => row.event === 'winner'))
  console.log('OK persisted across reload, gzip, privacy and account separation')

  // Seed only this throwaway browser context, then exercise pruning through the real writer.
  await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('h5-table-diagnostics')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const tx = db.transaction('events', 'readwrite')
    const store = tx.objectStore('events')
    const now = Date.now()
    for (let i = 0; i < 1250; i++) {
      store.put({ time: now - 1260000 + i * 1000, event: ['winner', 'clear', 'deal'][i % 3],
        session: 'stressTest', owner: 'fixtureB', seq: i, values: [] })
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve
      tx.onabort = reject
    })
    db.close()
    document.dispatchEvent(new Event('webglcontextlost'))
  })
  await box.check()
  await submit.click()
  await page.waitForFunction(() => !document.querySelector('.attach-logs input').checked)
  const full = readLog(uploads[3])
  // The cap applies to all accounts at the origin. The exported set belongs to B only.
  const stored = await page.evaluate(async () => {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open('h5-table-diagnostics')
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    const store = db.transaction('events').objectStore('events')
    const rows = await new Promise((resolve, reject) => {
      const req = store.getAll()
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    })
    db.close()
    return { all: rows.length, other: rows.filter(row => row.owner !== 'fixtureB').length }
  })
  assert.equal(stored.all, 1200)
  assert.ok(stored.other > 0)
  assert.equal(full.length, stored.all - stored.other)
  assert.ok(full.some(row => row.event === 'contextlost'))
  assert.ok(!full.some(row => row.session === 'stressTest' && row.seq < 50))
  console.log('OK retention cap and newest events')
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get() { throw new Error('No storage') } })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await box.check()
  await input.fill('storage unavailable')
  await submit.click()
  await page.waitForFunction(() => !document.querySelector('.board-page .submit-btn').disabled)
  assert.equal(uploads.length, 4)
  assert.equal(await input.inputValue(), 'storage unavailable')
  await box.uncheck()
  await submit.click()
  await page.waitForFunction(() => !document.querySelector('.board-input').value)
  assert.equal(reports.at(-1).description, 'storage unavailable')
  assert.equal(reports.at(-1).log_url, undefined)
  console.log('OK storage unavailable, normal feedback works')
} finally {
  await browser.close()
}
