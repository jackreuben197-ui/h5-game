import type { RefractionRect } from './tabbarRefractionRenderer'

type Context = CanvasRenderingContext2D

const transparent = 'rgba(0, 0, 0, 0)'

function roundedRect(
  ctx: Context, x: number, y: number, width: number, height: number, radius: number,
): void {
  const r = Math.max(0, Math.min(radius, width / 2, height / 2))
  ctx.beginPath()
  ctx.moveTo(x + r, y)
  ctx.arcTo(x + width, y, x + width, y + height, r)
  ctx.arcTo(x + width, y + height, x, y + height, r)
  ctx.arcTo(x, y + height, x, y, r)
  ctx.arcTo(x, y, x + width, y, r)
  ctx.closePath()
}

export function canReadImageUrl(url: string): boolean {
  const source = new URL(url, window.location.href)
  return source.origin === window.location.origin || source.protocol === 'data:'
}

function isReadableImage(image: HTMLImageElement): boolean {
  if (!image.complete || !image.naturalWidth || !image.currentSrc) return false
  return image.crossOrigin !== null || canReadImageUrl(image.currentSrc)
}

function paintImage(ctx: Context, element: HTMLImageElement, origin: DOMRect, placeholder?: HTMLImageElement): void {
  const bounds = element.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return
  const image = isReadableImage(element) ? element : placeholder
  if (!image?.naturalWidth) return
  const style = getComputedStyle(element)
  const x = bounds.x - origin.x
  const y = bounds.y - origin.y
  const { width, height } = bounds
  const ratio = style.objectFit === 'contain' ? Math.min : Math.max
  const scale = ratio(width / image.naturalWidth, height / image.naturalHeight)
  const drawWidth = image.naturalWidth * scale
  const drawHeight = image.naturalHeight * scale

  ctx.save()
  ctx.globalAlpha = Number(style.opacity)
  roundedRect(ctx, x, y, width, height, parseFloat(style.borderTopLeftRadius) || 0)
  ctx.clip()
  ctx.drawImage(image, x + (width - drawWidth) / 2, y + (height - drawHeight) / 2, drawWidth, drawHeight)
  ctx.restore()
}

function paintBox(ctx: Context, element: HTMLElement, origin: DOMRect, fallback: string): void {
  const bounds = element.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return
  const style = getComputedStyle(element)
  const x = bounds.x - origin.x
  const y = bounds.y - origin.y
  roundedRect(ctx, x, y, bounds.width, bounds.height, parseFloat(style.borderTopLeftRadius) || 0)
  ctx.fillStyle = style.backgroundColor === transparent ? fallback : style.backgroundColor
  ctx.fill()
  const stroke = parseFloat(style.borderTopWidth)
  if (stroke) {
    ctx.lineWidth = stroke
    ctx.strokeStyle = style.borderTopColor
    ctx.stroke()
  }
}

function paintText(ctx: Context, text: Text, style: CSSStyleDeclaration, origin: RefractionRect): boolean {
  if (!text.data.trim()) return false
  const range = document.createRange()
  range.selectNodeContents(text)
  const lines = Array.from(range.getClientRects()).filter(rect => rect.width && rect.height)
  if (!lines.length) return false
  ctx.font = `${style.fontStyle} ${style.fontWeight} ${style.fontSize} ${style.fontFamily}`
  ctx.fillStyle = style.color
  ctx.textBaseline = 'alphabetic'
  ctx.textAlign = 'left'
  ctx.direction = style.direction === 'rtl' ? 'rtl' : 'ltr'
  if ('letterSpacing' in ctx) ctx.letterSpacing = style.letterSpacing === 'normal' ? '0px' : style.letterSpacing
  const metrics = ctx.measureText(text.data)
  const ascent = metrics.fontBoundingBoxAscent ?? parseFloat(style.fontSize) * 0.8
  const descent = metrics.fontBoundingBoxDescent ?? parseFloat(style.fontSize) * 0.2
  const drawLine = (value: string, rect: DOMRect): void => {
    if (style.whiteSpace !== 'pre' && style.whiteSpace !== 'pre-wrap' && style.whiteSpace !== 'break-spaces') {
      value = value.trim().replace(/[\t\n\r ]+/g, ' ')
    }
    if (style.textTransform === 'uppercase') value = value.toLocaleUpperCase()
    if (style.textTransform === 'lowercase') value = value.toLocaleLowerCase()
    const baseline = rect.top - origin.y + (rect.height - ascent - descent) / 2 + ascent
    ctx.fillText(value, rect.left - origin.x, baseline)
  }
  if (lines.length === 1) {
    drawLine(text.data, lines[0])
    return true
  }

  // 俱乐部名称换行时，按真实 DOM 排出的行分组，保留各语言的断行位置。
  let lineStart = 0
  let lineRect = lines[0]
  for (let offset = 0; offset < Math.min(text.length, 256); offset++) {
    range.setStart(text, offset)
    range.setEnd(text, offset + 1)
    const rect = range.getBoundingClientRect()
    if (!rect.height || Math.abs(rect.top - lineRect.top) < 1) continue
    drawLine(text.data.slice(lineStart, offset).trimEnd(), lineRect)
    lineStart = offset
    lineRect = rect
  }
  drawLine(text.data.slice(lineStart).trimEnd(), lineRect)
  return true
}

export function rasterizeClubCard(card: HTMLElement, ratio: number, avatar?: HTMLImageElement): HTMLCanvasElement | null {
  const bounds = card.getBoundingClientRect()
  if (!bounds.width || !bounds.height) return null
  const style = getComputedStyle(card)
  const banner = card.querySelector<HTMLImageElement>('.club-banner-bg')
  // 深色卡片等底图就绪后再画，加载期间继续用底栏原有的背景模糊。
  if (style.backgroundColor === transparent && (!banner || !isReadableImage(banner))) return null
  const canvas = document.createElement('canvas')
  canvas.width = Math.ceil(bounds.width * ratio)
  canvas.height = Math.ceil(bounds.height * ratio)
  const ctx = canvas.getContext('2d')
  if (!ctx) return null
  ctx.scale(canvas.width / bounds.width, canvas.height / bounds.height)
  roundedRect(ctx, 0, 0, bounds.width, bounds.height, parseFloat(style.borderTopLeftRadius) || 0)
  ctx.clip()
  ctx.fillStyle = style.backgroundColor
  ctx.fillRect(0, 0, bounds.width, bounds.height)
  if (banner) paintImage(ctx, banner, bounds)
  const cover = card.querySelector<HTMLImageElement>('.club-cover')
  if (cover) paintImage(ctx, cover, bounds, avatar)

  const boxes = [
    ['.club-id-tag', 'rgba(255,255,255,0.56)'],
    ['.enter-btn', 'rgba(173,166,190,0.60)'],
    ['.club-stats-shell', 'rgba(108,100,128,0.52)'],
  ] as const
  for (const [selector, fallback] of boxes) {
    const element = card.querySelector<HTMLElement>(selector)
    if (element) paintBox(ctx, element, bounds, fallback)
  }
  for (const icon of card.querySelectorAll<HTMLImageElement>('.top-metric-item img, .stat-item img')) {
    paintImage(ctx, icon, bounds)
  }
  for (const element of card.querySelectorAll<HTMLElement>(
    '.club-name, .club-id-tag, .club-id-value, .top-metric-item span, .enter-btn-label, .stat-item span',
  )) {
    if (element.firstChild instanceof Text) paintText(ctx, element.firstChild, getComputedStyle(element), bounds)
  }
  return canvas
}

const skippedTags = new Set(['NAV', 'SCRIPT', 'STYLE', 'DIALOG'])
const unsampledTags = new Set(['IFRAME', 'VIDEO', 'CANVAS'])

function intersects(a: RefractionRect, b: RefractionRect): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y
}

function imageLength(value: string, size: number): number | null {
  if (value.endsWith('%')) return parseFloat(value) * size / 100
  if (value.endsWith('px')) return parseFloat(value)
  return null
}

function objectSize(mode: string, box: RefractionRect, image: HTMLImageElement): [number, number] {
  const { naturalWidth, naturalHeight } = image
  const fit = Math.min(box.width / naturalWidth, box.height / naturalHeight)
  if (mode === 'cover' || mode === 'contain' || mode === 'scale-down') {
    const scale = mode === 'cover' ? Math.max(box.width / naturalWidth, box.height / naturalHeight)
      : mode === 'scale-down' ? Math.min(1, fit) : fit
    return [naturalWidth * scale, naturalHeight * scale]
  }
  if (mode === 'fill') return [box.width, box.height]
  const [horizontal, vertical = 'auto'] = mode.split(' ')
  const width = imageLength(horizontal, box.width)
  const height = imageLength(vertical, box.height)
  return [width ?? (height === null ? naturalWidth : height * naturalWidth / naturalHeight),
    height ?? (width === null ? naturalHeight : width * naturalHeight / naturalWidth)]
}

function imageOffset(position: string, freeSpace: number): number {
  if (position === 'left' || position === 'top') return 0
  if (position === 'right' || position === 'bottom') return freeSpace
  return imageLength(position, freeSpace) ?? freeSpace / 2
}

function paintSceneImage(
  ctx: Context, image: HTMLImageElement, box: RefractionRect, fit: string, position: string,
): void {
  const [width, height] = objectSize(fit, box, image)
  const [left, top = '50%'] = position.split(' ')
  const x = box.x + imageOffset(left, box.width - width)
  const y = box.y + imageOffset(top, box.height - height)
  ctx.drawImage(image, x, y, width, height)
}

// 光栅化一个窄条。只读取与窄条相交的分支，滚动命中缓存时不调用此函数。
export function rasterizeTabbarBand(
  canvas: HTMLCanvasElement,
  root: HTMLElement,
  band: RefractionRect,
  ratio: number,
  getBackgroundImage: (url: string) => HTMLImageElement | undefined,
  preserveLiveDetails: boolean,
): boolean {
  canvas.width = Math.ceil(band.width * ratio)
  canvas.height = Math.ceil(band.height * ratio)
  const ctx = canvas.getContext('2d')
  if (!ctx) return false
  ctx.scale(canvas.width / band.width, canvas.height / band.height)

  let painted = false
  let remaining = 480
  const paint = (element: HTMLElement): void => {
    if (remaining < 0 || skippedTags.has(element.tagName)) return
    const bounds = element.getBoundingClientRect()
    const inside = intersects(bounds, band)
    if (!inside && (!element.firstElementChild || !intersects({
      x: bounds.x, y: bounds.y,
      width: Math.max(bounds.width, element.scrollWidth),
      height: Math.max(bounds.height, element.scrollHeight),
    }, band))) return
    remaining--
    const style = getComputedStyle(element)
    if (style.display === 'none' || style.visibility !== 'visible' || Number(style.opacity) === 0
      || style.position === 'fixed' || style.position === 'sticky') return

    const box = { x: bounds.x - band.x, y: bounds.y - band.y, width: bounds.width, height: bounds.height }
    const radius = parseFloat(style.borderTopLeftRadius) || 0
    if (inside && preserveLiveDetails && element.hasAttribute('data-tabbar-refraction-live')) {
      // 这些小图保留浏览器合成的实时画面。圆形裁切留出抗锯齿边缘。
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      ctx.globalAlpha = 1
      ctx.fillStyle = '#000'
      roundedRect(ctx, box.x - 1, box.y - 1, box.width + 2, box.height + 2, radius ? radius + 1 : 0)
      ctx.fill()
      ctx.restore()
      return
    }
    const clips = style.overflowX !== 'visible' || style.overflowY !== 'visible'
    // 主布局的 flex 包装层可能比页内长列表短，仍需访问溢出的子节点。
    if (!inside && clips) return
    ctx.save()
    ctx.globalAlpha *= Number(style.opacity)
    if (inside && style.backgroundColor !== transparent) {
      roundedRect(ctx, box.x, box.y, box.width, box.height, radius)
      ctx.fillStyle = style.backgroundColor
      ctx.fill()
      painted = true
    }

    const url = inside ? /^url\(["']?(.*?)["']?\)$/.exec(style.backgroundImage)?.[1] : undefined
    const background = url ? getBackgroundImage(url) : undefined
    const isImage = element instanceof HTMLImageElement
    const image = isImage && isReadableImage(element) ? element : undefined
    if ((url && !background) || (isImage && !image) || unsampledTags.has(element.tagName)) {
      // 留出真实的 CSS 背景模糊，避免用近似的纯色盖住不可读取的素材。
      ctx.save()
      ctx.globalCompositeOperation = 'destination-out'
      roundedRect(ctx, box.x, box.y, box.width, box.height, radius)
      ctx.fillStyle = '#000'
      ctx.fill()
      ctx.restore()
    }
    if (background || image) {
      ctx.save()
      roundedRect(ctx, box.x, box.y, box.width, box.height, radius)
      ctx.clip()
      if (background) paintSceneImage(ctx, background, box, style.backgroundSize, `${style.backgroundPositionX} ${style.backgroundPositionY}`)
      if (image) paintSceneImage(ctx, image, box, style.objectFit, style.objectPosition)
      ctx.restore()
      painted = true
    }

    if (clips) {
      roundedRect(ctx, box.x, box.y, box.width, box.height, radius)
      ctx.clip()
    }
    for (const child of element.childNodes) {
      if (remaining < 0) break
      if (child instanceof HTMLElement) paint(child)
      if (inside && child instanceof Text && paintText(ctx, child, style, band)) painted = true
    }
    ctx.restore()
  }

  for (const element of root.children) {
    if (remaining < 0) return false
    if (element instanceof HTMLElement) paint(element)
  }
  return painted && remaining >= 0
}
