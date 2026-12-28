<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useChannelClubAccess } from '@/composables/useChannelClubAccess'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { handlePartnerFeatureAction } from '@/session/partnerFeatures'
import { useGameStore } from '@/stores/game'
import { t } from '@/i18n'

const router = useRouter()
const game = useGameStore()
const { isChannelPackage, clubBalance } = useChannelClubAccess()
const { isVersionD, isVersionDNoBottomNav } = useChannelBottomMenu()

const visible = computed(() => (isChannelPackage.value || isVersionD.value) && game.isRealUser)
const canRecharge = computed(
  () => isVersionDNoBottomNav.value && !game.isPartnerFeatureHidden('recharge'),
)

function openRecharge(): void {
  if (!canRecharge.value) return
  if (handlePartnerFeatureAction('recharge')) return
  void router.push('/wallet')
}
</script>

<template>
  <button
    v-if="visible && canRecharge"
    type="button"
    class="club-balance club-balance--rechargeable"
    :aria-label="`${t('Wallet_BalanceLabel')} ${clubBalance} ${t('UIGuildFund_RechargeText')}`"
    @click="openRecharge"
  >
    <span class="club-balance__label">{{ t('Wallet_BalanceLabel') }}</span>
    <strong class="club-balance__amount">{{ clubBalance }}</strong>
    <span class="club-balance__plus" aria-hidden="true">+</span>
  </button>
  <div v-else-if="visible" class="club-balance">
    <span class="club-balance__label">{{ t('Wallet_BalanceLabel') }}</span>
    <strong class="club-balance__amount">{{ clubBalance }}</strong>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.club-balance {
  display: inline-flex;
  align-items: center;
  gap: 0.08rem;
  min-width: 0;
  max-width: 100%;
  padding: 0.08rem 0.14rem;
  border: 0;
  border-radius: 0.5rem;
  background: rgba(255, 255, 255, 0.3);
  color: #17191e;
  font: inherit;
  font-size: 0.24rem;
  white-space: nowrap;

  .club-balance__label {
    flex-shrink: 0;
  }

  .club-balance__amount {
    min-width: 0;
    overflow: hidden;
    font-size: 0.3rem;
    text-overflow: ellipsis;
  }

  @include version-d {
    background: transparent;
    padding: 0 0.06rem;
    color: #eeeef2;
    font-size: 0.295rem;

    .club-balance__amount {
      color: #eff5ff;
      font-size: 0.333rem;
    }
  }

  @include version-d-light {
    color: #33362d;

    .club-balance__amount {
      color: #333e51;
    }
  }
}

.club-balance--rechargeable {
  gap: 0.12rem;
  padding: 0.08rem 0.12rem 0.08rem 0.18rem;
  border-radius: 999px;
  background: rgba(255, 255, 255, 0.14);
  cursor: pointer;
  touch-action: manipulation;

  @include version-d-light {
    background: rgba(255, 255, 255, 0.78);
    box-shadow: 0 1px 4px rgba(23, 25, 30, 0.08);
  }
}

.club-balance__plus {
  flex-shrink: 0;
  width: 0.44rem;
  height: 0.44rem;
  border-radius: 50%;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: #2f8cff;
  color: #fff;
  font-size: 0.34rem;
  font-weight: 700;
  line-height: 1;
  box-shadow: 0 1px 3px rgba(47, 140, 255, 0.4);
}
</style>
