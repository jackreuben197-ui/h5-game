<script setup lang="ts">
import { handlePartnerFeatureAction } from '@/session/partnerFeatures'
import { ref, computed, onActivated, onBeforeUnmount, onDeactivated, onMounted, watch, watchEffect } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { showSuccessToast, showToast } from 'vant'
import ava1 from '@/assets/images/wallet/avatars/ava1.png'
import icCoins from '@/assets/icons/wallet/ic_coins.png'
import HeaderBack from '@/components/HeaderBack/HeaderBack.vue'
import SegmentedToggle from '@/views/wallet/components/SegmentedToggle.vue'
import UserCard from '@/views/wallet/components/UserCard.vue'
import GlassButton from '@/components/Button/GlassButton.vue'
import BellButton from '@/components/Button/BellButton.vue'
import PresetAmountGrid, { type Preset } from '@/views/wallet/components/PresetAmountGrid.vue'
import PaymentMethodStrip, {
  type PaymentMethod,
} from '@/views/wallet/components/PaymentMethodStrip.vue'
import PrimaryButton from '@/components/Button/PrimaryButton.vue'
import NumericKeypad from '@/components/KeyBoard/NumericKeypad.vue'
import WithdrawForm from '@/views/wallet/components/WithdrawForm.vue'
import UsdtPaymentPopup from '@/views/wallet/components/UsdtPaymentPopup.vue'
import UnfinishedOrderPopup from '@/views/wallet/components/UnfinishedOrderPopup.vue'
import UsdtPaymentDetailsPopup from '@/views/wallet/components/UsdtPaymentDetailsPopup.vue'
import CustomerServicePaymentPopup from '@/views/wallet/components/CustomerServicePaymentPopup.vue'
import FixedDepositPanel from '@/views/wallet/components/FixedDepositPanel.vue'
import {
  subscribeRechargeOrderSucceeded,
  type RechargeOrderSucceededDetail,
} from '@/features/rechargeReward/channel'
import MainBottomTab from '@/components/Tabbar/MainBottomTab.vue'
import {
  openGlobalCustomerServiceChat,
  type MatchSupportOrderMessagePayload,
} from '@/components/GlobalCustomerServiceChat/channel'
import { selectMatchOrderChannel } from '@/components/GlobalCustomerServiceChat/matchOrderChannel'
import { t } from '@/i18n'
import { useWalletStore } from '@/stores/wallet'
import { useUserInfoStore } from '@/stores/userInfo'
import { useMainTabsStore } from '@/stores/mainTabs'
import { setH5Visible } from '@/bridge/channels/uiChannel'
import { isChannelPackageHost } from '@/utils/channelPackage'
import { formatUC } from '@/utils/roomVisibility'
import {
  postOrderUserRechargeNoApi,
  postRechargeGoldApi,
  postClubFundOrderListApi,
  postOrderUserClubOrderCancelApi,
} from '@/api/order'
import { postChatSupportChannelListApi } from '@/api/chat'
import type { ClubFundOrderListOrderInfo, RechargeGoldData } from '@/api/models/order'
import type { PropGoldPriceListPayType } from '@/api/models/prop'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import { useOfficialLobbyBalance } from '@/composables/useOfficialLobbyBalance'
import { useGameStore } from '@/stores/game'
import { requireRealUser, type PendingRealUserAction } from '@/session/realUserGate'
import { refreshAccountBalances } from '@/session/balanceSync'
import { h5InForeground, subscribeForegroundSync } from '@/session/foregroundSync'
import { resolveWalletClub, resolveWalletClubGold, resolveWalletClubId } from '@/utils/walletClub'

const ORDER_CHECK_INTERVAL_MS = 7000
const silentRequest = { timeout: 10000, suppressBusinessToast: true, suppressErrorToast: true }

const router = useRouter()
const route = useRoute()
const walletStore = useWalletStore()
const userInfoStore = useUserInfoStore()
const tabsStore = useMainTabsStore()
const gameStore = useGameStore()
const isChannelPackage = isChannelPackageHost()
const { isVersionB: isChannelMenuVersionB, isVersionDNoBottomNav } = useChannelBottomMenu()
const showWalletBottomTab = computed(
  () => isChannelPackage && !isVersionDNoBottomNav.value && !gameStore.isPartnerTableOnlyMode,
)

if (isChannelPackage) {
  tabsStore.setActiveTab('wallet')
}

const directedClubId = computed(() => {
  const raw = Array.isArray(route.query.clubId) ? route.query.clubId[0] : route.query.clubId
  const clubId = Number(raw)
  return Number.isFinite(clubId) && clubId > 0 ? clubId : undefined
})
const { lobbyWallet } = useOfficialWebsite()
const isLobbyWallet = computed(() =>
  Boolean(lobbyWallet.value && directedClubId.value === lobbyWallet.value.lobby_wallet_club_id),
)
const { balance: lobbyBalance, refresh: refreshLobbyBalance } = useOfficialLobbyBalance(() =>
  isLobbyWallet.value ? (directedClubId.value ?? 0) : 0,
)
const walletClub = computed(() => {
  if (!gameStore.isRealUser) {
    return userInfoStore.channelDefaultClub
  }
  return resolveWalletClub(
    userInfoStore.clubList,
    userInfoStore.currentClubId,
    userInfoStore.channelDefaultClub,
    directedClubId.value,
  )
})
const walletClubId = computed(() => directedClubId.value ?? resolveWalletClubId(walletClub.value))
const walletBalance = computed(() => {
  if (!gameStore.isRealUser) return 0
  if (isLobbyWallet.value) return lobbyBalance.value ?? 0
  return resolveWalletClubGold(walletClub.value)
})
const isFixedDeposit = computed(
  () => gameStore.isRealUser && walletClub.value?.deposit_switch === 2,
)
const walletUserName = computed(() => {
  if (!gameStore.isRealUser) return '--'
  const user = userInfoStore.userInfo?.user as Record<string, unknown> | undefined
  return String(user?.nickname || gameStore.loginNickname || gameStore.loginAccount || '--')
})
const walletUserId = computed(() => {
  if (!gameStore.isRealUser) return '--'
  const user = userInfoStore.userInfo?.user as Record<string, unknown> | undefined
  return String(user?.userid || user?.un_id || gameStore.loginUserId || '--')
})
const isFromCocosTable = computed(() => {
  const raw = Array.isArray(route.query.from) ? route.query.from[0] : route.query.from
  return raw === 'cocos-table'
})
const isFromMttRegistration = computed(() => {
  const raw = Array.isArray(route.query.from) ? route.query.from[0] : route.query.from
  return raw === 'mtt-registration'
})

const activeTab = ref(route.query.tab === 'withdraw' ? 1 : 0)
watchEffect(() => {
  const current = activeTab.value === 0 ? 'recharge' : 'withdraw'
  const other = current === 'recharge' ? 'withdraw' : 'recharge'
  if (gameStore.isPartnerFeatureHidden(current) && !gameStore.isPartnerFeatureHidden(other))
    activeTab.value = current === 'recharge' ? 1 : 0
})
const walletPage = ref<HTMLElement | null>(null)
const activePreset = ref(0)
const activeMethod = ref(0)
const keypadOpen = ref(false)
const customAmount = ref('')
const usdtPopupOpen = ref(false)
const usdtPopupProps = ref({
  goldCount: 0,
  usdtRate: 0,
  feeRate: 0,
  feeType: 0,
  discount: 0,
  uniqueAmountEnabled: false,
})
const usdtUniqueAmount = ref<{ amount: number; priceId: number } | null>(null)
const usdtOriginalGoldCount = ref(0)

const unfinishedOrder = ref<ClubFundOrderListOrderInfo | null>(null)
const showUnfinishedPopup = ref(false)

const usdtDetailsPopupOpen = ref(false)
const rechargeResult = ref<RechargeGoldData | null>(null)
const pendingApiOrderNo = ref('')
const walletActive = ref(false)

const csPopupOpen = ref(false)
const csPopupProps = ref({
  goldCount: 0,
  usdtRate: 0,
  feeRate: 0,
  feeType: 0,
  discount: 0,
})

const activeCsOrder = computed(() => {
  return activeTab.value === 0
    ? walletStore.pendingCsRechargeOrder
    : walletStore.pendingCsWithdrawOrder
})

const hasSeenRechargeNotification = ref(false)
const hasSeenWithdrawNotification = ref(false)
let stopRechargeOrderSucceededListener: (() => void) | null = null
let stopWalletRecovery: (() => void) | undefined

const currentHasSeen = computed(() => {
  return activeTab.value === 0
    ? hasSeenRechargeNotification.value
    : hasSeenWithdrawNotification.value
})

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
}

function firstPresent(...values: unknown[]): unknown {
  return values.find((value) => value !== undefined && value !== null && value !== '')
}

function rechargeResultOrderNo(): string {
  const result = rechargeResult.value
  return String(result?.order_no || result?.order?.order_no || '').trim()
}

function settleWalletOrder(orderNo: string): void {
  const activeOrderNo = rechargeResultOrderNo()
  if (usdtDetailsPopupOpen.value && activeOrderNo === orderNo) {
    usdtDetailsPopupOpen.value = false
    rechargeResult.value = null
  }
  if (String(unfinishedOrder.value?.order_no || '') === orderNo) {
    showUnfinishedPopup.value = false
    unfinishedOrder.value = null
  }
  if (pendingApiOrderNo.value === orderNo) pendingApiOrderNo.value = ''
}

function refreshWalletAfterAudit(): void {
  // 新订单状态可能改变首充渠道，需要替换审核前发出的价格请求。
  void walletStore.loadPriceList(walletClubId.value, { force: true, request: silentRequest })
    .catch(() => {})
  void refreshLobbyBalance(true)
  void checkUnfinishedOrders(false)
  void refreshPendingCsOrder(true)
}

function onRechargeOrderSucceeded(detail: RechargeOrderSucceededDetail): void {
  if (!walletActive.value || !gameStore.isRealUser) return
  settleWalletOrder(detail.orderNo)
  refreshWalletAfterAudit()
}

const orderToCheck = computed(() => {
  if (usdtDetailsPopupOpen.value) return rechargeResultOrderNo()
  if (showUnfinishedPopup.value) return String(unfinishedOrder.value?.order_no || '')
  return pendingApiOrderNo.value
})
let orderCheck: { key: string; promise: Promise<void> } | undefined

function checkRechargeOrder(): Promise<void> | undefined {
  const orderNo = orderToCheck.value
  const clubId = walletClubId.value
  const token = gameStore.sessionToken.trim()
  if (!orderNo || !clubId || !walletActive.value || !h5InForeground.value || !gameStore.isRealUser) return
  const key = JSON.stringify([token, clubId, orderNo])
  if (orderCheck?.key === key) return orderCheck.promise

  const promise = postClubFundOrderListApi(
    { order_type: 1, my_order: true, order_no: orderNo, limit: 1, offset: 0 },
    clubId,
    { ...silentRequest, authToken: token },
  ).then((result) => {
    if (result.code !== 0 || orderCheck?.promise !== promise || !walletActive.value ||
      !h5InForeground.value || !gameStore.isRealUser || token !== gameStore.sessionToken.trim() ||
      clubId !== walletClubId.value || orderNo !== orderToCheck.value) return

    // 只信任指定订单的明确终态，分页、空列表或失败响应都不能关掉支付弹窗。
    const order = result.data?.list?.find((entry) => String(entry.order_no) === orderNo)
    if (![2, 3, 4, 5].includes(Number(order?.status))) return
    settleWalletOrder(orderNo)
    void refreshAccountBalances(true)
    refreshWalletAfterAudit()
  }).catch(() => {
    // 弱网下保留订单和弹窗，下次恢复或轮询继续确认。
  }).finally(() => {
    if (orderCheck?.promise === promise) orderCheck = undefined
  })
  orderCheck = { key, promise }
  return promise
}

watch(
  [walletActive, h5InForeground, orderToCheck, walletClubId, () => gameStore.sessionToken, () => gameStore.isRealUser],
  ([active, foreground, orderNo, clubId, , isRealUser], _previous, onCleanup) => {
    if (!active || !foreground || !orderNo || !clubId || !isRealUser) return
    const timer = window.setInterval(() => { void checkRechargeOrder() }, ORDER_CHECK_INTERVAL_MS)
    onCleanup(() => window.clearInterval(timer))
  },
  { flush: 'sync' },
)

function activateWallet(): void {
  walletActive.value = true
  stopWalletRecovery ??= subscribeForegroundSync(async () => {
    if (!walletActive.value || !gameStore.isRealUser) return
    await Promise.allSettled([checkRechargeOrder(), refreshPendingCsOrder(true)])
  })
}

function deactivateWallet(): void {
  walletActive.value = false
  orderCheck = undefined
  stopWalletRecovery?.()
  stopWalletRecovery = undefined
}

onActivated(() => {
  if (!walletActive.value) {
    activateWallet()
    void refreshPendingCsOrder(true)
  }
})
onDeactivated(deactivateWallet)

onMounted(() => {
  activateWallet()
  stopRechargeOrderSucceededListener = subscribeRechargeOrderSucceeded(onRechargeOrderSucceeded)
})

onBeforeUnmount(() => {
  deactivateWallet()
  stopRechargeOrderSucceededListener?.()
  stopRechargeOrderSucceededListener = null
})

function toFiniteNumber(value: unknown): number {
  const number = Number(value)
  return Number.isFinite(number) ? number : 0
}

function toOrderTimestamp(value: unknown): number {
  const numeric = Number(value)
  if (Number.isFinite(numeric) && numeric > 0) {
    return Math.floor(numeric > 1_000_000_000_000 ? numeric / 1000 : numeric)
  }
  const parsed = Date.parse(String(value || ''))
  return Number.isFinite(parsed) && parsed > 0
    ? Math.floor(parsed / 1000)
    : Math.floor(Date.now() / 1000)
}

function buildMatchOrderMessage(
  orderData: Record<string, unknown>,
  subType: number,
): MatchSupportOrderMessagePayload {
  const order = asRecord(orderData.order)
  const addressInfo = asRecord(orderData.usdt_address)
  const user = asRecord(userInfoStore.userInfo?.user)
  const nickname = String(user.nickname || '-').trim() || '-'
  const displayId = firstPresent(user.userid, user.un_id, user.unid, user.random_id)
  const goldCents = toFiniteNumber(
    firstPresent(orderData.gold_num, order.gold_num, orderData.amount),
  )

  return {
    subType,
    userInfo: displayId ? `${nickname}/ID${String(displayId)}` : nickname,
    amount: goldCents / 100,
    payPrice: toFiniteNumber(
      firstPresent(orderData.pay_price, order.pay_price, order.amount, orderData.amount),
    ),
    typeName: String(
      firstPresent(addressInfo.name, orderData.pay_type_name, order.type_name) ||
        t('UIWallet_Text3'),
    ),
    orderNo: String(firstPresent(orderData.order_no, order.order_no) || ''),
    timestamp: toOrderTimestamp(
      firstPresent(orderData.timestamp, order.timestamp, orderData.create_time, order.create_time),
    ),
    address: String(
      firstPresent(
        orderData.address,
        addressInfo.address,
        order.address,
        orderData.pay_type_address,
      ) || '',
    ),
  }
}

async function openMatchOrderChat(
  orderData: Record<string, unknown>,
  subType: number,
): Promise<boolean> {
  try {
    const clubId = Number(walletClubId.value || 0)
    const expectedTribeId =
      walletClub.value?.deposit_switch === 1 ? Number(walletClub.value?.tribe_id || 0) : 0
    const channelRes = await postChatSupportChannelListApi({
      im_service_types: [4],
      limit: 100,
      offset: 0,
    })
    const channelList =
      channelRes.code === 0 && Array.isArray(channelRes.data?.list) ? channelRes.data.list : []
    const channel = selectMatchOrderChannel(channelList, {
      clubId,
      tribeId: expectedTribeId,
    })
    if (!channel) return false

    openGlobalCustomerServiceChat({
      imServiceType: 4,
      clubId: Number(channel.club_id || clubId || 0),
      tribeId: Number(channel.tribe_id || expectedTribeId || 0),
      supportUserId: Number(channel.support_user_id || 0),
      orderMessage: buildMatchOrderMessage(orderData, subType),
    })
    return true
  } catch (error) {
    console.error('Failed to open matching-order customer service chat', error)
    return false
  }
}

async function refreshPendingCsOrder(silent = false) {
  if (!gameStore.isRealUser) return
  await walletStore.refreshPendingCsOrder(walletClubId.value, silent ? {
    ...silentRequest,
    authToken: gameStore.sessionToken.trim(),
  } : undefined)
}

function handleWalletBack(): void {
  if (isFromCocosTable.value) {
    setH5Visible(false)
  }
  if (isVersionDNoBottomNav.value) {
    void router.push('/home')
    return
  }
  router.back()
}

function openWalletChild(path: string): void {
  if (!requireRealUser(() => openWalletChild(path))) return
  void router.push({ path, query: route.query })
}

async function openCsChat() {
  if (!requireRealUser(openCsChat)) return
  if (activeTab.value === 0) hasSeenRechargeNotification.value = true
  else hasSeenWithdrawNotification.value = true

  if (!activeCsOrder.value) return

  const order = activeCsOrder.value
  const qrCode =
    (order as any).qrcode || (order as any).qr_code || (order as any).pay_type_qr_code || ''
  const result = {
    order_no: order.order_no,
    gold_num: order.gold_num,
    pay_price: order.pay_price,
    order: {
      order_no: order.order_no,
      amount: order.pay_price,
      gold_num: order.gold_num,
    },
    usdt_address: {
      address: order.pay_type_address || '',
      qr_code: qrCode,
      name: (order as any).pay_type_name || t('UIWallet_Text3'),
    },
  }

  await openMatchOrderChat(result, activeTab.value === 0 ? 1 : 2)
}

async function checkUnfinishedOrders(showPopup = true) {
  if (!requireRealUser(() => checkUnfinishedOrders(showPopup))) return
  const clubId = walletClubId.value
  const token = gameStore.sessionToken.trim()

  try {
    const res = await postClubFundOrderListApi(
      {
        order_type: 1, // Recharge
        my_order: true,
        limit: 1,
        offset: 0,
        order_status: 1,
      },
      clubId,
      showPopup ? undefined : { ...silentRequest, authToken: token },
    )

    if (!walletActive.value || clubId !== walletClubId.value || token !== gameStore.sessionToken.trim() ||
      res.code !== 0 || (!showPopup && showUnfinishedPopup.value)) return
    const pending = res.data?.list?.find((order) => Number(order.status) === 1)
    if (pending) {
      unfinishedOrder.value = pending
      if (showPopup) {
        showUnfinishedPopup.value = true
      }
    } else {
      unfinishedOrder.value = null
    }
  } catch (e) {
    console.error('Failed to fetch unfinished orders', e)
  }
}

async function handleCancelOrder(orderNo: string) {
  if (!requireRealUser(() => handleCancelOrder(orderNo))) return
  try {
    const res = await postOrderUserClubOrderCancelApi({
      order_no: orderNo,
      club_id: walletClubId.value,
    })
    if (res.code === 0) {
      settleWalletOrder(orderNo)
      // Refresh the list but don't show popup
      await checkUnfinishedOrders(false)
      await refreshPendingCsOrder()
    } else {
      alert(`Cancel failed: ${res.message}`)
    }
  } catch (e) {
    console.error('Failed to cancel order', e)
    alert('Failed to cancel order')
  }
}

async function handleUnfinishedContinue(order: ClubFundOrderListOrderInfo) {
  if (!requireRealUser(() => handleUnfinishedContinue(order))) return
  showUnfinishedPopup.value = false

  const qrCode =
    (order as any).qrcode || (order as any).qr_code || (order as any).pay_type_qr_code || ''
  const result = {
    order_no: order.order_no,
    create_time: order.create_time,
    expire_time: order.expire_time,
    gold_num: order.gold_num,
    pay_price: order.pay_price,
    order: {
      order_no: order.order_no,
      amount: order.pay_price,
      gold_num: order.gold_num,
    },
    usdt_address: {
      address: order.pay_type_address || '',
      qr_code: qrCode,
      name: (order as any).pay_type_name || t('UIWallet_Text3'),
    },
  }

  rechargeResult.value = result

  // If it's a Customer Service order (Type 3 or api_type 3), open Chat Popup
  const orderType = order.pay_api_type ?? order.api_type ?? order.pay_type ?? order.type
  if (Number(orderType) === 3 || order.pay_type_name?.includes(t('UIWallet_Text4'))) {
    const opened = await openMatchOrderChat(result, 1)
    if (!opened) {
      // Fallback to USDT details if no chat channel found
      usdtPopupProps.value.usdtRate = walletStore.resolveUsdtRate(
        (order as any).usdtRate || (order as any).exchange_rate,
      )
      usdtDetailsPopupOpen.value = true
    }
  } else {
    // Standard USDT flow
    usdtPopupProps.value.usdtRate = walletStore.resolveUsdtRate(
      (order as any).usdtRate || (order as any).exchange_rate,
    )
    usdtDetailsPopupOpen.value = true
  }
}

watch(
  [walletClubId, () => gameStore.sessionToken, () => gameStore.isRealUser, () => gameStore.loginUserId],
  ([clubId, sessionToken, isRealUser, userId], [previousClubId, , , previousUserId]) => {
    walletStore.clearCsOrders()
    if (clubId !== previousClubId || (previousUserId && userId !== previousUserId) || !isRealUser) {
      orderCheck = undefined
      showUnfinishedPopup.value = false
      unfinishedOrder.value = null
      usdtDetailsPopupOpen.value = false
      rechargeResult.value = null
      pendingApiOrderNo.value = ''
    }
    if (!sessionToken) {
      walletStore.clearPriceList()
      unfinishedOrder.value = null
      return
    }
    void walletStore.loadPriceList(clubId)
    if (isRealUser) {
      void refreshPendingCsOrder()
    } else {
      unfinishedOrder.value = null
    }
  },
  { immediate: true },
)

watch(
  () => route.fullPath,
  () => {
    if (isFromCocosTable.value || isFromMttRegistration.value) {
      activeTab.value = route.query.tab === 'withdraw' ? 1 : 0
    }
  },
  { immediate: true },
)

const filteredPayTypes = computed(() =>
  (walletStore.goldPriceData?.pay_types ?? []).filter(
    (pt) => pt.type === 1 || pt.type === 2 || pt.type === 3,
  ),
)

// Channel availability can change after audit. Keep the same channel by ID when possible.
watch(filteredPayTypes, (channels, previous) => {
  const selectedId = previous?.[activeMethod.value]?.id
  const index = channels.findIndex((channel) => channel.id === selectedId)
  activeMethod.value = index >= 0 ? index : 0
})

const selectedPayType = computed(() => filteredPayTypes.value[activeMethod.value])

function rechargeBounds(payType = selectedPayType.value): { minCents: number; maxCents: number } {
  const configuredMin = Number(payType?.user_recharge_min)
  const configuredMax = Number(payType?.user_recharge_max)
  return {
    minCents: Number.isFinite(configuredMin) && configuredMin > 0 ? configuredMin : 100,
    maxCents: Number.isFinite(configuredMax) && configuredMax > 0 ? configuredMax : 99999900,
  }
}

function isRechargeAmountAvailable(goldCount: number): boolean {
  const { minCents, maxCents } = rechargeBounds()
  return goldCount >= minCents && goldCount <= maxCents
}

function showRateError(): void {
  showToast(`${t('Wallet_Rate')}${t('adaptation10322')}`)
}

const methods = computed<PaymentMethod[]>(() =>
  filteredPayTypes.value.map((pt) => ({
    icon: pt.image ?? '',
    primary: pt.name ?? '',
    secondary: '',
  })),
)

// Watch for method changes to handle methods without price lists
watch(
  selectedPayType,
  (selected) => {
    const hasPriceIds = (selected?.price_ids?.length ?? 0) > 0
    const hasPriceList = (selected?.price_list?.length ?? 0) > 0

    if (selected && !hasPriceIds && !hasPriceList) {
      activePreset.value = -1 // Default to custom amount
    } else {
      activePreset.value = 0 // Default to first preset
    }
  },
  { immediate: true },
)

// if pay_type have no price_ids or price_list then empty tile will show and default is custom amount tile will show.

// feeType: 0=none, 1=club pays, 2=player pays — only apply surcharge when player pays
// Removed local calculation and formatting functions, using walletStore instead.

const presets = computed<Preset[]>(() => {
  const payTypes = filteredPayTypes.value
  const selected = payTypes[activeMethod.value] as any
  const hasPriceIds = (selected?.price_ids?.length ?? 0) > 0
  const hasPriceList = (selected?.price_list?.length ?? 0) > 0
  if (selected && !hasPriceIds && !hasPriceList) {
    return []
  }
  const list = hasPriceList ? selected!.price_list! : (walletStore.goldPriceData?.list ?? [])

  const isUsdt = selected?.type === 1 || selected?.type === 2
  const usdtRate = walletStore.resolveUsdtRate(selected?.usdt_rate)
  const feeRate = selected?.fee_rate ?? 0
  const feeType = selected?.fee_type ?? 0
  const discount = selected?.discount ?? 0

  return list.map((item: any) => {
    const goldCount = item.gold_count ?? 0
    const amountStr = String(goldCount / 100)
    let chipStr = (goldCount / 100).toLocaleString(undefined, { useGrouping: false })
    if (isUsdt) {
      chipStr = walletStore.formatUsdtPrice(
        walletStore.calculateRechargeUsdtPrice(goldCount, usdtRate, feeRate, feeType, discount)
          .totalUiPrice,
      )
    } else if (selected?.type === 3) {
      // Customer Service: show decimals
      const csPrice = walletStore.calculateCustomerServicePrice(
        goldCount,
        usdtRate,
        feeRate,
        feeType,
        discount,
      )
      chipStr = csPrice.toLocaleString(undefined, {
        useGrouping: false,
        minimumFractionDigits: 2,
        maximumFractionDigits: 4,
      })
    }

    return {
      amount: amountStr,
      chip: chipStr,
      id: item.id,
      payPrice: item.pay_price as number | undefined,
    }
  })
})

function onCustom(): void {
  keypadOpen.value = true
}

function onKeypadSubmit(v: number): void {
  if (!isRechargeAmountAvailable(Math.round(v * 100))) {
    const { minCents, maxCents } = rechargeBounds()
    showToast(t('UIMineUSDTSheetInputMaxLimitTip', minCents / 100, maxCents / 100))
    return
  }
  customAmount.value = String(v)
  keypadOpen.value = false
  activePreset.value = -1
}

const selectedAmount = computed(() => {
  if (activePreset.value === -1) {
    return customAmount.value || '0'
  }
  return presets.value[activePreset.value]?.amount || '0'
})

const displayPayAmount = computed(() => {
  const payTypes = filteredPayTypes.value
  const selected = payTypes[activeMethod.value]
  const amount = Number(selectedAmount.value)

  if (selected?.type === 1 || selected?.type === 2) {
    // USDT
    const goldCount = amount * 100
    const usdtRate = walletStore.resolveUsdtRate(selected.usdt_rate)
    const feeRate = selected.fee_rate ?? 0
    const feeType = selected.fee_type ?? 0
    const discount = selected.discount ?? 0
    return walletStore.formatUsdtPrice(
      walletStore.calculateRechargeUsdtPrice(goldCount, usdtRate, feeRate, feeType, discount)
        .totalUiPrice,
    )
  }

  if (selected?.type === 3) {
    // Customer Service: show decimals
    const goldCount = amount * 100
    const usdtRate = walletStore.resolveUsdtRate(selected.usdt_rate)
    const feeRate = selected.fee_rate ?? 0
    const feeType = selected.fee_type ?? 0
    const discount = selected.discount ?? 0
    const csPrice = walletStore.calculateCustomerServicePrice(
      goldCount,
      usdtRate,
      feeRate,
      feeType,
      discount,
    )
    return csPrice.toLocaleString(undefined, {
      useGrouping: false,
      minimumFractionDigits: 2,
      maximumFractionDigits: 4,
    })
  }

  return selectedAmount.value
})

const tabLabels = computed(() => [t('Wallet_Deposit'), t('Wallet_Withdraw')])

async function fetchUniqueRechargeAmount(
  payType: PropGoldPriceListPayType,
  originalGoldCount: number,
): Promise<{ amount: number; priceId: number } | null> {
  try {
    const res = await postOrderUserRechargeNoApi(
      {
        amount: originalGoldCount,
        pay_id: payType.id,
      },
      walletClubId.value,
    )
    if (res.code !== 0 || res.data?.amount == null) {
      showToast(res.message || 'Failed to get unique recharge amount')
      return null
    }

    const uniqueGoldCount = Number(res.data.amount)
    const uniqueAmount = {
      amount: uniqueGoldCount,
      priceId: Number(res.data.price_id ?? 0),
    }
    usdtUniqueAmount.value = uniqueAmount
    usdtPopupProps.value.goldCount = uniqueGoldCount
    return uniqueAmount
  } catch (error) {
    console.error('Failed to get unique recharge amount', error)
    showToast('Failed to get unique recharge amount')
    return null
  }
}

async function refreshUniqueRechargeAmount(): Promise<void> {
  const payType = selectedPayType.value
  if (payType?.type !== 1 || usdtOriginalGoldCount.value <= 0) return
  const refreshed = await fetchUniqueRechargeAmount(payType, usdtOriginalGoldCount.value)
  if (!refreshed) usdtPopupOpen.value = false
}

async function onPayClick() {
  if (handlePartnerFeatureAction('recharge')) return
  if (!requireRealUser(resumeWalletPayAfterLogin)) return
  const payTypes = filteredPayTypes.value
  const selectedPayType = payTypes[activeMethod.value]
  const originalGoldCount = Math.round(Number(selectedAmount.value) * 100)

  if (!selectedPayType) {
    const { minCents, maxCents } = rechargeBounds(selectedPayType)
    showToast(t('UIMineUSDTSheetInputMaxLimitTip', minCents / 100, maxCents / 100))
    return
  }

  const usdtRate = walletStore.resolveUsdtRate(selectedPayType.usdt_rate)
  if (usdtRate <= 0) {
    showRateError()
    return
  }

  if (!isRechargeAmountAvailable(originalGoldCount)) {
    const { minCents, maxCents } = rechargeBounds(selectedPayType)
    showToast(t('UIMineUSDTSheetInputMaxLimitTip', minCents / 100, maxCents / 100))
    return
  }

  if (selectedPayType?.type === 1) {
    let goldCount = originalGoldCount
    usdtUniqueAmount.value = null
    usdtOriginalGoldCount.value = originalGoldCount

    // Match the native client: obtain the server-generated tail before opening
    // the confirmation dialog, so +0.01 and similar unique amounts are visible.
    if ((selectedPayType.increase_interval ?? 0) > 0) {
      const uniqueAmount = await fetchUniqueRechargeAmount(selectedPayType, originalGoldCount)
      if (!uniqueAmount) return
      goldCount = uniqueAmount.amount
    }

    usdtPopupProps.value = {
      goldCount,
      usdtRate,
      feeRate: selectedPayType.fee_rate ?? 0,
      feeType: selectedPayType.fee_type ?? 0,
      discount: selectedPayType.discount ?? 0,
      uniqueAmountEnabled: (selectedPayType.increase_interval ?? 0) > 0,
    }
    usdtPopupOpen.value = true
  } else if (selectedPayType?.type === 2 || selectedPayType?.type === 3) {
    csPopupProps.value = {
      goldCount: originalGoldCount,
      usdtRate,
      feeRate: selectedPayType.fee_rate ?? 0,
      feeType: selectedPayType.fee_type ?? 0,
      discount: selectedPayType.discount ?? 0,
    }
    csPopupOpen.value = true
  }
}

async function resumeWalletPayAfterLogin(): Promise<void> {
  await walletStore.loadPriceList(walletClubId.value)
  await onPayClick()
}

async function onWithdrawCsChat(orderData: Record<string, unknown>) {
  if (!requireRealUser(() => onWithdrawCsChat(orderData))) return
  await openMatchOrderChat(orderData, 2)
}

async function onCsSubmit() {
  if (handlePartnerFeatureAction('recharge')) return
  if (!requireRealUser(onCsSubmit)) return

  const payTypes = filteredPayTypes.value
  const selectedPayType = payTypes[activeMethod.value]
  if (!selectedPayType) return

  const usdtRate = walletStore.resolveUsdtRate(selectedPayType.usdt_rate)
  if (usdtRate <= 0) {
    showRateError()
    return
  }
  csPopupOpen.value = false

  const clubId = walletClubId.value

  let goldCount = csPopupProps.value.goldCount
  const feeRate = selectedPayType.fee_rate ?? 0
  const feeType = selectedPayType.fee_type ?? 0
  const discount = selectedPayType.discount ?? 0
  let priceId = activePreset.value === -1 ? 0 : (presets.value[activePreset.value]?.id ?? 0)

  // 1. Unique-amount channel: server adjusts amount with a tail for payment matching
  if ((selectedPayType.increase_interval ?? 0) > 0) {
    try {
      const res = await postOrderUserRechargeNoApi(
        {
          amount: goldCount,
          pay_id: selectedPayType.id,
        },
        clubId,
      )
      if (res.code === 0 && res.data) {
        goldCount = res.data.amount ?? goldCount
        priceId = res.data.price_id ?? 0
      } else {
        showToast(res.message || 'Failed to get unique recharge amount')
        return
      }
    } catch (e) {
      console.error('Failed to get unique recharge amount', e)
      showToast('Failed to get unique recharge amount')
      return
    }
  }

  const apiPayPrice = walletStore.calculateCustomerServicePrice(
    goldCount,
    usdtRate,
    feeRate,
    feeType,
    discount,
  )

  try {
    const res = await postRechargeGoldApi(
      {
        amount: goldCount,
        legal_tender: 0,
        // legalTender
        // name:"",
        gold_type: 1,
        pay_id: selectedPayType.id,
        price_id: priceId,
        pay_price: apiPayPrice,
        use_usdt_rate: true,
        pay_address: '',
        pay_address_save: false,
        // order_no: "",
      },
      clubId,
    )

    if (res.code === 0) {
      rechargeResult.value = res.data ?? {}

      if (selectedPayType.type === 3) {
        const opened = await openMatchOrderChat(
          {
            ...(res.data ?? {}),
            gold_num: goldCount,
            pay_price: apiPayPrice,
          },
          1,
        )
        if (opened) {
          await refreshPendingCsOrder()
        } else {
          rechargeResult.value = res.data ?? {}
          usdtDetailsPopupOpen.value = true
        }
      } else {
        pendingApiOrderNo.value = rechargeResultOrderNo()
        showSuccessToast(t('UIMineMallUSDTShop_APIOrderSubmitTip'))
      }

      activePreset.value = 0
      customAmount.value = ''
    } else if (res.code === 20066 || res.code === 90016) {
      void checkUnfinishedOrders()
    } else {
      alert(`Recharge failed: ${res.message}`)
    }
  } catch (e) {
    console.error('Failed to submit CS recharge', e)
    alert('Failed to submit recharge')
  }
}

async function onUsdtSubmit(type: number) {
  if (handlePartnerFeatureAction('recharge')) return
  if (!requireRealUser(() => onUsdtSubmit(type))) return

  const payTypes = filteredPayTypes.value
  const selectedPayType = payTypes[activeMethod.value]
  if (!selectedPayType) return

  const usdtRate = walletStore.resolveUsdtRate(selectedPayType.usdt_rate)
  if (usdtRate <= 0) {
    showRateError()
    return
  }
  usdtPopupOpen.value = false

  const clubId = walletClubId.value

  // type 0: exact, 1: rounded
  let goldCount =
    type === 0
      ? usdtPopupProps.value.goldCount
      : Math.floor(usdtPopupProps.value.goldCount / 100) * 100

  let priceId = activePreset.value === -1 ? 0 : (presets.value[activePreset.value]?.id ?? 0)

  // The unique amount is fetched before the popup so the user can see its tail.
  if (type === 0 && usdtUniqueAmount.value) {
    goldCount = usdtUniqueAmount.value.amount
    priceId = usdtUniqueAmount.value.priceId
  }
  usdtPopupProps.value.goldCount = goldCount

  // 2. Calculate pay_price — fee only applied when fee_type === 2 (player pays)
  const priceData = walletStore.calculateRechargeUsdtPrice(
    goldCount,
    usdtRate,
    selectedPayType.fee_rate ?? 0,
    usdtPopupProps.value.feeType,
    selectedPayType.discount ?? 0,
  )

  // 3. Submit recharge
  try {
    const res = await postRechargeGoldApi(
      {
        amount: goldCount,
        legal_tender: 0,
        gold_type: 1,
        pay_id: selectedPayType.id,
        price_id: priceId,
        pay_price: priceData.apiPayPrice,
        use_usdt_rate: true,
        pay_address: '',
        pay_address_save: false,
        order_no: '',
      },
      clubId,
    )

    if (res.code === 0 && res.data) {
      rechargeResult.value = res.data
      usdtDetailsPopupOpen.value = true

      // Reset selection state after success
      activePreset.value = 0
      customAmount.value = ''
    } else if (res.code === 20066) {
      // User has unfinished orders
      void checkUnfinishedOrders()
    } else {
      alert(`Recharge failed: ${res.message}`)
    }
  } catch (e) {
    console.error('Failed to submit recharge', e)
    alert('Failed to submit recharge')
  }
}

function requestWalletAuth(action?: PendingRealUserAction): void {
  requireRealUser(action)
}
</script>

<template>
  <div
    v-if="isFixedDeposit"
    ref="walletPage"
    class="wallet-fixed-deposit-shell"
    :class="{ 'wallet-fixed-deposit-shell--channel': showWalletBottomTab }"
  >
    <FixedDepositPanel
      :club="walletClub"
      :show-back="isVersionDNoBottomNav || !isChannelMenuVersionB"
      @back="handleWalletBack"
    />
  </div>

  <div
    v-else
    ref="walletPage"
    class="wallet-screen"
    :class="{ 'wallet-screen--channel': showWalletBottomTab }"
  >
    <HeaderBack
      :title="t('Wallet_Title')"
      :show-back="isVersionDNoBottomNav || !isChannelMenuVersionB"
      extra-padding
      @back="handleWalletBack"
    />

    <div class="wallet-screen__content-top">
      <div class="tabs-row">
        <SegmentedToggle
          v-model="activeTab"
          :tabs="tabLabels"
          :feature-keys="['recharge', 'withdraw']"
        />
        <BellButton
          v-if="activeCsOrder"
          :count="1"
          :show-badge="!currentHasSeen"
          class="floating-bell"
          @click="openCsChat"
        />
      </div>
    </div>

    <div class="wallet-scrollable">
      <div class="wallet-screen__content">
        <UserCard
          class="wallet-banner"
          :avatar="ava1"
          :name="walletUserName"
          :user-id="walletUserId"
        >
          <template #actions>
            <GlassButton
              :label="$txt('Wallet_Records')"
              variant="brand"
              @click="openWalletChild('/wallet/orders')"
            />
            <GlassButton
              :label="$txt('Wallet_Details')"
              variant="brand"
              @click="openWalletChild('/wallet/details')"
            />
          </template>
          <template #extra>
            <div
              class="wallet-card-extra"
              :class="{
                'wallet-card-extra--reward':
                  activeTab === 0 && walletStore.hasRechargeRewardActivity,
              }"
            >
              <div class="balance-row">
                <div class="balance-chip">
                  <span class="balance-chip__value">
                    {{
                      isLobbyWallet && lobbyBalance === undefined ? '—' : formatUC(walletBalance)
                    }}
                  </span>
                  <img :src="icCoins" alt="" class="balance-chip__icon" />
                </div>
                <span class="balance-label">{{ $txt('Wallet_Balance') }}</span>
              </div>
              <div
                v-if="activeTab === 0 && walletStore.hasRechargeRewardActivity"
                class="reward-hint"
                :aria-label="t('UIRechargeReward_ActivityDescription')"
              >
                <span class="reward-hint__badge">
                  {{ t('UIRechargeReward_ActivityBadge') }}
                </span>
                <span class="reward-hint__text">
                  {{ t('UIRechargeReward_ActivityDescription') }}
                </span>
              </div>
            </div>
          </template>
        </UserCard>

        <template v-if="activeTab === 0 && !gameStore.isPartnerFeatureHidden('recharge')">
          <div class="recharge-content">
            <div class="presets-card">
              <PresetAmountGrid
                :presets="presets"
                :active-index="activePreset"
                @select="activePreset = $event"
                @custom="onCustom"
              />
            </div>

            <PaymentMethodStrip
              :methods="methods"
              :active-index="activeMethod"
              @select="activeMethod = $event"
            />
          </div>

          <PrimaryButton
            :text="t('UIMineMallUSDTShop_PromptlyRechargeTip') + ' ' + displayPayAmount"
            class="pay-cta"
            @click="onPayClick"
          />
        </template>

        <template v-else-if="!gameStore.isPartnerFeatureHidden('withdraw')">
          <WithdrawForm
            :club-id="walletClubId"
            :balance="walletBalance"
            :preview="!gameStore.isRealUser"
            @open-cs-chat="onWithdrawCsChat"
            @require-auth="requestWalletAuth"
          />
        </template>
      </div>
    </div>

    <NumericKeypad
      :open="keypadOpen"
      :show-input-area="true"
      @close="keypadOpen = false"
      @submit="onKeypadSubmit"
    />

    <CustomerServicePaymentPopup
      v-if="csPopupOpen"
      :gold-count="csPopupProps.goldCount"
      :rate="csPopupProps.usdtRate"
      :fee-rate="csPopupProps.feeRate"
      :fee-type="csPopupProps.feeType"
      :discount="csPopupProps.discount"
      @close="csPopupOpen = false"
      @submit="onCsSubmit"
    />

    <UsdtPaymentPopup
      v-if="usdtPopupOpen"
      :gold-count="usdtPopupProps.goldCount"
      :rate="usdtPopupProps.usdtRate"
      :fee-rate="usdtPopupProps.feeRate"
      :fee-type="usdtPopupProps.feeType"
      :discount="usdtPopupProps.discount"
      :unique-amount-enabled="usdtPopupProps.uniqueAmountEnabled"
      @close="usdtPopupOpen = false"
      @submit="onUsdtSubmit"
      @refresh="refreshUniqueRechargeAmount"
    />

    <UnfinishedOrderPopup
      v-if="showUnfinishedPopup && unfinishedOrder"
      :order="unfinishedOrder"
      @close="showUnfinishedPopup = false"
      @cancel="handleCancelOrder(unfinishedOrder.order_no!)"
      @continue="handleUnfinishedContinue"
    />

    <UsdtPaymentDetailsPopup
      v-if="usdtDetailsPopupOpen && rechargeResult"
      :order-data="rechargeResult"
      :rate="usdtPopupProps.usdtRate"
      :fee-rate="usdtPopupProps.feeRate"
      :fee-type="usdtPopupProps.feeType"
      :price="
        walletStore.formatUsdtPrice(
          Number(rechargeResult.order?.amount) ||
            Number(rechargeResult.pay_price) ||
            Number(rechargeResult.amount) ||
            walletStore.calculateRechargeUsdtPrice(
              usdtPopupProps.goldCount,
              usdtPopupProps.usdtRate,
              usdtPopupProps.feeRate,
              usdtPopupProps.feeType,
              usdtPopupProps.discount,
            ).totalUiPrice,
        )
      "
      @close="usdtDetailsPopupOpen = false"
      @cancel="handleCancelOrder"
    />
  </div>

  <MainBottomTab v-if="showWalletBottomTab" :refraction-source="walletPage" />
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.wallet-screen {
  height: 100vh;
  height: 100dvh;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
  background-image: url('@/assets/images/main_bg.webp');

  @include theme-light {
    background-color: #f3f4f6;
    background-image: url('@/assets/images/main_bg_light.png');
  }
}

.wallet-fixed-deposit-shell {
  height: 100vh;
  height: 100dvh;
  overflow: hidden;
}

.wallet-scrollable {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  overscroll-behavior: contain;
  padding-bottom: calc(env(safe-area-inset-bottom) + 0.64rem);
}

.wallet-screen--channel .wallet-scrollable,
.wallet-fixed-deposit-shell--channel :deep(.deposit-scrollable) {
  padding-bottom: calc(env(safe-area-inset-bottom) + 3.2rem);
}

.wallet-screen__content-top {
  padding: 0 0.455rem;
  margin-top: 0.2rem;
}

.wallet-screen__content {
  display: flex;
  flex-direction: column;
  gap: 0.26rem;
  padding: 0 0.455rem;
  margin-top: 0.2rem;
}

.tabs-row {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
}

.floating-bell {
  position: fixed;
  right: 0.03rem;
  top: 2.4rem;
  z-index: 1000;
}

.wallet-banner {
  margin: 0 22px;
  position: sticky;
  top: 0.2rem;
  z-index: 0;
}

.recharge-content {
  position: relative;
  z-index: 1;
  padding-bottom: 2.5rem;
}

.presets-card {
  position: relative;
  padding: 0.7rem 0.48rem 0.55rem;
  background: rgba(0, 0, 0, 0.01);
  backdrop-filter: blur(16.6px);
  -webkit-backdrop-filter: blur(16.6px);
  border: 0.18px solid rgba(255, 255, 255, 0.3);
  border-radius: 1rem;
  box-shadow: 3.4px 4.3px 6.8px rgba(0, 0, 0, 0.25);
  overflow: hidden;
  margin-top: -20px;
  z-index: 1;
  margin-bottom: 10px;

  @include theme-light {
    background: #fff;
    border-color: rgba(242, 242, 242, 0.7);
    box-shadow:
      3.4px 4.3px 6.8px rgba(0, 0, 0, 0.25),
      inset 3.4px 2.6px 8.6px rgba(0, 0, 0, 0.1),
      inset 0 0 36px 6px rgba(242, 242, 242, 0.3);
  }
}

.presets-card::before {
  content: '';
  position: absolute;
  inset: 0;
  backdrop-filter: blur(16.6px);
  -webkit-backdrop-filter: blur(16.6px);
  background-image: linear-gradient(
    110.6deg,
    rgba(249, 249, 249, 0.18) 12%,
    rgba(249, 249, 249, 0.24) 33%,
    rgba(147, 147, 147, 0.3) 85%
  );
  mix-blend-mode: hard-light;
  pointer-events: none;
  border-radius: inherit;
  z-index: 0;

  @include theme-light {
    background: #fff;
    mix-blend-mode: hard-light;
  }
}

.presets-card > * {
  position: relative;
  z-index: 1;
}

.balance-row {
  display: inline-flex;
  flex-direction: column;
  align-items: center;
  gap: 0.095rem;
  margin-top: 0.21rem;
  margin-bottom: 0.54rem;
  margin-left: 54px;
}

.wallet-card-extra {
  display: flex;
  flex-direction: column;
}

.wallet-card-extra--reward .balance-row {
  margin-bottom: 0.14rem;
}

.reward-hint {
  position: relative;
  z-index: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.12rem;
  margin: 0 0.08rem 0.38rem;
  color: rgba(255, 255, 255, 0.88);
  font-family: var(--wallet-font-cn);
  font-size: 0.23rem;
  line-height: 1.45;
  text-align: center;
}

.reward-hint__badge {
  flex: 0 0 auto;
  padding: 0.025rem 0.13rem;
  color: #80601c;
  border-radius: 999px;
  background: #f7dda0;
}

.reward-hint__text {
  min-width: 0;
}

:global(html[data-theme='light']) .reward-hint {
  color: rgba(62, 39, 48, 0.84);
}

.balance-chip {
  display: inline-flex;
  align-items: center;
  gap: 0.14rem;
  background: rgba(0, 0, 0, 0.22);
  border: 0.4px solid rgba(242, 242, 242, 0.4);
  border-radius: 0.4rem;
  padding: 0.18rem 0.21rem 0.18rem 0.33rem;
  box-shadow: 0.8px 1px 1.6px rgba(0, 0, 0, 0.25);
  height: 0.85rem;

  @include theme-light {
    background: rgba(34, 34, 34, 0.34);
    border-color: rgba(242, 242, 242, 0.4);
  }
}

.balance-chip__value {
  font-family: var(--wallet-font-num);
  font-weight: 600;
  font-size: 0.43rem;
  color: #f9f9f9;
  line-height: 1.4;
}

.balance-chip__icon {
  width: 0.7rem;
  height: 0.7rem;
}

.balance-label {
  font-family: var(--wallet-font-num);
  font-weight: 600;
  font-size: 0.24rem;
  color: #f8f8f8;

  @include theme-light {
    color: #222;
  }
}

.pay-cta {
  position: fixed;
  bottom: calc(env(safe-area-inset-bottom) + 0.6rem);
  left: 0.455rem;
  width: calc(100% - 0.91rem);
  z-index: 10;
}

.wallet-screen--channel .pay-cta {
  bottom: calc(env(safe-area-inset-bottom) + 2.82rem);
}
</style>
