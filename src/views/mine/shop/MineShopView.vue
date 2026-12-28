<script lang="ts">
interface ShopItem {
  id: number
  productId: string
  title: string
  goldCount: number
  diamondsText: string
  diamondsValue: number
  image: string
  status: number
  wholesaleOnly?: boolean
  auditing?: boolean
}

interface PayTypeOption {
  id: number
  name: string
  icon: string
  type: number
  usdtRate: number
  discount: number
}

interface ShopCacheSnapshot {
  key: string
  items: ShopItem[]
  payTypes: PayTypeOption[]
  hasPendingApply: boolean
}

let cachedShopSnapshot: ShopCacheSnapshot | null = null

function readShopSnapshot(key: string): ShopCacheSnapshot | null {
  return cachedShopSnapshot && cachedShopSnapshot.key === key ? cachedShopSnapshot : null
}

function writeShopSnapshot(snapshot: ShopCacheSnapshot): void {
  cachedShopSnapshot = snapshot
}
</script>

<script setup lang="ts">
import { handlePartnerFeatureAction } from '@/session/partnerFeatures'
import { computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { showFailToast, showSuccessToast } from 'vant'
import { postOrderUserUsdtOrderListApi, postOrderUserUsdtRechargeApi } from '@/api/order'
import { postPropGoldPriceListApi } from '@/api/prop'
import { postUSDTApplyApi, postUSDTApplyListApi } from '@/api/user'
import { Code, subscribeH5WsCode } from '@/bridge/ws/messageCenter'
import { decodeUserTraderOrderNotify } from '@/bridge/ws/traderOrderNotify'
import { decodeUserUsdtOrderNotify } from '@/bridge/ws/usdtOrderNotify'
import mainBgUrl from '@/assets/images/main_bg.webp'
import mainBgLightUrl from '@/assets/images/main_bg_light.webp'
import imgCoin from '@/assets/icons/shop_usdt.png'
import diamondCoin from '@/assets/icons/icon_diamond.png'
import imgDiamonds from '@/assets/images/shop_diamonds.png'
import iconUsdt from '@/assets/icons/wallet/ic_usdt.svg'
import iconBtc from '@/assets/icons/wallet/ic_btc.svg'
import iconEth from '@/assets/icons/wallet/ic_eth.svg'
import iconCard from '@/assets/icons/wallet/ic_card.svg'
import defaultAvatar from '@/assets/images/default_avatar.png'
import icInfo from '@/assets/icons/ic_info.svg'

import { useUserInfoStore } from '@/stores/userInfo'
import { useGameStore } from '@/stores/game'
import { useAppConfigStore } from '@/stores/appConfig'
import { refreshAccountBalances } from '@/session/balanceSync'
import { foregroundRequestOptions, h5InForeground, useForegroundRefresh } from '@/session/foregroundSync'
import { toTimestampMs } from '@/utils/time'
import HeaderBack from '@/components/HeaderBack/HeaderBack.vue'
import { getLocale, t, tJoin } from '@/i18n'
import { theme } from '@/utils/theme'

const title = computed(() => t('UIHappyShop_ActivityShop'))

// 主容器背景图：复用主框架已缓存的暗/亮底图并设纯色兜底，避免进入页面首帧闪白或闪黑。
const backgroundStyle = computed(() => ({
  backgroundImage: `url(${theme.value === 'light' ? mainBgLightUrl : mainBgUrl})`,
  backgroundColor: theme.value === 'light' ? '#eef5f3' : '#181a1b',
}))
const gameStore = useGameStore()
const userInfoStore = useUserInfoStore()
const appConfigStore = useAppConfigStore()
const cacheKey = computed(() => `${gameStore.sessionToken}:${getLocale()}`)

const initialSnapshot = readShopSnapshot(cacheKey.value)

const loading = ref(!initialSnapshot)
const applyStatusLoading = ref(false)
const applySubmitting = ref(false)
const showApplyPopup = ref(false)
const showPaymentPopup = ref(false)
const hasPendingApply = ref(initialSnapshot?.hasPendingApply ?? false)
const items = ref<ShopItem[]>(initialSnapshot ? [...initialSnapshot.items] : [])
const payTypes = ref<PayTypeOption[]>(initialSnapshot ? [...initialSnapshot.payTypes] : [])
const selectedItemId = ref<number>(initialSnapshot?.items[0]?.id ?? 0)
const selectedPayTypeId = ref<number>(initialSnapshot?.payTypes[0]?.id ?? 0)
const creatingOrder = ref(false)
const checkingStatus = ref(false)
const orderNo = ref('')
const statusText = ref(t('UIClub_Text84'))
const payAddress = ref('')
const imgQr = ref('')
const paymentPrice = ref(0)
const paymentGoldCount = ref(0)
let stopTraderOrderWsListener: (() => void) | null = null
let stopUsdtOrderWsListener: (() => void) | null = null
const shopActive = ref(false)
const orderExpireAt = ref(0)
const orderRemainingSeconds = ref(0)
const ORDER_CHECK_INTERVAL_MS = 7000
const PAYMENT_WINDOW_MS = 15 * 60 * 1000
let shopListRequestVersion = 0
let applyRequestVersion = 0
let orderStatusRequest: { key: string; task: Promise<void> } | undefined

const userDiamond = computed(() => Number(userInfoStore.userInfo?.user.diamonds ?? 0))
const userName = computed(() => {
  const nickname = userInfoStore.userInfo?.user.nickname
  return typeof nickname === 'string' && nickname.trim()
    ? nickname.trim()
    : t('UIMine_RecordItemMatch_2TZCjaqM')
})
const userIdText = computed(() => {
  const uid = userInfoStore.userInfo?.user.un_id || gameStore.loginUserId || '-'
  return String(uid ?? '--')
})
const userAvatar = computed(() => {
  const avatar = userInfoStore.userInfo?.user.avatar
  return typeof avatar === 'string' && avatar ? avatar : defaultAvatar
})

const isTrader = computed(() => {
  const expireTime = toTimestampMs(userInfoStore.userInfo?.user.trader_expire_time)
  return expireTime > Date.now()
})

interface TraderSwitchConfig {
  status: number
  apply_cost: number
  expire_day: number
}

function parseTraderSwitchConfig(raw: unknown): TraderSwitchConfig | null {
  if (!raw) return null

  const source =
    typeof raw === 'string'
      ? (() => {
          try {
            return JSON.parse(raw) as Record<string, unknown>
          } catch {
            return null
          }
        })()
      : typeof raw === 'object'
        ? (raw as Record<string, unknown>)
        : null

  if (!source) return null

  return {
    status: toSafeNumber(source.status),
    apply_cost: toSafeNumber(source.apply_cost),
    expire_day: toSafeNumber(source.expire_day),
  }
}

const traderSwitchConfig = computed<TraderSwitchConfig>(() => {
  const raw = appConfigStore.globalConfig?.trader_usdt_diamond_switch
  const parsed = parseTraderSwitchConfig(raw)
  return {
    status: parsed?.status || 1,
    apply_cost: parsed?.apply_cost || 1000,
    expire_day: parsed?.expire_day || 60,
  }
})

const applyCostText = computed(() => String(Math.max(0, traderSwitchConfig.value.apply_cost)))
const traderExpireDayText = computed(() => String(Math.max(1, traderSwitchConfig.value.expire_day)))

const selectedItem = computed<ShopItem | null>(() => {
  if (!items.value.length) return null
  return items.value.find((item) => item.id === selectedItemId.value) ?? items.value[0]
})

const selectedNeedTrader = computed(() => Boolean(selectedItem.value?.wholesaleOnly))

const payNowText = computed(() => {
  if (!selectedItem.value) return t('UIClub_Text85')
  if (selectedNeedTrader.value && !isTrader.value) {
    if (hasPendingApply.value) {
      return t('UIMatchChecking')
    }
    return t('UIClub_Apply5')
  }
  const price = selectedPayType.value?.usdtRate ? formatMoney(selectedPrice.value) : '--'
  return t('UIMineMallUSDTShop_PromptlyRechargeTip') + ' ' + price
})

const selectedPayType = computed<PayTypeOption | null>(() => {
  if (!payTypes.value.length) return null
  return payTypes.value.find((item) => item.id === selectedPayTypeId.value) ?? payTypes.value[0]
})

const exchangeRateText = computed(() => {
  const usdtRate = selectedPayType.value?.usdtRate ?? 0
  const diamondCount = usdtRate > 0 ? formatMoney(usdtRate) : '--'
  return `1 USDT = ${diamondCount} ${t('UIMine_VIP_diamond')}`
})

const exchangeText = computed(() => t('Wallet_Rate') + '：' + exchangeRateText.value)

const paymentReferenceText = computed(
  () => t('UIMineMallUSDTShopPayDialogReferencePriceTip') + exchangeRateText.value,
)

const selectedPrice = computed(() => {
  const item = selectedItem.value
  if (!item) return 0
  return getDisplayPrice(item)
})

function toSafeNumber(value: unknown): number {
  const numeric = Number(value)
  return Number.isFinite(numeric) ? numeric : 0
}

function formatMoney(value: number): string {
  const roundedText = roundToPayPrice(value).toFixed(4)
  return roundedText.replace(/\.0+$/, '').replace(/(\.\d*?[1-9])0+$/, '$1')
}

function formatBalance(value: number): string {
  return toSafeNumber(value).toLocaleString('en-US')
}

function trimNumberText(value: number): string {
  const text = value.toFixed(2)
  return text.replace(/\.00$/, '').replace(/(\.\d*[1-9])0+$/, '$1')
}

function resolvePayIcon(name: string, image: unknown): string {
  if (typeof image === 'string' && image) {
    return image
  }

  const normalized = name.toLowerCase()
  if (normalized.includes('btc')) return iconBtc
  if (normalized.includes('eth')) return iconEth
  if (normalized.includes(t('UIClub_Text86'))) return iconCard
  return iconUsdt
}

const PRICE_RATIO = 10 ** 4

function roundToPayPrice(value: number): number {
  return Math.round((toSafeNumber(value) + Number.EPSILON) * PRICE_RATIO) / PRICE_RATIO
}

function calculatePayPriceByServerRule(buyGold: number, payType?: PayTypeOption | null): number {
  if (!payType || payType.usdtRate <= 0) return 0

  // 钻石数量直接除以每 USDT 可兑换的钻石数；与 UC 钱包相比无需除以 100。
  const basePrice = buyGold / payType.usdtRate
  const fullPayPrice = roundToPayPrice(basePrice)
  const discountPrice = payType.discount > 0 ? roundToPayPrice(basePrice * payType.discount) : 0
  return Math.max(0, roundToPayPrice(fullPayPrice - discountPrice))
}

function getDisplayPrice(item: ShopItem): number {
  return calculatePayPriceByServerRule(item.goldCount, selectedPayType.value)
}

function isItemActive(itemId: number): boolean {
  return selectedItem.value?.id === itemId
}

function isItemAuditing(item: ShopItem): boolean {
  if (item.wholesaleOnly) {
    return !isTrader.value && hasPendingApply.value
  }
  return Boolean(item.auditing)
}

function discountTag(discount: number): string {
  if (discount <= 0) return ''
  const percent = discount * 100
  return t('UIMineUSDTSheet_CanSubtractTip') + trimNumberText(percent) + '%'
}

function channelSuffix(name: string): string {
  const normalized = name.toLowerCase()
  if (normalized.includes('usdt') && !normalized.includes('trc20')) {
    return 'TRC20'
  }
  return ''
}

function getStatusLabel(status: number): string {
  if (status === 2) return t('adaptation10235')
  if (status === 3) return t('Pay_fail')
  if (status === 4) return t('Order_Cancel')
  if (status === 5) return t('UIMineMallUSDTShopPayDialogOrderTimeOut')
  return t('UIClub_Text84')
}

function isOrderFinalStatus(status: number): boolean {
  return status === 2 || status === 3 || status === 4 || status === 5
}

function tickOrderCountdown(): void {
  if (orderExpireAt.value <= 0) {
    orderRemainingSeconds.value = 0
    return
  }

  const delta = Math.max(0, Math.ceil((orderExpireAt.value - Date.now()) / 1000))
  orderRemainingSeconds.value = delta
  if (!delta && statusText.value === t('UIClub_Text84')) {
    statusText.value = t('UIMineMallUSDTShopPayDialogOrderTimeOut')
  }
}

watch([shopActive, h5InForeground, showPaymentPopup, orderExpireAt],
  ([active, foreground, open], _previous, onCleanup) => {
    if (!active || !foreground || !open) return
    tickOrderCountdown()
    const countdown = window.setInterval(() => {
      tickOrderCountdown()
      if (!orderRemainingSeconds.value) window.clearInterval(countdown)
    }, 1000)
    const statusCheck = window.setInterval(() => {
      void queryOrderStatus(false, true)
    }, ORDER_CHECK_INTERVAL_MS)
    onCleanup(() => {
      window.clearInterval(countdown)
      window.clearInterval(statusCheck)
    })
  }, { flush: 'sync' },
)

const orderCountdownText = computed(() => {
  const seconds = Math.max(0, orderRemainingSeconds.value)
  const mm = String(Math.floor(seconds / 60)).padStart(2, '0')
  const ss = String(seconds % 60).padStart(2, '0')
  return `${mm}:${ss}`
})

const payingBtnSubText = computed(() => {
  if (!orderNo.value) {
    return t('UIClub_Text87')
  }
  if (statusText.value === t('UIClub_Text84')) {
    return t('UIClub_Time2') + '：' + orderCountdownText.value
  }
  return statusText.value
})

function getUsdtOrderNotifyToast(status: number): string {
  if (status === 2) return t('UIClub_Text88')
  if (status === 3) return t('UIClub_Text89')
  if (status === 4) return t('UIClub_DoneCancel')
  if (status === 5) return t('UIClub_Done3')
  return t('UIClub_DoneUpdate3')
}

interface RefreshOptions {
  silent?: boolean
}

async function fetchShopList(options: RefreshOptions = {}): Promise<void> {
  const request = ++shopListRequestVersion
  const token = gameStore.sessionToken.trim()
  if (!options.silent && !items.value.length) loading.value = true
  try {
    const response = await postPropGoldPriceListApi(
      {
        gold_types: [4],
        pay_gold_types: [],
        source_type: 2,
        trader_type: 0,
        limit: 100,
        offset: 0,
      },
      undefined,
      options.silent ? { ...foregroundRequestOptions, authToken: token } : undefined,
    )
    if (request !== shopListRequestVersion || token !== gameStore.sessionToken.trim()) return
    if (response.code !== 0) {
      throw new Error(typeof response.msg === 'string' ? response.msg : t('UIClub_LoadFail13'))
    }

    const list = response.data?.list ?? []
    const responsePayTypes = response.data?.pay_types ?? []

    payTypes.value = responsePayTypes.map((payType) => {
      const name = String(payType.name ?? 'USDT')

      return {
        id: toSafeNumber(payType.id),
        name,
        icon: resolvePayIcon(name, payType.image),
        type: toSafeNumber(payType.type),
        usdtRate: Math.max(0, toSafeNumber(payType.usdt_rate)),
        discount: toSafeNumber(payType.discount),
      }
    })

    const mappedItems = list.map((row, _) => {
      const num = toSafeNumber(row.give_gold_count)
      const goldCount = toSafeNumber(row.gold_count)
      const status = toSafeNumber(row.status)
      return {
        id: toSafeNumber(row.id),
        productId: String(row.product_id ?? ''),
        title: `${row.gold_count}`,
        goldCount,
        diamondsText: tJoin(t('UIClub_Text90'), num, t('UIMine_VIP_diamond')),
        diamondsValue: num,
        status,
        image: typeof row.picture === 'string' && row.picture ? row.picture : imgDiamonds,
        wholesaleOnly: row.trader_type == 2,
        auditing: status !== 1 && status !== 0,
      }
    })

    // 批发商专属商品始终排在列表末尾。
    items.value = [...mappedItems].sort((a, b) => {
      const aTrader = a.wholesaleOnly ? 1 : 0
      const bTrader = b.wholesaleOnly ? 1 : 0
      return aTrader - bTrader
    })

    if (!items.value.some((item) => item.id === selectedItemId.value)) {
      selectedItemId.value = items.value[0]?.id ?? 0
    }
    if (!payTypes.value.some((payType) => payType.id === selectedPayTypeId.value)) {
      selectedPayTypeId.value = payTypes.value[0]?.id ?? 0
    }

    writeShopSnapshot({
      key: cacheKey.value,
      items: [...items.value],
      payTypes: [...payTypes.value],
      hasPendingApply: hasPendingApply.value,
    })
  } catch (error) {
    if (request !== shopListRequestVersion || token !== gameStore.sessionToken.trim() || options.silent) return
    if (!items.value.length) {
      payTypes.value = []
      selectedItemId.value = 0
      selectedPayTypeId.value = 0
    }
    showFailToast(error instanceof Error ? error.message : t('UIClub_LoadFail13'))
  } finally {
    if (request === shopListRequestVersion) loading.value = false
  }
}

async function fetchApplyStatus(options: RefreshOptions = {}): Promise<void> {
  const request = ++applyRequestVersion
  const token = gameStore.sessionToken.trim()
  if (isTrader.value) {
    hasPendingApply.value = false
    applyStatusLoading.value = false
    return
  }

  if (!options.silent) applyStatusLoading.value = true
  try {
    const response = await postUSDTApplyListApi({ status: 1 },
      options.silent ? { ...foregroundRequestOptions, authToken: token } : undefined,
    )
    if (request !== applyRequestVersion || token !== gameStore.sessionToken.trim()) return
    if (response.code !== 0) {
      throw new Error(typeof response.msg === 'string' ? response.msg : t('UIClub_ApplyFail'))
    }
    const list = response.data?.list ?? []
    hasPendingApply.value = Array.isArray(list) && list.length > 0
    const currentSnapshot = readShopSnapshot(cacheKey.value)
    if (currentSnapshot) {
      writeShopSnapshot({ ...currentSnapshot, hasPendingApply: hasPendingApply.value })
    }
  } catch (error) {
    if (request !== applyRequestVersion || token !== gameStore.sessionToken.trim() || options.silent) return
    hasPendingApply.value = false
    showFailToast(error instanceof Error ? error.message : t('UIClub_ApplyFail'))
  } finally {
    if (request === applyRequestVersion) applyStatusLoading.value = false
  }
}

async function refreshTraderGoodsStateFromWs(): Promise<void> {
  await Promise.allSettled([fetchShopList({ silent: true }), fetchApplyStatus({ silent: true })])
}

function initTraderOrderWsListener(): void {
  if (stopTraderOrderWsListener) return

  stopTraderOrderWsListener = subscribeH5WsCode(Code.MSG_S_USER_TRADER_ORDER_NOTIFY, (message) => {
    const payload = decodeUserTraderOrderNotify(message.rawBuffer)
    if (!payload) {
      return
    }

    if (payload.status === 2 || payload.status === 3) {
      void refreshTraderGoodsStateFromWs()
    }
  })
}

function initUsdtOrderWsListener(): void {
  if (stopUsdtOrderWsListener) return

  stopUsdtOrderWsListener = subscribeH5WsCode(Code.MSG_S_USER_USDT_ORDER_NOTIFY, (message) => {
    const payload = decodeUserUsdtOrderNotify(message.rawBuffer)
    if (!payload) {
      return
    }

    const nextStatus = Number(payload.status)
    if (!isOrderFinalStatus(nextStatus)) return
    const toastText = getUsdtOrderNotifyToast(nextStatus)
    if (nextStatus === 2) void refreshAccountBalances(true)

    if (showPaymentPopup.value && orderNo.value && payload.orderNo === orderNo.value) {
      statusText.value = getStatusLabel(nextStatus)
      if (nextStatus === 2) {
        showSuccessToast(toastText)
      } else {
        showFailToast(toastText)
      }
      showPaymentPopup.value = false
      return
    }

    if (!showPaymentPopup.value) {
      if (nextStatus === 2) {
        showSuccessToast(toastText)
      } else {
        showFailToast(toastText)
      }
    }
  })
}

function openApplyPopup(): void {
  showApplyPopup.value = true
}

function closeApplyPopup(): void {
  if (applySubmitting.value) return
  showApplyPopup.value = false
}

async function onConfirmApply(): Promise<void> {
  if (
    handlePartnerFeatureAction('shop') ||
    handlePartnerFeatureAction('diamond') ||
    handlePartnerFeatureAction('recharge')
  )
    return
  if (applySubmitting.value) return
  applySubmitting.value = true
  try {
    const response = await postUSDTApplyApi({})
    if (response.code !== 0) {
      throw new Error(
        typeof response.msg === 'string' ? response.msg : t('UIClub_ApplySubmitFail2'),
      )
    }
    showApplyPopup.value = false
    hasPendingApply.value = true
    showSuccessToast(t('UIClub_ApplyDoneSubmit') + '，' + t('UIClub_Text91'))
  } catch (error) {
    const message = error instanceof Error ? error.message : t('UIClub_ApplySubmitFail2')
    showFailToast(message)
  } finally {
    applySubmitting.value = false
  }
}

function onSelectItem(itemId: number): void {
  selectedItemId.value = itemId
}

function onClickItem(item: ShopItem): void {
  if (!item.wholesaleOnly) {
    onSelectItem(item.id)
    return
  }

  selectedItemId.value = item.id
  if (isItemAuditing(item)) {
    showFailToast(t('UIMatchChecking') + '，' + t('UIClub_Text92'))
    return
  }

  if (!isTrader.value) {
    openApplyPopup()
    return
  }

  // goPay(item)
}

function onSelectPayType(payTypeId: number): void {
  selectedPayTypeId.value = payTypeId
}

function queryOrderStatus(showSuccessHint = true, silent = false): Promise<void> | undefined {
  const requestedOrder = orderNo.value
  const token = gameStore.sessionToken.trim()
  if (!requestedOrder || !token || !showPaymentPopup.value || !shopActive.value) return
  const key = JSON.stringify([token, requestedOrder])
  if (orderStatusRequest?.key === key) return orderStatusRequest.task

  if (!silent) checkingStatus.value = true
  const task = postOrderUserUsdtOrderListApi({ order_no: requestedOrder },
    silent ? { ...foregroundRequestOptions, authToken: token } : { authToken: token },
  ).then((response) => {
    if (orderStatusRequest?.task !== task || requestedOrder !== orderNo.value ||
      token !== gameStore.sessionToken.trim() || !showPaymentPopup.value || !shopActive.value ||
      (silent && !h5InForeground.value)) return
    if (response.code !== 0) {
      throw new Error(typeof response.msg === 'string' ? response.msg : t('UIClub_Fail12'))
    }

    const order = response.data?.list?.find((entry) => entry.order?.order_no === requestedOrder)?.order
    const status = Number(order?.status)
    if (!isOrderFinalStatus(status)) return

    statusText.value = getStatusLabel(status)
    showPaymentPopup.value = false
    if (status === 2) void refreshAccountBalances(true)
    if (silent || showSuccessHint) {
      const toastText = getUsdtOrderNotifyToast(status)
      if (status === 2) showSuccessToast(toastText)
      else showFailToast(toastText)
    }
  }).catch((error) => {
    if (!silent && orderStatusRequest?.task === task && requestedOrder === orderNo.value &&
      token === gameStore.sessionToken.trim() && shopActive.value) {
      showFailToast(error instanceof Error ? error.message : t('UIClub_Fail12'))
    }
  }).finally(() => {
    if (orderStatusRequest?.task === task) {
      orderStatusRequest = undefined
      checkingStatus.value = false
    }
  })
  orderStatusRequest = { key, task }
  return task
}

useForegroundRefresh(async () => {
  await Promise.allSettled([
    refreshAccountBalances().then(() => {
      if (shopActive.value && h5InForeground.value && gameStore.isRealUser) {
        return refreshTraderGoodsStateFromWs()
      }
    }),
    queryOrderStatus(false, true),
  ])
}, () => gameStore.isRealUser)

function onCopyAddress(): void {
  if (!payAddress.value) {
    showFailToast(t('UIClub_Text93'))
    return
  }

  void navigator.clipboard
    ?.writeText(payAddress.value)
    .then(() => {
      showSuccessToast(t('UIClub_DoneCopy'))
    })
    .catch(() => {
      showFailToast(t('UIReplicationFailed') + '，' + t('UIClub_Copy2'))
    })
}

function closePaymentPopup(): void {
  if (creatingOrder.value || checkingStatus.value) {
    return
  }
  showPaymentPopup.value = false
}

async function createOrderAndHandlePayment(item: ShopItem): Promise<void> {
  if (
    handlePartnerFeatureAction('shop') ||
    handlePartnerFeatureAction('diamond') ||
    handlePartnerFeatureAction('recharge')
  )
    return
  const payType = selectedPayType.value
  if (!payType || payType.id <= 0) {
    showFailToast(t('UIMine_WalletPlatform_plzpayway'))
    return
  }

  if (payType.usdtRate <= 0) {
    showFailToast(`${t('Wallet_Rate')}${t('adaptation10322')}`)
    return
  }

  const payPrice = roundToPayPrice(getDisplayPrice(item))
  if (item.id <= 0 || item.goldCount <= 0 || payPrice <= 0) {
    showFailToast(t('UIClub_No12'))
    return
  }

  const token = gameStore.sessionToken.trim()
  creatingOrder.value = true
  try {
    const response = await postOrderUserUsdtRechargeApi({
      price_id: item.id,
      pay_price: payPrice,
      pay_id: payType.id,
      gold_count: item.goldCount,
      use_usdt_rate: true,
    })

    if (token !== gameStore.sessionToken.trim() || !shopActive.value) return

    if (response.code !== 0) {
      throw new Error(typeof response.msg === 'string' ? response.msg : t('UIClub_Fail13'))
    }

    orderNo.value = String(response.data?.order?.order_no ?? '')
    if (!orderNo.value) {
      throw new Error(t('UIClub_No13'))
    }

    paymentPrice.value = payPrice
    paymentGoldCount.value = item.goldCount
    statusText.value = t('UIClub_Text84')
    const order = response.data?.order
    orderExpireAt.value = toTimestampMs(order?.expire_time) ||
      (toTimestampMs(order?.create_time) || Date.now()) + PAYMENT_WINDOW_MS

    // API 型通道仅提交订单，无需展示支付二维码弹窗。
    if (payType.type === 2) {
      statusText.value = t('UIMineMallUSDTShop_APIOrderSubmitTip')
      showSuccessToast(t('UIMineMallUSDTShop_APIOrderSubmitTip'))
      return
    }

    const address = response.data?.usdt_address?.address
    const qrCode = response.data?.usdt_address?.qr_code
    payAddress.value = typeof address === 'string' && address ? address : ''
    imgQr.value = typeof qrCode === 'string' && qrCode ? qrCode : ''
    showPaymentPopup.value = true
    await queryOrderStatus(false, true)
  } catch (error) {
    const message = error instanceof Error ? error.message : t('UIClub_Fail13')
    showFailToast(message)
  } finally {
    creatingOrder.value = false
  }
}

function goPay(item: ShopItem): void {
  if (isItemAuditing(item)) {
    return
  }

  void createOrderAndHandlePayment(item)
}

function onPayNow(): void {
  const item = selectedItem.value
  if (!item) {
    showFailToast(t('UIClub_Text85'))
    return
  }

  if (item.wholesaleOnly && !isTrader.value) {
    if (applyStatusLoading.value) {
      showFailToast(t('UIClub_ApplyLoading') + '，' + t('UIClub_Text66'))
      return
    }
    if (hasPendingApply.value) {
      showFailToast(t('UIMatchChecking') + '，' + t('UIClub_Text92'))
      return
    }
    openApplyPopup()
    return
  }

  goPay(item)
}

onMounted(() => {
  shopActive.value = true
  initTraderOrderWsListener()
  initUsdtOrderWsListener()
  const silent = Boolean(initialSnapshot)
  void fetchShopList({ silent })
  void fetchApplyStatus({ silent })
})

onActivated(() => { shopActive.value = true })
onDeactivated(() => { shopActive.value = false })

watch([() => gameStore.loginUserId, () => gameStore.isRealUser], ([id, real], [previousId]) => {
  if (real && (!previousId || previousId === id)) return
  showPaymentPopup.value = false
  orderNo.value = ''
  orderExpireAt.value = 0
  orderStatusRequest = undefined
  checkingStatus.value = false
})

onBeforeUnmount(() => {
  shopActive.value = false
  shopListRequestVersion += 1
  applyRequestVersion += 1
  orderStatusRequest = undefined
  stopTraderOrderWsListener?.()
  stopTraderOrderWsListener = null
  stopUsdtOrderWsListener?.()
  stopUsdtOrderWsListener = null
})
</script>

<template>
  <div class="page-shell mine-shop-page" :style="backgroundStyle">
    <HeaderBack :title="title" />

    <div class="content-wrap">
      <section class="profile-card">
        <div class="profile-main">
          <div class="avatar-wrap">
            <img :src="userAvatar" alt="avatar" />
          </div>
          <div class="profile-meta">
            <p class="name">{{ userName }}</p>
            <div class="id-row">
              <span class="id-tag">ID</span>
              <span>{{ userIdText }}</span>
            </div>
          </div>
        </div>

        <div class="balance-row">
          <span>{{ t('UIClub_CreateRoom31') }}:</span>
          <strong>{{ formatBalance(userDiamond) }}</strong>
          <img :src="diamondCoin" alt="coin" />
        </div>
      </section>

      <section class="shop-grid">
        <template v-if="loading && !items.length">
          <div
            v-for="slot in 6"
            :key="`skeleton-${slot}`"
            class="shop-card shop-card--skeleton"
            aria-hidden="true"
          ></div>
        </template>
        <p v-else-if="!items.length" class="grid-status">{{ t('UIClub_No11') }}</p>
        <button
          v-for="item in items"
          :key="item.id"
          type="button"
          class="shop-card"
          :class="{ auditing: isItemAuditing(item), active: isItemActive(item.id) }"
          @click="onClickItem(item)"
        >
          <span v-if="item.wholesaleOnly" class="wholesale-tag">
            <span>{{ t('UIMineMallUSDTShopDiamondWholesalerPrivteTip') }}</span>
            <img class="wholesale-info-icon" :src="icInfo" alt="" aria-hidden="true" />
          </span>
          <img class="chest" :src="item.image" :alt="item.title" />
          <p class="title">{{ item.title }}</p>
          <p v-if="item.diamondsValue > 0" v-fit-text="{ maxLines: 2, minScale: 0.65 }" class="desc">
            {{ item.diamondsText }}
          </p>

          <div class="price-pill" :class="{ 'long-text': isItemAuditing(item) }">
            <span v-fit-text="{ maxLines: 1, minScale: 0.6 }">
              {{
                isItemAuditing(item)
                  ? t('UIMatchChecking')
                  : selectedPayType?.usdtRate
                    ? formatMoney(getDisplayPrice(item))
                    : '--'
              }}
            </span>
            <img :src="imgCoin" alt="coin" />
          </div>
        </button>
      </section>

      <section class="rate-bar">{{ exchangeText }}</section>

      <section class="pay-channel-list">
        <div
          v-if="loading && !payTypes.length"
          class="pay-channel pay-channel--skeleton"
          aria-hidden="true"
        ></div>
        <button
          v-for="(channel, index) in payTypes"
          :key="channel.id"
          type="button"
          class="pay-channel"
          :class="{ active: selectedPayType?.id === channel.id }"
          @click="onSelectPayType(channel.id)"
        >
          <div class="left">
            <img class="pay-icon" :src="channel.icon" :alt="channel.name" />
            <div class="pay-texts">
              <p class="line-1">
                <span class="name">{{ channel.name }}</span>
                <span class="plain">{{ t('UIMineMallUSDTShopDiamondPayTip') }}</span>
                <span v-if="channelSuffix(channel.name)" class="plain">
                  {{ channelSuffix(channel.name) }}
                </span>
              </p>
              <p class="line-2">
                <span v-if="index === 0" class="tag recommend">
                  {{ t('UIMineMallUSDTShop_RecommendTip') }}
                </span>
                <span v-if="discountTag(channel.discount)" class="tag reduce">
                  {{ discountTag(channel.discount) }}
                </span>
              </p>
            </div>
          </div>

          <span
            class="radio"
            :class="{ checked: selectedPayType?.id === channel.id }"
            aria-hidden="true"
          ></span>
        </button>
      </section>

      <button
        type="button"
        class="pay-now"
        :class="{ pending: selectedNeedTrader && !isTrader && hasPendingApply }"
        :disabled="
          !selectedItem ||
          (selectedNeedTrader && applyStatusLoading) ||
          applySubmitting ||
          creatingOrder ||
          checkingStatus
        "
        @click="onPayNow"
      >
        <span class="pay-now-label">{{ payNowText }}</span>
        <span class="pay-now-arrow" aria-hidden="true">
          <svg viewBox="0 0 18 18" fill="none">
            <path
              d="M3.75 9H14.25M14.25 9L9.75 4.5M14.25 9L9.75 13.5"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
      </button>
    </div>

    <van-popup
      v-model:show="showPaymentPopup"
      class="shop-pay-popup"
      position="center"
      :close-on-click-overlay="!(creatingOrder || checkingStatus)"
      :overlay-style="{ background: 'rgba(12, 12, 12, 0.6)' }"
      @click-overlay="closePaymentPopup"
    >
      <section class="pay-card">
        <button type="button" class="pay-close" @click="closePaymentPopup">×</button>

        <div class="amount-box">{{ formatMoney(paymentPrice) }}</div>
        <p class="amount-label">{{ t('UIMineMallUSDTShopPayDialogPayGoldTip') }}</p>

        <div class="pay-methods">
          <div class="method qr-method">
            <p>{{ t('UIMineMallUSDTShopPayDialogScanTip') }}</p>
            <div class="qr-wrap">
              <img :src="imgQr" alt="qr" />
            </div>
          </div>

          <div class="method usdt-method">
            <p class="t1">{{ t('UIClub_Copy') }}</p>
            <p class="t2">{{ t('UIMineMallUSDTShopPayDialogCopyAddress') }}</p>
            <p class="t3">{{ payAddress }}</p>
            <button type="button" class="copy-btn" @click="onCopyAddress">
              {{ t('sd_X7o0UdXC') }}
            </button>
          </div>
        </div>

        <p class="tips">
          {{ t('UIGuild_TipsTitle') }}：{{ t('UIClub_CopyCoin') }}，{{ t('UIClub_OrCode') }}
        </p>
        <p class="sub-tips">
          {{ t('UIClub_Text74') }}：{{ paymentGoldCount }}，{{ t('UIClub_Text75') }}：{{
            formatBalance(userDiamond)
          }}
        </p>

        <button
          type="button"
          class="paying-btn"
          :disabled="creatingOrder || checkingStatus"
          @click="queryOrderStatus()"
        >
          <span>
            {{
              creatingOrder
                ? t('UIClub_Text76') + '...'
                : checkingStatus
                  ? t('UIClub_Text77') + '...'
                  : statusText
            }}
          </span>
          <small>{{ payingBtnSubText }}</small>
        </button>
      </section>
    </van-popup>

    <van-popup
      v-model:show="showApplyPopup"
      class="trader-apply-popup"
      position="center"
      :close-on-click-overlay="!applySubmitting"
      :overlay-style="{ background: 'transparent' }"
      @click-overlay="closeApplyPopup"
    >
      <section class="trader-apply-card">
        <p class="apply-rules">
          1、{{ t('UIClub_Apply') }}
          <span style="color: #05c297">{{ applyCostText }}</span>
          {{ t('UIMine_VIP_diamond') }}，{{ t('UIClub_Text78') }}；<br />
          2、{{ t('UIClub_Apply2') }}，{{ t('UIClub_Text79') }}
          <span style="color: #05c297">{{ traderExpireDayText }}</span>
          {{ t('UIClub_Text80') }}，{{ t('UIClub_Text81') }}；<br />
          3、{{ t('UIClub_Or') }}
          <span style="color: #05c297">{{ applyCostText }}</span>
          {{ t('UIClub_Apply3') }}；<br />
          4、{{ t('UIClub_Apply4') }}，{{ t('UIClub_Text82') }}，{{ t('UIClub_Text83') }}
        </p>

        <button
          type="button"
          class="apply-confirm-btn"
          :disabled="applySubmitting"
          @click="onConfirmApply"
        >
          {{
            applySubmitting
              ? t('UIClub_Submitting') + '...'
              : `${t('UIMineMallUSDTShopDiamondPayTip')}${applyCostText}${t('UIMine_VIP_diamond')}`
          }}
        </button>
      </section>
    </van-popup>
  </div>
</template>

<style scoped lang="scss">
.mine-shop-page {
  position: relative;
  height: 100dvh;
  padding: 0 0 calc(env(safe-area-inset-bottom) + 0.24rem);
  color: #f9f9f9;
  background-color: #181a1b;
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
  overflow-y: auto;
}

.content-wrap {
  position: relative;
  width: 9.1051rem;
  max-width: calc(100% - 0.32rem);
  margin: 0 auto;
  padding-bottom: 0.32rem;
}

.profile-card {
  display: flex;
  flex-direction: column;
  width: 9.0133rem;
  max-width: 100%;
  min-height: 2.64rem;
  margin: 0 auto;
  padding: 0.32rem 0.1333rem 0.33rem;
  background: transparent;
  border: 0;
  box-shadow: none;
}

.profile-main {
  display: flex;
  align-items: flex-start;
  gap: 0.4533rem;
}

.avatar-wrap {
  width: 1.8133rem;
  height: 1.8133rem;
  border-radius: 50%;
  flex-shrink: 0;
  overflow: hidden;
  border: 0.04rem solid rgba(255, 255, 255, 0.86);
  box-shadow: 0 0.0533rem 0.1067rem rgba(14, 79, 71, 0.13);

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}

.profile-meta {
  display: flex;
  flex-direction: column;
  gap: 0.26rem;
  min-width: 0;
  flex: 1;

  .name {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-family-SF);
    font-size: 0.5972rem;
    line-height: 1;
    font-weight: 700;
    color: #fff;
  }
}

.id-row {
  display: flex;
  align-items: center;
  gap: 0.0655rem;
  font-family: 'HONOR Sans CN', var(--font-family-SF);
  font-size: 0.257rem;
  font-weight: 500;
  line-height: 1.2;
  color: rgba(255, 255, 255, 0.85);

  .id-tag {
    border-radius: 0.1123rem;
    background: #56817c;
    color: #fff;
    padding: 0.0749rem 0.131rem;
    font-size: 0.2159rem;
    font-weight: 600;
    line-height: 1;
  }
}

.balance-row {
  position: relative;
  margin-top: -0.65rem;
  margin-right: 0.22rem;
  align-self: flex-end;
  width: fit-content;
  min-width: 3.52rem;
  max-width: 100%;
  height: 0.8267rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.1867rem;
  padding: 0 0.32rem;
  border-radius: 999px;
  background: linear-gradient(
    90deg,
    rgba(255, 255, 255, 0.14) 0%,
    rgba(255, 255, 255, 0.08) 100%
  );
  border: 0.0307rem solid rgba(255, 255, 255, 0.24);
  box-shadow:
    inset 0 0.04rem 0.22rem rgba(255, 255, 255, 0.1),
    0 0.0267rem 0.1067rem rgba(14, 79, 71, 0.14);
  font-family: var(--font-family-SF);

  span {
    font-size: 0.3021rem;
    line-height: 1.4;
    color: rgba(255, 255, 255, 0.85);
    font-weight: 700;
  }

  strong {
    font-size: 0.4355rem;
    font-weight: 600;
    line-height: 1.4;
    color: #ffffff;
  }

  img {
    width: 0.6133rem;
    height: 0.56rem;
    object-fit: contain;
    flex-shrink: 0;
  }
}

.shop-grid {
  width: 8.71rem;
  max-width: 100%;
  margin: 0.32rem auto 0;
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  column-gap: 0.3128rem;
  row-gap: 0.6195rem;
}

.grid-status {
  grid-column: 1 / -1;
  margin: 0.4rem 0;
  text-align: center;
  font-size: 0.34rem;
  color: rgba(255, 255, 255, 0.86);
}

.shop-card {
  position: relative;
  min-height: 3.1919rem;
  height: auto;
  border: 0.0307rem solid rgba(255, 255, 255, 0.2);
  border-radius: 0.5116rem;
  background: rgba(255, 255, 255, 0.08);
  box-shadow: 0 0.0587rem 0.06rem rgba(0, 0, 0, 0.16);
  color: #f9f9f9;
  padding: 0.24rem 0.16rem 0.44rem;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  overflow: visible;
  transition: transform 0.16s ease;
}

.shop-card--skeleton {
  pointer-events: none;
  opacity: 0.55;
}

.shop-card.active {
  border: 0.044rem solid #7ce7c8;
  background: rgba(5, 194, 151, 0.22);
  box-shadow: 0 0.0587rem 0.06rem rgba(66, 142, 117, 0.2);
}

// 批发商审核中卡片高亮底色暂且注释，按需再恢复。
// .shop-card.auditing:not(.active) {
//   border-color: rgba(165, 214, 200, 0.3);
//   background: linear-gradient(164deg, rgba(165, 188, 221, 0.22) 0%, rgba(67, 116, 171, 0.36) 100%);
// }

.shop-card:active {
  transform: scale(0.98);
}

.wholesale-tag {
  position: absolute;
  right: -0.18rem;
  top: -0.0701rem;
  z-index: 2;
  height: 0.4565rem;
  border-radius: 999px;
  background: linear-gradient(90deg, #54c4a8 0%, #199779 52%, #0d765f 100%);
  border: 0.0187rem solid rgba(225, 255, 244, 0.9);
  box-shadow: inset 0 0.0267rem 0.0533rem rgba(255, 255, 255, 0.52);
  color: #f9f9f9;
  font-size: 0.2603rem;
  font-weight: 500;
  line-height: 1;
  padding: 0 0.16rem 0 0.245rem;
  white-space: nowrap;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 0.06rem;
}

.wholesale-info-icon {
  width: 0.2367rem;
  height: 0.2367rem;
  flex-shrink: 0;
  display: block;
}

.chest {
  width: 1.9189rem;
  height: 1.2596rem;
  object-fit: contain;
  margin-top: 0;
  filter: drop-shadow(0 0.0533rem 0.0467rem rgba(113, 99, 120, 0.14));
}

.title {
  margin: 0.093rem 0 0;
  font-family: var(--font-family-SF);
  font-size: 0.414rem;
  line-height: 1.15;
  font-weight: 700;
  color: #ffffff;
}

.desc {
  width: 100%;
  margin: 0.04rem 0 0;
  font-family: var(--font-family-SF);
  font-size: 0.295rem;
  line-height: 1.16;
  color: rgba(255, 255, 255, 0.78);
  text-align: center;
  word-break: normal;
  overflow-wrap: break-word;
  white-space: normal;
}

.price-pill {
  position: absolute;
  bottom: 0;
  left: 50%;
  transform: translate(-50%, 50%);
  z-index: 2;
  width: 1.9443rem;
  height: 0.5833rem;
  border-radius: 999px;
  border: 0.0227rem solid rgba(255, 255, 255, 0.36);
  background: linear-gradient(90deg, #4b5053 0%, #2f3437 100%);
  backdrop-filter: none;
  box-shadow:
    inset 0 -0.0267rem 0.0533rem rgba(0, 0, 0, 0.35),
    inset 0 0.0267rem 0.0533rem rgba(255, 255, 255, 0.3),
    0 0.06rem 0.16rem rgba(0, 0, 0, 0.24);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.06rem;
  padding: 0 0.0845rem 0 0.14rem;

  span {
    font-family: 'HONOR Sans CN', 'PingFang SC', var(--font-family-sans);
    flex: 1 1 0;
    min-width: 0;
    font-size: 0.311rem;
    font-weight: 500;
    line-height: 1.2;
    color: #ffffff;
    text-align: right;
    padding-right: 0.02rem;
    white-space: nowrap;
  }

  img {
    width: 0.465rem;
    height: 0.465rem;
    object-fit: cover;
    border-radius: 50%;
    flex-shrink: 0;
  }

  &.long-text {
    width: auto;
    min-width: 1.9443rem;
    padding: 0 0.18rem;

    span {
      flex: none;
      text-align: center;
      padding-right: 0;
      font-size: 0.23rem;
    }
  }
}

.shop-card.active .price-pill {
  background: linear-gradient(
    90deg,
    rgb(92, 216, 173) 0%,
    rgb(32, 172, 136) 22%,
    rgb(7, 132, 106) 60%,
    rgb(4, 82, 69) 100%
  );
  backdrop-filter: none;
  border: 0.0227rem solid rgba(255, 255, 255, 0.86);
  box-shadow:
    inset 0 -0.0267rem 0.0533rem rgba(37, 131, 109, 0.48),
    inset 0 0.0267rem 0.0533rem rgba(255, 255, 255, 0.68);

  span {
    color: #ffffff;
  }
}

.rate-bar {
  margin-top: 0.61rem;
  margin-bottom: 0;
  width: 100%;
  min-height: 0.8285rem;
  border-radius: 999px;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 0.0845rem 0.28rem;
  font-size: 0.3405rem;
  font-family: var(--font-family-SF);
  font-weight: 500;
  color: #f9f9f9;
  background: linear-gradient(90deg, rgba(255, 255, 255, 0.14) 0%, rgba(5, 194, 151, 0.12) 100%);
  border: 0.024rem solid rgba(255, 255, 255, 0.22);
  box-shadow:
    inset 0 0.08rem 0.45rem rgba(255, 255, 255, 0.12),
    0 0.108rem 0.293rem rgba(0, 0, 0, 0.28);
}

.pay-channel-list {
  margin-top: 0.32rem;
  display: flex;
  flex-direction: column;
  gap: 0.16rem;
}

.pay-channel {
  border: 0;
  background: transparent;
  color: #fff;
  width: 100%;
  min-height: 1.2665rem;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0;
}

.pay-channel--skeleton {
  pointer-events: none;
}

.pay-channel .left {
  display: flex;
  align-items: center;
  gap: 0.1867rem;
  min-width: 0;
}

.pay-icon {
  width: 1.2745rem;
  height: 1.2665rem;
  border-radius: 50%;
  object-fit: cover;
  flex-shrink: 0;
}

.pay-texts {
  display: flex;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.1867rem;
  min-width: 0;
}

.line-1 {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 0.0768rem;

  .name {
    font-family: var(--font-family-SF);
    font-size: 0.4376rem;
    line-height: 1.4;
    font-weight: 500;
  }

  .plain {
    font-family: var(--font-family-SF);
    font-size: 0.3506rem;
    line-height: 1.4;
    color: rgba(255, 255, 255, 0.78);
  }
}

.line-2 {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 0.08rem;
}

.tag {
  border-radius: 999px;
  padding: 0.0379rem 0.14rem;
  margin-left: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 0.2536rem;
  font-weight: 500;
  line-height: 1.1;
  font-family: 'HONOR Sans CN', 'PingFang SC', var(--font-family-sans);
  background: rgba(5, 194, 151, 0.24);
  border: 0.02rem solid rgba(52, 206, 157, 0.45);
  color: #7ff5cc;
}

.radio {
  width: 0.42rem;
  height: 0.42rem;
  border-radius: 50%;
  border: 0.04rem solid rgba(255, 255, 255, 0.55);
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transition:
    border-color 0.16s ease,
    background 0.16s ease;

  &.checked {
    border-color: #34ce9d;
    background: transparent;

    &::after {
      content: '';
      width: 0.22rem;
      height: 0.22rem;
      border-radius: 50%;
      background: #34ce9d;
    }
  }
}

.pay-now {
  position: relative;
  width: 9.0654rem;
  max-width: 100%;
  height: 1.4608rem;
  margin: 0.32rem auto 0;
  padding: 0 1.24rem;
  border-radius: 999px;
  background: linear-gradient(
    90deg,
    rgb(92, 216, 173) 0%,
    rgb(32, 172, 136) 22%,
    rgb(7, 132, 106) 60%,
    rgb(4, 82, 69) 100%
  );
  border: 0.0267rem solid rgba(204, 249, 231, 0.96);
  box-shadow:
    0 0.0533rem 0.0533rem rgba(66, 100, 91, 0.09),
    inset 0 -0.0533rem 0.08rem rgba(6, 78, 67, 0.17),
    inset 0 0.04rem 0.08rem rgba(255, 255, 255, 0.45);
  color: #ffffff;
  font-family: 'PingFang SC', var(--font-family-sans);
  font-size: 0.5154rem;
  font-weight: 500;
  display: flex;
  align-items: center;
  justify-content: center;
}

.pay-now-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pay-now-arrow {
  position: absolute;
  right: 0.324rem;
  top: 50%;
  transform: translateY(-50%);
  width: 0.8rem;
  height: 0.8rem;
  border-radius: 50%;
  border: 0.0187rem solid rgba(188, 246, 221, 0.65);
  background: linear-gradient(128.16deg, rgb(157, 235, 203) 0%, rgb(75, 195, 160) 40%, rgb(21, 151, 121) 80%);
  box-shadow: inset 0 0.0267rem 0.0533rem rgba(255, 255, 255, 0.75);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: #ffffff;

  svg {
    width: 0.42rem;
    height: 0.42rem;
    display: block;
  }
}

.pay-now.pending {
  opacity: 0.78;
  color: rgba(255, 255, 255, 0.9);
}

.pay-now:disabled {
  opacity: 0.65;
}

:deep(.trader-apply-popup.van-popup) {
  overflow: visible;
  background: transparent;
}

:deep(.shop-pay-popup.van-popup) {
  overflow: visible;
  background: transparent;
}

.pay-card {
  position: relative;
  width: 8.4541rem;
  max-width: calc(100vw - 0.96rem);
  border: 0.0255rem solid rgba(242, 242, 242, 0.4);
  border-radius: 0.9703rem;
  padding: 0.4187rem 0.4106rem 0.4106rem;
  color: #f9f9f9;
  backdrop-filter: blur(0.2022rem);
  background:
    linear-gradient(
      103deg,
      rgba(142, 142, 142, 0.3) 2.93%,
      rgba(103, 103, 103, 0.4) 43.62%,
      rgba(73, 73, 73, 0.5) 89.79%
    ),
    rgba(0, 0, 0, 0.25);
  box-shadow:
    inset 0 0 0.2298rem #000,
    inset 0.0566rem 0.1132rem 0.4596rem rgba(242, 242, 242, 0.9),
    0.0919rem 0.1149rem 0.0919rem rgba(0, 0, 0, 0.25);
}

.pay-close {
  position: absolute;
  right: 0.24rem;
  top: 0.2rem;
  width: 0.72rem;
  height: 0.72rem;
  border: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.12);
  color: #fff;
  font-size: 0.56rem;
  line-height: 1;
}

.amount-box {
  margin-top: 0.2667rem;
  height: 1.2155rem;
  display: flex;
  align-items: center;
  justify-content: center;
  font-family: 'Keania One', 'Afacad', var(--font-family-sans);
  font-size: 0.7829rem;
  color: #fff;
  text-shadow: 0 0.1066rem 0.1066rem rgba(0, 0, 0, 0.25);
  background: linear-gradient(
    130deg,
    rgba(255, 255, 255, 0.1) 21.1%,
    rgba(230, 230, 230, 0.1) 71.43%
  );
}

.amount-label {
  margin: 0.2133rem 0 0;
  text-align: center;
  font-family: 'HONOR Sans CN', 'PingFang SC', var(--font-family-sans);
  font-size: 0.4267rem;
  line-height: 1;
}

.pay-methods {
  margin-top: 0.4533rem;
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 0.4533rem;
}

.method {
  height: 3.1733rem;
  border-radius: 0.6441rem;
  background: rgba(0, 0, 0, 0.29);
}

.qr-method {
  padding: 0.2133rem;

  p {
    margin: 0;
    text-align: center;
    font-family: 'PingFang SC', var(--font-family-sans);
    font-size: 0.2899rem;
    line-height: 1.4;
  }
}

.qr-wrap {
  margin: 0.1067rem auto 0;
  width: 2.2672rem;
  height: 2.2672rem;
  border-radius: 0.3869rem;
  border: 0.019rem solid rgba(85, 243, 41, 1);
  background: #fff;
  display: flex;
  align-items: center;
  justify-content: center;

  img {
    width: 1.7787rem;
    height: 1.7787rem;
    object-fit: cover;
  }
}

.usdt-method {
  padding: 0.2667rem 0.32rem;
  display: flex;
  flex-direction: column;
  align-items: center;
}

.t1,
.t2,
.t3 {
  margin: 0;
  width: 100%;
  text-align: left;
  color: #ffeaea;
}

.t1 {
  font-family: var(--font-family-SF);
  font-size: 0.2909rem;
  line-height: 1.32;
  text-align: center;
}

.t2,
.t3 {
  margin-top: 0.08rem;
  font-family: var(--font-family-SF);
  font-size: 0.1867rem;
  line-height: 1.32;
}

.copy-btn {
  margin-top: auto;
  width: 2.6933rem;
  height: 0.7396rem;
  border: 0.0172rem solid rgba(242, 242, 242, 0.8);
  border-radius: 0.8035rem;
  color: #fff;
  font-size: 0.2909rem;
  background: linear-gradient(161deg, #55f329 7.55%, #3ead06 71.92%);
}

.tips,
.sub-tips {
  margin: 0.24rem 0 0;
  text-align: center;
  font-family: 'HONOR Sans CN', 'PingFang SC', var(--font-family-sans);
  font-size: 0.2667rem;
  line-height: 1.2;
}

.sub-tips {
  margin-top: 0.12rem;
  opacity: 0.9;
}

.paying-btn {
  margin-top: 0.24rem;
  width: 100%;
  height: 1.4358rem;
  border: 0.0133rem solid rgba(242, 242, 242, 0.8);
  border-radius: 1.0557rem;
  color: #f9f9f9;
  background: linear-gradient(166deg, rgba(85, 243, 41, 1) 7.55%, rgba(62, 173, 6, 1) 71.92%);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;

  &:disabled {
    opacity: 0.74;
  }

  span {
    font-family: 'HONOR Sans CN', 'PingFang SC', var(--font-family-sans);
    font-size: 0.4rem;
    line-height: 1.2;
  }

  small {
    font-size: 0.2667rem;
    line-height: 1.2;
  }
}

.trader-apply-card {
  width: 8.7584rem;
  max-width: calc(100vw - 1.28rem);
  min-height: 7.3618rem;
  border-radius: 0.97rem;
  border: 0.0255rem solid rgba(242, 242, 242, 0.4);
  padding: 0.8925rem 0.4307rem 0.6379rem;
  box-sizing: border-box;
  color: #fff;
  background: linear-gradient(
    102.737deg,
    rgba(142, 142, 142, 0.1) 2.93%,
    rgba(103, 103, 103, 0.1) 33.62%,
    rgba(73, 73, 73, 0.2) 69.79%
  );
  box-shadow:
    inset 0 0 0.2298rem black,
    inset 0.0566rem 0.1132rem 0.4596rem rgba(242, 242, 242, 0.9),
    0.0919rem 0.1149rem 0.1838rem rgba(0, 0, 0, 0.25);
  backdrop-filter: blur(0.2021rem);
}

.apply-rules {
  margin: 0;
  text-align: center;
  font-family: 'HONOR Sans CN', 'PingFang SC', var(--font-family-sans);
  font-size: 0.36rem;
  line-height: 1.5;
  white-space: normal;
}

.apply-confirm-btn {
  margin-top: 0.3605rem;
  width: 100%;
  height: 1.4358rem;
  border-radius: 1.0557rem;
  border: 0.0133rem solid rgba(242, 242, 242, 0.5);
  background: linear-gradient(157deg, #55f329 0%, #3ead06 100%);
  color: #fff;
  font-family: 'Afacad', var(--font-family-sans);
  font-size: 0.4rem;
  font-weight: 500;
}

.apply-confirm-btn:disabled {
  opacity: 0.7;
}

@media (max-width: 360px) {
  .content-wrap {
    max-width: calc(100% - 0.2rem);
  }

  .shop-grid {
    column-gap: 0.22rem;
    grid-template-columns: repeat(3, minmax(0, 1fr));
  }

  .shop-card {
    padding-left: 0.12rem;
    padding-right: 0.12rem;
  }

  .trader-apply-card {
    max-width: calc(100vw - 0.4rem);
  }
}
</style>

<style lang="scss">
@use '@/styles/mixins' as *;

:root[data-theme='light'] .mine-shop-page {
  color: #102f30;
  background-color: #eef5f3;
  background-image: url('@/assets/images/main_bg_light.webp') !important;

  .back-trigger,
  .back-icon {
    color: #102f30;
  }

  .title {
    text-shadow: none;
  }

  .profile-meta .name {
    color: #102f30;
  }

  .id-row {
    color: #3d585c;
  }

  .balance-row {
    background: linear-gradient(
      90deg,
      rgba(255, 255, 255, 0.92) 0%,
      rgba(239, 251, 249, 0.97) 37%,
      rgba(205, 239, 229, 0.99) 100%
    );
    border-color: rgba(255, 255, 255, 0.97);
    box-shadow:
      0 0.0267rem 0.1067rem rgba(14, 79, 71, 0.09),
      inset 0 -0.0347rem 0.0667rem rgba(157, 216, 205, 0.42),
      inset 0 0.0347rem 0.0533rem rgba(255, 255, 255, 0.85);

    span {
      color: #396459;
    }

    strong {
      color: #163d39;
    }
  }

  .grid-status {
    color: rgba(16, 47, 48, 0.58);
  }

  .shop-card {
    border: 0.0307rem solid rgba(255, 255, 255, 0.95);
    background: linear-gradient(
      123.56deg,
      rgba(255, 255, 255, 0.94) 0%,
      rgba(246, 250, 253, 0.88) 33.6%,
      rgba(240, 245, 247, 0.94) 62.4%,
      rgba(230, 240, 240, 0.94) 80%
    );
    backdrop-filter: none;
    box-shadow:
      0 0.0587rem 0.06rem rgba(85, 105, 106, 0.08),
      inset -0.0133rem -0.04rem 0.1067rem rgba(204, 223, 224, 0.55),
      inset 0 0.04rem 0.0667rem rgba(255, 255, 255, 0.95);
    color: #112f2b;

    .title {
      color: #112f2b;
    }

    .desc {
      color: #536961;
    }
  }

  .shop-card.active {
    border: 0.044rem solid #7ce7c8;
    backdrop-filter: none;
    background: linear-gradient(
      123.56deg,
      rgba(255, 255, 255, 0.99) 0%,
      rgba(236, 251, 247, 0.97) 38.4%,
      rgba(213, 245, 232, 0.98) 80%
    );
    box-shadow:
      0 0.0587rem 0.06rem rgba(66, 142, 117, 0.14),
      inset -0.0133rem -0.04rem 0.1067rem rgba(169, 232, 213, 0.55),
      inset 0 0.04rem 0.0667rem rgba(255, 255, 255, 0.95);
  }

  // 批发商审核中卡片高亮底色暂且注释，按需再恢复。
  // .shop-card.auditing:not(.active) {
  //   border-color: rgba(14, 133, 108, 0.32);
  //   background: linear-gradient(180deg, rgba(238, 246, 244, 0.88) 0%, rgba(223, 236, 233, 0.82) 100%);
  // }

  .price-pill {
    border: 0.0227rem solid rgba(255, 255, 255, 0.86);
    background: linear-gradient(90deg, #f9fcfd 0%, #eaf4f2 50%, #dcede7 100%);
    backdrop-filter: none;
    box-shadow:
      inset 0 -0.0267rem 0.0533rem rgba(181, 211, 201, 0.48),
      inset 0 0.0267rem 0.0533rem rgba(255, 255, 255, 0.68);

    span {
      color: #295f51;
    }
  }

  .shop-card.active .price-pill {
    background: linear-gradient(
      90deg,
      rgb(92, 216, 173) 0%,
      rgb(32, 172, 136) 22%,
      rgb(7, 132, 106) 60%,
      rgb(4, 82, 69) 100%
    );
    border: 0.0227rem solid rgba(255, 255, 255, 0.86);
    box-shadow:
      inset 0 -0.0267rem 0.0533rem rgba(37, 131, 109, 0.48),
      inset 0 0.0267rem 0.0533rem rgba(255, 255, 255, 0.68);

    span {
      color: #ffffff;
    }
  }

  .rate-bar {
    color: #285d4f;
    background: linear-gradient(
      166.88deg,
      rgba(251, 255, 253, 0.83) 0%,
      rgba(196, 232, 216, 0.8) 87.72%
    );
    backdrop-filter: none;
    border: 0.024rem solid rgba(255, 255, 255, 0.89);
    box-shadow: inset 0 0.0267rem 0.0533rem rgba(255, 255, 255, 0.7);
  }

  .pay-channel {
    color: #193d35;
  }

  .line-1 .plain {
    color: #334e49;
  }

  .tag {
    padding: 0.0379rem 0.14rem;
    font-size: 0.2536rem;
    background: #dbf2e4;
    border-color: transparent;
    color: #186342;
  }

  .radio:not(.checked) {
    border-color: rgba(28, 35, 38, 0.26);
  }

  .radio.checked {
    border-color: #0a866c;
    background: rgba(255, 255, 255, 0.92);

    &::after {
      background: #0a866c;
    }
  }
}

:root[data-theme='light'] .shop-pay-popup {
  .pay-card {
    @include light-panel;

    background: none;
  }

  .amount-box,
  .amount-label,
  .pay-methods,
  .tips,
  .sub-tips,
  .paying-btn {
    position: relative;
    z-index: 1;
  }

  .pay-close {
    z-index: 2;
  }

  .qr-wrap {
    border-color: #05c297;
  }

  .copy-btn,
  .paying-btn {
    background: #05c297;
  }
}

:root[data-theme='light'] .trader-apply-popup {
  .trader-apply-card {
    background: rgba(255, 255, 255, 1);
    border-color: rgba(0, 0, 0, 0.08);
    box-shadow: 0 0.108rem 0.293rem rgba(0, 0, 0, 0.08);
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    color: rgba(15, 8, 8, 0.85);
  }

  .apply-rules span {
    color: #05c297 !important;
  }

  .apply-confirm-btn {
    background: #05c297;
    border-color: transparent;
    color: #fbfbfb;
  }
}
</style>
