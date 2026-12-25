<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import { useOfficialSupport } from '@/composables/useOfficialSupport'
import notice from '@/assets/channelC/announcement.svg'
import shop from '@/assets/officialB/shop.svg?no-inline'
import support from '@/assets/channelC/support.svg'
import LobbyQuickActions from './LobbyQuickActions.vue'

const emit = defineEmits<{ notice: [] }>()
const router = useRouter()
const { isOfficialActivityEnabled } = useOfficialWebsite()
const { openOfficialSupport } = useOfficialSupport()
const actions = [
  { key: 'notice', label: 'UIChannelC_Announcements', icon: notice },
  { key: 'shop', label: 'UIHappyShop_ActivityShop', icon: shop },
  { key: 'support', label: 'UIChannelC_Support', icon: support },
] as const
const visibleActions = computed(() =>
  actions.filter((action) => action.key !== 'notice' || isOfficialActivityEnabled.value),
)

function handleAction(action: string) {
  if (action === 'notice') emit('notice')
  else if (action === 'shop') void router.push({ name: 'mine-shop' })
  else if (action === 'support') void openOfficialSupport()
}
</script>

<template>
  <LobbyQuickActions official :actions="visibleActions" @action="handleAction" />
</template>
