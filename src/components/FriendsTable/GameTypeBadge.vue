<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import nlh from '@/assets/icons/game_type_nlh.svg'
import plo from '@/assets/icons/game_type_plo.svg'
import shortDeck from '@/assets/icons/game_type_6+.svg'

const props = withDefaults(defineProps<{ gameType: number; pokerType: number; variant?: 'icon' | 'label' }>(), { variant: 'icon' })
const kind = computed(() => props.pokerType === 2 ? 'short' : props.gameType >= 1 && props.gameType <= 3 ? 'plo' : 'nlh')
const icon = computed(() => ({ nlh, plo, short: shortDeck })[kind.value])
const label = computed(() => props.gameType === 6 ? t('Mahjong_Name') : t({ nlh: 'adaptation10022', plo: 'adaptation10009', short: 'PokerType_2' }[kind.value]))
</script>

<template>
  <div class="game-type-badge" :class="{ 'game-type-badge--label': variant === 'label' }">
    <div v-if="variant === 'icon'" class="type-card"><img class="type-card-icon" :src="icon" alt="" /></div>
    <span class="type-card-title">{{ label }}</span>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.game-type-badge { position: relative; flex: none; width: 1.54rem; height: 1.71rem; }
.type-card {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 100%;
  overflow: hidden;
  border: 0.5px solid #fff;
  border-radius: 0.44rem;
  background: #ffffff4d;
  backdrop-filter: blur(10px);
  @include theme-light-own {
    background: #fff;
    border-color: #ffffffc7;
    box-shadow: 0 0.027rem 0.4rem #00000040;
  }
}
.type-card-icon { width: 100%; height: 100%; object-fit: contain; }
.type-card-title {
  position: absolute;
  bottom: 0.15rem;
  left: 50%;
  transform: translateX(-50%);
  padding: 0.05rem 0.15rem;
  border-radius: 3rem;
  background: #09090930;
  color: #fff;
  font: 590 0.21rem 'SF Pro', sans-serif;
  text-shadow: 0 2px 4px #00000040;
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
    transform: none;
    padding: 0;
    background: transparent;
    color: #39ae96;
    font-family: inherit;
    font-size: 0.272rem;
    font-weight: 500;
    line-height: 0.3733rem;
    text-shadow: none;
  }
}
</style>
