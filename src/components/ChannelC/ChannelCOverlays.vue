<script setup lang="ts">
import { handlePartnerFeatureAction } from '@/session/partnerFeatures'
import { computed, defineAsyncComponent, reactive, ref, watch } from 'vue'
import { requireRealUser } from '@/session/realUserGate'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { isChannelCActionVisible } from '@/features/channelC/activityEntries'
import { useTribeRewardStore } from '@/stores/tribeReward'
import { openGlobalCustomerServiceChat } from '@/components/GlobalCustomerServiceChat/channel'
import { useClubNoticePopup } from '@/composables/useClubNoticePopup'
import { useDailyHandRewardRefresh } from '@/composables/useDailyHandRewardRefresh'
import { useForegroundRefresh } from '@/session/foregroundSync'
import type { ChannelCAction, RewardKind } from '@/features/channelC/rewards'

const ClubNoticeDialog = defineAsyncComponent(() => import('@/components/Club/ClubNoticeDialog.vue'))
const ChannelCGameRewards = defineAsyncComponent(() => import('./ChannelCGameRewards.vue'))
const ChannelCRechargeRewards = defineAsyncComponent(() => import('./ChannelCRechargeRewards.vue'))
const ChannelCInviteRewards = defineAsyncComponent(() => import('./ChannelCInviteRewards.vue'))

const props = defineProps<{
  action: { key: ChannelCAction }
  clubId: number
  tribeId: number
  clubName: string
  announcement: string
  tournamentName: string
}>()
const active = ref<RewardKind | null>(null)
const loadedRewards = reactive(new Set<RewardKind>())
const noticeRequested = ref(false)
const rewards = useTribeRewardStore()
const game = useGameStore()
const user = useUserInfoStore()
const { isVersionDNoBottomNav } = useChannelBottomMenu()
const activityClub = computed(() => {
  if (!isVersionDNoBottomNav.value) return user.channelDefaultClub
  const candidates = [user.currentJoinedClub, user.currentClub, user.channelDefaultClub]
  return (
    candidates.find((club) => club && club.activity_entries) ??
    user.currentJoinedClub ??
    user.currentClub ??
    user.channelDefaultClub
  )
})
const showGame = computed({
  get: () => active.value === 'game',
  set: (value) => {
    if (!value) active.value = null
  },
})
const showRecharge = computed({
  get: () => active.value === 'recharge',
  set: (value) => {
    if (!value) active.value = null
  },
})
const showInvite = computed({
  get: () => active.value === 'invite',
  set: (value) => {
    if (!value) active.value = null
  },
})
const { show: showNotice, notices, open: openNotice } = useClubNoticePopup()

function open(action: ChannelCAction) {
  if (
    handlePartnerFeatureAction(
      action === 'support' ? 'customer_service' : action === 'invite' ? 'invite' : 'activity',
    )
  )
    return
  if (
    !isChannelCActionVisible(action, activityClub.value, {
      ignoreMenuCheck: isVersionDNoBottomNav.value,
    })
  )
    return
  if (action === 'notice') {
    noticeRequested.value = true
    void openNotice(props.clubId, props.announcement)
  } else if (action === 'support') {
    openGlobalCustomerServiceChat({
      imServiceType: 1,
      clubId: props.clubId,
      tribeId: props.tribeId,
    })
  } else if (requireRealUser(() => open(action))) {
    loadedRewards.add(action)
    active.value = action
  }
}

watch(
  () =>
    active.value &&
    isChannelCActionVisible(active.value, activityClub.value, {
      ignoreMenuCheck: isVersionDNoBottomNav.value,
    }),
  (visible) => {
    if (!visible) active.value = null
  },
)

function loadRewards(force = false) {
  if (active.value && game.isRealUser) return rewards.load(props.clubId, force)
}
useDailyHandRewardRefresh(
  () => showGame.value,
  () => loadRewards(true),
)
useForegroundRefresh(() => loadRewards(true), ({ reason }) =>
  game.isRealUser && active.value !== null &&
  (!showGame.value || reason === 'ws-reconnected' || reason === 'online'),
)
watch([active, () => props.clubId, () => game.sessionToken, () => game.loginUserId], () =>
  loadRewards(),
)
watch(
  () => game.isRealUser,
  (real) => {
    if (!real) active.value = null
  },
)
watch(
  () => rewards.revision,
  () => loadRewards(true),
)

watch(() => props.action, (action) => open(action.key), { immediate: true })
</script>

<template>
  <ClubNoticeDialog
    v-if="noticeRequested"
    v-model:show="showNotice"
    :club-name="clubName"
    :notice="notices"
    :show-ignore="false"
  />
  <ChannelCGameRewards
    v-if="loadedRewards.has('game')"
    v-model:show="showGame"
    :tournament-name="tournamentName"
    :groups="rewards.presentation.groups"
    :loading="rewards.loading"
    :failed="rewards.failed"
    @retry="loadRewards()"
  />
  <ChannelCRechargeRewards
    v-if="loadedRewards.has('recharge')"
    v-model:show="showRecharge"
    :tournament-name="tournamentName"
    :data="rewards.presentation.recharge"
    :loading="rewards.loading"
    :failed="rewards.failed"
    @retry="loadRewards()"
  />
  <ChannelCInviteRewards
    v-if="loadedRewards.has('invite')"
    v-model:show="showInvite"
    :data="rewards.presentation.invite"
    :loading="rewards.loading"
    :failed="rewards.failed"
    @retry="loadRewards()"
  />
</template>
