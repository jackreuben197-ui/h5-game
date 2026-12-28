<script setup lang="ts">
import { peekPartnerLaunchParams } from '@/session/partnerParams'
import { computed, defineAsyncComponent, onBeforeUnmount, watch } from 'vue'
import { useRoute } from 'vue-router'
import { H5_LOGIN_CONTEXT } from '@bridge-protocol'
import GlobalCsOrderFloat from '@/components/GlobalCsOrderFloat/GlobalCsOrderFloat.vue'
import TelegramClubJoinModal from '@/components/Dialog/TelegramClubJoinModal.vue'
import GameLaunchFallbackModal from '@/components/Dialog/GameLaunchFallbackModal.vue'
import { useGameStore } from '@/stores/game'
import { useLoginModalStore } from '@/stores/loginModal'
import { refreshAccountBalances } from '@/session/balanceSync'
import { setupForegroundSync, subscribeForegroundSync } from '@/session/foregroundSync'
import { subscribeRechargeOrderSucceeded } from '@/features/rechargeReward/channel'
import ExternalLinkFrame from '@/components/ExternalLinkFrame/ExternalLinkFrame.vue'
import GlobalDownloadFloat from '@/components/GlobalDownloadFloat/GlobalDownloadFloat.vue'
import LoginModal from '@/views/login/LoginModal.vue'
import MainLayoutView from '@/views/main/MainLayoutView.vue'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'

const route = useRoute()
const gameStore = useGameStore()
const { isChannelPackage, isVersionB, isVersionD } = useChannelBottomMenu()
const standaloneTab = computed(() =>
  (route.name === 'wallet' && isChannelPackage.value) || (route.name === 'casino' && isVersionB.value),
)
const loginModalStore = useLoginModalStore()
const keptAliveRouteViews = computed<string[]>(() => {
  const isMainLayoutRoute = route.matched[0]?.path === '/'
  const isWalletRoute =
    route.matched.length === 1 && (route.path === '/wallet' || route.path.startsWith('/wallet/'))
  return isMainLayoutRoute || isWalletRoute || standaloneTab.value ? ['MainLayoutView'] : []
})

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
  <div
    class="h5-route-host"
    :class="{ 'h5-route-host--table-auth': isCocosTableAuthOverlay }"
  >
    <RouterView v-slot="{ Component }">
      <KeepAlive :include="keptAliveRouteViews">
        <component :is="standaloneTab ? MainLayoutView : Component" v-if="Component" />
      </KeepAlive>
    </RouterView>
    <GlobalDownloadFloat />
  </div>
  <LoginModal />
  <GlobalBridgeDialogHost />
  <GlobalBridgePanelHost />
  <TelegramClubJoinModal />
  <GameLaunchFallbackModal />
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
  <GlobalCsOrderFloat />
</template>

<style>
/* 包裹层只做分组，不参与尺寸计算：保持页面根节点的百分比高度与 Telegram guard 生效。 */
.h5-route-host {
  height: 100%;
}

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
