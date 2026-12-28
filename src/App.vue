<script setup lang="ts">
import { peekPartnerLaunchParams } from '@/session/partnerParams'
import { computed, defineAsyncComponent, onBeforeUnmount, watch } from 'vue'
import { H5_LOGIN_CONTEXT } from '@bridge-protocol'
import { useGameStore } from '@/stores/game'
import { useLoginModalStore } from '@/stores/loginModal'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { refreshAccountBalances } from '@/session/balanceSync'
import { setupForegroundSync, subscribeForegroundSync } from '@/session/foregroundSync'
import { subscribeRechargeOrderSucceeded } from '@/features/rechargeReward/channel'
import ExternalLinkFrame from '@/components/ExternalLinkFrame/ExternalLinkFrame.vue'
import GlobalDownloadFloat from '@/components/GlobalDownloadFloat/GlobalDownloadFloat.vue'
import LoginModal from '@/views/login/LoginModal.vue'

const gameStore = useGameStore()
const loginModalStore = useLoginModalStore()
const { isVersionD } = useChannelBottomMenu()

const stopForegroundSync = setupForegroundSync()
const stopBalanceRecovery = subscribeForegroundSync(({ reason }) =>
  refreshAccountBalances(reason === 'ws-reconnected' || reason === 'online'),
)
const stopRechargeBalanceSync = subscribeRechargeOrderSucceeded(() => {
  void refreshAccountBalances(true)
})
onBeforeUnmount(() => {
  stopRechargeBalanceSync()
  stopBalanceRecovery()
  stopForegroundSync()
})

watch(
  isVersionD,
  (active) => {
    if (typeof document === 'undefined') return
    if (active) {
      document.documentElement.setAttribute('data-channel-version', 'd')
    } else {
      document.documentElement.removeAttribute('data-channel-version')
    }
  },
  { immediate: true },
)
const hasRealUserSession = computed(() => gameStore.isRealUser)
const shouldMountRechargeRewardPopup = computed(
  () =>
    !gameStore.partnerInitializing &&
    !peekPartnerLaunchParams() &&
    (!gameStore.isPartnerUser || !gameStore.shouldSyncIdentity(gameStore.sessionToken)) &&
    !gameStore.isPartnerTableOnlyMode &&
    !gameStore.shouldHideRecharge &&
    !gameStore.isPartnerFeatureHidden('activity') &&
    (import.meta.env.DEV || hasRealUserSession.value),
)
const hasChatSession = computed(() => Boolean(gameStore.sessionToken.trim()))
const isCocosTableAuthOverlay = computed(
  () => loginModalStore.context === H5_LOGIN_CONTEXT.TABLE_SITDOWN,
)

// 消息审核仍仅对真实用户挂载；客服聊天支持持有体验 token 的游客。
const GlobalMessageTodoNotice = defineAsyncComponent(
  () => import('@/components/GlobalMessageTodoNotice/GlobalMessageTodoNotice.vue'),
)
const GlobalCustomerServiceChat = defineAsyncComponent(
  () => import('@/components/GlobalCustomerServiceChat/GlobalCustomerServiceChat.vue'),
)
const GlobalRechargeRewardPopup = defineAsyncComponent(
  () => import('@/components/RechargeReward/GlobalRechargeRewardPopup.vue'),
)
</script>

<template>
  <div class="h5-route-host" :class="{ 'h5-route-host--table-auth': isCocosTableAuthOverlay }">
    <RouterView />
    <GlobalDownloadFloat />
  </div>
  <LoginModal />
  <GlobalBridgeDialogHost />
  <GlobalBridgePanelHost />
  <ExternalLinkFrame />
  <Teleport v-if="hasRealUserSession" to="body">
    <GlobalMessageTodoNotice />
  </Teleport>
  <Teleport v-if="shouldMountRechargeRewardPopup" to="body">
    <GlobalRechargeRewardPopup />
  </Teleport>
  <Teleport v-if="hasChatSession" to="body">
    <GlobalCustomerServiceChat />
  </Teleport>
</template>

<style>
/* 牌桌内登录只显示弹窗；H5 大厅保持挂载但不绘制，底下继续显示 Cocos 牌桌。 */
#app[data-cocos-table-auth-overlay='1'] {
  background-color: transparent !important;
  background-image: none !important;
}

.h5-route-host--table-auth {
  visibility: hidden;
  pointer-events: none;
}
</style>
