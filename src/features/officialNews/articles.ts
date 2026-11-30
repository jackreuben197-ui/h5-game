import type {
  MiscArtiCleIdContentData,
  MiscArtiCleIdRecord,
  MiscArtiClePushListContentData,
  MiscArtiClePushListResponseData,
} from '../../api/models/misc'

export interface NewsArticle {
  id: number
  title: string
  cover: string
}

export interface NewsGroup {
  key: string
  publishedAt: string
  main: NewsArticle
  children: NewsArticle[]
}

export function newsMediaUrl(source: unknown): string {
  if (typeof source !== 'string') return ''
  const value = source.trim()
  return /^(?:https?:\/\/|\/(?!\/)|\.\.?\/)/i.test(value) ? value : ''
}

function normalizeArticle(source: MiscArtiClePushListContentData): NewsArticle | undefined {
  const id = Number(source?.id)
  if (!Number.isSafeInteger(id) || id <= 0) return
  return {
    id,
    title: typeof source.title === 'string' ? source.title.trim() : '',
    cover: newsMediaUrl(source.banner_url),
  }
}

/** article_list 的顺序由运营配置：第一篇为主文章，其余为子文章，不按日期重新归并。 */
export function readNewsPage(data: MiscArtiClePushListResponseData, offset: number, limit: number) {
  const records = Array.isArray(data.list) ? data.list : []
  const groups: NewsGroup[] = []
  for (const record of records) {
    const seen = new Set<number>()
    const articles = (Array.isArray(record?.article_list) ? record.article_list : [])
      .flatMap(source => {
        const article = normalizeArticle(source)
        if (!article || seen.has(article.id)) return []
        seen.add(article.id)
        return [article]
      })
    const [main, ...children] = articles
    if (!main) continue
    const publishedAt = typeof record.publish_time === 'string' ? record.publish_time : ''
    groups.push({ key: `${publishedAt}:${main.id}`, publishedAt, main, children })
  }
  // offset/total 的单位是推送组；过滤空组后仍须按原始组数推进分页。
  const nextOffset = offset + records.length
  const hasTotal = typeof data.total === 'number' && Number.isFinite(data.total) && data.total >= 0
  return {
    groups,
    nextOffset,
    finished: records.length === 0 || (hasTotal ? nextOffset >= data.total! : records.length < limit),
  }
}

export function mergeNewsGroups(current: NewsGroup[], incoming: NewsGroup[]): NewsGroup[] {
  return [...new Map([...current, ...incoming].map(group => [group.key, group])).values()]
}

export function formatNewsDate(source: string, locale: string, withTime = false): string {
  if (!source) return ''
  // 将服务端常见的 SQL 日期转换为 Safari 也能解析的格式；RFC3339 时区保持原样。
  const normalized = source.trim()
    .replace(/^(\d{4}-\d{2}-\d{2})$/, '$1T00:00:00')
    .replace(/^(\d{4}-\d{2}-\d{2}) /, '$1T')
  const date = new Date(normalized)
  if (Number.isNaN(date.getTime())) return source
  return new Intl.DateTimeFormat(locale, {
    ...(withTime ? { year: 'numeric' as const, hour: '2-digit' as const, minute: '2-digit' as const } : {}),
    month: 'long',
    day: 'numeric',
  }).format(date)
}

export interface NewsContentBlock {
  type: 'text' | 'html' | 'image' | 'video'
  value: string
}

export function readNewsContent(source: unknown): NewsContentBlock[] {
  if (typeof source === 'string' && source.trim()) {
    let parsed: unknown
    try { parsed = JSON.parse(source) } catch { /* 兼容未序列化的 HTML / 纯文本正文。 */ }
    source = Array.isArray(parsed) ? parsed : [{ type: 'text', value: source }]
  }
  return (Array.isArray(source) ? source as MiscArtiCleIdContentData[] : []).flatMap<NewsContentBlock>(block => {
    if (typeof block?.value !== 'string' || !block.value.trim()) return []
    const type = String(block.type || 'text').toLowerCase()
    if (type === 'text' || type === 'html') {
      const isHtml = type === 'html' || /<\/?[a-z][^>]*>|&(?:#\d+|#x[\da-f]+|[a-z]+);/i.test(block.value)
      return [{ type: isHtml ? 'html' : 'text', value: block.value }]
    }
    if (type !== 'image' && type !== 'video') return []
    const value = newsMediaUrl(block.value)
    return value ? [{ type, value }] : []
  })
}

/** 与 CMS preview.vue 一致，优先使用 content 中的完整 HTML，旧客户端的拆分数据仅作兼容。 */
export function readNewsArticleContent(article: MiscArtiCleIdRecord | undefined): NewsContentBlock[] {
  const original = readNewsContent(article?.content)
  return original.length ? original : readNewsContent(article?.content_ex)
}
