import { defineStore } from 'pinia'
import { ref, computed } from 'vue'
import { postPropGoldPriceListApi } from '@/api/prop'
import type { PropGoldPriceListData } from '@/api/models/prop'
import { useUserInfoStore } from '@/stores/userInfo'
import { postClubFundOrderListApi } from '@/api/order'
import type { HttpRequestOptionsExt } from '@/api/http'
import type { ClubFundOrderListOrderInfo } from '@/api/models/order'
import { normalizeRechargeRewardTiers } from '@/features/rechargeReward/model'

export const useWalletStore = defineStore('wallet', () => {
  const goldPriceData = ref<PropGoldPriceListData | null>(null)
  const firstRechargeRewardTiers = computed(() =>
    normalizeRechargeRewardTiers(goldPriceData.value?.first_recharge_reward),
  )
  const dailyRechargeRewardTiers = computed(() =>
    normalizeRechargeRewardTiers(goldPriceData.value?.daily_recharge_reward),
  )
  const hasRechargeRewardActivity = computed(
    () => firstRechargeRewardTiers.value.length > 0 || dailyRechargeRewardTiers.value.length > 0,
  )
  let goldPriceClubId: number | undefined
  let priceListRequest: { clubId?: number; promise: Promise<void> } | null = null
  let priceListRequestVersion = 0

  function resolveClubId(clubIdOverride?: number): number | undefined {
    if (Number.isFinite(clubIdOverride) && Number(clubIdOverride) > 0) {
      return Number(clubIdOverride)
    }
    const userInfoStore = useUserInfoStore()
    const currentClub =
      userInfoStore.currentClub ?? userInfoStore.clubList[0] ?? userInfoStore.channelDefaultClub
    const clubId = Number(currentClub?.club_id)
    return Number.isFinite(clubId) && clubId > 0 ? clubId : undefined
  }

  function loadPriceList(
    clubIdOverride?: number,
    options?: { force?: boolean; request?: HttpRequestOptionsExt },
  ): Promise<void> {
    const clubId = resolveClubId(clubIdOverride)
    const activeRequest = priceListRequest
    if (!options?.force && activeRequest !== null && activeRequest.clubId === clubId) {
      return activeRequest.promise
    }

    if (goldPriceClubId !== clubId) {
      goldPriceData.value = null
    }

    const requestVersion = ++priceListRequestVersion
    const promise = postPropGoldPriceListApi(
      {
        club_id: clubId,
        source_type: 2,
        gold_types: [1],
      },
      clubId,
      options?.request,
    ).then((res) => {
      if (requestVersion !== priceListRequestVersion || res.code !== 0) return

      goldPriceData.value = res.data ?? null
      goldPriceClubId = clubId
    })

    priceListRequest = { clubId, promise }
    void promise
      .finally(() => {
        if (priceListRequest?.promise === promise) {
          priceListRequest = null
        }
      })
      .catch(() => {})

    return promise
  }

  function clearPriceList() {
    priceListRequestVersion += 1
    priceListRequest = null
    goldPriceClubId = undefined
    goldPriceData.value = null
  }

  function roundMoney4(value: number): number {
    if (!Number.isFinite(value)) return 0
    return Math.round((value + Number.EPSILON) * 10000) / 10000
  }

  function resolveUsdtRate(rate: unknown): number {
    const normalizedRate = Number(rate)
    return Number.isFinite(normalizedRate) && normalizedRate > 0 ? normalizedRate : 0
  }

  function calculateUsdtPrice(goldCount: number, usdtRate: number, feeRate: number, feeType = 0) {
    const normalizedRate = resolveUsdtRate(usdtRate)
    const base = normalizedRate > 0 ? goldCount / 100 / normalizedRate : 0
    const roundedBase = roundMoney4(base)
    const roundedFee = feeType === 2 && feeRate > 0 ? roundMoney4(base * feeRate) : 0
    const totalUiPrice = Math.max(0, roundMoney4(roundedBase - roundedFee))
    const apiPayPrice = totalUiPrice

    return { apiPayPrice, totalUiPrice }
  }

  /**
   * Recharge pay_types.rate is the amount of UC received for 1 USDT.
   * goldCount is stored in cents, so 300 UC at a rate of 30 costs 10 USDT.
   */
  function calculateRechargeUsdtPrice(
    goldCount: number,
    rate: number,
    feeRate: number,
    feeType = 0,
    discount = 0,
  ) {
    const normalizedRate = resolveUsdtRate(rate)
    const base = normalizedRate > 0 ? goldCount / 100 / normalizedRate : 0
    const roundedBase = roundMoney4(base)
    const roundedDiscount = discount > 0 ? roundMoney4(base * discount) : 0
    const roundedFee = feeType === 2 && feeRate > 0 ? roundMoney4(base * feeRate) : 0
    const totalUiPrice = Math.max(0, roundMoney4(roundedBase - roundedDiscount + roundedFee))
    return { apiPayPrice: totalUiPrice, totalUiPrice }
  }

  function calculateCustomerServicePrice(
    goldCount: number,
    rate: number,
    feeRate: number,
    feeType = 0,
    discount = 0,
  ) {
    return calculateRechargeUsdtPrice(goldCount, rate, feeRate, feeType, discount).totalUiPrice
  }

  const pendingCsRechargeOrders = ref<ClubFundOrderListOrderInfo[]>([])
  const pendingCsWithdrawOrders = ref<ClubFundOrderListOrderInfo[]>([])
  let csOrderRequestVersion = 0

  const pendingCsRechargeOrder = computed(() => pendingCsRechargeOrders.value[0] || null)
  const pendingCsRechargeCount = computed(() => pendingCsRechargeOrders.value.length)
  
  const pendingCsWithdrawOrder = computed(() => pendingCsWithdrawOrders.value[0] || null)
  const pendingCsWithdrawCount = computed(() => pendingCsWithdrawOrders.value.length)

  async function refreshPendingCsOrder(clubIdOverride?: number, options?: HttpRequestOptionsExt) {
    const clubId = resolveClubId(clubIdOverride)
    const version = ++csOrderRequestVersion
    const results = await Promise.allSettled([1, 2].map((orderType) =>
      postClubFundOrderListApi({
        order_type: orderType,
        my_order: true,
        limit: 10,
        offset: 0,
        order_status: 1,
      }, clubId, options),
    ))
    if (version !== csOrderRequestVersion) return

    const destinations = [pendingCsRechargeOrders, pendingCsWithdrawOrders]
    for (const [index, result] of results.entries()) {
      if (result.status !== 'fulfilled' || result.value.code !== 0) continue
      destinations[index].value = (result.value.data?.list ?? []).filter((order) => {
        const type = order.pay_api_type ?? order.api_type ?? order.pay_type ?? order.type
        return Number(order.status) === 1 &&
          (Number(type) === 3 || order.pay_type_name?.includes('撮合'))
      })
    }
  }

  function formatUsdtPrice(price: number): string {
    return price.toLocaleString(undefined, { useGrouping: false, minimumFractionDigits: 2, maximumFractionDigits: 4 })
  }

  /**
   * External hook to manually update the pending CS orders.
   * Use this after login or reconnect to sync the bell state.
   */
  function updateCsOrders(recharge: any[] = [], withdraw: any[] = []) {
    csOrderRequestVersion += 1
    pendingCsRechargeOrders.value = recharge
    pendingCsWithdrawOrders.value = withdraw
  }

  /**
   * External hook to hide the bell.
   */
  function clearCsOrders() {
    csOrderRequestVersion += 1
    pendingCsRechargeOrders.value = []
    pendingCsWithdrawOrders.value = []
  }

  return {
    goldPriceData,
    firstRechargeRewardTiers,
    dailyRechargeRewardTiers,
    hasRechargeRewardActivity,
    loadPriceList,
    clearPriceList,
    calculateUsdtPrice,
    calculateRechargeUsdtPrice,
    resolveUsdtRate,
    roundMoney4,
    formatUsdtPrice,
    calculateCustomerServicePrice,
    pendingCsRechargeOrders,
    pendingCsWithdrawOrders,
    pendingCsRechargeOrder,
    pendingCsRechargeCount,
    pendingCsWithdrawOrder,
    pendingCsWithdrawCount,
    refreshPendingCsOrder,
    updateCsOrders,
    clearCsOrders
  }
})
