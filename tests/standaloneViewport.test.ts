import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { runInNewContext } from 'node:vm'
import { ModuleKind, transpileModule } from 'typescript'

const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')
const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]!)
const viewportScript = scripts.find(source => source.includes('function getViewportHeight()'))!
const themeScript = scripts.find(source => source.includes('var mode ='))!

// 执行完整生产入口，覆盖系统已占用状态栏空间、旋转以及键盘收起后的尺寸恢复。
function bootViewport(standalone = true, height = 894, iosVersion = 27) {
  const styles = new Map<string, string>()
  const attributes = new Map<string, string>()
  const listeners = new Map<string, Array<() => void>>()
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
      paddingTop: '0px',
      getPropertyValue: (key: string) => styles.get(key === '--app-cocos-height' ? '--app-viewport-height' : key) || '',
    }),
    scrollX: 0, scrollY: 0,
    requestAnimationFrame() {}, addEventListener: listen, setTimeout() {},
  }
  runInNewContext(viewportScript, { window, document })
  return { window, styles, attributes, resize: () => listeners.get('resize')?.forEach(fn => fn()) }
}

test('Home Screen layout uses the available viewport when iOS reserves the status bar', () => {
  for (const version of [26, 27]) {
    const app = bootViewport(true, 894, version)
    assert.equal(app.attributes.get('data-ios-standalone'), '1')
    assert.equal(app.styles.get('--app-viewport-height'), '894px')
    assert.equal(app.styles.get('--app-frame-height'), '894px')
    assert.equal(app.window.__H5_SAFE_AREA_TOP__, 0)
  }
  assert.equal(bootViewport(true, 956).styles.get('--app-viewport-height'), '956px')
  const browser = bootViewport(false, 830)
  assert.equal(browser.styles.get('--app-viewport-height'), '830px')
  assert.equal(browser.attributes.has('data-ios-standalone'), false)
})

test('rotation uses landscape height even when screen.height still reports portrait', () => {
  const app = bootViewport()
  app.window.innerWidth = app.window.visualViewport.width = 956
  app.window.innerHeight = app.window.visualViewport.height = 440
  app.resize()
  assert.equal(app.styles.get('--app-viewport-height'), '440px')
  assert.equal(app.styles.get('--app-frame-height'), '440px')
})

test('keyboard opening and closing keep the stable frame until the viewport recovers', () => {
  const app = bootViewport()
  app.window.__H5_KEYBOARD_OPEN__ = true
  app.window.innerHeight = app.window.visualViewport.height = 500
  app.resize()
  assert.equal(app.styles.get('--app-viewport-height'), '894px')
  app.window.__H5_KEYBOARD_OPEN__ = false
  app.window.__H5_KEYBOARD_CLOSING__ = true
  app.resize()
  assert.equal(app.styles.get('--app-frame-height'), '894px')
  app.window.__H5_KEYBOARD_CLOSING__ = false
  app.window.innerHeight = app.window.visualViewport.height = 894
  app.resize()
  assert.equal(app.styles.get('--app-viewport-height'), '894px')
})

test('first paint and runtime theme changes use the same shell and status bar colors', () => {
  const source = readFileSync(new URL('../src/utils/theme.ts', import.meta.url), 'utf8')
  const code = transpileModule(source, { compilerOptions: { module: ModuleKind.CommonJS } }).outputText
  for (const theme of ['dark', 'light']) {
    let color = ''
    const styles = new Map<string, string>()
    const attributes = new Map<string, string>()
    const document = {
      documentElement: { setAttribute: (key: string, value: string) => attributes.set(key, value) },
      querySelector: () => ({ setAttribute: (_key: string, value: string) => { color = value } }),
    }
    const window = {
      location: { search: '', hash: '#/home' },
      localStorage: { getItem: () => JSON.stringify(theme) },
      matchMedia: () => ({ matches: false, addEventListener() {} }),
      addEventListener() {},
    }
    runInNewContext(themeScript, { window, document })
    const expected = theme === 'light' ? '#f3f4f6' : '#0f0f0f'
    assert.equal(color, expected, 'launch metadata must match the resolved theme before Vue starts')
    const shellCss = theme === 'light'
      ? html.match(/html\[data-theme='light'\]\s*\{([^}]+)\}/)![1]!
      : html.match(/:root\s*\{([^}]+)\}/)![1]!
    assert.ok(shellCss.includes(`--h5-shell-bg-color: ${expected}`))
    const modules: Record<string, unknown> = {
      vue: { ref: (value: unknown) => ({ value }), readonly: (value: unknown) => value },
      '@/constants/storageKey': { default: { THEME_MODE: 'theme' } },
      '@/utils/localStore': {
        localStore: { getItem: () => theme, setItem: (key: string, value: string) => styles.set(key, value) },
      },
    }
    const runtime: any = {}
    runInNewContext(code, { window, document, exports: runtime, require: (name: string) => {
      assert.ok(name in modules, `unexpected theme dependency: ${name}`)
      return modules[name]
    } })
    runtime.initTheme()
    assert.equal(color, expected)
    runtime.setThemeMode(theme === 'light' ? 'dark' : 'light')
    assert.equal(color, theme === 'light' ? '#0f0f0f' : '#f3f4f6')
  }
})
