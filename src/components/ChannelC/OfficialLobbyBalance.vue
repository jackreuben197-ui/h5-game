<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { t } from '@/i18n'
import { useOfficialLobbyBalance } from '@/composables/useOfficialLobbyBalance'
import { requireRealUser } from '@/session/realUserGate'

const props = defineProps<{ clubId: number }>()
const router = useRouter()
const { balance } = useOfficialLobbyBalance(() => props.clubId)
const balanceFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const balanceText = computed(() =>
  balance.value === undefined ? '—' : balanceFormatter.format(balance.value / 100),
)

function openLobbyRecharge() {
  if (!props.clubId || !requireRealUser(openLobbyRecharge)) return
  void router.push({
    name: 'wallet',
    query: { clubId: String(props.clubId), from: 'official-lobby' },
  })
}
</script>

<template>
  <button
    v-partner-feature="'recharge'"
    type="button"
    class="c-lobby-balance"
    @click="openLobbyRecharge"
  >
    <span class="c-lobby-balance__label">
      <span>{{ t('Wallet_BalanceLabel') }}</span>
      <span class="c-lobby-balance__arrow" aria-hidden="true">›</span>
    </span>
    <span class="c-lobby-balance__amount">{{ balanceText }}</span>
  </button>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.c-header-actions .c-lobby-balance {
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: stretch;
  justify-content: center;
  gap: 1px;
  box-sizing: border-box;
  height: 0.923rem;
  margin-right: 0.051rem;
  padding: 0.077rem 0.154rem;
  border: 1px solid #218a82;
  border-radius: 0.205rem;
  background: rgba(20, 26, 33, 0.84);
  color: #fff;
  font: inherit;
  white-space: nowrap;

  @include theme-light-own {
    border-color: #00ffbc;
    background: transparent;
    color: #000;
  }
}
.c-lobby-balance__label {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.103rem;
  color: rgba(255, 255, 255, 0.78);
  font-size: 0.256rem;
  font-weight: 500;
  line-height: 0.308rem;

  @include theme-light-own {
    color: rgba(0, 0, 0, 0.78);
  }
}
.c-lobby-balance__arrow {
  width: 0.487rem;
  color: #21e1c4;
  font-size: 0.41rem;
  font-weight: 600;
  line-height: 0.308rem;
  text-align: right;
}
.c-lobby-balance__amount {
  font-size: 0.308rem;
  font-weight: 600;
  line-height: 1.2;
  text-align: left;
}
</style>
