import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { runInNewContext } from 'node:vm'
import { parse, compileScript, compileTemplate } from 'vue/compiler-sfc'
import * as vue from 'vue'
import ts from 'typescript'
import { registerHooks } from 'node:module'

const i18nMockUrl = `data:text/javascript,${encodeURIComponent(`
  export const getLocale = () => 'zh';
  export const toIntlLocale = (locale) => locale || 'zh-CN';
`)}`
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    if (specifier === '@/i18n') return { url: i18nMockUrl, shortCircuit: true }
    return nextResolve(specifier, context)
  },
})
const { toTimestampMs } = await import('../src/utils/time.ts')
hooks.deregister()

const filename = new URL('../src/views/mine/shop/MineShopView.vue', import.meta.url)
const { descriptor, errors } = parse(readFileSync(filename, 'utf8'))
assert.deepEqual(errors, [])
const compiled = compileScript(descriptor, { id: 'mine-shop-usdt-test' })
assert.deepEqual(
  compileTemplate({
    source: descriptor.template!.content,
    filename: filename.pathname,
    id: 'mine-shop-usdt-test',
  }).errors,
  [],
)
const code = ts.transpileModule(compiled.content, {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020 },
}).outputText

async function fixture(channelOverrides: Record<string, unknown> = {}, blocked: string[] = []) {
  const requests: Array<Record<string, unknown>> = []
  const failures: string[] = []
  const balanceRefreshes: boolean[] = []
  let recover: (() => Promise<void>) | undefined
  let orderList = [{ order: { order_no: 'order-1', status: 1 } }]
  const labels: Record<string, string> = {
    Wallet_Rate: '汇率',
    UIMine_VIP_diamond: '钻石',
    UIMineMallUSDTShop_PromptlyRechargeTip: '立即充值',
    UIMineMallUSDTShopPayDialogReferencePriceTip: '参考汇率：',
  }
  const module = { exports: {} as any }
  runInNewContext(code, {
    module,
    exports: module.exports,
    window: { setInterval: () => 1, clearInterval() {} },
    require(name: string) {
      if (name === 'vue') return { ...vue, onMounted() {}, onBeforeUnmount() {}, onActivated() {}, onDeactivated() {} }
      if (name === 'vant') return { showFailToast: (msg: string) => failures.push(msg), showSuccessToast() {} }
      if (name === '@/i18n') {
        return { getLocale: () => 'zh', t: (key: string) => labels[key] ?? key, tJoin: (...parts: unknown[]) => parts.join(' ') }
      }
      if (name === '@/session/partnerFeatures')
        return { handlePartnerFeatureAction: (key: string) => blocked.includes(key) }
      if (name === '@/stores/game') return {
        useGameStore: () => ({ loginUserId: '1', isRealUser: true, sessionToken: 'test-token' }),
      }
      if (name === '@/session/foregroundSync') return {
        foregroundRequestOptions: {},
        h5InForeground: vue.ref(true),
        useForegroundRefresh: (run: () => Promise<void>) => { recover = run },
      }
      if (name === '@/session/balanceSync') return {
        refreshAccountBalances: async (force = false) => { balanceRefreshes.push(force) },
      }
      if (name === '@/utils/time') return { toTimestampMs }
      if (name === '@/api/user') return { postUSDTApplyListApi: async () => ({ code: 0, data: { list: [] } }) }
      if (name === '@/stores/appConfig') return { useAppConfigStore: () => ({}) }
      if (name === '@/stores/userInfo') {
        return { useUserInfoStore: () => ({ userInfo: { user: {} } }) }
      }
      if (name === '@/api/prop') {
        return {
          postPropGoldPriceListApi: async () => ({
            code: 0,
            data: {
              list: [
                { id: 1, gold_count: 100, status: 1 },
                { id: 2, gold_count: 300, status: 1 },
              ],
              pay_types: [
                {
                  id: 10,
                  name: 'USDT',
                  type: 1,
                  rate: 30,
                  usdt_rate: 30,
                  discount: 0,
                  price_list: [{ id: 1, gold_count: 100, pay_price: 3000 }],
                  ...channelOverrides,
                },
                { id: 20, type: 2, rate: 999, usdt_rate: 12.5, discount: 0.1 },
                { id: 30, type: 1, rate: 999, usdt_rate: 0.25, discount: 0 },
              ],
            },
          }),
        }
      }
      if (name === '@/api/order') {
        return {
          postOrderUserUsdtRechargeApi: async (payload: Record<string, unknown>) => {
            requests.push(JSON.parse(JSON.stringify(payload)))
            return { code: 0, data: { order: { order_no: 'order-1' }, usdt_address: {} } }
          },
          postOrderUserUsdtOrderListApi: async () => ({
            code: 0,
            data: { list: orderList },
          }),
        }
      }
      if (name.startsWith('@/assets/')) return 'asset.png'
      if (name.startsWith('@/')) return {}
      throw new Error(`Unexpected import: ${name}`)
    },
  })
  const state = module.exports.default.setup({}, { expose() {} })
  state.shopActive.value = true
  await state.fetchShopList()
  return {
    state, requests, failures, balanceRefreshes,
    recover: () => recover?.(),
    setOrders: (list: typeof orderList) => { orderList = list },
  }
}

test('商城使用 usdt_rate 显示汇率并将 100 钻石计价为 3.3333 USDT', async () => {
  const { state } = await fixture()
  assert.equal(state.exchangeText.value, '汇率：1 USDT = 30 钻石')
  assert.equal(state.paymentReferenceText.value, '参考汇率：1 USDT = 30 钻石')
  assert.equal(state.selectedPrice.value, 3.3333)
  assert.equal(state.getDisplayPrice(state.items.value[0]), 3.3333)
  assert.equal(state.payNowText.value, '立即充值 3.3333')
})

test('shop, diamond and recharge restrictions each prevent a native diamond order', async () => {
  for (const key of ['shop', 'diamond', 'recharge']) {
    const { state, requests } = await fixture({}, [key])
    await state.createOrderAndHandlePayment(state.items.value[0])
    assert.deepEqual(requests, [], key)
  }
})

test('切换商品及支付渠道会更新金额，汇率保留小数并使用当前渠道', async () => {
  const { state } = await fixture()
  state.onSelectItem(2)
  assert.equal(state.selectedPrice.value, 10)
  assert.equal(state.payNowText.value, '立即充值 10')

  state.onSelectPayType(20)
  assert.equal(state.exchangeText.value, '汇率：1 USDT = 12.5 钻石')
  assert.equal(state.paymentReferenceText.value, '参考汇率：1 USDT = 12.5 钻石')
  assert.equal(state.selectedPrice.value, 21.6)
  assert.equal(state.payNowText.value, '立即充值 21.6')

  state.onSelectItem(1)
  assert.equal(state.selectedPrice.value, 7.2)
  assert.equal(state.getDisplayPrice(state.items.value[0]), 7.2)

  state.onSelectPayType(30)
  assert.equal(state.exchangeText.value, '汇率：1 USDT = 0.25 钻石')
  assert.equal(state.selectedPrice.value, 400)
})

test('下单及支付弹窗使用相同金额，保留钻石数量并启用新汇率规则', async () => {
  const { state, requests } = await fixture()
  await state.createOrderAndHandlePayment(state.selectedItem.value)
  assert.deepEqual(requests[0], {
    price_id: 1,
    pay_id: 10,
    gold_count: 100,
    pay_price: 3.3333,
    use_usdt_rate: true,
  })
  assert.equal(state.paymentPrice.value, 3.3333)
  assert.equal(state.paymentGoldCount.value, 100)
  assert.equal(state.showPaymentPopup.value, true)

  state.onSelectItem(2)
  state.onSelectPayType(20)
  await state.createOrderAndHandlePayment(state.selectedItem.value)
  assert.equal(requests[1]!.price_id, 2)
  assert.equal(requests[1]!.pay_id, 20)
  assert.equal(requests[1]!.gold_count, 300)
  assert.equal(requests[1]!.pay_price, 21.6)
  assert.equal(state.paymentPrice.value, 21.6)
})

test('无有效 usdt_rate 时不回退旧 rate 或旧价格，也不提交订单', async () => {
  for (const usdtRate of [undefined, null, 0, -1, NaN, Infinity, 'invalid']) {
    const { state, requests, failures } = await fixture({ usdt_rate: usdtRate })
    assert.equal(state.exchangeText.value, '汇率：1 USDT = -- 钻石')
    assert.equal(state.selectedPrice.value, 0)
    assert.equal(state.payNowText.value, '立即充值 --')
    await state.createOrderAndHandlePayment(state.selectedItem.value)
    assert.equal(requests.length, 0)
    assert.equal(failures.length, 1)
  }
})

test('折扣按四位小数计算，零金额不被旧渠道价格覆盖', async () => {
  const { state } = await fixture({ discount: 0.0137 })
  assert.equal(state.selectedPrice.value, 3.2876)
  const fullyDiscounted = await fixture({ discount: 1 })
  assert.equal(fullyDiscounted.state.selectedPrice.value, 0)
  assert.equal(fullyDiscounted.state.payNowText.value, '立即充值 0')
})

test('商城恢复时只关闭已确认终态的对应订单并重新查询余额', async () => {
  const { state, recover, setOrders, balanceRefreshes } = await fixture()
  state.onSelectItem(2)
  await state.createOrderAndHandlePayment(state.selectedItem.value)
  assert.equal(state.showPaymentPopup.value, true)

  setOrders([{ order: { order_no: 'other-order', status: 2 } }])
  await recover()
  assert.equal(state.showPaymentPopup.value, true)
  assert.equal(state.selectedItem.value.id, 2)
  assert.deepEqual(balanceRefreshes, [false])

  setOrders([{ order: { order_no: 'order-1', status: 2 } }])
  await recover()
  assert.equal(state.showPaymentPopup.value, false)
  assert.deepEqual(balanceRefreshes, [false, false, true])
})
