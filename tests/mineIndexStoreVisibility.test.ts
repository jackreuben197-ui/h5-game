import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { parse, compileScript, compileTemplate } from 'vue/compiler-sfc'
import * as vue from 'vue'
import { renderToString } from 'vue/server-renderer'
import ts from 'typescript'

const filename = new URL('../src/views/mine/MineIndexView.vue', import.meta.url)
const { descriptor, errors } = parse(readFileSync(filename, 'utf8'))
assert.deepEqual(errors, [])

const compiledScript = compileScript(descriptor, {
  id: 'mine-index-store-visibility-test',
  inlineTemplate: true,
})
const compiledTemplate = compileTemplate({
  source: descriptor.template!.content,
  filename: filename.pathname,
  id: 'mine-index-store-visibility-test',
})
assert.deepEqual(compiledTemplate.errors, [])

const code = ts.transpileModule(compiledScript.content, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
    esModuleInterop: true,
  },
}).outputText

async function renderMineIndex(options: {
  privateDomain: boolean
  diamondFree: boolean
}): Promise<{ html: string; profileCardProps: Record<string, unknown> | null }> {
  let capturedProps: Record<string, unknown> | null = null
  const ProfileCardStub = vue.defineComponent({
    name: 'ProfileCard',
    props: {
      avatar: String,
      nickname: String,
      userId: String,
      bgImage: String,
    },
    render() {
      capturedProps = {
        avatar: this.avatar,
        nickname: this.nickname,
        userId: this.userId,
        bgImage: this.bgImage,
        class: this.$attrs.class,
      }
      return vue.h(
        'div',
        {
          'data-bg': this.bgImage ?? 'css-glass',
          class: ['profile-card-stub', this.$attrs.class],
        },
        [this.$slots.bottom ? vue.h('div', { class: 'slot-bottom' }, this.$slots.bottom()) : null],
      )
    },
  })

  const module = { exports: {} as { default: vue.Component } }
  runInNewContext(code, {
    module,
    exports: module.exports,
    require(name: string) {
      if (name === 'vue') return { ...vue, onMounted() {} }
      if (name === 'vue-router') return { useRouter: () => ({ push: async () => {} }) }
      if (name === '@/stores/game') {
        return {
          useGameStore: () => ({
            isRealUser: true,
            loginNickname: 'u',
            loginUserId: '1',
            isPartnerFeatureHidden: () => false,
          }),
        }
      }
      if (name === '@/stores/userInfo') {
        return {
          useUserInfoStore: () => ({
            userInfo: { user: { nickname: 'ceshi008', un_id: '96135706', avatar: '', diamonds: 100 } },
            clubList: [],
          }),
        }
      }
      if (name === '@/utils/theme') return { theme: vue.ref('dark') }
      if (name === '@/i18n') return { t: (key: string) => key, getLocale: () => 'zh' }
      if (name === '@/utils/roomVisibility') return { formatUC: String }
      if (name === '@/components/HeaderBack/HeaderBack.vue') {
        return { __esModule: true, default: vue.defineComponent({ render: () => null }) }
      }
      if (name === '@/composables/useChannelBottomMenu') {
        return { useChannelBottomMenu: () => ({ isVersionDNoBottomNav: vue.ref(false) }) }
      }
      if (name === '@/components/ProfileCard/ProfileCard.vue') {
        return { __esModule: true, default: ProfileCardStub }
      }
      if (name === '@/utils/channelPackage') {
        return {
          isPrivateDomainMode: () => options.privateDomain,
          isChannelDiamondFreeMode: () => options.diamondFree,
        }
      }
      if (name === '@/session/realUserGate') return { requireRealUser: () => true }
      if (name === '@/session/partnerFeatures') return { handlePartnerFeatureAction: () => false }
      if (name === '@/composables/useAppDownload') {
        return {
          useAppDownload: () => ({
            canShowDownloadEntry: vue.ref(false),
            preloadDownloadAppData: () => {},
            triggerAppDownload: async () => {},
          }),
        }
      }
      if (name.startsWith('@/assets/')) return name
      throw new Error(`Unexpected import: ${name}`)
    },
  })

  const app = vue.createSSRApp(module.exports.default)
  app.directive('fit-text', {})
  app.directive('partner-feature', {})
  const html = await renderToString(app)
  return { html, profileCardProps: capturedProps }
}

test('uses CSS glass and hides My Store on club link (diamond-free mode)', async () => {
  const { html, profileCardProps } = await renderMineIndex({
    privateDomain: true,
    diamondFree: true,
  })

  assert.ok(profileCardProps)
  assert.equal(profileCardProps.bgImage, undefined)
  assert.equal(String(profileCardProps.class).includes('mine-profile-card--with-shop'), false)
  assert.equal(html.includes('me_banner.png'), false)
  assert.equal(html.includes('UIHappyShop_ActivityShop'), false)
  assert.equal(html.includes('slot-bottom'), false)
})

test('uses CSS glass and shows My Store in official mode', async () => {
  const { html, profileCardProps } = await renderMineIndex({
    privateDomain: false,
    diamondFree: false,
  })

  assert.ok(profileCardProps)
  assert.equal(profileCardProps.bgImage, undefined)
  assert.equal(String(profileCardProps.class).includes('mine-profile-card--with-shop'), true)
  assert.equal(html.includes('UIHappyShop_ActivityShop'), true)
  assert.equal(html.includes('slot-bottom'), true)
})
