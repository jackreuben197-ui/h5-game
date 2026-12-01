import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatNewsDate,
  mergeNewsGroups,
  newsMediaUrl,
  readNewsContent,
  readNewsArticleContent,
  readNewsPage,
} from '../src/features/officialNews/articles.ts'
import { officialNewsRoute } from '../src/router/routes/news.ts'
import { createMemoryHistory, createRouter } from 'vue-router'

test('push groups preserve the configured lead and child articles, including groups on the same date', () => {
  const page = readNewsPage({ list: [
    { publish_time: '2026-11-27', article_list: [
      { id: 7, title: '主文章', banner_url: 'https://cdn.example.com/main.jpg' },
      { id: 4, title: '子文章' }, { id: 8, title: '另一篇子文章' }, { id: 4 },
    ] },
    { publish_time: '2026-11-27', article_list: [{ id: 3, title: '独立的另一组' }] },
  ], total: 2 }, 0, 20)
  assert.deepEqual(page.groups.map(group => [group.main.id, group.children.map(child => child.id)]), [
    [7, [4, 8]], [3, []],
  ])
  assert.equal(page.groups[0]!.main.cover, 'https://cdn.example.com/main.jpg')
  assert.equal(page.groups.length, 2)
  assert.equal(page.finished, true)
})

test('pagination counts raw push groups, tolerates empty groups, and deduplicates overlapping pages', () => {
  const first = readNewsPage({ list: [
    { article_list: [{ id: 1 }, { id: 2 }, { id: 3 }] },
    { article_list: [] }, { article_list: [{ id: 0 }, { title: 'missing id' }] },
  ], total: 4 }, 0, 3)
  assert.equal(first.nextOffset, 3)
  assert.equal(first.finished, false)
  const second = readNewsPage({ list: [{ article_list: [{ id: 1, title: '更新标题' }] }], total: 4 }, first.nextOffset, 3)
  const merged = mergeNewsGroups(first.groups, second.groups)
  assert.equal(merged.length, 1)
  assert.equal(merged[0]!.main.title, '更新标题')
  assert.equal(second.finished, true)
  assert.equal(readNewsPage({ list: [], total: 100 }, 3, 3).finished, true)
  assert.equal(readNewsPage({ list: [{ article_list: [{ id: 4 }] }] }, 0, 20).finished, true)
})

test('article content preserves media order and rejects executable or unknown media', () => {
  assert.deepEqual(readNewsContent([
    { type: 'text', value: '<p>正文</p>' },
    { type: 'image', value: 'https://cdn.example.com/image.png' },
    { type: 'video', value: '/media/video.mp4' },
    { type: 'image', value: 'javascript:alert(1)' },
    { type: 'image', value: 'data:image/svg+xml,<svg onload=alert(1)>' },
    { type: 'iframe', value: 'https://example.com' },
    { type: 'text', value: '  ' },
  ]), [
    { type: 'html', value: '<p>正文</p>' },
    { type: 'image', value: 'https://cdn.example.com/image.png' },
    { type: 'video', value: '/media/video.mp4' },
  ])
  assert.equal(newsMediaUrl('//other.example.com/img'), '')
  assert.equal(newsMediaUrl(' HTTPS://cdn.example.com/img '), 'HTTPS://cdn.example.com/img')
})

test('CMS original HTML takes precedence over the legacy content_ex representation', () => {
  const html = '<section style="display:flex"><table><tbody><tr><td>原始正文</td></tr></tbody></table></section>'
  assert.deepEqual(readNewsArticleContent({
    content: [{ type: 'text', value: html }],
    content_ex: [{ type: 'text', value: '被拆分的正文' }],
  }), [{ type: 'html', value: html }])
  assert.deepEqual(readNewsArticleContent({ content: JSON.stringify([{ type: 'text', value: html }]) }), [
    { type: 'html', value: html },
  ])
  assert.deepEqual(readNewsArticleContent({ content: html }), [{ type: 'html', value: html }])
  assert.deepEqual(readNewsArticleContent({ content: [], content_ex: [{ type: 'text', value: '旧文章\n第二行' }] }), [
    { type: 'text', value: '旧文章\n第二行' },
  ])
  assert.deepEqual(readNewsArticleContent(undefined), [])
})

test('dates use the current language and invalid dates do not break rendering', () => {
  assert.equal(formatNewsDate('2026-11-27', 'zh-CN'), '11月27日')
  assert.match(formatNewsDate('2026-11-27 12:30:00', 'en-US'), /November 27/)
  assert.equal(formatNewsDate('invalid', 'zh-CN'), 'invalid')
  assert.equal(formatNewsDate('', 'zh-CN'), '')
  const previousTimezone = process.env.TZ
  try {
    process.env.TZ = 'America/Los_Angeles'
    assert.equal(formatNewsDate('2026-11-27', 'zh-CN'), '11月27日')
  } finally {
    if (previousTimezone === undefined) delete process.env.TZ
    else process.env.TZ = previousTimezone
  }
})

test('news list and article deep links are guest-readable content routes outside the tab layout', () => {
  const router = createRouter({ history: createMemoryHistory(), routes: [officialNewsRoute] })
  for (const path of ['/official/news', '/official/news/42']) {
    const route = router.resolve(path)
    assert.equal(route.name, 'official-b-news')
    assert.equal(route.meta.guestPreview, true)
    assert.equal(route.meta.desktopLayout, 'content')
    assert.equal(route.matched.length, 1)
  }
  assert.equal(router.resolve('/official/news/42').params.id, '42')
})
