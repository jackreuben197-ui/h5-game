<script setup lang="ts">
import { computed } from 'vue'
import { useChannelClubAccess } from '@/composables/useChannelClubAccess'
import { useGameStore } from '@/stores/game'
import { t } from '@/i18n'
import chipIcon from '@/assets/icons/icon_chip_red.png'

const game = useGameStore()
const { isChannelPackage, clubBalance } = useChannelClubAccess()

const balanceFormatter = new Intl.NumberFormat('en-US', {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
})
const balanceText = computed(() => balanceFormatter.format(clubBalance.value))
</script>

<template>
  <div v-if="isChannelPackage && game.isRealUser" class="club-balance">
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

  @include version-d {
    background: transparent;
    padding: 0 0.06rem;
    color: #eeeef2;
    font-size: 0.295rem;

    strong {
      color: #eff5ff;
      font-size: 0.333rem;
    }
  }

  @include version-d-light {
    color: #33362d;

    strong {
      color: #333e51;
    }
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
</style>
