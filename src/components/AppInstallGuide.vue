<script setup lang="ts">
import { computed } from 'vue'
import { Popup as VanPopup } from 'vant'
import 'vant/es/popup/style'
import { t } from '@/i18n'
import shortcutImage from '@/assets/images/install-guide/add-to-home.png'
import profileImage from '@/assets/images/install-guide/install-profile.png'
import chevronDown from '@/assets/images/install-guide/chevron-down.svg'
import appleIcon from '@/assets/images/install-guide/apple.svg'

const props = defineProps<{
  show: boolean
  mode: 'shortcut' | 'profile'
}>()
const emit = defineEmits<{ 'update:show': [show: boolean] }>()

const isProfile = computed(() => props.mode === 'profile')
const title = computed(() => t(isProfile.value ? 'UIInstallGuide_ProfileTitle' : 'UIInstallGuide_ShortcutTitle'))
const designHeight = computed(() => isProfile.value ? 546.078 : 510.698)
const stepKeys = computed(() => [1, 2, 3, 4].map(step =>
  `UIInstallGuide_${isProfile.value ? 'Profile' : 'Shortcut'}Step${step}`,
))

// 原稿中的操作示意与高亮共用一张原始素材，保留各图层的裁切和位置。
const slices = computed(() => isProfile.value
  ? [
      [31, 115, 147, 179], [198, 115, 146, 179],
      [31, 304, 147, 180], [198, 304, 146, 180],
      [25, 194, 158, 31], [192, 261, 159, 30],
      [24, 402, 162, 28], [290, 327, 61, 30],
    ]
  : [
      [24, 108, 157, 170], [193, 108, 158, 170],
      [24, 288, 157, 194], [193, 288, 158, 194],
      [295, 328, 61, 30],
    ])

function sliceStyle(slice: number[]): Record<string, string> {
  const [x = 0, y = 0, width = 1, height = 1] = slice
  return {
    left: `${x / 375 * 100}%`,
    top: `${y / designHeight.value * 100}%`,
    width: `${width / 375 * 100}%`,
    height: `${height / designHeight.value * 100}%`,
    backgroundImage: `url("${isProfile.value ? profileImage : shortcutImage}")`,
    backgroundSize: `${375 / width * 100}% ${designHeight.value / height * 100}%`,
    backgroundPosition: `${x / (375 - width) * 100}% ${y / (designHeight.value - height) * 100}%`,
  }
}

function close(): void {
  emit('update:show', false)
}
</script>

<template>
  <VanPopup
    :show="show"
    position="bottom"
    teleport="body"
    round
    close-on-popstate
    safe-area-inset-bottom
    class="app-install-guide"
    :aria-label="title"
    @update:show="emit('update:show', $event)"
    @keydown.esc="close"
  >
    <div
      class="app-install-guide__canvas"
      :class="{ 'app-install-guide__canvas--profile': isProfile }"
      :style="{ aspectRatio: `375 / ${designHeight}` }"
    >
      <button
        type="button"
        class="app-install-guide__close"
        :aria-label="t('UIBackDialog_ticketsbtnClose')"
        @click="close"
      >
        <img :src="chevronDown" alt="" />
      </button>
      <h2 class="app-install-guide__title">
        <img v-if="isProfile" :src="appleIcon" alt="" />
        <span>{{ title }}</span>
      </h2>
      <p v-if="isProfile" class="app-install-guide__hint">{{ t('UIInstallGuide_ProfileHint') }}</p>
      <div
        v-for="(slice, index) in slices"
        :key="`${mode}-${index}`"
        class="app-install-guide__slice"
        :style="sliceStyle(slice)"
        aria-hidden="true"
      ></div>
      <ol class="app-install-guide__instructions">
        <li v-for="key in stepKeys" :key="key">{{ t(key) }}</li>
      </ol>
    </div>
  </VanPopup>
</template>

<style scoped lang="scss">
.app-install-guide {
  left: 0;
  right: 0;
  width: min(100%, 440px);
  max-height: 90%;
  margin-inline: auto;
  background: #eaf2fc;
  color: #0b1d57;
  border-radius: 12px 12px 0 0;
  container-type: inline-size;
}

.app-install-guide__canvas {
  position: relative;
  width: 100%;
}

.app-install-guide__close {
  position: absolute;
  top: 0;
  left: 0;
  width: 100%;
  height: 40px;
  display: flex;
  justify-content: center;
  align-items: center;
  padding: 0;
  border: 0;
  background: transparent;
  cursor: pointer;
}

.app-install-guide__title {
  position: absolute;
  top: 11.06%;
  left: 3%;
  right: 3%;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  margin: 0;
  font-size: 15.7px;
  font-size: clamp(13px, 4.187cqw, 19px);
  font-weight: 700;
  line-height: 1.25;
  text-align: center;
}

.app-install-guide__canvas--profile .app-install-guide__title {
  top: 8.24%;
  font-size: 14px;
  font-size: clamp(12px, 3.733cqw, 17px);
}

.app-install-guide__hint {
  position: absolute;
  top: 13.55%;
  left: 3%;
  right: 3%;
  margin: 0;
  font-size: 15px;
  font-size: clamp(12px, 4cqw, 18px);
  line-height: 1.25;
  color: #465780;
  text-align: center;
}

.app-install-guide__slice {
  position: absolute;
  background-repeat: no-repeat;
}

.app-install-guide__instructions {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
