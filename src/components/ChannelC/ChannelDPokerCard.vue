<script setup lang="ts">
import { computed } from 'vue'
import type { RoomRecord } from '@/api/models/roomcenter'
import { getPokerKind } from '@/features/channelC/model'
import {
  getRoomBuyIn,
  getRoomElapsedTimeText,
  getVerticalTableSeats,
} from '@/features/channelC/pokerCard'
import { getRoomPlayerCount, formatUC } from '@/utils/roomVisibility'
import { useTheme } from '@/composables/useTheme'
import defaultAvatar from '@/assets/images/default_avatar.png'
import emptySeatLight from '@/assets/channelD/empty-seat-light.png'
import emptySeatDark from '@/assets/channelD/empty-seat-dark.png'
import aceSpades from '@/assets/channelD/ace-spades.svg'
import aceHearts from '@/assets/channelD/ace-hearts.svg'
import micLight from '@/assets/channelD/mic-light.svg'
import micDark from '@/assets/channelD/mic-dark.svg'
import videoIcon from '@/assets/icons/icon_video.png'
import { t } from '@/i18n'

const props = defineProps<{
  room: RoomRecord
  now: number
  joining?: boolean
}>()
defineEmits<{ join: [room: RoomRecord] }>()

const { isDark } = useTheme()
const kind = computed(() => getPokerKind(props.room))
const gameTypeLabel = computed(
  () => ({ nlh: 'NLH', plo: 'OMAHA', short: 'SHORT DECK' })[kind.value],
)
const isSquid = computed(
  () => Number(props.room.squid_on) === 1 || Number(props.room.squid_base) > 0,
)
const centerLabel = computed(() => (isSquid.value ? 'SQUID' : gameTypeLabel.value))
const isCompactCenterLabel = computed(() => centerLabel.value === 'SHORT DECK')
const seatSlots = computed(() => getVerticalTableSeats(props.room))
const isNineSeat = computed(() => seatSlots.value.length >= 9)
const playerCount = computed(() => getRoomPlayerCount(props.room))
const seatCount = computed(() => Math.max(2, Number(props.room.seat_count) || 8))
const elapsedTimeText = computed(() => getRoomElapsedTimeText(props.room, props.now))
const blinds = computed(
  () =>
    `${formatUC(Number(props.room.sb) || 0)}/${formatUC(Number(props.room.bb) || (Number(props.room.sb) || 0) * 2)}`,
)
const buyIn = computed(() => formatUC(getRoomBuyIn(props.room)))
const descriptions = computed(() =>
  [
    { label: 'UITexasRule_RlNZ1ysZ', value: props.room.room_intro },
    { label: 'UIChannelC_TableFeature', value: props.room.room_features },
  ]
    .filter((row) => row.value?.trim())
    .map((row) => `${t(row.label)}：${t(row.value!.trim())}`),
)
const mediaType = computed<'video' | 'audio' | null>(() =>
  Number(props.room.anti_cheat_type) === 3
    ? 'video'
    : Number(props.room.anti_cheat_type) === 2
      ? 'audio'
      : null,
)
const emptySeatSrc = computed(() => (isDark.value ? emptySeatDark : emptySeatLight))
const micSrc = computed(() => (isDark.value ? micDark : micLight))

function fallbackAvatar(event: Event) {
  const img = event.target as HTMLImageElement
  if (img.src !== defaultAvatar) img.src = defaultAvatar
}
</script>

<template>
  <article
    class="d-poker-card"
    :class="{ 'd-poker-card--nine': isNineSeat }"
    :aria-label="room.name || t('UITexasReport_Label_AllBarPZ')"
    :aria-busy="joining"
    @click="!joining && $emit('join', room)"
  >
    <div class="d-table-art">
      <div class="d-table-header">
        <span class="d-status-dot" aria-hidden="true"></span>
        <span class="d-playing">{{ t('UIChannelC_Playing', playerCount, seatCount) }}</span>
        <span v-if="mediaType" class="d-media-icon" data-tabbar-refraction-live>
          <img
            :src="mediaType === 'video' ? videoIcon : micSrc"
            :alt="t(mediaType === 'video' ? 'UIRoom_RealVedio' : 'UIRoom_RealVoice')"
          />
        </span>
      </div>

      <!-- 竖向牌桌主体：静态灯带结构，后续可直接在 .d-table-ring-core 上叠加发光动效 -->
      <div class="d-table-rim" aria-hidden="true">
        <div class="d-table-groove">
          <div class="d-table-ring-core">
            <div class="d-table-bevel">
              <div class="d-table-felt"></div>
            </div>
          </div>
        </div>
      </div>

      <div class="d-table-center">
        <span class="d-table-spade" aria-hidden="true">♤</span>
        <strong
          class="d-table-mode"
          :class="{ 'd-table-mode--compact': isCompactCenterLabel }"
        >
          {{ centerLabel }}
        </strong>
        <span class="d-table-divider" aria-hidden="true"></span>
        <span class="d-table-time" data-tabbar-refraction-live>{{ elapsedTimeText }}</span>
        <div class="d-hand-aa" aria-hidden="true">
          <img class="d-card-spades" :src="aceSpades" alt="" />
          <img class="d-card-hearts" :src="aceHearts" alt="" />
        </div>
      </div>

      <template v-for="slot in seatSlots" :key="slot.seat">
        <div
          v-if="slot.user"
          class="d-seat d-seat--player"
          :data-seat="slot.seat"
          data-tabbar-refraction-live
          :style="{ left: `${slot.x}%`, top: `${slot.y}%` }"
        >
          <img
            :src="slot.user.avatar || defaultAvatar"
            :alt="t('UIChannelC_SeatPlayer', slot.seat, slot.user.name || '')"
            @error="fallbackAvatar"
          />
        </div>
        <div
          v-else
          class="d-seat d-seat--empty"
          :data-seat="slot.seat"
          aria-hidden="true"
          :style="{ left: `${slot.x}%`, top: `${slot.y}%` }"
        >
          <img :src="emptySeatSrc" alt="" />
        </div>
      </template>
    </div>

    <div v-if="descriptions.length" class="d-room-description">
      <p v-for="description in descriptions" :key="description" :title="description">
        {{ description }}
      </p>
    </div>

    <div class="d-room-details">
      <div class="d-room-meta">
        <strong class="d-room-name" :title="room.name">
          {{ room.name || t('UITexasReport_Label_AllBarPZ') }}
        </strong>
        <p class="d-room-sub">
          {{ playerCount }}/{{ seatCount }} | {{ gameTypeLabel }} | {{ elapsedTimeText }}
        </p>
        <p class="d-room-stakes">
          <span>{{ t('adaptation20006') }}{{ blinds }}</span>
          <span>{{ t('MTT_xq_buy') }}{{ buyIn }}</span>
        </p>
      </div>
      <button type="button" class="d-join" :disabled="joining" @click.stop="$emit('join', room)">
        {{ t(joining ? 'UIChannelC_Joining' : 'UIClub_RoomJoin') }}
      </button>
    </div>
  </article>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.d-poker-card {
  position: relative;
  overflow: hidden;
  border: 0.8px solid rgba(222, 220, 238, 0.08);
  border-radius: 0.18rem;
  background: #292934;
  box-shadow:
    0 1px 2px rgba(52, 40, 75, 0.1),
    0 3px 6px rgba(9, 6, 16, 0.4),
    inset 0 0.8px 1px rgba(255, 255, 255, 0.25);
  cursor: pointer;

  @include theme-light {
    border-color: rgba(255, 255, 255, 0.91);
    background: #f5f5fc;
    box-shadow:
      0 1px 2px rgba(52, 40, 75, 0.1),
      0 3px 6px rgba(91, 69, 140, 0.19),
      inset 0 0.8px 1px rgba(255, 255, 255, 0.92);
  }
}

.d-table-art {
  position: relative;
  width: 100%;
  aspect-ratio: 187 / 233;
  overflow: hidden;
  background: linear-gradient(
    113deg,
    rgb(65, 59, 84) 0%,
    rgb(50, 47, 64) 33.3%,
    rgb(41, 41, 54) 66.7%,
    rgb(44, 42, 56) 100%
  );

  @include theme-light {
    background: linear-gradient(
      113deg,
      rgb(250, 249, 255) 0%,
      rgb(239, 237, 252) 33.3%,
      rgb(234, 234, 246) 66.7%,
      rgb(246, 246, 253) 100%
    );
  }
}

.d-poker-card--nine .d-table-art {
  aspect-ratio: 187 / 255;
}

.d-table-header {
  position: absolute;
  z-index: 3;
  top: 0.145rem;
  left: 0.22rem;
  right: 0.18rem;
  display: flex;
  align-items: center;
  gap: 0.11rem;
}

.d-status-dot {
  flex: none;
  width: 0.175rem;
  height: 0.175rem;
  border-radius: 50%;
  background: linear-gradient(180deg, #d9c1ff 0%, #9865ed 100%);
  box-shadow: 0 0 3px rgba(182, 147, 255, 0.46);
}

.d-playing {
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #f8fafc;
  font-size: 0.275rem;
  font-weight: 500;
  line-height: 1.2;

  @include theme-light {
    color: #222833;
    font-weight: 700;
  }
}

.d-media-icon {
  flex: none;
  width: 0.4rem;
  height: 0.4rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;

  img {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
  }
}

/* 竖向牌桌多层静态结构（无发光动效） */
.d-table-rim {
  position: absolute;
  left: 20.5%;
  top: 12%;
  width: 59%;
  height: 78.1%;
  padding: 1.7%;
  border-radius: 999px;
  background: linear-gradient(
    180deg,
    rgb(73, 65, 86) 0%,
    rgb(58, 53, 71) 35%,
    rgb(53, 47, 66) 61%,
    rgb(33, 28, 48) 100%
  );
  box-shadow:
    0 1px 2px rgba(8, 5, 16, 0.4),
    0 3px 6px rgba(0, 0, 0, 0.56),
    inset 0 0 1px rgba(167, 155, 189, 0.14);

  @include theme-light {
    background: linear-gradient(
      180deg,
      rgb(209, 201, 226) 0%,
      rgb(166, 152, 193) 30%,
      rgb(131, 115, 163) 63%,
      rgb(69, 53, 101) 100%
    );
    box-shadow:
      0 3px 2.5px rgba(36, 24, 50, 0.25),
      inset 0 1px 1px rgba(246, 237, 255, 0.35);
  }
}

.d-poker-card--nine .d-table-rim {
  left: 16.3%;
  top: 11.8%;
  width: 67.4%;
  height: 81.6%;
}

.d-table-groove {
  width: 100%;
  height: 100%;
  padding: 2.7%;
  border-radius: inherit;
  background: linear-gradient(
    180deg,
    rgb(82, 61, 113) 0%,
    rgb(71, 53, 106) 35%,
    rgb(64, 46, 96) 68%,
    rgb(48, 34, 73) 100%
  );

  @include theme-light {
    background: linear-gradient(
      180deg,
      rgb(181, 156, 222) 0%,
      rgb(148, 113, 206) 35%,
      rgb(118, 84, 178) 68%,
      rgb(81, 52, 135) 100%
    );
  }
}

.d-table-ring-core {
  width: 100%;
  height: 100%;
  padding: 1.25%;
  border-radius: inherit;
  background: #e0c6ff;

  @include theme-light {
    background: #e7d6ff;
  }
}

.d-table-bevel {
  width: 100%;
  height: 100%;
  padding: 5.4%;
  border-radius: inherit;
  background: linear-gradient(
    180deg,
    rgb(100, 72, 150) 0%,
    rgb(80, 57, 117) 35%,
    rgb(68, 50, 97) 68%,
    rgb(52, 40, 73) 100%
  );
  box-shadow: inset 0 0 1.6px rgba(172, 121, 251, 0.23);

  @include theme-light {
    background: linear-gradient(180deg, #64499b 0%, #4c3578 50%, #352658 100%);
    box-shadow: inset 0 0 1.5px rgba(197, 150, 255, 0.38);
  }
}

.d-table-felt {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(
    180deg,
    rgb(59, 55, 74) 0%,
    rgb(55, 52, 70) 15%,
    rgb(50, 47, 64) 20%,
    rgb(45, 42, 57) 32%,
    rgb(38, 36, 50) 54%,
    rgb(35, 33, 46) 67%,
    rgb(36, 34, 48) 84%,
    rgb(38, 36, 50) 100%
  );
  box-shadow: inset 0 0 5px rgba(14, 9, 24, 0.47);

  @include theme-light {
    background: linear-gradient(
      180deg,
      rgb(61, 57, 74) 0%,
      rgb(57, 53, 70) 23%,
      rgb(52, 49, 64) 39%,
      rgb(48, 44, 59) 58%,
      rgb(43, 40, 54) 100%
    );
    box-shadow: inset 0 0 6px rgba(16, 9, 29, 0.53);
  }
}

.d-table-center {
  position: absolute;
  z-index: 2;
  left: 26%;
  right: 26%;
  top: 28%;
  bottom: 24%;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.06rem;
  text-align: center;
  pointer-events: none;
}

.d-table-spade {
  color: #e7d9ff;
  font-size: 0.48rem;
  font-weight: 700;
  line-height: 1;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.62);
}

.d-table-mode {
  color: #eee3ff;
  font-size: 0.49rem;
  font-weight: 800;
  font-style: italic;
  line-height: 1.08;
  letter-spacing: 0.01rem;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.62);
}

.d-table-mode--compact {
  font-size: 0.36rem;
  line-height: 1.05;
}

.d-table-divider {
  width: 68%;
  height: 1px;
  margin: 0.03rem 0;
  background: linear-gradient(
    90deg,
    rgba(240, 251, 255, 0) 0%,
    rgb(240, 251, 255) 30%,
    rgb(240, 251, 255) 70%,
    rgba(240, 251, 255, 0) 100%
  );
}

.d-table-time {
  color: #ffffff;
  font-size: 0.285rem;
  font-weight: 500;
  line-height: 1.15;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.62);
}

.d-hand-aa {
  position: relative;
  width: 0.82rem;
  height: 0.72rem;
  margin-top: 0.08rem;
}

.d-card-spades,
.d-card-hearts {
  position: absolute;
  width: 0.48rem;
  height: auto;
  display: block;
}

.d-card-spades {
  left: 0.06rem;
  top: 0.02rem;
  transform: rotate(-12deg);
}

.d-card-hearts {
  right: 0.05rem;
  top: 0.08rem;
  transform: rotate(12deg);
}

.d-seat {
  position: absolute;
  z-index: 2;
  width: 17.2%;
  aspect-ratio: 1;
  border-radius: 50%;
  overflow: hidden;
  transform: translate(-50%, -50%);

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
    display: block;
  }
}

.d-seat--player {
  border: 0.9px solid rgba(255, 255, 255, 0.93);
  box-shadow:
    0 0.5px 1px rgba(0, 0, 0, 0.26),
    0 1.8px 2.6px rgba(0, 0, 0, 0.55);
}

.d-seat--empty {
  width: 16.6%;
  border: 0.6px solid rgba(255, 255, 255, 0.24);
  box-shadow:
    0 0.45px 0.9px rgba(0, 0, 0, 0.26),
    0 1.7px 2.6px rgba(0, 0, 0, 0.28);
}

.d-room-description {
  display: flex;
  flex-direction: column;
  gap: 0.08rem;
  padding: 0.14rem 0.2rem 0.1rem;
  color: #e1e3db;

  @include theme-light {
    color: #242330;
  }

  p {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.27rem;
    font-weight: 500;
    line-height: 1.3;
  }
}

.d-room-details {
  position: relative;
  display: flex;
  align-items: flex-end;
  gap: 0.12rem;
  min-height: 1.38rem;
  padding: 0.08rem 0.16rem 0.14rem 0.2rem;
  background: linear-gradient(151deg, rgb(46, 44, 57) 0%, rgb(39, 39, 49) 100%);

  @include theme-light {
    background: linear-gradient(151deg, rgb(246, 245, 252) 0%, rgb(238, 238, 248) 100%);
  }
}

.d-room-meta {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.055rem;
}

.d-room-name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #f8fafc;
  font-size: 0.33rem;
  font-weight: 500;
  line-height: 1.25;

  @include theme-light {
    color: #181c23;
    font-weight: 700;
  }
}

.d-room-sub,
.d-room-stakes {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #cfccd9;
  font-size: 0.265rem;
  font-weight: 400;
  line-height: 1.2;

  @include theme-light {
    color: #504964;
  }
}

.d-room-stakes {
  display: flex;
  align-items: center;
  gap: 0.18rem;
}

.d-join {
  flex: none;
  min-width: 1.02rem;
  height: 0.56rem;
  padding: 0 0.18rem;
  border: 0;
  border-radius: 0.225rem;
  background: linear-gradient(180deg, #e0caff 0%, #c7a1fb 48%, #b18ce9 100%);
  color: #14181f;
  font-size: 0.29rem;
  font-weight: 700;
  line-height: 1;
  box-shadow:
    0 1px 3px rgba(100, 58, 178, 0.28),
    inset 0 0.8px 1px rgba(255, 255, 255, 0.56);
  cursor: pointer;

  @include theme-light {
    background: linear-gradient(180deg, #a780f0 0%, #845adf 45%, #7149cc 100%);
    color: #ffffff;
  }

  &:disabled {
    opacity: 0.6;
  }
}
</style>
