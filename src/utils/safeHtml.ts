const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

const RICH_TEXT_TAGS = new Set([
  'A',
  'B',
  'BLOCKQUOTE',
  'BR',
  'DIV',
  'EM',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'I',
  'IMG',
  'LI',
  'OL',
  'P',
  'SPAN',
  'STRONG',
  'U',
  'UL',
])

const SAFE_STYLE_PROPERTIES = new Set([
  'color',
  'background-color',
  'font-size',
  'font-style',
  'font-weight',
  'line-height',
  'margin',
  'margin-top',
  'margin-right',
  'margin-bottom',
  'margin-left',
  'padding',
  'padding-top',
  'padding-right',
  'padding-bottom',
  'padding-left',
  'text-align',
  'text-decoration',
  'white-space',
])

// CMS 的 WangEditor / 秀米正文使用完整 HTML；公告使用的精简白名单不能承载这些结构。
const ARTICLE_TAGS = new Set([
  ...RICH_TEXT_TAGS,
  'SECTION', 'ARTICLE', 'FIGURE', 'FIGCAPTION', 'HR', 'PRE', 'CODE',
  'TABLE', 'THEAD', 'TBODY', 'TFOOT', 'TR', 'TH', 'TD', 'CAPTION', 'COLGROUP', 'COL',
  'S', 'DEL', 'INS', 'SUB', 'SUP', 'SMALL', 'MARK', 'FONT', 'CENTER', 'VIDEO', 'SOURCE',
])

const ARTICLE_STYLE_PROPERTIES = new Set([
  ...SAFE_STYLE_PROPERTIES,
  'display', 'width', 'min-width', 'max-width', 'height', 'min-height', 'max-height',
  'box-sizing', 'vertical-align', 'font-family', 'letter-spacing', 'text-indent',
  'text-transform', 'word-break', 'word-wrap', 'overflow-wrap', 'list-style-type',
  'background', 'background-image', 'border', 'border-width', 'border-style', 'border-color',
  'border-top', 'border-right', 'border-bottom', 'border-left',
  'border-top-width', 'border-right-width', 'border-bottom-width', 'border-left-width',
  'border-top-style', 'border-right-style', 'border-bottom-style', 'border-left-style',
  'border-top-color', 'border-right-color', 'border-bottom-color', 'border-left-color',
  'border-radius', 'border-collapse', 'border-spacing', 'table-layout',
  'flex', 'flex-basis', 'flex-grow', 'flex-shrink', 'flex-direction', 'flex-wrap', 'flex-flow', 'order',
  'align-items', 'align-self', 'align-content', 'justify-content', 'gap', 'row-gap', 'column-gap',
  'grid-template-columns', 'grid-template-rows', 'grid-column', 'grid-row',
  'position', 'top', 'right', 'bottom', 'left', 'z-index', 'transform', 'transform-origin',
  '-webkit-transform', '-webkit-transform-origin', '-moz-transform', '-o-transform',
  'overflow', 'overflow-x', 'overflow-y', 'opacity', 'box-shadow', 'object-fit',
])

export function escapeHtml(value: unknown): string {
  return String(value ?? '').replace(/[&<>"']/g, (character) => HTML_ESCAPE_MAP[character] ?? character)
}

function isSafeUrl(value: string, allowImageData = false): boolean {
  const normalized = value.trim()
  if (!normalized) return false
  if (allowImageData && /^data:image\/(?:png|gif|jpe?g|webp);base64,/i.test(normalized)) {
    return true
  }
  if (/^(?:https?:|mailto:|tel:)/i.test(normalized)) return true
  return /^(?:[./]|#)/.test(normalized) && !/^\/\//.test(normalized)
}

function sanitizeStyle(source: string, article = false): string {
  const properties = article ? ARTICLE_STYLE_PROPERTIES : SAFE_STYLE_PROPERTIES
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .split(';')
    .map((declaration) => declaration.trim())
    .filter(Boolean)
    .flatMap((declaration) => {
      const separator = declaration.indexOf(':')
      if (separator <= 0) return []
      const property = declaration.slice(0, separator).trim().toLowerCase()
      const value = declaration.slice(separator + 1).trim()
      if (!properties.has(property)) return []
      if (!value || /(?:url|expression|@import|javascript:|behavior\s*:)/i.test(value)) return []
      if (article && /[\\<>]/.test(value)) return []
      if (article && property === 'position' && !/^(?:static|relative|absolute)$/i.test(value)) return []
      return [`${property}: ${value}`]
    })
    .join('; ')
}

/** 秀米通过 flex 子项的 z-index 和 flex-flow 实现叠层，这些声明必须一起保留。 */
export function sanitizeArticleStyle(source: string): string {
  return sanitizeStyle(source, true)
}

function sanitizeElement(element: Element, article = false): void {
  if (!(article ? ARTICLE_TAGS : RICH_TEXT_TAGS).has(element.tagName)) {
    element.replaceWith(...Array.from(element.childNodes))
    return
  }

  for (const attribute of Array.from(element.attributes)) {
    const name = attribute.name.toLowerCase()
    const value = attribute.value
    const keep =
      (name === 'class' && (article || element.tagName === 'SPAN')) ||
      (name === 'style' && sanitizeStyle(value, article)) ||
      (element.tagName === 'A' && name === 'href' && isSafeUrl(value)) ||
      (element.tagName === 'A' && (name === 'title' || name === 'target')) ||
      (element.tagName === 'IMG' && name === 'src' && isSafeUrl(value, true)) ||
      (element.tagName === 'IMG' && (name === 'alt' || name === 'title')) ||
      (article && name === 'src' && ['VIDEO', 'SOURCE'].includes(element.tagName) && isSafeUrl(value)) ||
      (article && element.tagName === 'VIDEO' && name === 'poster' && isSafeUrl(value, true)) ||
      (article && element.tagName === 'SOURCE' && name === 'type' && /^video\/[\w.+-]+$/i.test(value)) ||
      (article && ['IMG', 'VIDEO', 'TABLE', 'COL', 'TH', 'TD'].includes(element.tagName) &&
        ['width', 'height'].includes(name) && /^\d+(?:\.\d+)?(?:px|%)?$/.test(value)) ||
      (article && ['TH', 'TD'].includes(element.tagName) && ['colspan', 'rowspan'].includes(name) && /^\d+$/.test(value)) ||
      (article && element.tagName === 'TH' && name === 'scope' && /^(?:row|col|rowgroup|colgroup)$/.test(value)) ||
      (article && ['OL', 'LI'].includes(element.tagName) && ['start', 'value'].includes(name) && /^-?\d+$/.test(value)) ||
      (article && /^data-w-e-(?:type|is-void|is-inline)$/.test(name)) ||
      (article && element.tagName === 'FONT' && ['color', 'face', 'size'].includes(name))

    if (!keep) {
      element.removeAttribute(attribute.name)
      continue
    }
    if (name === 'style') {
      const style = article ? sanitizeArticleStyle(value) : sanitizeStyle(value)
      if (style) element.setAttribute('style', style)
      else element.removeAttribute('style')
    }
  }

  if (element.tagName === 'A') {
    element.setAttribute('rel', 'noopener noreferrer')
    if (element.getAttribute('target') !== '_blank') element.removeAttribute('target')
  }
  if (article && element.tagName === 'VIDEO') {
    element.setAttribute('controls', '')
    element.setAttribute('playsinline', '')
    element.setAttribute('preload', 'none')
  }
}

function hasArticleBackground(element: HTMLElement): boolean {
  const { backgroundColor, backgroundImage } = element.style
  return Boolean((backgroundColor && backgroundColor !== 'transparent' && !/rgba\([^)]*,\s*0\s*\)/.test(backgroundColor)) ||
    (backgroundImage && backgroundImage !== 'none'))
}

/** 默认黑灰白正文随主题变化，模板自带底色的徽章和文字框保留原有配色关系。 */
function normalizeArticleTextColors(root: Element): void {
  const elements = Array.from(root.querySelectorAll<HTMLElement>('[style]'))
  for (const element of elements) {
    if (!hasArticleBackground(element) || element.style.color) continue
    for (let parent = element.parentElement; parent && parent !== root; parent = parent.parentElement) {
      if (!parent.style.color) continue
      element.style.color = parent.style.color
      break
    }
  }
  for (const element of elements) {
    const color = element.style.color
    const rgb = color.match(/^rgba?\(\s*([\d.]+)[,\s]+([\d.]+)[,\s]+([\d.]+)/i)
    const neutral = /^(?:black|white|gr[ae]y|darkgr[ae]y|lightgr[ae]y|silver|gainsboro|whitesmoke)$/i.test(color) ||
      (rgb && rgb[1] === rgb[2] && rgb[2] === rgb[3])
    if (!neutral) continue
    let painted = false
    for (let parent: HTMLElement | null = element; parent && parent !== root; parent = parent.parentElement) {
      if (hasArticleBackground(parent)) { painted = true; break }
    }
    if (!painted) element.style.color = 'var(--news-article-text-color, inherit)'
  }
}

function sanitizeHtml(source: unknown, article: boolean): string {
  const html = String(source ?? '')
  if (!html || typeof DOMParser === 'undefined') return escapeHtml(html)

  const document = new DOMParser().parseFromString(article ? html : `<div>${html}</div>`, 'text/html')
  const root = article ? document.body : document.body.firstElementChild
  if (!root) return ''

  for (const blocked of Array.from(root.querySelectorAll('script,style,iframe,object,embed,svg,math,template,link,meta,base'))) {
    blocked.remove()
  }
  for (const element of Array.from(root.querySelectorAll('*'))) {
    sanitizeElement(element, article)
  }
  if (article) normalizeArticleTextColors(root)
  return root.innerHTML
}

/** 清洗接口返回的公告富文本；服务端 HTML 必须经过此函数后才能传给 v-html。 */
export function sanitizeRichHtml(source: unknown): string {
  return sanitizeHtml(source, false)
}

/** CMS 文章保留 section、表格、媒体及编辑器排版，独立于公告的精简格式。 */
export function sanitizeArticleHtml(source: unknown): string {
  return sanitizeHtml(source, true)
}

/** 将 Cocos 的 <color> 描述转换为只含受控 span 的安全 HTML。 */
export function cocosColorTextToSafeHtml(source: unknown): string {
  const text = String(source ?? '').replace(/\n/g, '')
  const colorPattern = /<color=#[A-Fa-f0-9]{6,8}>([\s\S]*?)<\/color>/g
  let result = ''
  let cursor = 0

  for (let match = colorPattern.exec(text); match; match = colorPattern.exec(text)) {
    result += escapeHtml(text.slice(cursor, match.index))
    result += `<span class="replay-highlight">${escapeHtml(match[1])}</span>`
    cursor = colorPattern.lastIndex
  }
  result += escapeHtml(text.slice(cursor))
  return result
}
