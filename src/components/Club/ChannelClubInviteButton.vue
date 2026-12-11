<script setup lang="ts">
import { computed, defineAsyncComponent, ref } from 'vue'
import AppSvgIcon from '@/components/Icon/AppSvgIcon.vue'
import { useChannelClubAccess } from '@/composables/useChannelClubAccess'
import { t } from '@/i18n'
import { requireRealUser } from '@/session/realUserGate'
import { useUserInfoStore } from '@/stores/userInfo'
import { showGameToast } from '@/components/Toast'

defineOptions({ inheritAttrs: false })
const props = defineProps<{ icon?: string }>()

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
  <button v-if="isChannelPackage" v-bind="$attrs" class="club-invite-button" type="button" @click="openInvite">
    <span v-if="props.icon" class="club-invite-button__image" aria-hidden="true">
      <img :src="props.icon" alt="" />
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
  justify-content: center;
  flex-shrink: 0;
  gap: 0.08rem;
  min-width: 1rem;
  max-width: 1.6rem;
  padding: 0;
  border: 0;
  background: transparent;
  color: var(--club-invite-color, #fff);
  font: inherit;
  font-size: 0.26rem;
  line-height: 1.4;
  cursor: pointer;

  @include theme-light { color: #000c; }

  > span:last-child {
    display: -webkit-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    max-width: 100%;
    overflow: hidden;
    overflow-wrap: anywhere;
    text-align: center;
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
  width: var(--club-invite-icon-size, 0.7rem);
  height: var(--club-invite-icon-size, 0.7rem);
  color: #42d9aa;
}
</style>
