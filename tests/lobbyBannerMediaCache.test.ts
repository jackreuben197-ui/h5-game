import assert from 'node:assert/strict'
import test from 'node:test'
import {
  createBannerMediaCache,
  detectAnimatedImageBytes,
  isPotentiallyAnimatedBannerUrl,
} from '../src/utils/lobbyBannerMediaCache.ts'

function asciiBytes(text: string): Uint8Array {
  return Uint8Array.from(text, (ch) => ch.charCodeAt(0))
}

function makeWebpVp8x(flags: number): Uint8Array {
  const bytes = new Uint8Array(30)
  bytes.set(asciiBytes('RIFF'), 0)
  bytes.set(asciiBytes('WEBP'), 8)
  bytes.set(asciiBytes('VP8X'), 12)
  bytes[20] = flags
  return bytes
}

function makeWebpVp8Static(): Uint8Array {
  const bytes = new Uint8Array(24)
  bytes.set(asciiBytes('RIFF'), 0)
  bytes.set(asciiBytes('WEBP'), 8)
  bytes.set(asciiBytes('VP8 '), 12)
  return bytes
}

test('isPotentiallyAnimatedBannerUrl identifies GIF and WebP URLs accurately', () => {
  assert.equal(isPotentiallyAnimatedBannerUrl('https://cdn.example/banner.gif'), true)
  assert.equal(isPotentiallyAnimatedBannerUrl('https://cdn.example/banner.GIF?v=1#top'), true)
  assert.equal(isPotentiallyAnimatedBannerUrl('https://cdn.example/banner.webp?x-oss=1'), true)
  assert.equal(isPotentiallyAnimatedBannerUrl('data:image/gif;base64,R0lGODlh'), true)
  assert.equal(isPotentiallyAnimatedBannerUrl('data:image/webp;base64,UklGR'), true)
  assert.equal(isPotentiallyAnimatedBannerUrl('https://cdn.example/banner.png'), false)
  assert.equal(isPotentiallyAnimatedBannerUrl('https://cdn.example/banner.jpg'), false)
  assert.equal(isPotentiallyAnimatedBannerUrl('https://cdn.example/banner.jpeg'), false)
  assert.equal(isPotentiallyAnimatedBannerUrl(''), false)
})

test('detectAnimatedImageBytes distinguishes GIF, animated WebP, and static images', () => {
  assert.equal(detectAnimatedImageBytes(asciiBytes('GIF89a\x01\x00')), true)
  assert.equal(detectAnimatedImageBytes(asciiBytes('GIF87a\x01\x00')), true)
  assert.equal(detectAnimatedImageBytes(makeWebpVp8x(0x02)), true)
  assert.equal(detectAnimatedImageBytes(makeWebpVp8x(0x12)), true)
  assert.equal(detectAnimatedImageBytes(makeWebpVp8x(0x00)), false)
  assert.equal(detectAnimatedImageBytes(makeWebpVp8Static()), false)
  assert.equal(
    detectAnimatedImageBytes(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])),
    false,
  )
})

test('banner media cache reuses memory entries, deduplicates requests, and captures static frames only for animated media', async () => {
  let fetchCount = 0
  let objectId = 0
  const captured: string[] = []
  const gifBytes = asciiBytes('GIF89a\x01\x00\x01\x00')
  const pngBytes = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])

  const cache = createBannerMediaCache({
    fetch: async (input) => {
      fetchCount += 1
      const url = String(input)
      const body = url.endsWith('.gif') ? gifBytes : pngBytes
      const type = url.endsWith('.gif') ? 'image/gif' : 'image/png'
      return new Response(body, { status: 200, headers: { 'content-type': type } })
    },
    createObjectURL: () => `blob:test/${++objectId}`,
    revokeObjectURL: () => {},
    captureStaticFrame: async (playSrc) => {
      captured.push(playSrc)
      return { url: `blob:static/${playSrc}`, isObjectUrl: true }
    },
  })

  const [first, second] = await Promise.all([
    cache.loadBannerMedia('https://cdn.example/anim.gif'),
    cache.loadBannerMedia('https://cdn.example/anim.gif'),
  ])
  assert.equal(fetchCount, 1)
  assert.equal(first, second)
  assert.equal(first.animated, true)
  assert.equal(first.playSrc, 'blob:test/1')
  assert.equal(first.staticFrameUrl, 'blob:static/blob:test/1')
  assert.deepEqual(captured, ['blob:test/1'])

  // 跨页面切换同步命中内存缓存，不再触发网络下载
  const syncHit = cache.getCachedBannerMedia('https://cdn.example/anim.gif')
  assert.equal(syncHit, first)
  const reuse = await cache.loadBannerMedia('https://cdn.example/anim.gif')
  assert.equal(reuse, first)
  assert.equal(fetchCount, 1)

  // 静态图不触发首帧截帧
  const staticEntry = await cache.loadBannerMedia('https://cdn.example/static.png')
  assert.equal(fetchCount, 2)
  assert.equal(staticEntry.animated, false)
  assert.equal(staticEntry.staticFrameUrl, null)
  assert.deepEqual(captured, ['blob:test/1'])
})

test('banner media cache reuses persistent Cache Storage across cache instances', async () => {
  const store = new Map<string, Response>()
  const fakeCacheStorage = {
    async open() {
      return {
        async match(url: RequestInfo | URL) {
          const hit = store.get(String(url))
          return hit ? hit.clone() : undefined
        },
        async put(url: RequestInfo | URL, resp: Response) {
          store.set(String(url), resp.clone())
        },
      } as unknown as Cache
    },
  } as unknown as CacheStorage

  let fetchCount = 0
  let objectId = 0
  const webpAnim = makeWebpVp8x(0x02)

  const makeCache = () =>
    createBannerMediaCache({
      caches: fakeCacheStorage,
      fetch: async () => {
        fetchCount += 1
        return new Response(webpAnim, { status: 200, headers: { 'content-type': 'image/webp' } })
      },
      createObjectURL: () => `blob:persist/${++objectId}`,
      revokeObjectURL: () => {},
      captureStaticFrame: async (playSrc) => ({ url: `data:image/png;${playSrc}`, isObjectUrl: false }),
    })

  const cacheA = makeCache()
  const entryA = await cacheA.loadBannerMedia('https://cdn.example/anim.webp')
  assert.equal(fetchCount, 1)
  assert.equal(entryA.animated, true)

  const cacheB = makeCache()
  const entryB = await cacheB.loadBannerMedia('https://cdn.example/anim.webp')
  assert.equal(fetchCount, 1)
  assert.equal(entryB.animated, true)
  assert.equal(entryB.staticFrameUrl, 'data:image/png;blob:persist/2')
})

test('banner media cache evicts least-recently-used entries and revokes object URLs', async () => {
  let tick = 100
  let objectId = 0
  const revoked: string[] = []
  const gifBytes = asciiBytes('GIF89a\x01\x00')

  const cache = createBannerMediaCache({
    maxMemoryEntries: 2,
    now: () => (tick += 10),
    fetch: async () => new Response(gifBytes, { status: 200, headers: { 'content-type': 'image/gif' } }),
    createObjectURL: () => `blob:lru/${++objectId}`,
    revokeObjectURL: (url) => revoked.push(url),
    captureStaticFrame: async (playSrc) => ({ url: `${playSrc}#frame`, isObjectUrl: true }),
  })

  await cache.loadBannerMedia('https://cdn.example/1.gif')
  await cache.loadBannerMedia('https://cdn.example/2.gif')
  // Touch 1.gif so 2.gif becomes LRU
  assert.ok(cache.getCachedBannerMedia('https://cdn.example/1.gif'))
  await cache.loadBannerMedia('https://cdn.example/3.gif')

  assert.equal(cache.size, 2)
  assert.equal(cache.getCachedBannerMedia('https://cdn.example/2.gif'), null)
  assert.deepEqual(revoked, ['blob:lru/2', 'blob:lru/2#frame'])
})

test('banner media cache falls back cleanly to direct URL on CORS or network errors', async () => {
  const cache = createBannerMediaCache({
    fetch: async () => {
      throw new TypeError('Failed to fetch')
    },
    createObjectURL: () => 'blob:unused',
  })

  const fallback = await cache.loadBannerMedia('https://cdn.example/cors.gif')
  assert.equal(fallback.playSrc, 'https://cdn.example/cors.gif')
  assert.equal(fallback.animated, true)
  assert.equal(fallback.staticFrameUrl, null)
  assert.equal(fallback.isObjectUrl, false)
})
