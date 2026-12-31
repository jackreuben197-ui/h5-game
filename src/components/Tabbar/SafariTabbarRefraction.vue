<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import refractionMapUrl from '@/assets/icons/tabbar-refraction-map.svg?inline'
import defaultAvatarUrl from '@/assets/images/default_avatar_for_club.png'
import { canReadImageUrl, rasterizeClubCard, rasterizeTabbarBand } from './tabbarRefractionArtwork'
import { createTabbarRefractionRenderer, type RefractionRect, type RefractionTile } from './tabbarRefractionRenderer'

const props = defineProps<{
  contentRoot: HTMLElement
  sceneKey: string
  compact?: boolean
  softPokerGlass?: boolean
  pokerUpperRim?: number
}>()
const surface = ref<HTMLCanvasElement | null>(null)

interface CardBounds extends RefractionRect {
  element: HTMLElement
}

const TILE_LIMIT = 8
const IMAGE_LIMIT = 12
const BAND_HEIGHT = 96
const SAMPLE_MARGIN = 16
const SOFT_POKER_MARGIN = 10
const BAND_WARMUP_DELAY = 120
const RESUME_DRAW_DELAY = 120
const MAX_CONTEXT_LOSSES = 2
const textures = new Map<number | HTMLElement, WebGLTexture | null>()
const images = new Map<string, HTMLImageElement | null>()
let renderer: ReturnType<typeof createTabbarRefractionRenderer> = null
let backgroundTexture: WebGLTexture | null = null
let wallpaper: HTMLImageElement | null = null
let avatar: HTMLImageElement | undefined
let avatarRequested = false
let nav: HTMLElement | null = null
let source: HTMLElement | null = null
let layout: HTMLElement | null = null
let scroller: HTMLElement | null = null
let clubList: HTMLElement | null = null
let cards: CardBounds[] = []
let artwork: HTMLCanvasElement | undefined
let viewport: DOMRect | null = null
let sourceClip: RefractionRect | null = null
let lens: DOMRect | null = null
let wallpaperBounds: RefractionRect = { x: 0, y: 0, width: 1, height: 1 }
let bandX = 0
let bandWidth = 0
let scrollX = 0
let resolution = 1
let resizeObserver: ResizeObserver | undefined
let contentObserver: MutationObserver | undefined
let themeObserver: MutationObserver | undefined
let animationFrame = 0
let warmupTimer = 0
let resumeTimer = 0
let dirty = true
let backgroundDirty = false
let transitioning = false
let disposed = false
let contextLossCount = 0
let backgroundRevision = 0

function releaseCanvasBuffer(canvas: HTMLCanvasElement | null | undefined, minSize = 0): void {
  if (!canvas) return
  if (canvas.width !== minSize) canvas.width = minSize
  if (canvas.height !== minSize) canvas.height = minSize
}

function loadImage(url: string): Promise<HTMLImageElement> {
  const image = new Image()
  image.src = url
  return image.decode().then(() => image)
}

function scheduleDraw(): void {
  if (disposed || document.hidden || resumeTimer) return
  if (!animationFrame && renderer && !renderer.isContextLost()) {
    animationFrame = requestAnimationFrame(draw)
  }
}

function invalidate(): void {
  dirty = true
  window.clearTimeout(warmupTimer)
  warmupTimer = 0
  scheduleDraw()
}

function clearTiles(): void {
  for (const texture of textures.values()) {
    if (texture) renderer?.deleteTexture(texture)
  }
  textures.clear()
}

function releaseBackgroundResources(): void {
  cancelAnimationFrame(animationFrame)
  animationFrame = 0
  window.clearTimeout(warmupTimer)
  warmupTimer = 0
  window.clearTimeout(resumeTimer)
  resumeTimer = 0
  dirty = true
  clearTiles()
  images.clear()
  // 切到后台时释放 WebGL 绘制缓冲与 2D 离屏画布，避免 iOS WebKit GPU 显存超限闪退。
  releaseCanvasBuffer(surface.value, 1)
  releaseCanvasBuffer(artwork, 0)
}

async function updateBackground(): Promise<void> {
  if (disposed || !renderer || !layout || renderer.isContextLost()) return
  if (document.hidden) {
    backgroundDirty = true
    return
  }
  backgroundDirty = false
  const revision = ++backgroundRevision
  const style = getComputedStyle(layout)
  const color = style.backgroundColor === 'rgba(0, 0, 0, 0)'
    ? style.getPropertyValue('--c-page').trim() || '#101018'
    : style.backgroundColor
  const url = /^url\(["']?(.*?)["']?\)$/.exec(style.backgroundImage)?.[1]
  const image = url && canReadImageUrl(url) ? await loadImage(url).catch(() => null) : null
  if (disposed || document.hidden || revision !== backgroundRevision || !renderer || renderer.isContextLost()) {
    if (document.hidden) backgroundDirty = true
    return
  }

  const bitmap = document.createElement('canvas')
  const scale = image ? Math.min(1, 768 / Math.max(image.naturalWidth, image.naturalHeight)) : 1
  bitmap.width = image ? Math.max(1, Math.round(image.naturalWidth * scale)) : 1
  bitmap.height = image ? Math.max(1, Math.round(image.naturalHeight * scale)) : 1
  try {
    const ctx = bitmap.getContext('2d')
    if (!ctx) return
    ctx.fillStyle = color
    ctx.fillRect(0, 0, bitmap.width, bitmap.height)
    if (image) ctx.drawImage(image, 0, 0, bitmap.width, bitmap.height)
    const nextTexture = renderer.uploadBackground(bitmap)
    if (backgroundTexture) renderer.deleteTexture(backgroundTexture)
    backgroundTexture = nextTexture
    wallpaper = image
    invalidate()
  } finally {
    releaseCanvasBuffer(bitmap, 0)
  }
}

function getBackgroundImage(url: string): HTMLImageElement | undefined {
  if (images.has(url)) return images.get(url) ?? undefined
  if (!canReadImageUrl(url)) return
  if (images.size >= IMAGE_LIMIT) images.delete(images.keys().next().value!)
  images.set(url, null)
  void loadImage(url).then(image => {
    if (disposed || !images.has(url)) return
    images.set(url, image)
    invalidate()
  }).catch(() => undefined)
}

function selectScroller(element: HTMLElement): void {
  if (scroller === element) return
  if (scroller && scroller !== source) resizeObserver?.unobserve(scroller)
  scroller = element
  if (element !== source) resizeObserver?.observe(element)
  invalidate()
}

function readLayout(canvas: HTMLCanvasElement): void {
  if (!source || !scroller) return
  clearTiles()
  lens = canvas.getBoundingClientRect()
  const outer = source.getBoundingClientRect()
  if (!source.contains(scroller)) selectScroller(source)
  const root = scroller
  viewport = root.getBoundingClientRect()
  const { left, top } = viewport
  const clipLeft = Math.max(outer.left, viewport.left)
  const clipTop = Math.max(outer.top, viewport.top)
  sourceClip = {
    x: clipLeft, y: clipTop,
    width: Math.max(0, Math.min(outer.right, viewport.right) - clipLeft),
    height: Math.max(0, Math.min(outer.bottom, viewport.bottom) - clipTop),
  }
  resolution = Math.min(window.devicePixelRatio || 1, 2)
  const width = Math.max(Math.round(canvas.clientWidth * resolution), 1)
  const height = Math.max(Math.round(canvas.clientHeight * resolution), 1)
  if (canvas.width !== width) canvas.width = width
  if (canvas.height !== height) canvas.height = height

  scrollX = root.scrollLeft
  const scrollY = root.scrollTop
  bandWidth = canvas.clientWidth + SAMPLE_MARGIN * 2
  bandX = Math.floor(lens.left + (lens.width - bandWidth) / 2 - viewport.left + scrollX)
  const nextList = root === source ? source.querySelector<HTMLElement>('[data-club-refraction-list]') : null
  if (nextList !== clubList) {
    if (clubList) resizeObserver?.unobserve(clubList)
    clubList = nextList
    if (clubList) resizeObserver?.observe(clubList)
  }
  cards = Array.from(clubList?.querySelectorAll<HTMLElement>('[data-club-refraction-card]') ?? [], element => {
    const rect = element.getBoundingClientRect()
    return {
      element, x: rect.left - left + scrollX, y: rect.top - top + scrollY,
      width: rect.width, height: rect.height,
    }
  })
  if (clubList && !avatarRequested) {
    avatarRequested = true
    void loadImage(defaultAvatarUrl).then(image => {
      if (disposed) return
      avatar = image
      invalidate()
    }).catch(() => undefined)
  }

  const bounds = layout?.getBoundingClientRect()
  if (bounds && wallpaper) {
    const zoom = Math.max(bounds.width / wallpaper.naturalWidth, bounds.height / wallpaper.naturalHeight)
    const backgroundWidth = wallpaper.naturalWidth * zoom
    const backgroundHeight = wallpaper.naturalHeight * zoom
    wallpaperBounds = {
      x: bounds.left + (bounds.width - backgroundWidth) / 2,
      y: bounds.top + (bounds.height - backgroundHeight) / 2,
      width: backgroundWidth,
      height: backgroundHeight,
    }
  } else {
    wallpaperBounds = { x: 0, y: 0, width: 1, height: 1 }
  }
}

function getTexture(key: number | HTMLElement, rasterize: () => HTMLCanvasElement | null): WebGLTexture | null {
  if (!renderer || renderer.isContextLost()) return null
  let texture = textures.get(key)
  if (texture !== undefined) {
    textures.delete(key)
  } else {
    const bitmap = rasterize()
    try {
      texture = bitmap ? renderer.uploadArtwork(bitmap, !!props.softPokerGlass) : null
    } catch (error) {
      // 同源地址可能重定向到不允许读取像素的 CDN。
      if (!(error instanceof DOMException) || error.name !== 'SecurityError') throw error
      texture = null
    } finally {
      if (bitmap && bitmap !== artwork) releaseCanvasBuffer(bitmap, 0)
    }
  }
  textures.set(key, texture)
  if (textures.size > TILE_LIMIT) {
    const oldest = textures.keys().next().value!
    const stale = textures.get(oldest)
    if (stale) renderer.deleteTexture(stale)
    textures.delete(oldest)
  }
  return texture
}

function getClubTiles(bounds: RefractionRect, originX: number, originY: number): RefractionTile[] {
  const tiles: RefractionTile[] = []
  const minY = bounds.y - originY - SAMPLE_MARGIN
  const maxY = bounds.y - originY + bounds.height + SAMPLE_MARGIN
  for (const card of cards) {
    if (card.y + card.height < minY) continue
    if (card.y > maxY) break
    const texture = getTexture(card.element, () => rasterizeClubCard(card.element, resolution, avatar))
    if (texture) tiles.push({ x: card.x + originX, y: card.y + originY, width: card.width, height: card.height, texture })
  }
  return tiles
}

function getBandTile(index: number, root: HTMLElement, originX: number, originY: number, padding: number): RefractionTile | null {
  const band = {
    x: bandX + originX, y: index * BAND_HEIGHT + originY - padding,
    width: bandWidth, height: BAND_HEIGHT + padding * 2,
  }
  const texture = getTexture(index, () => {
    artwork ??= document.createElement('canvas')
    return rasterizeTabbarBand(artwork, root, band, resolution, getBackgroundImage, !!props.softPokerGlass) ? artwork : null
  })
  return texture ? { ...band, texture, padding } : null
}

function getBandTiles(bounds: RefractionRect, root: HTMLElement, originX: number, originY: number): RefractionTile[] {
  const first = Math.floor((bounds.y - originY - SAMPLE_MARGIN) / BAND_HEIGHT)
  const last = Math.floor((bounds.y - originY + bounds.height + SAMPLE_MARGIN) / BAND_HEIGHT)
  const padding = props.softPokerGlass ? SOFT_POKER_MARGIN : 0
  const tiles: RefractionTile[] = []
  for (let index = first; index <= last; index++) {
    const tile = getBandTile(index, root, originX, originY, padding)
    if (tile) tiles.push(tile)
  }

  if (props.softPokerGlass) {
    window.clearTimeout(warmupTimer)
    const nearby = [first - 1, last + 1].filter(index => !textures.has(index))
    if (nearby.length) {
      const scrollTop = root.scrollTop
      // 等滚动停稳再预画相邻区域，慢拖跨越分块时优先使用缓存。
      warmupTimer = window.setTimeout(() => {
        if (dirty || transitioning || document.hidden || root !== scroller || root.scrollTop !== scrollTop || root.scrollLeft !== scrollX) return
        try {
          for (const index of nearby) getBandTile(index, root, originX, originY, padding)
        } catch {
          stopRendering(false)
        }
      }, BAND_WARMUP_DELAY)
    }
  }
  return tiles
}

function draw(): void {
  animationFrame = 0
  const canvas = surface.value
  if (disposed || document.hidden || !canvas || !renderer || !backgroundTexture || !scroller) return
  if (renderer.isContextLost()) {
    stopRendering(false)
    return
  }
  try {
    if (dirty) {
      dirty = false
      readLayout(canvas)
    } else if (transitioning || !lens) {
      lens = canvas.getBoundingClientRect()
    }
    if (!viewport || !sourceClip || !lens?.width || !lens.height) return
    const originX = viewport.left - scroller.scrollLeft
    const originY = viewport.top - scroller.scrollTop
    const intersectsSource = lens.bottom + SAMPLE_MARGIN > sourceClip.y
      && lens.top - SAMPLE_MARGIN < sourceClip.y + sourceClip.height
    const tiles = !intersectsSource ? []
      : clubList ? getClubTiles(lens, originX, originY)
        : getBandTiles(lens, scroller, originX, originY)
    renderer.draw(lens, { ...wallpaperBounds, texture: backgroundTexture }, sourceClip, tiles, !!props.softPokerGlass)
    const active = tiles.length ? '1' : '0'
    if (canvas.dataset.active !== active) canvas.dataset.active = active
    if (transitioning) scheduleDraw()
  } catch {
    stopRendering(false)
  }
}

function stopRendering(loseContext = false): void {
  cancelAnimationFrame(animationFrame)
  window.clearTimeout(warmupTimer)
  window.clearTimeout(resumeTimer)
  animationFrame = 0
  warmupTimer = 0
  resumeTimer = 0
  backgroundRevision++
  textures.clear()
  images.clear()
  renderer?.dispose(loseContext)
  renderer = null
  backgroundTexture = null
  releaseCanvasBuffer(artwork, 0)
  releaseCanvasBuffer(surface.value, 1)
  if (surface.value) {
    surface.value.dataset.active = '0'
    surface.value.style.visibility = 'hidden'
  }
}

async function startRendering(): Promise<void> {
  const canvas = surface.value
  if (!canvas || disposed || renderer || document.hidden || contextLossCount >= MAX_CONTEXT_LOSSES) return
  try {
    const map = await loadImage(refractionMapUrl)
    if (disposed || renderer || document.hidden || contextLossCount >= MAX_CONTEXT_LOSSES) return
    renderer = createTabbarRefractionRenderer(canvas, map, props.pokerUpperRim)
    if (!renderer) return
    canvas.style.visibility = ''
    await updateBackground()
  } catch {
    stopRendering(false)
  }
}

function handleScroll(event: Event): void {
  const element = event.target
  if (!(element instanceof HTMLElement) || !source || !source.contains(element) || nav?.contains(element)) return
  if (element !== scroller) {
    if (element === source) {
      selectScroller(element)
    } else if (element.scrollHeight > element.clientHeight + 1) {
      const bounds = element.getBoundingClientRect()
      if (lens && bounds.bottom > lens.top - SAMPLE_MARGIN && bounds.top < lens.bottom + SAMPLE_MARGIN) {
        selectScroller(element)
      }
    }
  }
  if (element !== scroller || element.scrollLeft !== scrollX) invalidate()
  else scheduleDraw()
}

function handleLoss(event: Event): void {
  contextLossCount += 1
  if (contextLossCount < MAX_CONTEXT_LOSSES) {
    event.preventDefault()
  }
  stopRendering(false)
}

function scheduleForegroundResume(): void {
  if (disposed || document.hidden) return
  window.clearTimeout(resumeTimer)
  // 等 iOS WebKit GPU 进程与视口尺寸恢复稳定后再重绘，避免前台切换瞬间连续重建纹理。
  resumeTimer = window.setTimeout(() => {
    resumeTimer = 0
    if (disposed || document.hidden) return
    if (renderer?.isContextLost()) {
      stopRendering(false)
      return
    }
    if (!renderer) {
      if (contextLossCount < MAX_CONTEXT_LOSSES) void startRendering()
      return
    }
    dirty = true
    if (backgroundDirty || !backgroundTexture) {
      void updateBackground().catch(() => stopRendering(false))
      return
    }
    scheduleDraw()
  }, RESUME_DRAW_DELAY)
}

function handleVisibilityChange(): void {
  if (document.hidden) {
    releaseBackgroundResources()
    return
  }
  scheduleForegroundResume()
}

function handlePageHide(): void {
  releaseBackgroundResources()
}

function handlePageShow(): void {
  if (!document.hidden) scheduleForegroundResume()
}

function handleTransition(event: TransitionEvent): void {
  if (event.target !== nav || event.propertyName !== 'transform') return
  transitioning = event.type === 'transitionrun'
  lens = null
  scheduleDraw()
}

function handleTheme(): void {
  invalidate()
  void updateBackground().catch(() => stopRendering(false))
}

function handleContentChanges(records: MutationRecord[]): void {
  const affectsArtwork = records.some(({ target, type }) => {
    if (nav?.contains(target)) return false
    if (!props.softPokerGlass || type === 'attributes') return true
    const element = target instanceof Element ? target : target.parentElement
    // 计时文字由原生背景合成，且占位固定，秒变时无需重画牌桌纹理。
    return !element?.closest('[data-tabbar-refraction-clock]')
  })
  if (affectsArtwork) invalidate()
}

function unbindSource(): void {
  source?.removeEventListener('scroll', handleScroll, true)
  source?.removeEventListener('load', invalidate, true)
  contentObserver?.disconnect()
  if (source) resizeObserver?.unobserve(source)
  if (scroller) resizeObserver?.unobserve(scroller)
  if (clubList) resizeObserver?.unobserve(clubList)
  scroller = null
  clubList = null
}

function bindSource(): void {
  unbindSource()
  source = props.contentRoot
  layout = source.closest<HTMLElement>('.main-layout') ?? source
  selectScroller(source)
  resizeObserver?.observe(source)
  source.addEventListener('scroll', handleScroll, { passive: true, capture: true })
  source.addEventListener('load', invalidate, true)
  contentObserver?.observe(source, {
    subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['class', 'style', 'hidden', 'src', 'aria-selected'],
  })
  handleTheme()
}

watch(() => [props.contentRoot, props.sceneKey], bindSource, { flush: 'post' })
watch(() => props.softPokerGlass, invalidate, { flush: 'post' })
watch(() => props.compact, () => {
  lens = null
  scheduleDraw()
}, { flush: 'post' })

onMounted(() => {
  const canvas = surface.value
  if (!canvas || typeof ResizeObserver === 'undefined') return
  nav = canvas.closest<HTMLElement>('.bottom-tab')
  if (!nav) return
  canvas.addEventListener('webglcontextlost', handleLoss)
  canvas.addEventListener('webglcontextrestored', startRendering)
  window.addEventListener('resize', invalidate, { passive: true })
  window.visualViewport?.addEventListener('resize', invalidate, { passive: true })
  document.addEventListener('visibilitychange', handleVisibilityChange)
  window.addEventListener('pagehide', handlePageHide)
  window.addEventListener('pageshow', handlePageShow)
  document.fonts?.addEventListener('loadingdone', invalidate)
  for (const event of ['transitionrun', 'transitionend', 'transitioncancel'] as const) {
    nav.addEventListener(event, handleTransition)
  }
  resizeObserver = new ResizeObserver(invalidate)
  resizeObserver.observe(canvas)
  contentObserver = new MutationObserver(handleContentChanges)
  themeObserver = new MutationObserver(handleTheme)
  themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] })
  bindSource()
  void startRendering()
})

onBeforeUnmount(() => {
  disposed = true
  unbindSource()
  surface.value?.removeEventListener('webglcontextlost', handleLoss)
  surface.value?.removeEventListener('webglcontextrestored', startRendering)
  window.removeEventListener('resize', invalidate)
  window.visualViewport?.removeEventListener('resize', invalidate)
  document.removeEventListener('visibilitychange', handleVisibilityChange)
  window.removeEventListener('pagehide', handlePageHide)
  window.removeEventListener('pageshow', handlePageShow)
  document.fonts?.removeEventListener('loadingdone', invalidate)
  for (const event of ['transitionrun', 'transitionend', 'transitioncancel'] as const) {
    nav?.removeEventListener(event, handleTransition)
  }
  resizeObserver?.disconnect()
  themeObserver?.disconnect()
  stopRendering(true)
})
</script>

<template>
  <canvas ref="surface" class="tabbar-refraction-surface" aria-hidden="true"></canvas>
</template>

<style scoped>
.tabbar-refraction-surface {
  display: block;
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}
</style>
