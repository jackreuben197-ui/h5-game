import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { installIosWebClip } from '../src/utils/iosWebClip.ts'
import { setDebugCaptureSink } from '../src/utils/debugCapture.ts'

const options = {
  label: '测试 & Newpkr',
  url: 'https://example.com/game/?club=1&source=profile',
  iconUrl: 'https://example.com/icon.png?token=private',
}

function browserHarness(context: TestContext) {
  const previous = ['window', 'FileReader'].map(key =>
    [key, Object.getOwnPropertyDescriptor(globalThis, key)] as const,
  )
  const logs: unknown[][] = []
  const location = { href: 'https://example.com/game/' }
  const fileReaderState = { abort: false }
  const profiles: Blob[] = []
  const revokedUrls: string[] = []
  context.mock.method(URL, 'createObjectURL', (blob: Blob) => {
    profiles.push(blob)
    return `blob:https://example.com/profile-${profiles.length}`
  })
  context.mock.method(URL, 'revokeObjectURL', (url: string) => revokedUrls.push(url))
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: { location, navigator: { userAgent: 'test Safari' } },
  })
  Object.defineProperty(globalThis, 'FileReader', {
    configurable: true,
    value: class {
      result: string | null = null
      onload?: () => void
      onabort?: () => void
      readAsDataURL(blob: Blob) {
        if (fileReaderState.abort) {
          queueMicrotask(() => this.onabort?.())
          return
        }
        void blob.arrayBuffer().then(bytes => {
          this.result = `data:image/png;base64,${Buffer.from(bytes).toString('base64')}`
          this.onload?.()
        })
      }
    },
  })
  setDebugCaptureSink((_level, _source, args) => logs.push(args))
  context.after(() => {
    setDebugCaptureSink(null)
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor)
      else Reflect.deleteProperty(globalThis, key)
    }
  })
  return { location, logs, fileReaderState, profiles, revokedUrls }
}

function iconResponse() {
  return new Response(Uint8Array.from([137, 80, 78, 71]), {
    headers: { 'Content-Type': 'image/png' },
  })
}

test('prepares the profile and records each stage without logging the profile or URL credentials', async context => {
  const { location, logs, profiles, revokedUrls } = browserHarness(context)
  context.mock.method(globalThis, 'fetch', async () => iconResponse())
  await installIosWebClip(options)
  assert.ok(location.href.startsWith('blob:'))
  assert.equal(profiles[0]!.type, 'application/x-apple-aspen-config')
  const xml = await profiles[0]!.text()
  assert.ok(xml.includes('测试 &amp; Newpkr'))
  assert.ok(xml.includes('https://example.com/game/?club=1&amp;source=profile'))
  assert.match(xml, /<key>IsRemovable<\/key>\s*<false\/>/)
  assert.match(xml, /<key>PayloadRemovalDisallowed<\/key>\s*<false\/>/)
  assert.deepEqual(logs.map(args => args[1]), [
    'icon-request', 'icon-response', 'icon-body-ready', 'profile-ready',
    'navigation-requested', 'navigation-dispatched',
  ])
  assert.ok(!JSON.stringify(logs).includes('token=private'))
  assert.ok(!JSON.stringify(logs).includes('<plist'))
  assert.ok(!revokedUrls.includes(location.href))
  const firstProfileUrl = location.href
  await installIosWebClip(options)
  assert.ok(revokedUrls.includes(firstProfileUrl))
  assert.ok(!revokedUrls.includes(location.href))
})

test('a stalled icon request times out, aborts the request and allows a fresh attempt', async context => {
  const { location, logs } = browserHarness(context)
  context.mock.timers.enable({ apis: ['setTimeout'] })
  let requestSignal: AbortSignal | undefined
  const fetchMock = context.mock.method(globalThis, 'fetch', (_url, init) => {
    requestSignal = init?.signal as AbortSignal
    return new Promise<Response>((_resolve, reject) => {
      requestSignal.addEventListener('abort', () => reject(new Error('aborted')), { once: true })
    })
  })
  const preparing = installIosWebClip(options)
  const rejected = assert.rejects(preparing, { name: 'TimeoutError' })
  context.mock.timers.tick(15000)
  await rejected
  assert.equal(requestSignal?.aborted, true)
  assert.equal(location.href, 'https://example.com/game/')
  assert.equal(logs.at(-1)?.[1], 'icon-preparation-failed')

  fetchMock.mock.mockImplementation(async () => iconResponse())
  await installIosWebClip(options)
  assert.ok(location.href.startsWith('blob:'))
})

test('HTTP and file-reading failures never request navigation', async context => {
  const { location, logs, fileReaderState } = browserHarness(context)
  const fetchMock = context.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 404 }))
  await assert.rejects(installIosWebClip(options), /fetch icon failed: 404/)
  fetchMock.mock.mockImplementation(async () => iconResponse())
  fileReaderState.abort = true
  await assert.rejects(installIosWebClip(options), /FileReader aborted/)
  assert.equal(location.href, 'https://example.com/game/')
  assert.ok(!logs.some(args => args[1] === 'navigation-requested'))
})
