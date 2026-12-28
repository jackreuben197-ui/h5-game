import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'

// Exercise server-filtered channels and pending responses without deriving eligibility from balance.
test('refresh after recharge ignores old channels and keeps club eligibility independent', async () => {
  const mockUrl = `data:text/javascript,${encodeURIComponent(`
    export const pending = [];
    export const orderRequests = [];
    export const useUserInfoStore = () => ({ currentClub: { club_id: 73 } });
    export const postPropGoldPriceListApi = (body) => new Promise(resolve => pending.push({body, resolve}));
    export const postClubFundOrderListApi = async (body) => {
      orderRequests.push(body);
      return { code: 0, data: { list: [
        { order_no: 'audited', status: 2, pay_api_type: 3 },
        { order_no: 'match-pending', status: 1, pay_api_type: 3 },
        { order_no: 'usdt-pending', status: 1, pay_api_type: 1 },
      ] } };
    };
    export const ref = value => ({value});
    export const computed = getter => ({get value(){return getter()}});
    export const defineStore = (_id, setup) => setup;
    export const isPrivateDomainMode = () => false;
  `)}`
  const hooks = registerHooks({
    resolve(specifier, context, nextResolve) {
      if (['vue', 'pinia', '@/api/prop', '@/api/order', '@/stores/userInfo', '@/utils/channelPackage'].includes(specifier)) {
        return { url: mockUrl, shortCircuit: true }
      }
      if (specifier === '@/features/rechargeReward/model') {
        return { url: new URL('../src/features/rechargeReward/model.ts', import.meta.url).href, shortCircuit: true }
      }
      return nextResolve(specifier, context)
    },
  })
  try {
    const { useWalletStore } = await import('../src/stores/wallet.ts')
    const { pending, orderRequests } = await import(mockUrl)
    const store = useWalletStore()
    const firstOnly = { id: 1, type: 1, first_recharge_only: true }
    const normal = { id: 2, type: 1, first_recharge_only: false }
    const oldRequest = store.loadPriceList(73)
    store.clearPriceList()
    const refreshed = store.loadPriceList(73)
    pending[1].resolve({ code: 0, data: { pay_types: [normal] } })
    await refreshed
    pending[0].resolve({ code: 0, data: { pay_types: [firstOnly, normal] } })
    await oldRequest
    assert.deepEqual(store.goldPriceData.value?.pay_types, [normal])
    const otherClub = store.loadPriceList(91)
    assert.equal(store.goldPriceData.value, null)
    assert.equal(pending[2].body.club_id, 91)
    pending[2].resolve({ code: 0, data: { pay_types: [firstOnly, normal] } })
    await otherClub
    assert.deepEqual(store.goldPriceData.value?.pay_types, [firstOnly, normal])

    await store.refreshPendingCsOrder(91)
    assert.deepEqual(orderRequests.map(({ order_status }) => order_status), [1, 1])
    assert.deepEqual(store.pendingCsRechargeOrders.value.map(({ order_no }) => order_no), ['match-pending'])
  } finally {
    hooks.deregister()
  }
})
