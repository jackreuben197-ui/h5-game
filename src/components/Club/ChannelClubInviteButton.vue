<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import AppSvgIcon from '@/components/Icon/AppSvgIcon.vue'
import { useChannelClubAccess } from '@/composables/useChannelClubAccess'
import { t } from '@/i18n'
import { requireRealUser } from '@/session/realUserGate'
import { useUserInfoStore } from '@/stores/userInfo'
import { showGameToast } from '@/components/Toast'

defineOptions({ inheritAttrs: false })

const ClubInviteShareDialog = defineAsyncComponent(() => import('./ClubInviteShareDialog.vue'))
const user = useUserInfoStore()
const { isChannelPackage, joinedClub } = useChannelClubAccess()
const club = computed(() => joinedClub.value || user.channelDefaultClub)
const showInvite = ref(false)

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
    v-partner-feature="'invite'"
    v-if="isChannelPackage"
    v-bind="$attrs"
    class="club-invite-button"
    type="button"
    @click="openInvite"
  >
    <AppSvgIcon name="share" class="club-invite-button__icon" />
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

  > span {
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

.club-invite-button__icon {
  flex-shrink: 0;
  width: var(--club-invite-icon-size, 0.7rem);
  height: var(--club-invite-icon-size, 0.7rem);
  color: #42d9aa;
}
</style>
