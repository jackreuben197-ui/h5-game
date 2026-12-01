<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import NumericKeypad from '@/components/KeyBoard/NumericKeypad.vue'
import { useFriendTableEntry, FRIEND_INVITE_CODE_LENGTH } from '@/composables/useFriendTableEntry'
import { useTheme } from '@/composables/useTheme'
import illustration from '@/assets/officialB/friends/entries/invite-art.webp'
import closeDark from '@/assets/officialB/friends/entries/close-dark.svg'
import closeLight from '@/assets/officialB/friends/entries/close-light.svg'
import { t } from '@/i18n'

const show = defineModel<boolean>('show', { default: false })
const code = ref('')
const { joinLoading, joinByInvitationCode } = useFriendTableEntry()
const { isLight } = useTheme()
const closeIcon = computed(() => isLight.value ? closeLight : closeDark)
watch(show, (open) => { if (open) code.value = '' })

async function submit(): Promise<void> {
  if (await joinByInvitationCode(code.value)) show.value = false
}
</script>

<template>
  <NumericKeypad
    :open="show"
    variant="friend-invite"
    :title="t('UIFriendsTable_JoinTableGame')"
    :min="0"
    :max="9999999"
    :max-length="FRIEND_INVITE_CODE_LENGTH"
    :initial-value="code"
    :allow-leading-zero="true"
    :busy="joinLoading"
    :confirm-disabled="code.length !== FRIEND_INVITE_CODE_LENGTH"
    :confirm-text="t('UIClub_RoomJoin')"
    @key-press="code = $event.value"
    @close="show = false"
    @submit="submit"
  >
    <template #header="{ value, close }">
      <div class="friend-invite-header">
        <span v-if="isLight" class="friend-invite-watermark" aria-hidden="true">JOIN IN</span>
        <h2 class="friend-invite-title">{{ t('UIFriendsTable_JoinTableGame') }}</h2>
        <button type="button" class="friend-invite-close" :disabled="joinLoading" :aria-label="t('UISwitchClose')" @click="close">
          <img :src="closeIcon" alt="" />
        </button>
        <img class="friend-invite-art" :src="illustration" alt="" />
        <div class="friend-invite-digits" :aria-label="t('UIOfficialB_InviteCodeHint')" aria-live="polite">
          <span v-for="index in FRIEND_INVITE_CODE_LENGTH" :key="index">{{ value[index - 1] || '' }}</span>
        </div>
        <p class="friend-invite-hint">{{ t('UIOfficialB_InviteCodeHint') }}</p>
      </div>
    </template>
  </NumericKeypad>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.friend-invite-header {
  position: relative;
  height: 7.1467rem;
  overflow: hidden;
  color: #fff;
  @include theme-light-own {
    color: #16222e;
    &::before {
      content: '';
      position: absolute;
      inset: 0 0 auto;
      height: 4.72rem;
      background: linear-gradient(180deg, #d2fffe 0%, #ecffff 56%, #fdfffe 86%, #fff 100%);
    }
  }
}
.friend-invite-watermark {
  position: absolute;
  left: -0.1067rem;
  top: -0.32rem;
  background: linear-gradient(180deg, rgba(79, 220, 195, 0.19) 0%, rgba(79, 220, 195, 0.14) 40%, rgba(79, 220, 195, 0) 92%);
  -webkit-background-clip: text;
  background-clip: text;
  color: transparent;
  font-family: 'Roboto Condensed', 'Arial Narrow', sans-serif;
  font-size: 3.3067rem;
  font-stretch: condensed;
  font-weight: 700;
  line-height: normal;
  white-space: nowrap;
  pointer-events: none;
}
.friend-invite-title {
  position: absolute;
  left: 0.5067rem;
  top: 0.3733rem;
  max-width: calc(100% - 2.2rem);
  margin: 0;
  overflow: hidden;
  font-size: 0.56rem;
  font-weight: 700;
  line-height: 0.6667rem;
  text-overflow: ellipsis;
  white-space: nowrap;
  @include theme-light-own { left: 0.5333rem; top: 0.4rem; }
}
.friend-invite-close {
  position: absolute;
  right: 0.4533rem;
  top: 0.3467rem;
  display: grid;
  place-items: center;
  width: 0.8533rem;
  height: 0.8533rem;
  padding: 0;
  border: 0;
  border-radius: 50%;
  background: rgba(255, 255, 255, 0.14);
  cursor: pointer;
  img { width: 0.5867rem; height: 0.5867rem; }
  @include theme-light-own { right: 0.4267rem; top: 0.3733rem; background: #f9f9f9; }
}
.friend-invite-art {
  position: absolute;
  left: 50%;
  top: 1.5733rem;
  width: 2.56rem;
  height: 2.5333rem;
  transform: translateX(-50%);
  object-fit: cover;
  pointer-events: none;
  @include theme-light-own { top: 1.952rem; }
}
.friend-invite-digits {
  position: absolute;
  left: 0.4rem;
  right: 0.4rem;
  top: 4.6667rem;
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 0.1867rem;
  @include theme-light-own { left: 0.4267rem; right: 0.4267rem; top: 4.6933rem; }
  span {
    display: grid;
    place-items: center;
    height: 1.5733rem;
    border: 0.75px solid rgba(255, 255, 255, 0.3);
    border-radius: 0.2667rem;
    background:
      linear-gradient(95.02deg, rgba(255, 255, 255, 0.1) 21.106%, rgba(230, 230, 230, 0.1) 71.429%),
      rgba(255, 255, 255, 0.075);
    backdrop-filter: blur(0.5px);
    -webkit-backdrop-filter: blur(0.5px);
    font-size: 0.64rem;
    font-weight: 500;
    @include theme-light-own {
      border: 1px solid #d9d9d9;
      background: #fff;
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
      color: #19232e;
    }
  }
}
.friend-invite-hint {
  position: absolute;
  left: 0.4267rem;
  right: 0.4267rem;
  top: 6.5067rem;
  margin: 0;
  overflow: hidden;
  color: rgba(255, 255, 255, 0.82);
  font-size: 0.3467rem;
  font-weight: 500;
  line-height: 0.4267rem;
  text-align: center;
  text-overflow: ellipsis;
  white-space: nowrap;
  @include theme-light-own { top: 6.5333rem; color: #7e8280; }
}
</style>
