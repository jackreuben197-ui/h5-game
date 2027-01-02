<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { showToast } from 'vant'
import { t } from '@/i18n'
import { useUserInfoStore } from '@/stores/userInfo'
import { useWalletStore } from '@/stores/wallet'
import BellButton from '@/components/Button/BellButton.vue'
import CustomerServiceChatPopup from '@/views/wallet/components/CustomerServiceChatPopup.vue'
import { resolveMatchOrderChatTarget, subscribeCsOrderChat, type MatchOrderChatClub } from './channel'
import type { ClubFundOrderListOrderInfo } from '@/api/models/order'

const userInfoStore = useUserInfoStore()
const walletStore = useWalletStore()

const hasSeen = ref(false)
const csChatOpen = ref(false)
const csChatProps = ref<{
  tribeId: number
  supportUserId: number
  clubId: number | undefined
  orderClubId: number | undefined
  orderClub: MatchOrderChatClub | undefined
}>({
  tribeId: 0,
  supportUserId: 0,
  clubId: undefined,
  orderClubId: undefined,
  orderClub: undefined,
})

const isLoggedIn = computed(() => !!userInfoStore.userInfo?.user?.p_u_id)

const activeCsOrder = computed<ClubFundOrderListOrderInfo | null>(
  () => walletStore.pendingCsRechargeOrder ?? walletStore.pendingCsWithdrawOrder,
)

const shouldShowFloat = computed(
  () => isLoggedIn.value && !!activeCsOrder.value && !csChatOpen.value,
)

watch(activeCsOrder, (next, prev) => {
  if (next && !prev) hasSeen.value = false
})

function resolveOrderClubId(clubId?: number): number {
  if (clubId && clubId > 0) return clubId
  const orderClubId = Number(activeCsOrder.value?.club_id || 0)
  if (orderClubId > 0) return orderClubId
  return Number(userInfoStore.currentClub?.club_id || 0)
}

async function openChat(clubId?: number) {
  hasSeen.value = true
  if (!walletStore.csChatOrders.length) {
    if (isLoggedIn.value) {
      await walletStore.refreshPendingCsOrder()
    }
    if (!walletStore.csChatOrders.length) return
  }

  const orderClubId = resolveOrderClubId(clubId)
  const target = await resolveMatchOrderChatTarget(orderClubId)
  if (!target) {
    showToast(t('UIGlobalCustomerServiceChat_CurrentClubNot'))
    return
  }
  csChatProps.value = {
    tribeId: target.tribeId,
    supportUserId: target.supportUserId,
    clubId: target.clubId,
    orderClubId,
    orderClub: target.club,
  }
  csChatOpen.value = true
}

let refreshTimer: number | null = null
let stopOpenListener: (() => void) | null = null

// 外部（创建订单后）触发：刷新待处理订单后打开同一个浮动聊天，展示全部订单。
async function openFromExternal(clubId?: number) {
  if (isLoggedIn.value) await walletStore.refreshPendingCsOrder(clubId)
  await openChat(clubId)
}

function scheduleRefresh() {
  refreshTimer = window.setInterval(() => {
    if (isLoggedIn.value) void walletStore.refreshPendingCsOrder()
  }, 15_000)
}

onMounted(() => {
  if (isLoggedIn.value) void walletStore.refreshPendingCsOrder()
  scheduleRefresh()
  stopOpenListener = subscribeCsOrderChat((clubId) => {
    void openFromExternal(clubId)
  })
})

onBeforeUnmount(() => {
  if (refreshTimer !== null) clearInterval(refreshTimer)
  stopOpenListener?.()
})

watch(isLoggedIn, (val) => {
  if (val) void walletStore.refreshPendingCsOrder()
  else walletStore.clearCsOrders()
})
</script>

<template>
  <Teleport to="body">
    <div v-if="shouldShowFloat" class="cs-order-float">
      <BellButton
        :count="walletStore.pendingCsOrderCount"
        :show-badge="!hasSeen"
        @click="openChat()"
      />
    </div>
    <CustomerServiceChatPopup
      v-if="csChatOpen"
      :tribe-id="csChatProps.tribeId"
      :support-user-id="csChatProps.supportUserId"
      :club-id="csChatProps.clubId"
      :order-club-id="csChatProps.orderClubId"
      :order-club="csChatProps.orderClub"
      :orders="walletStore.csChatOrders"
      @close="csChatOpen = false"
    />
  </Teleport>
</template>

<style scoped lang="scss">
.cs-order-float {
  position: fixed;
  right: 0.3rem;
  top: 52%;
  z-index: 9999;

  :deep(.bell-wrapper) {
    position: relative;
  }
}

@media (min-width: 600px) {
  .cs-order-float {
    right: 24px;
    top: 50%;
  }
}
</style>
