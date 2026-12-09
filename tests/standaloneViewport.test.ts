import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]!)
const viewportScript = scripts.find(source => source.includes('function getViewportHeight()'))!

// 执行生产入口，确保主屏幕模式保留全屏背景和控件的安全区，键盘不压缩画面。
function bootViewport(standalone = true, height = 894, iosVersion = 27) {
  const styles = new Map<string, string>()
  const attributes = new Map<string, string>()
  const listeners = new Map<string, Array<() => void>>()
  const dispatched: string[] = []
  const safe = { paddingTop: '62px', paddingRight: '0px', paddingBottom: '34px', paddingLeft: '0px' }
  const listen = (type: string, callback: () => void) => {
    listeners.set(type, [...(listeners.get(type) || []), callback])
  }
  const root = {
    style: {
      setProperty: (key: string, value: string) => styles.set(key, value),
      removeProperty: (key: string) => styles.delete(key),
    },
    setAttribute: (key: string, value: string) => attributes.set(key, value),
    getAttribute: (key: string) => attributes.get(key),
  }
  const document = {
    documentElement: root,
    body: { appendChild() {}, removeChild() {} },
    createElement: () => ({ style: {} }),
    addEventListener() {},
    getElementById: () => null,
    activeElement: { tagName: 'BODY' },
  }
  const window: any = {
    navigator: { userAgent: `iPhone; CPU iPhone OS ${iosVersion}_0 like Mac OS X`, standalone },
    matchMedia: () => ({ matches: false }),
    innerWidth: 440, innerHeight: height, screen: { height: 956 },
    visualViewport: { width: 440, height, addEventListener: listen },
    getComputedStyle: () => ({
      ...safe,
      getPropertyValue: (key: string) => styles.get(key === '--app-cocos-height' ? '--app-viewport-height' : key) || '',
    }),
    scrollX: 0, scrollY: 0,
    requestAnimationFrame() {}, addEventListener: listen, setTimeout() {},
    dispatchEvent(event: Event) { dispatched.push(event.type) },
  }
  runInNewContext(viewportScript, { window, document, Event })
  return { window, styles, attributes, safe, dispatched, resize: () => listeners.get('resize')?.forEach(fn => fn()) }
}

test('Home Screen background fills the screen while controls retain their safe area', () => {
  for (const version of [26, 27]) {
    const app = bootViewport(true, 894, version)
    assert.equal(app.attributes.get('data-ios-standalone'), '1')
    assert.equal(app.styles.get('--app-viewport-height'), '956px')
    assert.equal(app.styles.get('--app-frame-height'), '956px')
    assert.equal(app.styles.get('--app-visual-safe-area-top'), '62px')
    assert.equal(app.window.__H5_SAFE_AREA_TOP__, 62)
  }
  assert.equal(bootViewport(true, 956).styles.get('--app-viewport-height'), '956px')
  const browser = bootViewport(false, 830)
  assert.equal(browser.styles.get('--app-viewport-height'), '830px')
  assert.equal(browser.attributes.has('data-ios-standalone'), false)
})

test('opening and rotating a foldable publishes all four insets, including clearing them', () => {
  const app = bootViewport()
  assert.equal(app.window.__H5_SAFE_AREA_BOTTOM__, 34)
  const initial = app.dispatched.length
  app.resize()
  assert.equal(app.dispatched.length, initial)
  Object.assign(app.safe, { paddingTop: '0px', paddingRight: '12px', paddingBottom: '24px', paddingLeft: '64px' })
  app.resize()
  assert.deepEqual([
    app.window.__H5_SAFE_AREA_TOP__, app.window.__H5_SAFE_AREA_RIGHT__,
    app.window.__H5_SAFE_AREA_BOTTOM__, app.window.__H5_SAFE_AREA_LEFT__,
  ], [0, 12, 24, 64])
  assert.equal(app.dispatched.length, initial + 1)
  Object.assign(app.safe, { paddingRight: '0px', paddingBottom: '0px', paddingLeft: '0px' })
  app.resize()
  assert.equal(app.window.__H5_SAFE_AREA_LEFT__, 0)
  assert.equal(app.dispatched.length, initial + 2)
})

test('keyboard opening and closing keep the stable frame until the viewport recovers', () => {
  const app = bootViewport()
  app.window.__H5_KEYBOARD_OPEN__ = true
  app.window.innerHeight = app.window.visualViewport.height = 500
  app.resize()
  assert.equal(app.styles.get('--app-viewport-height'), '956px')
  app.window.__H5_KEYBOARD_OPEN__ = false
  app.window.__H5_KEYBOARD_CLOSING__ = true
  app.resize()
  assert.equal(app.styles.get('--app-frame-height'), '956px')
  app.window.__H5_KEYBOARD_CLOSING__ = false
  app.window.innerHeight = app.window.visualViewport.height = 894
  app.resize()
  assert.equal(app.styles.get('--app-viewport-height'), '956px')
})

test('standalone Split View follows window bounds and returns to full-screen height', () => {
  const app = bootViewport()
  app.window.screen.width = 951
  app.window.innerWidth = app.window.visualViewport.width = 440
  app.window.innerHeight = app.window.visualViewport.height = 543
  app.resize()
  assert.equal(app.styles.get('--app-viewport-height'), '543px')
  app.window.innerWidth = app.window.visualViewport.width = 951
  app.window.screen.height = 600
  app.window.innerHeight = app.window.visualViewport.height = 543
  app.resize()
  assert.equal(app.styles.get('--app-viewport-height'), '600px')
})
