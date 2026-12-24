import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { compileScript, parse } from 'vue/compiler-sfc'
import * as vue from 'vue'
import ts from 'typescript'
import { filterH5DisplayByScope } from '../src/utils/h5DisplayScope.ts'

for (const isClubEntry of [false, true]) {
  for (const scope of [undefined, 0, 1, 2]) {
    test(`${isClubEntry ? 'club' : 'official'} entry filters all three popup types with scope ${scope}`, () => {
      const item = { id: 1, title: 'Title', content: 'Content', display_scope: scope }
      const result = filterH5DisplayByScope({
        download_app: item, popup_notices: [item], find_us: item,
      }, isClubEntry)
      const visible = scope === undefined || scope === 0 || scope === (isClubEntry ? 2 : 1)
      assert.equal(result.download_app, visible ? item : undefined)
      assert.deepEqual(result.popup_notices, visible ? [item] : [])
      assert.equal(result.find_us, visible ? item : undefined)
    })
  }
}

test('mixed popup notices retain content and server order without modifying the response', () => {
  const notices = [
    { id: 7, display_scope: 2, weight: 50 },
    { id: 3, display_scope: 0, content: '<p>Shared</p>' },
    { id: 4, display_scope: 1, weight: 30 },
    { id: 9, content: 'Legacy' },
  ]
  const data = { popup_notices: notices }
  const snapshot = structuredClone(data)
  const official = filterH5DisplayByScope(data, false)
  const club = filterH5DisplayByScope(data, true)
  assert.deepEqual(official.popup_notices?.map((item) => item.id), [3, 4, 9])
  assert.deepEqual(club.popup_notices?.map((item) => item.id), [7, 3, 9])
  assert.equal(official.popup_notices?.[0], notices[1])
  assert.deepEqual(data, snapshot)
})

test('missing, empty and unknown-scope configurations produce no popup steps', () => {
  for (const isClubEntry of [false, true]) {
    const empty = { download_app: undefined, popup_notices: [], find_us: undefined }
    assert.deepEqual(filterH5DisplayByScope(undefined, isClubEntry), empty)
    assert.deepEqual(filterH5DisplayByScope(null, isClubEntry), empty)
    assert.deepEqual(filterH5DisplayByScope({ download_app: {}, find_us: {} }, isClubEntry), empty)
    assert.deepEqual(filterH5DisplayByScope({
      download_app: { display_scope: 3 },
      popup_notices: [{ display_scope: -1 }, { display_scope: 1.5 }],
      find_us: { display_scope: 3 },
    }, isClubEntry), empty)
  }
})

const filename = new URL('../src/components/BridgePanel/panels/BridgeNotificationPanel.vue', import.meta.url)
const { descriptor } = parse(readFileSync(filename, 'utf8'))
const script = compileScript(descriptor, { id: 'notification-display-scope' })
const code = ts.transpileModule(script.content.replaceAll('import.meta.env.BASE_URL', "'/'"), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

function createPanel(panelProps: Record<string, unknown>, isClubEntry: boolean) {
  let closed = 0
  const module = { exports: {} as any }
  runInNewContext(code, {
    module,
    exports: module.exports,
    require(name: string) {
      if (name === 'vue') return { ...vue, onMounted: (callback: () => void) => callback() }
      if (name === '@/utils/h5DisplayScope') return { filterH5DisplayByScope }
      if (name === '@/utils/channelPackage') return { isChannelPackageHost: () => isClubEntry }
      if (name === '@/utils/safeHtml') return { sanitizeRichHtml: (value: unknown) => value }
      if (name === '@/i18n') return { t: (key: string) => key }
      if (name === '@/composables/useWebAppBranding') {
        const branding = { label: 'Test app', iconUrl: '/icon-192.png', hasCustomIcon: false }
        return {
          useWebAppBranding: () => ({
            branding: vue.ref(branding),
            prepareWebClip: async () => ({ ...branding, url: 'https://example.com/' }),
          }),
        }
      }
      if (name === '@/composables/useAppDownload') {
        return {
          useAppDownload: () => ({
            canShowDownloadEntry: vue.ref(true),
            isDownloading: vue.ref(false),
            preloadDownloadAppData() {},
            triggerAppDownload: async () => {},
          }),
        }
      }
      if (name.startsWith('@/') || name === 'vant') return {}
      throw new Error(`Unexpected import: ${name}`)
    },
  })
  const state = module.exports.default.setup({
    panelProps,
    closePanel: () => closed++,
    emitPanelEvent() {},
  }, { expose() {} })
  return { state, closed: () => closed }
}

test('directly opened panels filter notices before choosing steps and close after the last visible step', () => {
  const { state, closed } = createPanel({
    download_app: { id: 1, display_scope: 1 },
    popup_notices: [
      { id: 2, title: 'Official', content: 'Hidden', display_scope: 1 },
      { id: 3, title: 'Club', content: 'Visible', display_scope: 2 },
    ],
    find_us: { id: 4, link_list: ['https://example.com'] },
  }, true)
  assert.deepEqual(Array.from(state.availableSteps.value), [2, 3])
  assert.equal(state.currentPopupNotice.value.id, 3)
  assert.equal(state.currentStep.value, 2)
  state.onClose()
  assert.equal(state.currentStep.value, 3)
  assert.equal(closed(), 0)
  state.onClose()
  assert.equal(closed(), 1)
})

test('a directly opened panel closes immediately when every popup belongs to the other entry', () => {
  const { state, closed } = createPanel({
    download_app: { id: 1, display_scope: 2 },
    popup_notices: [{ id: 2, title: 'Club', content: 'Hidden', display_scope: 2 }],
    find_us: { id: 3, display_scope: 2 },
  }, false)
  assert.equal(state.availableSteps.value.length, 0)
  assert.equal(closed(), 1)
})
