<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import { useOfficialSupport } from '@/composables/useOfficialSupport'
import noticeDark from '@/assets/channelC/announcement-dark.webp'
import noticeLight from '@/assets/channelC/announcement-light.webp'
import supportDark from '@/assets/channelC/support-dark.webp'
import supportLight from '@/assets/channelC/support-light.webp'
import shopGlass from '@/assets/officialB/shop-glass.webp'
import LobbyQuickActions from './LobbyQuickActions.vue'

const emit = defineEmits<{ notice: [] }>()
const router = useRouter()
const { isOfficialActivityEnabled } = useOfficialWebsite()
const { openOfficialSupport } = useOfficialSupport()
const actions = [
  { key: 'notice', label: 'UIChannelC_Announcements', dark: noticeDark, light: noticeLight },
  { key: 'shop', label: 'UIHappyShop_ActivityShop', dark: shopGlass, light: shopGlass },
  { key: 'support', label: 'UIChannelC_Support', dark: supportDark, light: supportLight },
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
