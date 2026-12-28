<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import inviteShareDark from '@/assets/channelC/invite-share-dark.webp'
import inviteShareLight from '@/assets/channelC/invite-share-light.webp'
import AppSvgIcon from '@/components/Icon/AppSvgIcon.vue'
import { useChannelClubAccess } from '@/composables/useChannelClubAccess'
import { t } from '@/i18n'
import { requireRealUser } from '@/session/realUserGate'
import { useUserInfoStore } from '@/stores/userInfo'
import { showGameToast } from '@/components/Toast'
import { theme } from '@/utils/theme'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ icon?: string; inline?: boolean }>()

const ClubInviteShareDialog = defineAsyncComponent(() => import('./ClubInviteShareDialog.vue'))
const user = useUserInfoStore()
const { isChannelPackage, joinedClub } = useChannelClubAccess()
const club = computed(() => joinedClub.value || user.channelDefaultClub)
const showInvite = ref(false)
const iconSrc = computed(() => {
  if (props.icon) return props.icon
  if (!props.inline) return ''
  return theme.value === 'light' ? inviteShareLight : inviteShareDark
})

function openInvite(): void {
  if (!requireRealUser(openInvite)) return
  if (!club.value?.club_id) {
    showGameToast(t('UIClub_CurrentClubNo'))
    return
  }
  showInvite.value = true
}
</script>

<template>
  <button
    v-if="isChannelPackage"
    v-partner-feature="'invite'"
    v-bind="$attrs"
    class="club-invite-button"
    :class="{ 'club-invite-button--inline': props.inline }"
    type="button"
    @click="openInvite"
  >
    <span v-if="iconSrc" class="club-invite-button__image" aria-hidden="true">
      <img :src="iconSrc" alt="" />
    </span>
    <AppSvgIcon v-else name="share" class="club-invite-button__icon" />
    <span>{{ t('UIClub_Invite') }}</span>
  </button>
  <ClubInviteShareDialog v-if="showInvite" v-model:show="showInvite" :club="club" />
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.club-invite-button {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: var(--club-invite-justify, center);
  flex-shrink: 0;
  gap: var(--club-invite-gap, 0.08rem);
  min-width: 1rem;
  max-width: 1.6rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--club-invite-color, #fff);
  font: inherit;
  font-size: var(--club-invite-font-size, 0.26rem);
  line-height: 1.4;
  cursor: pointer;

  @include theme-light {
    color: #000c;
  }

  > span:last-child {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    max-width: 100%;
    height: var(--club-invite-label-height, auto);
    overflow: hidden;
    overflow-wrap: anywhere;
    text-align: center;
  }
}

.club-invite-button--inline {
  --club-invite-icon-size: 0.58rem;
  flex-direction: row;
  gap: 0.06rem;
  min-width: 0;
  max-width: none;
  color: #f9f9f9;
  font-size: 0.28rem;
  line-height: 1;
  white-space: nowrap;

  @include theme-light-own {
    color: #000;
  }

  > span:last-child {
    display: block;
  }
}

.club-invite-button__image {
  display: block;
  flex-shrink: 0;
  width: var(--club-invite-icon-size, 0.7rem);
  height: var(--club-invite-icon-size, 0.7rem);

  img {
    display: block;
    width: 100%;
    height: 100%;
  }
}

.club-invite-button__icon {
  flex-shrink: 0;
  width: var(--club-invite-icon-size, 0.7rem);
  height: var(--club-invite-icon-size, 0.7rem);
  color: #42d9aa;
}
</style>
