<script setup lang="ts">
import { computed } from 'vue'
import { useRouter } from 'vue-router'
import { useChannelClubAccess } from '@/composables/useChannelClubAccess'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { handlePartnerFeatureAction } from '@/session/partnerFeatures'
import { useGameStore } from '@/stores/game'
import { t } from '@/i18n'
import chipIcon from '@/assets/icons/icon_chip_red.png'

const router = useRouter()
const game = useGameStore()
const { isChannelPackage, clubBalance } = useChannelClubAccess()

const balanceFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const balanceText = computed(() => balanceFormatter.format(clubBalance.value))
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
    :aria-label="`${t('Wallet_BalanceLabel')} ${balanceText} ${t('UIGuildFund_RechargeText')}`"
    @click="openRecharge"
  >
    <span class="club-balance__label">
      <img :src="chipIcon" alt="" aria-hidden="true" />
      <span>{{ t('Wallet_BalanceLabel') }}</span>
    </span>
    <strong class="club-balance__amount">{{ balanceText }}</strong>
    <span class="club-balance__plus" aria-hidden="true"></span>
  </button>
  <div v-else-if="visible" class="club-balance">
    <span class="club-balance__label">
      <img :src="chipIcon" alt="" aria-hidden="true" />
      <span>{{ t('Wallet_BalanceLabel') }}</span>
    </span>
    <strong class="club-balance__amount">{{ balanceText }}</strong>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.club-balance {
  display: flex;
  flex-direction: column;
  justify-content: center;
  gap: 0.027rem;
  min-width: 0;
  height: 0.907rem;
  padding: 0.08rem 0.16rem;
  border-radius: 0.213rem;
  background: rgba(20, 26, 33, 0.84);
  color: #fff;
  white-space: nowrap;

  @include theme-light-own {
    background: #fff;
    color: rgba(0, 0, 0, 0.85);
  }
}

.club-balance__label {
  display: flex;
  align-items: center;
  gap: 0.107rem;
  min-width: 0;
  color: rgba(255, 255, 255, 0.78);
  font-size: 0.267rem;
  font-weight: 500;
  line-height: 0.32rem;

  @include theme-light-own {
    color: rgba(0, 0, 0, 0.55);
  }

  img {
    flex: none;
    width: 0.305rem;
    height: 0.305rem;
    object-fit: contain;
  }

  span {
    overflow: hidden;
    text-overflow: ellipsis;
  }
}

.club-balance__amount {
  overflow: hidden;
  font-size: 0.32rem;
  font-weight: 600;
  line-height: 1.2;
  font-variant-numeric: tabular-nums;
  text-overflow: ellipsis;
}

.club-balance {
  @include version-d {
    flex-direction: row;
    align-items: baseline;
    gap: 0.1rem;
    height: auto;
    padding: 0;
    border-radius: 0;
    background: transparent;
    color: #eeeef2;
  }

  @include version-d-light {
    background: transparent;
    color: #33362d;
  }
}

.club-balance__label {
  @include version-d {
    gap: 0;
    color: #eeeef2;
    font-size: 0.295rem;
    font-weight: 500;
    line-height: normal;

    img {
      display: none;
    }

    &::after {
      content: ':';
    }
  }

  @include version-d-light {
    color: #33362d;
  }
}

html[data-channel-version='d'][data-locale='cn'],
html[data-channel-version='d'][data-locale='zh'],
html[data-channel-version='d'][data-locale='ja'] {
  .club-balance {
    gap: 0;
  }

  .club-balance__label::after {
    content: '：';
  }
}

.club-balance__amount {
  @include version-d {
    color: #9aff00;
    font-size: 0.333rem;
    font-weight: 700;
    line-height: normal;
  }

  @include version-d-light {
    color: #487a00;
  }
}

.club-balance--rechargeable {
  border: 0;
  font-family: inherit;
  cursor: pointer;
  touch-action: manipulation;

  @include version-d {
    display: flex;
    align-items: center;
    height: 0.82rem;
    padding: 0 0.15rem 0 0.22rem;
    border-radius: 0.41rem;
    background: rgba(255, 255, 255, 0.09);
    box-shadow: inset 0 0 0 0.5px rgba(255, 255, 255, 0.22);
  }

  @include version-d-light {
    background: rgba(255, 255, 255, 0.86);
    box-shadow: 0 0 0 0.5px rgba(0, 0, 0, 0.07);
  }

  .club-balance__amount {
    @include version-d {
      min-width: 0;
      color: #7dff14;
    }

    @include version-d-light {
      color: #2f7d00;
    }
  }
}

.club-balance__plus {
  position: relative;
  flex: none;
  width: 0.44rem;
  height: 0.44rem;
  margin-left: 0.12rem;
  border-radius: 50%;
  background: #7dff14;

  &::before,
  &::after {
    content: '';
    position: absolute;
    top: 50%;
    left: 50%;
    width: 0.2rem;
    height: 0.04rem;
    border-radius: 0.02rem;
    background: #0b1402;
    transform: translate(-50%, -50%);
  }

  &::after {
    transform: translate(-50%, -50%) rotate(90deg);
  }
}
</style>
