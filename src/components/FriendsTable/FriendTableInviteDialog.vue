<script setup lang="ts">
import { ref, watch } from 'vue'
import NumericKeypad from '@/components/KeyBoard/NumericKeypad.vue'
import { Icon as VanIcon } from 'vant'
import { useFriendTableEntry, FRIEND_INVITE_CODE_LENGTH } from '@/composables/useFriendTableEntry'
import illustration from '@/assets/officialB/friends/invite.png'
import { t } from '@/i18n'

const show = defineModel<boolean>('show', { default: false })
const code = ref('')
const { joinLoading, joinByInvitationCode } = useFriendTableEntry()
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
        <div class="friend-invite-title">
          <h2>{{ t('UIFriendsTable_JoinTableGame') }}</h2>
          <button type="button" :disabled="joinLoading" :aria-label="t('UISwitchClose')" @click="close">
            <VanIcon name="cross" />
          </button>
        </div>
        <div class="friend-invite-art"><img :src="illustration" alt="" /></div>
        <div class="friend-invite-digits" :aria-label="t('UIOfficialB_InviteCodeHint')" aria-live="polite">
          <span v-for="index in FRIEND_INVITE_CODE_LENGTH" :key="index">{{ value[index - 1] || '' }}</span>
        </div>
        <p>{{ t('UIOfficialB_InviteCodeHint') }}</p>
      </div>
    </template>
  </NumericKeypad>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.friend-invite-header { color: var(--c-text); }
.friend-invite-title {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 0.1rem 0 0.2rem;
  h2 { margin: 0; font-size: 0.56rem; line-height: 0.8rem; font-weight: 700; }
  button {
    display: grid;
    place-items: center;
    width: 0.85rem;
    height: 0.85rem;
    padding: 0.18rem;
    border: 0;
    border-radius: 50%;
    background: #ffffff29;
    color: inherit;
    font-size: 0.53rem;
  }
}
.friend-invite-art {
  position: relative;
  width: 3.893rem;
  height: 3.569rem;
  margin: -0.03rem auto 0;
  img {
    position: absolute;
    width: 4.32rem;
    height: 4rem;
    top: -0.213rem;
    left: 50%;
    transform: translateX(-50%);
    object-fit: contain;
  }
}
.friend-invite-digits {
  display: grid;
  grid-template-columns: repeat(7, minmax(0, 1fr));
  gap: 0.187rem;
  margin: 0 0.107rem;
  span {
    display: grid;
    place-items: center;
    height: 1.573rem;
    border: 1px solid #ffffff70;
    border-radius: 0.24rem;
    background: #ffffff16;
    box-shadow: inset 0 0 0.15rem #ffffff17;
    font-size: 0.64rem;
    @include theme-light {
      border-color: #00000040;
      background: #00000006;
      box-shadow: inset 0 0 0.15rem #0000000d;
    }
  }
}
.friend-invite-header p { margin: 0.267rem 0 0; text-align: center; font-size: 0.347rem; line-height: 0.427rem; opacity: 0.82; }

.friend-invite-header {
  @include theme-light {
    // 浅色稿上半部为独立的 268px 白底面板，渐变仅覆盖顶部 158px。
    position: relative;
    isolation: isolate;
    padding: calc(14 * var(--friend-invite-unit)) calc(16 * var(--friend-invite-unit)) calc(7 * var(--friend-invite-unit));
    background: linear-gradient(#d7ebff, #fff) top / 100% calc(158 * var(--friend-invite-unit)) no-repeat #fff;
    color: #19232c;

    &::before {
      content: '';
      position: absolute;
      z-index: -1;
      top: calc(15 * var(--friend-invite-unit));
      left: calc(3 * var(--friend-invite-unit));
      width: calc(368 * var(--friend-invite-unit));
      height: calc(90 * var(--friend-invite-unit));
      background: url('@/assets/officialB/friends/invite-wordmark-light.svg') center / contain no-repeat;
      mask-image: linear-gradient(#000, transparent);
      pointer-events: none;
    }

    .friend-invite-title {
      height: calc(32 * var(--friend-invite-unit));
      padding: 0 0 0 calc(4 * var(--friend-invite-unit));
      gap: calc(8 * var(--friend-invite-unit));
      h2 { min-width: 0; font-size: calc(20 * var(--friend-invite-unit)); line-height: calc(28 * var(--friend-invite-unit)); }
      button {
        flex: none;
        width: calc(32 * var(--friend-invite-unit));
        height: calc(32 * var(--friend-invite-unit));
        padding: calc(6 * var(--friend-invite-unit));
        background: #f5f8fc;
        font-size: calc(24 * var(--friend-invite-unit));
      }
    }
    .friend-invite-art {
      width: calc(146 * var(--friend-invite-unit));
      height: calc(130 * var(--friend-invite-unit));
      margin: 0 auto;
      img { top: calc(-8 * var(--friend-invite-unit)); width: calc(162 * var(--friend-invite-unit)); height: calc(150 * var(--friend-invite-unit)); }
    }
    .friend-invite-digits {
      gap: calc(7 * var(--friend-invite-unit));
      margin: 0;
      span {
        height: calc(59 * var(--friend-invite-unit));
        border-color: #cfd5dd;
        border-radius: calc(10 * var(--friend-invite-unit));
        background: #fff;
        box-shadow: none;
        font-size: calc(24 * var(--friend-invite-unit));
        font-weight: 700;
      }
    }
    p { margin-top: calc(10 * var(--friend-invite-unit)); color: #697784; font-size: calc(13 * var(--friend-invite-unit)); font-weight: 500; line-height: calc(16 * var(--friend-invite-unit)); opacity: 1; }
  }
}
</style>
