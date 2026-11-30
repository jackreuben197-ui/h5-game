import assert from 'node:assert/strict'
import test from 'node:test'
import { cocosColorTextToSafeHtml, escapeHtml, sanitizeArticleHtml, sanitizeArticleStyle, sanitizeRichHtml } from '../src/utils/safeHtml.ts'

test('escapeHtml escapes executable markup and attribute delimiters', () => {
  assert.equal(
    escapeHtml(`<img src=x onerror="alert('xss')">&`),
    '&lt;img src=x onerror=&quot;alert(&#39;xss&#39;)&quot;&gt;&amp;',
  )
})

test('Cocos color markup keeps the highlight but escapes dynamic content', () => {
  assert.equal(
    cocosColorTextToSafeHtml(
      '玩家<img src=x onerror=alert(1)><color=#F8C255FF>皇家同花顺<script>x</script></color>',
    ),
    '玩家&lt;img src=x onerror=alert(1)&gt;<span class="replay-highlight">皇家同花顺&lt;script&gt;x&lt;/script&gt;</span>',
  )
})

test('sanitizeRichHtml safely escapes all markup when DOMParser is unavailable', () => {
  assert.equal(
    sanitizeRichHtml('<script>alert(1)</script><b>公告</b>'),
    '&lt;script&gt;alert(1)&lt;/script&gt;&lt;b&gt;公告&lt;/b&gt;',
  )
})

test('CMS article HTML also falls back to escaped text without a browser DOM', () => {
  assert.equal(sanitizeArticleHtml('<section><script>alert(1)</script></section>'),
    '&lt;section&gt;&lt;script&gt;alert(1)&lt;/script&gt;&lt;/section&gt;')
})

test('Xiumi flex layers preserve the CMS 345 stacking and negative-margin overlap', () => {
  const column = sanitizeArticleStyle('display: flex; width: 100%; flex-flow: column; box-sizing: border-box;')
  const layer = sanitizeArticleStyle('position: static; height: auto; z-index: 1; box-sizing: border-box;')
  const badge = sanitizeArticleStyle('display: flex; flex-flow: row; margin: 10px 0px -20px; order: -1;')
  assert.match(column, /flex-flow: column/)
  assert.match(layer, /z-index: 1/)
  assert.match(layer, /position: static/)
  assert.match(badge, /margin: 10px 0px -20px/)
  assert.match(badge, /order: -1/)
  assert.match(sanitizeArticleStyle('-webkit-transform: translate3d(-16px, 0px, 0px)'), /-webkit-transform: translate3d/)
})

test('preserving Xiumi layout keeps executable CSS and viewport overlays excluded', () => {
  const style = sanitizeArticleStyle('z-index: 1; flex-flow: column; position: fixed; top: 0; background: url(javascript:alert(1)); color: expression(alert(1))')
  assert.match(style, /z-index: 1/)
  assert.match(style, /flex-flow: column/)
  assert.doesNotMatch(style, /fixed|javascript|expression|url\(/)
})
