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
  let rejectFeedback = false
  await context.route('**/*', route => {
    const req = route.request()
    const url = new URL(req.url())
    if (url.pathname.endsWith('/oss/upload/log')) {
      uploads.push(req.postDataBuffer())
      return route.fulfill({ json: { code: rejectUpload ? 1 : 0, data: logUrl } })
    }
    if (url.pathname.endsWith('/misc/report/feedback_question')) {
      reports.push(req.postDataJSON())
      return route.fulfill({ json: { code: rejectFeedback ? 1 : 0, data: {} } })
    }
    if (url.origin !== base.origin || url.pathname.startsWith('/api/')) return route.abort()
    if (['/src/settings.js', '/main.js', '/cocos2d-js-min.js'].includes(url.pathname)) {
      return route.fulfill({ contentType: 'application/javascript', body: '' })
    }
    return route.continue()
  })
  await context.addInitScript(() => {
    const userId = localStorage.getItem('test_user') || 'fixtureA'
    if (!sessionStorage.getItem('test_interruption')) {
      sessionStorage.setItem('test_interruption', '1')
      sessionStorage.setItem('h5-table-active:' + userId, JSON.stringify([Date.now() - 5000, 450, 23, 0]))
    }
    localStorage.setItem('dzpk_h5_TOKEN', JSON.stringify('test-secret'))
    localStorage.setItem('dzpk_h5_LOGIN_DATA', JSON.stringify({
      loginUserId: userId, loginNickname: 'private-name', sessionToken: 'test-secret', isGuestAccount: false,
    }))
  })
  const page = await context.newPage()
  await page.clock.install()
  page.setDefaultTimeout(9000)
  const send = (action, payload = {}, type = 1) => page.evaluate(([name, data, msgtype]) => {
    window.H5Bridge.onMessageRecv(name, data, msgtype, undefined, Date.now(), 'cc')
  }, [action, payload, type])
  await page.goto(new URL('/?theme=dark#/mine/message-board', base).href, { waitUntil: 'domcontentloaded' })
  const input = page.locator('.board-input')
  const submit = page.locator('.board-page .submit-btn')
  const sendFeedback = async text => {
    await input.fill(text)
    await submit.click()
    await page.waitForFunction(() => !document.querySelector('.board-input').value)
    assert.equal(reports.at(-1).description, text)
  }
  await input.waitFor()
  assert.equal(await page.locator('.board-page input[type=checkbox], .attach-logs').count(), 0)
  await input.fill('   ')
  await submit.click()
  await page.waitForTimeout(250)
  assert.equal(uploads.length, 0)
  assert.equal(reports.length, 0)
  await sendFeedback('normal feedback')
  assert.equal(uploads.length, 1)
  assert.equal(reports[0].log_url, logUrl)
  console.log('OK no checkbox, no empty submission, automatic attachment')
  await page.evaluate(() => window.dispatchEvent(new CustomEvent('dx:table-diagnostic',
    { detail: { event: 'dx.entry', values: [3] } })))
  await send('h5Hide')
  await page.evaluate(() => {
    const emit = (event, ...values) => window.dispatchEvent(new CustomEvent('dx:table-diagnostic', { detail: { event, values } }))
    window.addEventListener('h5:table-sample', () => emit('dx.sample', 3, 9, 1, 1, 1, 0, 2, 4, 1, 8))
    window.emitDX = emit
  })
  await send('setHeartbeatMode', { mode: 'in-gameplay' })
  await send('wsConnect', { url: 'ws://127.0.0.1/mock-room', force: true }, 0)
  for (let i = 0; !wire && i < 50; i++) await page.waitForTimeout(50)
  assert.ok(wire)
  const writes = await page.evaluate(() => {
    const results = []
    const observer = e => results.push(e.detail)
    window.addEventListener('h5:table-write', observer)
    for (const code of [1006, 1007, 1025, 999]) {
      const data = new Uint8Array(62).subarray(3)
      const header = new DataView(data.buffer, data.byteOffset)
      header.setUint32(0, 55)
      header.setUint16(4, code)
      header.setUint32(6, 0x42514d4e)
      window.H5Bridge.onMessageRecv('wsSend', { dataType: 'binary', data }, 0, undefined, Date.now(), 'cc')
    }
    window.removeEventListener('h5:table-write', observer)
    return results
  })
  assert.deepEqual(writes, [1006, 1007, 1025].map(code => ({ code, result: 1 })))
  function serverPacket(code) {
    const packet = Buffer.alloc(75)
    packet.writeUInt16BE(code)
    packet.write('BQMN', 2)
    packet.write('test-secret', 6)
    packet.write('private-cards', 55)
    wire.send(packet)
  }
  for (const code of [2, 1112, 1119, 1103]) serverPacket(code)
  await page.evaluate(() => {
    window.emitDX('dx.deal', 0)
    window.emitDX('dx.deal', 1)
    window.emitDX('dx.mode', 5)
    window.emitDX('dx.panels', 128)
    window.emitDX('dx.input', 1, 7, 31, 1, 192, 16, 100, 0, 0)
    window.emitDX('dx.inputTrail', 1, 10, 20, 0, 0, 0, 0, 0)
    window.emitDX('dx.recovery', 1, 0)
    window.emitDX('dx.input', 0, 7, 31, 1, 192, 16, 100, 0, 0)
    window.emitDX('dx.input', 2, 7, 31, 1, 192, 16, 100, 0, 'test-secret')
    window.emitDX('dx.inputTrail', 2, 600002, 0, 0, 0, 0, 0, 0)
    window.emitDX('dx.recovery', 1, 2)
    window.emitDX('dx.special', 1, 1, 1, 0)
    window.emitDX('dx.special', 1, 1, 2, 32)
    window.emitDX('dx.special', 1, 1, 3, 32)
    window.emitDX('dx.special', 4, 2, 1, 0)
    window.emitDX('dx.special', 0, 1, 2, 0)
    window.emitDX('dx.special', 3, 1, 8, 0)
    window.emitDX('dx.panels', 'private-chat')
    window.emitDX('dx.leaveStep', 1, 6)
    window.emitDX('dx.leaveStep', 3, 6)
    window.emitDX('dx.leaveStep', 0, 6)
    window.emitDX('dx.leaveStep', 6, 1)
    window.emitDX('dx.leaveStep', 2, 7)
    window.emitDX('dx.leaveStep', 2, 'test-secret')
    window.emitDX('dx.link', 2)
    window.emitDX('dx.deal', 2)
    window.emitDX('dx.cards', 2, 0)
    window.emitDX('dx.winner', 1)
    window.emitDX('dx.payout', 1, 366)
    window.emitDX('dx.clear', 0)
    window.emitDX('dx.clear', 1)
    window.emitDX('dx.cancel', 6, 2)
    window.emitDX('dx.perf', 5000, 170, 675, 3, 155, 32, 120, 44, 29, 7)
    window.emitDX('dx.perf', 5000, 170, 675, 3, 155, 32, 120, 44, 29, 8)
    window.emitDX('dx.perf', 0, 170, 675, 3, 155, 32, 120, 44, 29, 0)
    window.emitDX('dx.countdown', 9, 12, 3000, 0, 1, 0, 1)
    window.emitDX('dx.countdown', 12, 9, 3000, 'test-secret', 1, 0, 1)
    window.emitDX('dx.countdown', 12, 9, 3000, 7, 1, 0, 1)
    window.emitDX('dx.countdown', 12, 9, 3000, 7, 0, 0, 1)
    window.emitDX('dx.resources', 1, 12, 10240, 2, 1300, 3, 500, 1, 350, 1)
    window.emitDX('dx.resources', 1, 12, -1, 2, 1300, 3, 500, 1, 350, 1)
    window.emitDX('dx.deal', 'test-secret')
    window.emitDX('dx.deal', 5000000)
    window.emitDX('private-message', 1)
  })
  const readContext = () => page.evaluate(() => JSON.parse(sessionStorage.getItem('h5-table-active:fixtureA')).slice(11, 21))
  assert.deepEqual(await readContext(), [21, 3, 9, 1, 1003, 128, 14, 10, 0, 2])
  await page.evaluate(() => {
    window.emitDX('dx.special', 1, 1, 4, 1100)
    window.emitDX('dx.special', 1, 1, 7, 1100)
    window.emitDX('dx.special', 4, 2, 6, 200)
    window.emitDX('dx.special', 4, 2, 7, 200)
    window.emitDX('dx.link', 1)
  })
  assert.equal((await readContext())[4], 9007)
  // One throttled timer callback, then a background gap and resume. Only the visible
  // delay should be reported, and a clean exit should remove the tab checkpoint.
  await page.clock.fastForward(32000)
  await page.evaluate(() => {
    const emit = detail => window.dispatchEvent(new CustomEvent('dx:network', {detail}))
    const host = 'api.example.invalid'
    const start = performance.now() - 1600
    emit({kind:'host', host})
    for (let i = 0; i < 3; i++) emit({kind:'api', host, start, path:'/api/user/room/bringin/987654321', status:200, result:0})
    emit({kind:'api', host, start, path:'/private-secret', status:0, result:2})
    emit({kind:'host', host:'invalid.test/?token=test-secret'})
    emit({kind:'render', ms:330})
    emit({kind:'action', action:3, ms:903, prepare:12, result:0})
  })
  await page.evaluate(() => {
    window.addEventListener('h5:diagnostic-snapshot', () => {
      window.emitDX('dx.perf', 1800, 590, 28, 0, 0, 2, 3, 4, 5, 0)
    }, { once: true })
    Object.defineProperty(document, 'hidden', { configurable: true, value: true })
    document.dispatchEvent(new Event('visibilitychange'))
  })
  await page.clock.fastForward(32000)
  await page.evaluate(() => {
    delete document.hidden
    document.dispatchEvent(new Event('visibilitychange'))
    const root = document.createElement('div')
    root.className = 'mx-table'
    root.style.cssText = 'display:none;width:300px;height:400px'
    document.body.appendChild(root)
    window.dispatchEvent(new Event('dx:table-render'))
  })
  await page.clock.runFor(11000)
  assert.equal(await page.evaluate(() => JSON.parse(sessionStorage.getItem('h5-table-active:fixtureA'))[10]), 4)
  await page.evaluate(() => { document.querySelector('.mx-table').style.display = 'block' })
  await page.clock.runFor(5100)
  await page.evaluate(() => window.emitDX('dx.leave', 2, 4))
  assert.equal((await readContext())[8], 2)
  await send('setHeartbeatMode', { mode: 'normal' })
  assert.equal(await page.evaluate(() => sessionStorage.getItem('h5-table-active:fixtureA')), null)
  await send('setHeartbeatMode', { mode: 'in-gameplay' })
  await page.waitForTimeout(350)
  await page.evaluate(() => {
    const error = new TypeError('private-chat')
    error.stack = 'handler@' + location.origin + '/assets/test.js?private-secret:32:42\n    at work (' +
      location.origin + '/assets/test.js:4:5)\nother@https://example.invalid/private.js:8:9'
    window.dispatchEvent(new ErrorEvent('error', { message: 'private-chat', error }))
    localStorage.setItem('h5-table-guard:fixtureA:77', JSON.stringify([Date.now(), 400, 18, 0, 31, 6, 4, 20, 10, 500, 0, 21, 3, 9, 1, 1003, 128, 14, 10, 0, 2, 77]))
    localStorage.setItem('h5-table-guard:fixtureB:99', JSON.stringify([Date.now(), 400, 99, 0, 31, 6, 4, 20, 10, 500, 0, 99]))
    document.dispatchEvent(new Event('webglcontextlost'))
  })
  await page.waitForTimeout(350)
  await page.reload({ waitUntil: 'domcontentloaded' })
  await input.waitFor()
  await page.clock.runFor(17000)
  assert.equal(await page.evaluate(() => localStorage.getItem('h5-table-guard:fixtureA:77')), null)
  assert.ok(await page.evaluate(() => localStorage.getItem('h5-table-guard:fixtureB:99')))
  rejectUpload = true
  await sendFeedback('text only on upload failure')
  assert.equal(uploads.length, 2)
  assert.equal(reports[1].log_url, undefined)
  console.log('OK text still delivered after upload failure')
  rejectUpload = false
  await sendFeedback('automatic attachment after reload')
  assert.equal(reports[2].log_url, logUrl)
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
  const log = readLog(uploads[2])
  assert.deepEqual(log.find(r => r.event === 'table.context').values, [21, 3, 9, 1, 1003, 128, 14, 10, 0, 2])
  assert.ok(log.some(r => r.event === 'dx.entry' && r.values[0] === 3))
  assert.ok(log.some(r => r.event === 'page.view' && r.values[1] === 14))
  assert.deepEqual(log.find(r => r.event === 'table.depart').values, [2, 1])
  assert.equal(log.filter(r => r.event === 'dx.special').length, 8)
  assert.ok(new Set(log.map(row => row.session)).size >= 2)
  const events = log.map(row => row.event)
  console.log(events.join(' '))
  assert.ok(log.some(r => r.event === 'storage.sample' && r.values[0] === 1))
  assert.ok(log.some(r => r.event === 'storage.logs' && r.values[1] > 0 && r.values[3] > 0 && r.values[5] === 0))
  for (const event of ['boot', 'table.enter', 'winner', 'clear', 'deal', 'contextlost']) {
    assert.ok(events.includes(event), event)
  }
  assert.deepEqual(log.filter(r => r.event === 'table.interrupted').map(r => r.values.slice(1)), [[450, 23, 0]])
  assert.deepEqual(log.filter(r => r.event === 'dx.deal').map(r => r.values[0]), [0, 1, 2])
  assert.deepEqual(log.find(r => r.event === 'dx.sample').values, [3, 9, 1, 1, 1, 0, 2, 4, 1, 8])
  assert.deepEqual(log.find(r => r.event === 'sample' && r.values[7] === 2).values.slice(6), [1, 2])
  assert.deepEqual(log.filter(r => r.event === 'sample' && [2, 4].includes(r.values[7])).map(r => r.values[7]), [4, 2])
  assert.deepEqual(log.find(r => r.event === 'dx.payout').values, [1, 366])
  assert.deepEqual(log.find(r => r.event === 'dx.cancel').values, [6, 2])
  assert.deepEqual(log.filter(r => r.event === 'dx.perf').map(r => r.values), [
    [5000, 170, 675, 3, 155, 32, 120, 44, 29, 7], [1800, 590, 28, 0, 0, 2, 3, 4, 5, 0],
  ])
  assert.ok(log.findIndex(r => r.event === 'dx.perf' && r.values[0] === 1800) < log.findIndex(r => r.event === 'hidden'))
  assert.deepEqual(log.filter(r => r.event === 'dx.countdown').map(r => r.values), [[12, 9, 3000, 7, 1, 0, 1]])
  assert.equal(log.filter(r => r.event === 'dx.resources').length, 1)
  assert.deepEqual(log.filter(r => r.event === 'dx.leaveStep').map(r => r.values), [[1, 6], [3, 6]])
  assert.deepEqual(log.filter(r => r.event === 'dx.input').map(r => r.values), [[1, 7, 31, 1, 192, 16, 100, 0, 0]])
  assert.deepEqual(log.filter(r => r.event === 'dx.inputTrail').map(r => r.values), [[1, 10, 20, 0, 0, 0, 0, 0]])
  assert.deepEqual(log.filter(r => r.event === 'dx.recovery').map(r => r.values), [[1, 0]])
  assert.deepEqual(log.filter(r => r.event === 'screen.fault').map(r => r.values[0]), [4])
  assert.deepEqual(log.find(r => r.event === 'screen.recovered').values, [4])
  assert.deepEqual(log.find(r => r.event === 'table.last').values, [400, 18, 0, 31, 6, 4, 20, 10, 500, 0])
  assert.equal(log.filter(r => r.event === 'table.orphan').length, 1)
  const frames = log.find(r => r.event === 'stack' && r.values[0] === 1).values
  assert.deepEqual(frames, [1, frames[1], 32, 42, frames[1], 4, 5])
  assert.ok(log.some(r => r.event === 'ws.sample' && r.values[0] >= 3))
  assert.ok(log.some(r => r.event === 'net.host' && r.values[0] === 1 && r.host === base.hostname))
  assert.ok(log.some(r => r.event === 'net.host' && r.values[0] === 2 && r.host))
  assert.ok(log.some(r => r.event === 'api.sample' && r.values[0] === 2 && r.values[1] > 0))
  assert.ok(!log.some(r => ['/oss/upload/log','/misc/report/feedback_question'].includes(r.route)))
  assert.ok(log.some(r => r.event === 'ws.connect' && r.host === '127.0.0.1'))
  assert.ok(log.some(r => r.event === 'ws.rtt' && r.values[0] >= 1))
  assert.ok(log.some(r => r.event === 'ws.backlog' && r.values[0] >= 2))
  assert.ok(log.some(r => r.event === 'ui.pause' && r.values[1] >= 1000))
  const slow = log.filter(r => r.event === 'api.issue' && r.host === 'api.example.invalid')
  assert.deepEqual(slow.map(r => r.route), ['/user/room/bringin/:id', '/other'])
  const [source, count, avg, max, ...buckets] = log.find(r => r.event === 'api.sample' && r.host === 'api.example.invalid').values
  // The shared start is 1600ms in the past. Synchronous event dispatch can add a few ms.
  assert.ok(avg >= 1600 && max >= avg && max < 1700)
  assert.deepEqual([source, count, ...buckets], [3, 4, 4, 1, 0, 2, 1, 4, 4, 0])
  assert.deepEqual(log.find(r => r.event === 'net.action').values, [3, 12, 891, 0])
  assert.ok(log.some(r => r.event === 'net.render' && r.values[1] === 330))
  console.log('OK network domains, sanitized HTTP timing, limits, heartbeat, action and foreground stalls')
  assert.ok(events.includes('dom.sample') && events.includes('log.health'))
  console.log('OK hidden table, recovery, stale checkpoint, sanitized Safari/Chrome frames and resource metrics')
  assert.equal(log.filter(r => r.event === 'stall').length, 1)
  assert.equal(log.filter(r => r.event === 'sample' && r.values[7] === 1).length, 1)
  assert.equal(log.find(r => r.event === 'table.exit').values[1], 1)
  assert.ok(!events.includes('private-message'))
  console.log('OK interruption hint, normal reload, DX allowlist, accepted hands and post-clear counts')
  await page.evaluate(() => localStorage.setItem('test_user', 'fixtureB'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await sendFeedback('second account')
  assert.ok(!readLog(uploads[3]).some(row => row.event === 'winner'))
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
    for (let i = 0; i < 20050; i++) {
      store.put({ time: now - 20060000 + i * 1000, event: ['winner', 'clear', 'deal'][i % 3],
        session: 'stressTest', owner: 'fixtureB', seq: i, values: [] })
    }
    await new Promise((resolve, reject) => {
      tx.oncomplete = resolve
      tx.onabort = reject
    })
    db.close()
    document.dispatchEvent(new Event('webglcontextlost'))
  })
  await sendFeedback('full log')
  const full = readLog(uploads[4])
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
  assert.equal(stored.all, 20000)
  assert.ok(stored.other > 0)
  assert.equal(full.length, stored.all - stored.other)
  assert.ok(full.some(row => row.event === 'contextlost'))
  assert.ok(!full.some(row => row.session === 'stressTest' && row.seq < 50))
  console.log('OK retention cap and newest events')
  await page.addInitScript(() => {
    if (sessionStorage.getItem('blockWorker'))
      Object.defineProperty(window, 'Worker', { value: class { constructor() { throw new Error('blocked') } } })
  })
  await page.evaluate(() => sessionStorage.setItem('blockWorker', '1'))
  await page.reload({ waitUntil: 'domcontentloaded' })
  await input.waitFor()
  await send('h5Hide')
  await send('setHeartbeatMode', { mode: 'in-gameplay' })
  await page.waitForTimeout(300)
  await send('h5Show')
  await sendFeedback('worker blocked')
  assert.equal(uploads.length, 6)
  assert.ok(readLog(uploads[5]).some(r => r.event === 'storage.logs' && r.values[5] > 0))
  console.log('OK blocked worker uses the existing database and can still export')
  await page.evaluate(() => sessionStorage.removeItem('blockWorker'))
  await page.addInitScript(() => {
    Object.defineProperty(window, 'indexedDB', { get() { throw new Error('No storage') } })
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  rejectFeedback = true
  await input.fill('keep on failure')
  await submit.click()
  await page.waitForFunction(() => !document.querySelector('.board-page .submit-btn').disabled)
  assert.equal(await input.inputValue(), 'keep on failure')
  assert.equal(reports.at(-1).description, 'keep on failure')
  rejectFeedback = false
  await sendFeedback('storage unavailable')
  assert.equal(uploads.length, 6)
  assert.equal(reports.at(-1).log_url, undefined)
  console.log('OK failed feedback preserves draft, storage unavailable still allows feedback')
} finally {
  await browser.close()
}
