<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import nlh from '@/assets/icons/game_type_badge_nlh.webp'
import plo from '@/assets/icons/game_type_badge_plo.webp'
import shortDeck from '@/assets/icons/game_type_badge_short.webp'

const props = withDefaults(defineProps<{ gameType: number; pokerType: number; variant?: 'icon' | 'label' }>(), { variant: 'icon' })
const kind = computed(() => props.pokerType === 2 ? 'short' : props.gameType >= 1 && props.gameType <= 3 ? 'plo' : 'nlh')
const icon = computed(() => ({ nlh, plo, short: shortDeck })[kind.value])
const nlhKey = computed(() => props.variant === 'icon' ? 'UIClub_Text19' : 'adaptation10022')
const label = computed(() => props.gameType === 6 && kind.value !== 'short' ? t('Mahjong_Name') : t({ nlh: nlhKey.value, plo: 'adaptation10009', short: 'PokerType_2' }[kind.value]))
</script>

<template>
  <div class="game-type-badge" :class="{ 'game-type-badge--label': variant === 'label' }">
    <img v-if="variant === 'icon'" class="type-card-art" :src="icon" alt="" />
    <span v-if="variant === 'icon'" v-fit-text="{ maxLines: 1, minScale: 0.7 }" class="type-card-title">{{ label }}</span>
    <span v-else class="type-card-title">{{ label }}</span>
  </div>
</template>

<style scoped lang="scss">
.game-type-badge { position: relative; flex: none; width: 1.54rem; height: 1.71rem; }
.type-card-art {
  display: block;
  width: 100%;
  height: 100%;
  pointer-events: none;
  user-select: none;
}
.type-card-title {
  position: absolute;
  top: 1.27rem;
  left: 0.04rem;
  right: 0.04rem;
  overflow: hidden;
  color: #fff;
  font-size: 0.244rem;
  font-weight: 510;
  line-height: 1.2;
  text-align: center;
  text-shadow: 0 0.032rem 0.4rem rgba(0, 0, 0, 0.6);
  white-space: nowrap;
}
.game-type-badge--label {
  display: flex;
  align-items: center;
  justify-content: center;
  width: auto;
  min-width: 0.9333rem;
  height: 0.5067rem;
  padding-inline: 0.1867rem;
  border: 1px solid #d2e9e2;
  border-radius: 0.2667rem;
  background: #f9fefc;
  .type-card-title {
    position: static;
    overflow: visible;
    color: #39ae96;
    font-family: inherit;
    font-size: 0.272rem;
    font-weight: 500;
    line-height: 0.3733rem;
    text-shadow: none;
  }
}
</style>
