<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import { useTheme } from '@/composables/useTheme'
import { shouldShowCategoryTabs } from '@/features/casino/categories'
import hotDark from '@/assets/channelC/casino/hot-dark.webp'
import hotLight from '@/assets/channelC/casino/hot-light.webp'
import liveDark from '@/assets/channelC/casino/live-dark.webp'
import liveLight from '@/assets/channelC/casino/live-light.webp'
import slotsDark from '@/assets/channelC/casino/slots-dark.webp'
import slotsLight from '@/assets/channelC/casino/slots-light.webp'
import sportsDark from '@/assets/channelC/casino/sports-dark.webp'
import sportsLight from '@/assets/channelC/casino/sports-light.webp'
import fishingDark from '@/assets/channelC/casino/fishing-dark.webp'
import fishingLight from '@/assets/channelC/casino/fishing-light.webp'
import minigameDark from '@/assets/channelC/casino/minigame-dark.webp'
import minigameLight from '@/assets/channelC/casino/minigame-light.webp'
import matchIcon from '@/assets/channelC/casino/match.webp'

const props = defineProps<{
  active: string
  lobby?: boolean
  enabledCategories?: readonly string[]
}>()
defineEmits<{ select: [category: string] }>()
const { isDark } = useTheme()
const casino = [
  { key: 'hot', label: 'UICasino_TabHot', dark: hotDark, light: hotLight },
  { key: 'zhenren', label: 'UICasino_TabLive', dark: liveDark, light: liveLight },
  { key: 'dianzi', label: 'UICasino_TabSlots', dark: slotsDark, light: slotsLight },
  { key: 'tiyu', label: 'UICasino_TabSports', dark: sportsDark, light: sportsLight },
  { key: 'buyu', label: 'UICasino_TabFishing', dark: fishingDark, light: fishingLight },
  { key: 'minigame', label: 'UICasino_TabMinigames', dark: minigameDark, light: minigameLight },
]
const visibleCasino = computed(() => {
  if (!props.enabledCategories) return casino
  const allowed = new Set(props.enabledCategories)
  return casino.filter((item) => item.key === 'hot' || allowed.has(item.key))
})
const shortcuts = computed(() => {
  const list = visibleCasino.value
  return props.lobby
    ? [
        list[0]!,
        { key: 'mtt', label: 'UITabbarMatch', dark: matchIcon, light: matchIcon },
        ...list.slice(1),
      ]
    : list
})
const showShortcuts = computed(() => shouldShowCategoryTabs(shortcuts.value.map((item) => item.key)))
</script>

<template>
  <nav
    v-if="showShortcuts"
    class="c-casino-shortcuts"
    :class="{ 'c-casino-shortcuts--lobby': lobby }"
    :aria-label="t('UICasino_Title')"
  >
    <button
      v-for="item in shortcuts"
      :key="item.key"
      type="button"
      class="c-casino-shortcut"
      :class="[`c-casino-shortcut--${item.key}`, { 'is-active': item.key === active }]"
      :aria-pressed="item.key === active"
      @click="$emit('select', item.key)"
    >
      <span class="c-shortcut-icon" aria-hidden="true">
        <img :src="isDark ? item.dark : item.light" alt="" />
      </span>
      <span class="c-shortcut-label">
        <span v-fit-text="{ maxLines: 1 }">{{ t(item.label) }}</span>
      </span>
    </button>
  </nav>
</template>

<style scoped lang="scss">
@use 'sass:math';
@use '@/styles/mixins' as *;

@function px($value) {
  @return math.div($value, 39) * 1rem;
}

.c-casino-shortcuts {
  display: flex;
  align-items: center;
  justify-content: flex-start;
  gap: px(24.8);
  height: px(46.363);
  margin-bottom: 0.128rem;
  overflow-x: auto;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}
.c-casino-shortcuts--lobby {
  gap: px(14.9);
  margin: px(5.773) px(4) px(7.637) px(-4);

  .c-casino-shortcut--hot,
  .c-casino-shortcut--minigame {
    width: px(40.733);
  }
  .c-casino-shortcut--mtt,
  .c-casino-shortcut--zhenren,
  .c-casino-shortcut--tiyu,
  .c-casino-shortcut--buyu {
    width: px(41.064);
  }
  .c-casino-shortcut--dianzi {
    width: px(34.676);
  }
}
@media (min-width: 600px) {
  .c-casino-shortcuts {
    justify-content: center;
    gap: px(36);
  }
  .c-casino-shortcuts--lobby {
    margin-right: 0;
    margin-left: 0;
  }
}
.c-casino-shortcut {
  position: relative;
  display: flex;
  flex: none;
  flex-direction: column;
  align-items: center;
  justify-content: space-between;
  width: px(41);
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.c-shortcut-label {
  position: relative;
  z-index: 1;
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  width: auto;
  max-width: px(56);
  height: px(14);
  padding: 0 px(3.974);
  border: 0.331px solid transparent;
  border-radius: px(16.558);
  background: transparent;
  color: #fff;
  font-size: px(11);
  font-weight: 500;
  line-height: 1.2;
  text-align: center;
  transition:
    background-color 0.25s ease,
    border-color 0.25s ease,
    color 0.25s ease;

  @include theme-light-own {
    color: #000;
  }
  > span {
    display: block;
    width: auto;
    max-width: px(48);
    white-space: nowrap;
  }
}
.c-casino-shortcut::before {
  content: '';
  position: absolute;
  bottom: 0;
  left: 50%;
  width: px(25.948);
  height: px(14);
  border-radius: px(16.558);
  box-shadow:
    px(-0.331) px(-1.987) px(2.318) rgba(255, 255, 255, 0.85),
    px(-0.662) px(-8.61) px(4.305) rgba(255, 255, 255, 0.74),
    px(-1.656) px(-19.207) px(5.795) rgba(255, 255, 255, 0.44),
    px(-2.649) px(-34.11) px(6.789) rgba(255, 255, 255, 0.13);
  transform: translateX(-50%);
  opacity: 0;
  transition: opacity 0.3s ease;
  pointer-events: none;
}
.c-casino-shortcut.is-active::before {
  opacity: 1;
}
.c-casino-shortcut.is-active .c-shortcut-label {
  border-color: rgba(255, 255, 255, 0.5);
  background: #ff5708;
  color: #fff;

  @include theme-light-own {
    color: #fff;
  }
}
.c-shortcut-icon {
  position: relative;
  z-index: 2;
  display: block;
  flex: none;
  transition: transform 0.3s cubic-bezier(0.34, 1.56, 0.64, 1);

  img {
    position: absolute;
    display: block;
    max-width: none;
  }
}
.c-casino-shortcut.is-active .c-shortcut-icon {
  transform: scale(1.08);
}
.c-casino-shortcut:active .c-shortcut-icon {
  transform: scale(0.92);
}
.c-casino-shortcut--hot .c-shortcut-icon {
  width: px(28.873);
  height: px(38.077);
  margin-bottom: px(-6.012);

  img {
    top: 0;
    left: px(0.07);
    width: px(32.5);
    height: px(39);
  }
}
.c-casino-shortcut--zhenren .c-shortcut-icon {
  width: px(29.142);
  height: px(29.142);

  img {
    top: px(-0.542);
    left: px(-0.933);
    width: px(32.75);
    height: px(32.75);
  }
}
.c-casino-shortcut--dianzi .c-shortcut-icon {
  width: px(34.676);
  height: px(22.708);

  img {
    top: px(0.208);
    left: px(-1.275);
    width: px(53.75);
    height: px(42.5);
  }
}
.c-casino-shortcut--tiyu .c-shortcut-icon {
  width: px(28.368);
  height: px(28.368);

  img {
    top: px(-0.542);
    left: px(-1.287);
    width: px(42);
    height: px(47.5);
  }
}
.c-casino-shortcut--buyu .c-shortcut-icon {
  width: px(30.936);
  height: px(31.212);

  img {
    top: px(-0.542);
    left: px(-1.056);
    width: px(34.25);
    height: px(32.25);
  }
}
.c-casino-shortcut--minigame .c-shortcut-icon {
  width: px(35.798);
  height: px(28.68);

  img {
    top: px(-0.792);
    left: px(-0.735);
    width: px(40);
    height: px(36.75);
  }
}
.c-casino-shortcut--mtt .c-shortcut-icon {
  width: px(28.368);
  height: px(28.368);

  img {
    top: px(2);
    left: px(0.125);
    width: px(37.25);
    height: px(41.375);
  }
}
</style>
