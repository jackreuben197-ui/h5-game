<script setup lang="ts">
import { computed } from 'vue'
import type { RoomRecord } from '@/api/models/roomcenter'
import { formatUC, getRoomPlayerCount, ROOM_ORIGIN_TYPE } from '@/utils/roomVisibility'
import { getRoomTimeText } from '@/features/channelC/pokerCard'
import { friendTableCreatorName, friendTableDisplayName, isExternalClubTable } from '@/features/friendsTable/presentation'
import { isRoomParticipated } from '@/utils/roomListSort'
import { useTheme } from '@/composables/useTheme'
import { getLocale, t } from '@/i18n'
import GameTypeBadge from './GameTypeBadge.vue'
import AppSvgIcon from '@/components/Icon/AppSvgIcon.vue'
import defaultAvatar from '@/assets/images/default_avatar.png'
import defaultClubLogo from '@/assets/images/club_default_logo.png'
import chips from '@/assets/icons/icon_chips.png'
import blindChips from '@/assets/officialB/friends/current/blind-chips.svg'

const props = defineProps<{ room: RoomRecord; scopeName: string; scopeAvatar: string; now: number; joining: boolean }>()
defineEmits<{ join: [room: RoomRecord] }>()
const { isLight } = useTheme()
const blinds = computed(() => `${formatUC(Number(props.room.sb) || 0)}/${formatUC(Number(props.room.bb) || Number(props.room.sb) * 2 || 0)}`)
const duration = computed(() => getRoomTimeText(props.room, props.now))
const seats = computed(() => `${getRoomPlayerCount(props.room)}/${Math.max(2, Number(props.room.seat_count) || 9)}`)
const isClub = computed(() => Number(props.room.origin_type) === ROOM_ORIGIN_TYPE.CLUB)
const fallbackAvatar = computed(() => isClub.value ? defaultClubLogo : defaultAvatar)
const ownerName = computed(() => props.scopeName.trim() || friendTableCreatorName(props.room))
const displayName = computed(() => friendTableDisplayName(props.room, creator => t('UICreaterTableDefaultName', creator)) || t('UIFriendsTable_CurrentTable'))
const showUnionCoin = computed(() => isExternalClubTable(props.room))
const participated = computed(() => isRoomParticipated(props.room))
const participatedLabel = computed(() => ({ cn: '玩过', zh: '玩過', en: 'Played', pt: 'Jogou' })[getLocale()])
const media = computed(() => Number(props.room.anti_cheat_type) === 3
  ? { icon: 'video' as const, label: 'UIRoom_RealVedio' }
  : Number(props.room.anti_cheat_type) === 2 ? { icon: 'microphone' as const, label: 'UIRoom_RealVoice' } : null)
function onAvatarError(event: Event): void {
  const image = event.target as HTMLImageElement
  if (image.getAttribute('src') !== fallbackAvatar.value) image.src = fallbackAvatar.value
}
</script>

<template>
  <button type="button" class="friend-table-row" :class="{ 'friend-table-row--light': isLight, 'friend-table-row--participated': participated }" :disabled="joining" :aria-label="displayName" @click="$emit('join', room)">
    <template v-if="isLight">
      <span class="light-table-header">
        <img class="light-table-avatar" :class="{ 'light-table-avatar--club': isClub }" :src="scopeAvatar || fallbackAvatar" alt="" @error="onAvatarError" />
        <span class="light-table-scope" :title="ownerName">{{ ownerName }}</span>
        <GameTypeBadge variant="label" :game-type="Number(room.game_type)" :poker-type="Number(room.poker_type)" />
      </span>
      <span class="friend-table-name">{{ displayName }}</span>
      <span class="light-table-metrics">
        <span class="light-table-pill light-table-blinds" :title="blinds">
          <span class="light-table-blind-icon"><img :src="blindChips" alt="" /></span>
          <span>{{ blinds }}</span>
        </span>
        <span class="light-table-pill light-table-duration" :title="duration">
          <AppSvgIcon name="clock" />
          <span>{{ duration }}</span>
          <img v-if="showUnionCoin" class="light-table-currency" :src="chips" alt="UC" />
        </span>
        <span class="light-table-seats"><span>{{ seats }}</span></span>
        <AppSvgIcon v-if="media" class="light-table-media" :name="media.icon" :title="t(media.label)" />
      </span>
      <span v-if="participated" class="light-table-participated"><span>{{ participatedLabel }}</span></span>
    </template>
    <template v-else>
      <GameTypeBadge class="friend-table-game" :game-type="Number(room.game_type)" :poker-type="Number(room.poker_type)" />
      <span class="friend-table-details">
        <span class="friend-table-summary">
          <span class="friend-table-owner">
            <img class="friend-table-avatar" :class="{ 'friend-table-avatar--club': isClub }" :src="scopeAvatar || fallbackAvatar" alt="" @error="onAvatarError" />
            <span class="friend-table-scope" :title="ownerName">{{ ownerName }}</span>
          </span>
          <span class="friend-table-blinds">{{ blinds }}</span>
        </span>
        <span class="friend-table-name">{{ displayName }}</span>
        <span class="friend-table-footer">
          <span class="friend-table-duration"><AppSvgIcon name="clock" />{{ duration }}</span>
          <img v-if="showUnionCoin" class="friend-table-currency" :src="chips" alt="UC" />
          <AppSvgIcon v-if="media" class="friend-table-media" :name="media.icon" :title="t(media.label)" />
          <span v-if="participated" class="friend-table-participated">{{ t('UIFriendsTable_Text3') }}</span>
        </span>
      </span>
      <span class="friend-table-seats"><AppSvgIcon name="room-users" />{{ seats }}</span>
    </template>
  </button>
</template>

<style scoped lang="scss">
.friend-table-row {
  position: relative;
  display: flex;
  align-items: center;
  gap: 0.24rem;
  width: 100%;
  min-height: 2.0451rem;
  padding: 0.238rem 0.462rem 0.238rem 1.913rem;
  border: 0;
  border-radius: 4.026rem;
  background: #ffffff26;
  color: #f9f9f9;
  font-family: inherit;
  font-size: 0.3733rem;
  font-weight: 600;
  line-height: 0.5333rem;
  text-align: left;
  cursor: pointer;
  &:disabled { opacity: 0.65; cursor: wait; }
}
.friend-table-game { position: absolute; left: -0.228rem; top: 50%; transform: translateY(-50%); }
.friend-table-game :deep(.type-card-title) { font-size: 0.2667rem; font-weight: 700; line-height: 0.3733rem; }
.friend-table-details { display: flex; flex: 1; flex-direction: column; gap: 0.1067rem; min-width: 0; }
.friend-table-summary { display: flex; align-items: center; justify-content: space-between; gap: 0.1333rem; min-width: 0; font-weight: 700; }
.friend-table-owner { display: flex; flex: 1; align-items: center; gap: 0.16rem; min-width: 0; }
.friend-table-avatar { flex: none; width: 0.7467rem; height: 0.7467rem; border-radius: 50%; object-fit: cover; }
.friend-table-avatar--club { border-radius: 0.16rem; }
.friend-table-blinds { flex: none; }
.friend-table-scope, .friend-table-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.friend-table-name { font-size: 0.4rem; font-weight: 700; line-height: 0.56rem; }
.friend-table-duration { display: flex; align-items: center; gap: 0.141rem; letter-spacing: 0.0139rem; :deep(svg) { width: 0.3824rem; height: 0.3824rem; } }
.friend-table-footer { display: flex; flex-wrap: wrap; align-items: center; gap: 0.12rem; }
.friend-table-currency, .friend-table-media { flex: none; width: 0.395rem; height: 0.395rem; object-fit: contain; }
.friend-table-participated { padding: 0.053rem 0.16rem; border-radius: 0.5rem; background: #0000003d; font-size: 0.2933rem; font-weight: 700; line-height: 1.4; }
.friend-table-seats { display: flex; flex: none; align-items: center; justify-content: center; gap: 0.0805rem; min-width: 1.263rem; border-radius: 3.22rem; background: #8d8d8d0d; font-size: 0.3733rem; font-weight: 700; line-height: 0.5333rem; :deep(svg) { width: 0.4533rem; height: 0.3173rem; } }
.friend-table-row--light {
  flex-direction: column;
  align-items: stretch;
  gap: 0;
  min-height: 2.6933rem;
  padding: 0.2933rem 0.2667rem;
  overflow: hidden;
  border-radius: 0.2933rem;
  background: #fff;
  color: #17191b;
  .friend-table-name { margin-top: 0.16rem; }
}
.light-table-header { display: flex; align-items: center; gap: 0.16rem; min-width: 0; min-height: 0.7467rem; }
.light-table-avatar { flex: none; width: 0.7467rem; height: 0.7467rem; border-radius: 50%; object-fit: cover; }
.light-table-avatar--club { border-radius: 0.16rem; }
.light-table-scope { flex: 1; min-width: 0; overflow: hidden; font-weight: 700; text-overflow: ellipsis; white-space: nowrap; }
.light-table-metrics { display: flex; align-items: center; gap: 0.1867rem; min-width: 0; margin-top: 0.1867rem; color: #24282d; }
.friend-table-row--participated .light-table-metrics { padding-right: 0.64rem; }
.light-table-pill {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.08rem;
  min-width: 0;
  height: 0.72rem;
  padding: 0 0.1867rem 0 0.16rem;
  border-radius: 0.3733rem;
  background: #f8f8f8;
  white-space: nowrap;
  > span { overflow: hidden; text-overflow: ellipsis; }
  > img, :deep(svg) { flex: none; width: 0.3733rem; height: 0.3733rem; object-fit: contain; color: #555a60; }
}
.light-table-blinds { flex: 0 1 auto; min-width: 1.5467rem; }
.light-table-blind-icon { display: grid; flex: none; place-items: center; width: 0.3733rem; height: 0.3733rem; > img { width: 0.2987rem; height: 0.3089rem; } }
.light-table-duration { flex: 0 1 auto; .light-table-currency { height: 0.4rem; } }
.light-table-seats {
  display: flex;
  flex: none;
  align-items: center;
  justify-content: center;
  min-width: 1.12rem;
  height: 0.72rem;
  padding: 0.08rem 0.1067rem;
  border-radius: 0.3733rem;
  background: #d6ecff;
  color: #202624;
  > span { min-width: 0.9067rem; padding: 0.0533rem 0.1067rem; border-radius: 0.2933rem; background: #fff; text-align: center; white-space: nowrap; }
}
.light-table-media { flex: none; width: 0.3947rem; height: 0.3947rem; color: #555a60; }
.light-table-participated {
  position: absolute;
  right: 0;
  bottom: 0;
  width: 1.2533rem;
  height: 1.2533rem;
  background: #edf6ff;
  clip-path: polygon(100% 0, 100% 100%, 0 100%);
  pointer-events: none;
  > span {
    position: absolute;
    right: 0.0267rem;
    bottom: 0.2667rem;
    transform: rotate(-45deg);
    color: #1762af;
    font-size: 0.2933rem;
    font-weight: 700;
    line-height: 0.4rem;
    white-space: nowrap;
  }
}
</style>
