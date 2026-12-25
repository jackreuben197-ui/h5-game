<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { getLocale, t } from '@/i18n'
import { useOfficialLobbyBalance } from '@/composables/useOfficialLobbyBalance'
import { requireRealUser } from '@/session/realUserGate'
import { formatUC } from '@/utils/roomVisibility'

const props = defineProps<{ clubId: number }>()
const router = useRouter()
const { balance } = useOfficialLobbyBalance(() => props.clubId)
const balanceText = computed(() => {
  const locale = getLocale()
  const separator = locale === 'cn' || locale === 'zh' ? '：' : ': '
  return (
    t('Wallet_BalanceLabel') +
    separator +
    (balance.value === undefined ? '—' : formatUC(balance.value))
  )
})

function openLobbyRecharge() {
  if (!props.clubId || !requireRealUser(openLobbyRecharge)) return
  void router.push({ name: 'wallet', query: { clubId: String(props.clubId), from: 'official-lobby' } })
}
</script>

<template>
  <button v-partner-feature="'recharge'" type="button" class="c-lobby-balance" @click="openLobbyRecharge">
    <span>{{ balanceText }}</span>
    <van-icon name="arrow" aria-hidden="true" />
  </button>
</template>

<style scoped lang="scss">
.c-lobby-balance {
  display: flex;
  align-items: center;
  border: 0;
  cursor: pointer;
  flex: 1;
  justify-content: space-between;
  gap: 0.12rem;
  min-width: 0;
  padding: 0.13rem 0.23rem;
  border-radius: 1rem;
  color: #fff;
  background: #0007;
  font: inherit;
  font-size: 0.36rem;
  white-space: nowrap;

  span {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    text-align: center;
  }
}
</style>
