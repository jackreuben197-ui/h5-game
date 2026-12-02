<script setup lang="ts">
import { computed } from 'vue'
import type { RoomRecord } from '@/api/models/roomcenter'
import { getPokerKind } from '@/features/channelC/model'
import { getOccupiedSeats, getRoomBuyIn, getRoomTimeText } from '@/features/channelC/pokerCard'
import { isRoomParticipated } from '@/utils/roomListSort'
import { getRoomPlayerCount, formatUC } from '@/utils/roomVisibility'
import { resolveSafariWebAppConfig } from '@/utils/safariWebApp'
import { useTheme } from '@/composables/useTheme'
import nlh from '@/assets/images/table_bg_nlh.png'
// 保留已导入素材的原文件名。
import plo from '@/assets/images/tbale_bg_plo.png'
import shortDeck from '@/assets/images/table_bg_6+.png'
import defaultAvatar from '@/assets/images/default_avatar.png'
import mushroom from '@/assets/icons/table_icon_mushroom.png'
import squid from '@/assets/icons/table_icon_squid.png'
import critical from '@/assets/icons/table_icon_critical.png'
import aof from '@/assets/icons/table_icon_Aof.png'
import chips from '@/assets/icons/icon_chips.png'
import audio from '@/assets/icons/icon_audio.png'
import video from '@/assets/icons/icon_video.png'
import { t } from '@/i18n'

const props = defineProps<{
  room: RoomRecord
  now: number
  desktopIconUrl?: string
  joining?: boolean
  official?: boolean
}>()
defineEmits<{ join: [room: RoomRecord] }>()
const platformIconUrl = resolveSafariWebAppConfig(null).iconUrl
const { isDark } = useTheme()
const officialDark = computed(() => props.official && isDark.value)
const blinds = computed(() => `${formatUC(Number(props.room.sb) || 0)}/${formatUC(Number(props.room.bb) || (Number(props.room.sb) || 0) * 2)}`)
const desktopIcon = computed(
  () => resolveSafariWebAppConfig({ safari_icon_url: props.desktopIconUrl }).iconUrl,
)
const kind = computed(() => getPokerKind(props.room))
const background = computed(() => ({ nlh, plo, short: shortDeck })[kind.value])
const gameName = computed(() => ({ nlh: 'NLH', plo: 'PLO', short: 'SHORT DECK' })[kind.value])
const descriptions = computed(() =>
  [
    { label: 'UITexasRule_RlNZ1ysZ', value: props.room.room_intro },
    { label: 'UIChannelC_TableFeature', value: props.room.room_features },
  ]
    .filter((row) => row.value?.trim())
    .map((row) => `${t(row.label)}: ${t(row.value!.trim())}`),
)
const seats = computed(() => getOccupiedSeats(props.room))
const playerCount = computed(() => getRoomPlayerCount(props.room))
const seatCount = computed(() => Math.max(2, Number(props.room.seat_count) || 8))
const timeText = computed(() => getRoomTimeText(props.room, props.now))
const buyIn = computed(() => formatUC(getRoomBuyIn(props.room)))
const splitStakes = computed(() => props.official && getRoomBuyIn(props.room) / 100 >= 1000)
const media = computed(() =>
  Number(props.room.anti_cheat_type) === 3
    ? { icon: video, label: 'UIRoom_RealVedio' }
    : Number(props.room.anti_cheat_type) === 2
      ? { icon: audio, label: 'UIRoom_RealVoice' }
      : null,
)
const specialModes = computed(() =>
  [
    {
      show: Number(props.room.mushroom_mode) > 0,
      label: 'OpCodeString_ROOMMUSHFEE',
      icon: mushroom,
    },
    {
      show: Number(props.room.squid_on) === 1 || Number(props.room.squid_base) > 0,
      label: 'OpCodeString_ROOMSQUIDFEE',
      icon: squid,
    },
    {
      show: Number(props.room.critical_hit) === 1,
      label: 'OpCodeString_ROOMCHITFEE',
      icon: critical,
    },
    { show: Number(props.room.limit_bet_type) === 2, label: 'AOF', icon: aof },
  ].filter((mode) => mode.show),
)
function fallbackAvatar(event: Event) {
  const img = event.target as HTMLImageElement
  if (img.src !== defaultAvatar) img.src = defaultAvatar
}
function fallbackDesktopIcon(event: Event) {
  const img = event.target as HTMLImageElement
  if (img.src !== platformIconUrl) img.src = platformIconUrl
}
</script>

<template>
  <article
    class="c-poker-card"
    :class="{ 'c-poker-card--official': official }"
    :aria-label="room.name || t('UITexasReport_Label_AllBarPZ')"
    :aria-busy="joining"
    @click="!joining && $emit('join', room)"
  >
    <div class="c-table-art">
      <img class="c-table-bg" :src="background" alt="" />
      <div class="c-table-status">
        <span class="c-playing">{{ t('UIChannelC_Playing', playerCount, seatCount) }}</span>
        <span v-if="isRoomParticipated(room)" class="c-participation">
          {{ t('UIFriendsTable_Text3') }}
        </span>
        <span v-if="official && media" class="c-media-icon">
          <img :src="media.icon" :alt="t(media.label)" />
        </span>
      </div>
      <div class="c-table-label">
        <div v-if="specialModes.length" class="c-special-modes">
          <span v-for="mode in specialModes" :key="mode.label">
            <span class="c-mode-name" :title="t(mode.label)">{{ t(mode.label) }}</span>
            <img :src="mode.icon" alt="" />
          </span>
        </div>
        <strong v-else>{{ gameName }}</strong>
        <span class="c-table-time">{{ timeText }}</span>
      </div>
      <img
        v-for="seat in seats"
        :key="seat.seat"
        class="c-seat-avatar"
        :src="seat.user.avatar || defaultAvatar"
        :alt="t('UIChannelC_SeatPlayer', seat.seat, seat.user.name || '')"
        :data-seat="seat.seat"
        :style="{ left: `${seat.x}%`, top: `${seat.y}%` }"
        @error="fallbackAvatar"
      />
    </div>
    <div v-if="descriptions.length" class="c-room-description">
      <p v-for="description in descriptions" :key="description" :title="description">
        {{ description }}
      </p>
    </div>
    <div class="c-room-details">
      <img
        v-if="!officialDark"
        class="c-club-avatar"
        :src="desktopIcon"
        :alt="official ? '' : t('UIClub_Info')"
        @error="fallbackDesktopIcon"
      />
      <div class="c-room-meta">
        <strong v-if="officialDark" class="c-room-blinds" :title="t('adaptation20006')">
          <img class="c-uc-icon" :src="chips" alt="" />
          <span>{{ blinds }}</span>
        </strong>
        <strong :title="room.name">{{ room.name || t('UITexasReport_Label_AllBarPZ') }}</strong>
        <div class="c-stakes">
          <span class="c-stakes-pill" :class="{ 'c-stakes-pill--split': splitStakes }">
            <span v-if="!officialDark" class="c-stakes-blind">
              <img class="c-uc-icon" :src="chips" :alt="t('adaptation20006')" />
              <span>
                {{ blinds }}
              </span>
            </span>
            <span v-if="!officialDark" class="c-stakes-divider" aria-hidden="true"></span>
            <span class="c-buy-in">{{ t('MTT_xq_buy') }} {{ buyIn }}</span>
          </span>
        </div>
      </div>
      <button type="button" class="c-join" :disabled="joining" @click.stop="$emit('join', room)">
        {{ t(joining ? 'UIChannelC_Joining' : 'UIClub_RoomJoin') }}
      </button>
    </div>
  </article>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.c-poker-card {
  overflow: hidden;
  border: 1px solid rgba(15, 118, 110, 0.13);
  border-radius: 0.23rem;
  background: #ecfcf9;
  cursor: pointer;
}
.c-media-icon {
  flex: none;
  display: grid;
  place-items: center;
  min-width: 0.56rem;
  height: 0.51rem;
  border-radius: 0.18rem;
  background: #10182ceb;
  img {
    width: 0.4rem;
    height: 0.4rem;
    object-fit: contain;
  }
}
.c-poker-card--official {
  .c-room-details {
    height: auto;
    min-height: 0.875rem;
  }
  .c-room-meta > strong {
    font-size: 0.23rem;
    font-weight: 500;
  }
  .c-stakes {
    font-size: 0.3rem;
    font-weight: 700;
  }
  .c-stakes-pill {
    flex-wrap: wrap;
    padding: 0;
    background: transparent;
    color: inherit;
    line-height: 1.3;
  }
  .c-stakes-divider {
    display: none;
  }
  .c-buy-in {
    overflow: visible;
    white-space: normal;
    overflow-wrap: anywhere;
    text-overflow: clip;
  }
  .c-stakes-pill--split {
    flex-direction: column;
    align-items: flex-start;
    gap: 0.03rem;
  }
  .c-join {
    width: 1.28rem;
  }
  .c-uc-icon {
    width: 0.265rem;
    height: 0.265rem;
  }
}

.c-table-art {
  position: relative;
  width: 100%;
  aspect-ratio: 180 / 92.5;
  overflow: hidden;
}

.c-table-bg {
  position: absolute;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.c-table-status {
  position: absolute;
  z-index: 2;
  top: 0.07rem;
  left: 0.12rem;
  right: 0.12rem;
  display: flex;
  justify-content: space-between;
  gap: 0.08rem;
}

.c-playing,
.c-participation {
  border: 1px solid #ffffff33;
  padding: 0.025rem 0.08rem;
  border-radius: 0.15rem;
  color: #f3f4f6;
  font-size: 0.225rem;
  line-height: 1.3;
  white-space: nowrap;
}

.c-playing {
  flex: none;
  display: flex;
  align-items: center;
  gap: 0.06rem;
  background: #000c;
}

.c-playing::before {
  content: '';
  flex: none;
  width: 0.1748rem;
  height: 0.1748rem;
  border-radius: 50%;
  background: #00f0a0;
}

.c-participation {
  overflow: hidden;
  background: #075e56;
  text-overflow: ellipsis;
}

.c-table-label {
  position: absolute;
  top: 58.8%;
  left: 17%;
  right: 17%;
  transform: translateY(-50%);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.01rem;
  font-size: 0.24rem;
  color: #fff;
  text-align: center;
  line-height: 1;
  text-shadow: 0 1px 3px #0005;
}
.c-table-label strong {
  font-size: 0.22rem;
  letter-spacing: 0.012rem;
}

.c-special-modes {
  display: flex;
  justify-content: center;
  max-width: 100%;
  flex-wrap: nowrap;
  gap: 0.04rem;
  font-size: 0.24rem;
}

.c-table-time {
  font-size: 0.22rem;
  line-height: 1.1;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.c-special-modes > span {
  display: flex;
  align-items: center;
  gap: 0.03rem;
  min-width: 0;
}
.c-mode-name {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.c-special-modes img {
  flex: none;
  width: 0.26rem;
  height: 0.26rem;
  object-fit: contain;
}

.c-seat-avatar {
  position: absolute;
  width: 12.7%;
  aspect-ratio: 1;
  object-fit: cover;
  border-radius: 50%;
  transform: translate(-50%, -50%);
  box-shadow: 0 0.025rem 0.05rem #0005;
}

.c-room-description {
  padding: 0.08rem 0.18rem;
  color: #093a36;
}

.c-room-description p {
  margin: 0;
  height: 0.487rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.276rem;
  line-height: 0.487rem;
}

.c-room-details {
  display: flex;
  align-items: center;
  gap: 0.09rem;
  height: 0.875rem;
  padding: 0.05rem 0.09rem;
  background: linear-gradient(90deg, #f3f4f6, #e8f7f5);
  color: #17191e;
}

.c-club-avatar {
  flex: none;
  width: 0.75rem;
  height: 0.75rem;
  object-fit: cover;
  border-radius: 50%;
}

.c-room-meta {
  min-width: 0;
  flex: 1;
  line-height: 1.2;
}

.c-room-meta > strong {
  display: block;
  font-size: 0.276rem;
  overflow: hidden;
  white-space: nowrap;
  text-overflow: ellipsis;
}

.c-poker-card--official .c-room-meta > .c-room-blinds {
  display: flex;
  align-items: center;
  gap: 0.06rem;
  font-size: 0.3rem;
  font-weight: 700;
  white-space: normal;
  overflow-wrap: anywhere;
  .c-uc-icon { flex: none; }
}

.c-stakes {
  display: flex;
  align-items: center;
  padding-top: 0.035rem;
  font-size: 0.202rem;
  white-space: nowrap;
  min-width: 0;
}

.c-stakes-pill {
  display: flex;
  align-items: center;
  gap: 0.08rem;
  max-width: 100%;
  min-width: 0;
  padding: 0.042rem 0.09rem;
  border-radius: 0.2rem;
  background: #fff;
  color: #17191e;
  line-height: 1;
}

.c-stakes-blind {
  display: flex;
  align-items: center;
  gap: 0.026rem;
  flex: none;
}

.c-uc-icon {
  width: 0.23rem;
  height: 0.23rem;
  object-fit: contain;
}

.c-stakes-divider {
  flex: none;
  width: 0.5px;
  height: 6px;
  background: rgba(0, 0, 0, 0.61);
}

.c-buy-in {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
}

.c-join {
  flex: none;
  width: 1.23rem;
  height: 0.55rem;
  border: 0;
  border-radius: 0.175rem;
  background: #69beff;
  color: #fff;
  font-size: 0.275rem;
  font-weight: 700;
  cursor: pointer;
  padding: 0;
}

.c-join:disabled {
  opacity: 0.6;
}

.c-room-details {
  @include theme-dark {
    background: transparent;
    color: #f3f4f6;
  }
}
.c-poker-card {
  @include theme-dark {
    background: rgba(255, 255, 255, 0.19);
    border-color: #ffffff20;
  }
}
.c-room-description {
  @include theme-dark {
    color: #fff;
  }
}
</style>
