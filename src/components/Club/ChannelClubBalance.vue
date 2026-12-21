<script setup lang="ts">
import { useChannelClubAccess } from '@/composables/useChannelClubAccess'
import { useGameStore } from '@/stores/game'
import { t } from '@/i18n'

const game = useGameStore()
const { isChannelPackage, clubBalance } = useChannelClubAccess()
</script>

<template>
  <div v-if="isChannelPackage && game.isRealUser" class="club-balance">
    <span>{{ t('Wallet_BalanceLabel') }}</span>
    <strong>{{ clubBalance }}</strong>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.club-balance {
  display: flex;
  align-items: center;
  gap: 0.08rem;
  min-width: 0;
  padding: 0.08rem 0.14rem;
  border-radius: 0.5rem;
  background: rgba(255, 255, 255, 0.3);
  color: #17191e;
  font-size: 0.24rem;
  white-space: nowrap;

  strong {
    overflow: hidden;
    font-size: 0.3rem;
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
</style>
