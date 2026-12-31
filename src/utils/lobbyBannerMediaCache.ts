export interface BannerMediaEntry {
  url: string
  /** 播放态使用的图片地址（缓存命中时为 blob: URL，CORS 回退时为原始 URL） */
  playSrc: string
  /** 非可见态用于冻结动图的首帧静态图地址；静态图或无法截帧时为 null */
  staticFrameUrl: string | null
  /** 是否为动图（GIF 或动态 WebP） */
  animated: boolean
  /** playSrc 是否为缓存管理的 ObjectURL */
  isObjectUrl: boolean
  /** staticFrameUrl 是否为缓存管理的 ObjectURL */
  isStaticObjectUrl: boolean
  lastUsedAt: number
}

export interface BannerMediaCacheDeps {
  fetch?: typeof globalThis.fetch
  caches?: CacheStorage
  createObjectURL?: (blob: Blob) => string
  revokeObjectURL?: (url: string) => void
  captureStaticFrame?: (playSrc: string) => Promise<{ url: string; isObjectUrl: boolean } | null>
  maxMemoryEntries?: number
  cacheName?: string
  now?: () => number
}

const DEFAULT_CACHE_NAME = 'lobby-banner-media-v1'
const DEFAULT_MAX_MEMORY_ENTRIES = 24
const HEADER_INSPECT_BYTES = 32

function matchesAscii(bytes: Uint8Array, offset: number, text: string): boolean {
  if (bytes.length < offset + text.length) return false
  for (let i = 0; i < text.length; i += 1) {
    if (bytes[offset + i] !== text.charCodeAt(i)) return false
  }
  return true
}

/**
 * 仅根据 URL 路径或 data URI 粗略判断是否为可能包含动画的格式（GIF / WebP）。
 * 用于尚未解码字节流或 CORS 回退时的保守判断。
 */
export function isPotentiallyAnimatedBannerUrl(url: string): boolean {
  const trimmed = url.trim()
  if (!trimmed) return false
  if (/^data:image\/(gif|webp)[;,]/i.test(trimmed)) return true
  try {
    const parsed = new URL(trimmed, 'https://example.invalid')
    return /\.(gif|webp)$/i.test(parsed.pathname)
  } catch {
    return /\.(gif|webp)(?:[?#]|$)/i.test(trimmed)
  }
}

/**
 * 根据文件头精确识别 GIF 和动态 WebP（VP8X animation bit）。
 * 静态 PNG/JPG/JPEG 和静态 WebP 返回 false。
 */
export function detectAnimatedImageBytes(bytes: Uint8Array, contentType = ''): boolean {
  // GIF87a / GIF89a
  if (matchesAscii(bytes, 0, 'GIF87a') || matchesAscii(bytes, 0, 'GIF89a')) {
    return true
  }
  // RIFF....WEBP
  if (matchesAscii(bytes, 0, 'RIFF') && matchesAscii(bytes, 8, 'WEBP')) {
    // Extended WebP (VP8X): byte 20 bit 1 (0x02) 表示包含动画帧
    if (matchesAscii(bytes, 12, 'VP8X') && bytes.length > 20) {
      return (bytes[20] & 0x02) !== 0
    }
    return false
  }
  if (bytes.length === 0) {
    return /^image\/gif\b/i.test(contentType.trim())
  }
  return false
}

function isRemoteHttpUrl(url: string): boolean {
  return /^https?:\/\//i.test(url)
}

async function defaultCaptureStaticFrame(
  playSrc: string,
): Promise<{ url: string; isObjectUrl: boolean } | null> {
  if (typeof document === 'undefined' || typeof Image === 'undefined') return null
  return new Promise((resolve) => {
    const img = new Image()
    img.decoding = 'async'
    img.onload = () => {
      try {
        const width = img.naturalWidth || img.width
        const height = img.naturalHeight || img.height
        if (!width || !height) {
          resolve(null)
          return
        }
        const canvas = document.createElement('canvas')
        canvas.width = width
        canvas.height = height
        const ctx = canvas.getContext('2d')
        if (!ctx) {
          resolve(null)
          return
        }
        ctx.drawImage(img, 0, 0, width, height)
        if (typeof canvas.toBlob === 'function' && typeof URL.createObjectURL === 'function') {
          canvas.toBlob(
            (blob) => {
              if (!blob) {
                resolve(null)
                return
              }
              resolve({ url: URL.createObjectURL(blob), isObjectUrl: true })
            },
            'image/png',
          )
          return
        }
        resolve({ url: canvas.toDataURL('image/png'), isObjectUrl: false })
      } catch {
        resolve(null)
      }
    }
    img.onerror = () => resolve(null)
    img.src = playSrc
  })
}

export function createBannerMediaCache(deps: BannerMediaCacheDeps = {}) {
  const fetchFn = deps.fetch ?? (typeof globalThis.fetch === 'function' ? globalThis.fetch.bind(globalThis) : undefined)
  const cacheStorage = deps.caches ?? (typeof globalThis.caches !== 'undefined' ? globalThis.caches : undefined)
  const createObjectURLFn =
    deps.createObjectURL ??
    (typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function'
      ? URL.createObjectURL.bind(URL)
      : undefined)
  const revokeObjectURLFn =
    deps.revokeObjectURL ??
    (typeof URL !== 'undefined' && typeof URL.revokeObjectURL === 'function'
      ? URL.revokeObjectURL.bind(URL)
      : undefined)
  const captureStaticFrameFn = deps.captureStaticFrame ?? defaultCaptureStaticFrame
  const maxMemoryEntries = Math.max(1, deps.maxMemoryEntries ?? DEFAULT_MAX_MEMORY_ENTRIES)
  const cacheName = deps.cacheName ?? DEFAULT_CACHE_NAME
  const now = deps.now ?? (() => Date.now())

  const memoryCache = new Map<string, BannerMediaEntry>()
  const pendingLoads = new Map<string, Promise<BannerMediaEntry>>()

  function revokeEntry(entry: BannerMediaEntry) {
    if (!revokeObjectURLFn) return
    if (entry.isObjectUrl) revokeObjectURLFn(entry.playSrc)
    if (entry.isStaticObjectUrl && entry.staticFrameUrl) revokeObjectURLFn(entry.staticFrameUrl)
  }

  function evictIfNeeded() {
    while (memoryCache.size >= maxMemoryEntries) {
      let oldestKey: string | null = null
      let oldestTime = Infinity
      for (const [key, entry] of memoryCache) {
        if (entry.lastUsedAt < oldestTime) {
          oldestTime = entry.lastUsedAt
          oldestKey = key
        }
      }
      if (!oldestKey) break
      const victim = memoryCache.get(oldestKey)
      memoryCache.delete(oldestKey)
      if (victim) revokeEntry(victim)
    }
  }

  function buildDirectEntry(url: string): BannerMediaEntry {
    return {
      url,
      playSrc: url,
      staticFrameUrl: null,
      animated: isPotentiallyAnimatedBannerUrl(url),
      isObjectUrl: false,
      isStaticObjectUrl: false,
      lastUsedAt: now(),
    }
  }

  function getCachedBannerMedia(url: string): BannerMediaEntry | null {
    const trimmed = url.trim()
    if (!trimmed) return null
    const cached = memoryCache.get(trimmed)
    if (!cached) return null
    cached.lastUsedAt = now()
    return cached
  }

  async function readResponseWithCacheStorage(url: string): Promise<Response | null> {
    let persistentCache: Cache | null = null
    if (cacheStorage) {
      try {
        persistentCache = await cacheStorage.open(cacheName)
        const cachedResp = await persistentCache.match(url)
        if (cachedResp && cachedResp.ok) {
          return cachedResp
        }
      } catch {
        persistentCache = null
      }
    }

    if (!fetchFn) return null
    const response = await fetchFn(url, { mode: 'cors', credentials: 'omit' })
    if (!response.ok) return null

    if (persistentCache) {
      try {
        await persistentCache.put(url, response.clone())
      } catch {
        // Cache Storage 配额满或不可写时忽略，仍保留内存缓存。
      }
    }
    return response
  }

  async function loadBannerMedia(url: string): Promise<BannerMediaEntry> {
    const trimmed = url.trim()
    if (!trimmed) return buildDirectEntry('')

    const existing = getCachedBannerMedia(trimmed)
    if (existing) return existing

    if (!isRemoteHttpUrl(trimmed) || !fetchFn || !createObjectURLFn) {
      return buildDirectEntry(trimmed)
    }

    const inflight = pendingLoads.get(trimmed)
    if (inflight) return inflight

    const task = (async (): Promise<BannerMediaEntry> => {
      try {
        const response = await readResponseWithCacheStorage(trimmed)
        if (!response) return buildDirectEntry(trimmed)

        const blob = await response.blob()
        const headerBuffer = await blob.slice(0, HEADER_INSPECT_BYTES).arrayBuffer()
        const animated = detectAnimatedImageBytes(new Uint8Array(headerBuffer), blob.type)
        const playSrc = createObjectURLFn(blob)
        const staticFrame = animated ? await captureStaticFrameFn(playSrc) : null

        const entry: BannerMediaEntry = {
          url: trimmed,
          playSrc,
          staticFrameUrl: staticFrame?.url ?? null,
          animated,
          isObjectUrl: true,
          isStaticObjectUrl: Boolean(staticFrame?.isObjectUrl),
          lastUsedAt: now(),
        }
        evictIfNeeded()
        memoryCache.set(trimmed, entry)
        return entry
      } catch {
        // CORS 受限或网络异常时优雅回退到直链，由浏览器 HTTP 缓存与 <img> 自行处理。
        return buildDirectEntry(trimmed)
      }
    })().finally(() => {
      pendingLoads.delete(trimmed)
    })

    pendingLoads.set(trimmed, task)
    return task
  }

  function clear() {
    for (const entry of memoryCache.values()) {
      revokeEntry(entry)
    }
    memoryCache.clear()
    pendingLoads.clear()
  }

  return {
    getCachedBannerMedia,
    loadBannerMedia,
    clear,
    get size() {
      return memoryCache.size
    },
  }
}

const defaultBannerMediaCache = createBannerMediaCache()

export function getCachedBannerMedia(url: string): BannerMediaEntry | null {
  return defaultBannerMediaCache.getCachedBannerMedia(url)
}

export function loadBannerMedia(url: string): Promise<BannerMediaEntry> {
  return defaultBannerMediaCache.loadBannerMedia(url)
}

export function clearBannerMediaCache(): void {
  defaultBannerMediaCache.clear()
}
