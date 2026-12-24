<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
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
import emptySeatLight from '@/assets/channelD/empty-seat-light.svg'
import emptySeatDark from '@/assets/channelD/empty-seat-dark.svg'
import aceSpades from '@/assets/channelD/ace-spades.svg'
import aceHearts from '@/assets/channelD/ace-hearts.svg'
import micLight from '@/assets/channelD/mic-lime-light.svg'
import micDark from '@/assets/channelD/mic-lime-dark.svg'
import videoLight from '@/assets/channelD/video-lime-light.svg'
import videoDark from '@/assets/channelD/video-lime-dark.svg'
import tableLight from '@/assets/channelD/table-light.png'
import tableDark from '@/assets/channelD/table-dark.png'
import spadeIcon from '@/assets/channelD/spade.svg'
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
const squidLabel = computed(() => t('OpCodeString_ROOMSQUIDFEE'))
const centerLabel = computed(() => (isSquid.value ? squidLabel.value : gameTypeLabel.value))
const modeLabel = computed(() => (isSquid.value ? squidLabel.value : gameTypeLabel.value))
const isCompactCenterLabel = computed(() => !isSquid.value && centerLabel.value === 'SHORT DECK')
const TABLE_SEATS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  2: [
    [50, 14.8],
    [50, 87.9],
  ],
  3: [
    [50, 14.8],
    [82.6, 68.2],
    [17.4, 68.2],
  ],
  4: [
    [50, 14.8],
    [87.5, 48.4],
    [50, 87.9],
    [12.5, 48.4],
  ],
  5: [
    [50, 14.8],
    [82.8, 29.8],
    [82.6, 68.2],
    [17.4, 68.2],
    [17.2, 29.8],
  ],
  6: [
    [50, 14.8],
    [82.8, 29.8],
    [82.6, 68.2],
    [50, 87.9],
    [17.4, 68.2],
    [17.2, 29.8],
  ],
  7: [
    [50, 14.8],
    [79.4, 25.8],
    [87.4, 47],
    [82.6, 68.2],
    [17.4, 68.2],
    [12.6, 47],
    [20.6, 25.8],
  ],
  8: [
    [50, 14.8],
    [79.4, 25.8],
    [87.4, 47],
    [82.6, 68.2],
    [50, 87.9],
    [17.4, 68.2],
    [12.6, 47],
    [20.6, 25.8],
  ],
  9: [
    [36.1, 17.5],
    [63.9, 17.5],
    [83.4, 30.7],
    [87.5, 47.9],
    [82.2, 68.7],
    [50, 87.9],
    [17.8, 68.7],
    [12.5, 47.9],
    [16.6, 30.7],
  ],
}
const seatSlots = computed(() => {
  const slots = getVerticalTableSeats(props.room)
  const positions = TABLE_SEATS[slots.length]
  if (!positions) return slots
  return slots.map((slot, index) => {
    const [x, y] = positions[index] ?? [slot.x, slot.y]
    return { ...slot, x, y }
  })
})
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
const videoSrc = computed(() => (isDark.value ? videoDark : videoLight))
const tableSrc = computed(() => (isDark.value ? tableDark : tableLight))
const nameFontReady = ref(false)

onMounted(() => {
  if (typeof document === 'undefined' || !document.fonts) {
    return
  }
  void document.fonts.load("italic 700 1em 'Ubuntu derivative D2'").then(() => {
    nameFontReady.value = true
  })
})

function fallbackAvatar(event: Event) {
  const img = event.target as HTMLImageElement
  if (img.src !== defaultAvatar) img.src = defaultAvatar
}
</script>

<template>
  <article
    class="d-poker-card"
    :aria-label="room.name || t('UITexasReport_Label_AllBarPZ')"
    :aria-busy="joining"
    @click="!joining && $emit('join', room)"
  >
    <div class="d-table-art">
      <img class="d-table-image" :src="tableSrc" alt="" aria-hidden="true" />

      <span class="d-status-dot" aria-hidden="true"></span>
      <span class="d-playing">{{ t('UIChannelC_Playing', playerCount, seatCount) }}</span>
      <span v-if="mediaType" class="d-media-icon" data-tabbar-refraction-live>
        <img
          :src="mediaType === 'video' ? videoSrc : micSrc"
          :alt="t(mediaType === 'video' ? 'UIRoom_RealVedio' : 'UIRoom_RealVoice')"
        />
      </span>

      <div class="d-table-center">
        <img class="d-table-spade" :src="spadeIcon" alt="" aria-hidden="true" />
        <strong
          v-fit-text
          class="d-table-mode"
          :data-font-ready="nameFontReady"
          :class="{
            'd-table-mode--compact': isCompactCenterLabel,
            'd-table-mode--squid': isSquid,
          }"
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
      <strong class="d-room-name" :title="room.name">
        {{ room.name || t('UITexasReport_Label_AllBarPZ') }}
      </strong>
      <div class="d-room-row">
        <div class="d-room-meta">
          <p v-fit-text class="d-room-sub">
            {{ playerCount }}/{{ seatCount }}<span class="d-room-sep">|</span>{{ modeLabel
            }}<span class="d-room-sep">|</span>{{ elapsedTimeText }}
          </p>
          <p v-fit-text class="d-room-stakes">
            <span>{{ t('adaptation20006') }}<span class="d-stake-value">{{ blinds }}</span></span>
            <span>{{ t('MTT_xq_buy') }}<span class="d-stake-value">{{ buyIn }}</span></span>
          </p>
        </div>
        <button type="button" class="d-join" :disabled="joining" @click.stop="$emit('join', room)">
          {{ t(joining ? 'UIChannelC_Joining' : 'UIChannelC_JoinShort') }}
        </button>
      </div>
    </div>
  </article>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

@font-face {
  font-family: 'Ubuntu derivative D2';
  src: url('@/assets/fonts/ubuntu-d-bold-italic.woff2') format('woff2');
  font-weight: 700;
  font-style: italic;
  font-display: swap;
}

@font-face {
  font-family: 'Ubuntu derivative D2';
  src: url('@/assets/fonts/ubuntu-d-medium.woff2') format('woff2');
  font-weight: 500;
  font-style: normal;
  font-display: swap;
}

.d-poker-card {
  position: relative;
  overflow: hidden;
  border-radius: 5px;
  background: linear-gradient(
    180deg,
    rgb(26, 27, 32) 0%,
    rgb(24, 25, 30) 13%,
    rgb(25, 26, 31) 38%,
    rgb(24, 25, 30) 69%,
    rgb(23, 24, 30) 79%,
    rgb(23, 24, 30) 100%
  );
  box-shadow: 0 1px 3px rgba(6, 6, 11, 0.18);
  font-family: var(--c-d-font);
  cursor: pointer;

  @include theme-light-own {
    border-radius: 8px;
    background:
      linear-gradient(
        180deg,
        rgba(255, 254, 255, 0.103) 0%,
        rgba(255, 254, 255, 0.005) 0.5%,
        rgba(255, 254, 255, 0) 1.4%,
        rgba(255, 254, 255, 0) 100%
      ),
      linear-gradient(
        90deg,
        rgba(255, 254, 255, 0.245) 0%,
        rgba(255, 254, 255, 0.154) 0.8%,
        rgba(255, 254, 255, 0.098) 1.6%,
        rgba(255, 254, 255, 0.067) 2.9%,
        rgba(255, 254, 255, 0.043) 4.9%,
        rgba(255, 254, 255, 0) 9.2%,
        rgba(255, 254, 255, 0) 91.4%,
        rgba(255, 254, 255, 0.032) 95.8%,
        rgba(255, 254, 255, 0.068) 97.7%,
        rgba(255, 254, 255, 0.17) 99.2%,
        rgba(255, 254, 255, 0.257) 100%
      ),
      linear-gradient(
        180deg,
        rgb(246, 243, 237) 0%,
        rgb(231, 230, 219) 13%,
        rgb(232, 231, 220) 38%,
        rgb(233, 232, 220) 69%,
        rgb(235, 233, 224) 79%,
        rgb(235, 233, 224) 100%
      );
    box-shadow: 0 2px 4px rgba(88, 71, 53, 0.29);
  }
}

.d-table-art {
  position: relative;
  width: 100%;
  aspect-ratio: 187 / 264;
  overflow: hidden;
}

.d-table-image {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  display: block;
  pointer-events: none;
  user-select: none;
}

.d-status-dot {
  position: absolute;
  z-index: 3;
  top: 0.256rem;
  left: 0.231rem;
  width: 0.18rem;
  height: 0.18rem;
  border-radius: 50%;
  background: #94ff00;

  @include theme-light-own {
    background: #9aff00;
  }
}

.d-playing {
  position: absolute;
  z-index: 3;
  top: 0.154rem;
  left: 0.538rem;
  right: 0.62rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #ffffff;
  font-family: var(--c-d-font-strong);
  font-size: 0.287rem;
  font-weight: var(--c-d-strong);
  line-height: 0.359rem;
  text-shadow: 0 0.48px 0.85px rgba(0, 0, 0, 0.63);

  @include theme-light-own {
    color: #0d0e13;
    text-shadow: none;
  }
}

.d-media-icon {
  position: absolute;
  z-index: 3;
  top: 0.154rem;
  right: 0.18rem;
  width: 0.436rem;
  height: 0.436rem;
  display: flex;
  align-items: center;
  justify-content: center;

  img {
    width: 100%;
    height: auto;
    display: block;
  }
}

.d-table-center {
  position: absolute;
  z-index: 2;
  top: 28.79%;
  left: 22%;
  right: 22%;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  pointer-events: none;
}

.d-table-spade {
  display: block;
  flex: none;
  width: auto;
  height: 0.552rem;
  margin-top: 0.15rem;
}

.d-table-mode {
  max-width: 82%;
  margin-top: -0.021rem;
  padding: 0 0.19em 0 0.05em;
  color: #ffffff;
  font-family: 'Ubuntu derivative D2', var(--font-family-sans);
  font-size: 0.59rem;
  font-weight: 700;
  font-style: italic;
  line-height: 1.2;
  white-space: nowrap;
  text-shadow: 0 1.474px 2.947px rgba(0, 0, 0, 0.62);
}

.d-table-mode--compact {
  font-size: 0.41rem;
}

.d-table-mode--squid {
  font-size: 0.595rem;

  :root[data-locale='cn'] &,
  :root[data-locale='zh'] & {
    padding-inline: 0.12em;
    font-family: 'Noto Sans SC D2', var(--font-family-sans);
    font-size: 0.449rem;
    font-style: normal;
  }

  :root[data-locale='ja'] &,
  :root[data-locale='ko'] &,
  :root[data-locale='th'] &,
  :root[data-locale='hi'] &,
  :root[data-locale='vi'] & {
    padding-inline: 0.12em;
    font-family: var(--font-family-sans);
    font-style: normal;
  }
}

.d-table-divider {
  flex: none;
  width: 1.641rem;
  height: 1.2px;
  margin-top: 0.072rem;
  background: linear-gradient(
    90deg,
    rgba(148, 255, 0, 0) 0%,
    rgb(148, 255, 0) 20%,
    rgb(148, 255, 0) 80%,
    rgba(148, 255, 0, 0) 100%
  );

  @include theme-light-own {
    background: linear-gradient(
      90deg,
      rgba(154, 255, 0, 0) 0%,
      rgb(154, 255, 0) 20%,
      rgb(154, 255, 0) 80%,
      rgba(154, 255, 0, 0) 100%
    );
  }
}

.d-table-time {
  margin-top: 0.123rem;
  color: #ffffff;
  font-family: 'Ubuntu derivative D2', var(--font-family-sans);
  font-size: 0.295rem;
  font-weight: 500;
  letter-spacing: 0.02rem;
  line-height: 1.2;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
  text-shadow: 0 1.143px 2.286px rgba(0, 0, 0, 0.62);
}

.d-hand-aa {
  position: relative;
  flex: none;
  width: 0.974rem;
  height: 0.974rem;
  margin-top: 0.228rem;
}

.d-card-spades,
.d-card-hearts {
  position: absolute;
  height: auto;
  display: block;
}

.d-card-spades {
  left: 0.018rem;
  top: 0.083rem;
  width: 0.581rem;
  transform: rotate(-12deg);
}

.d-card-hearts {
  left: 0.323rem;
  top: 0.162rem;
  width: 0.609rem;
  transform: rotate(12deg);
}

.d-seat {
  position: absolute;
  z-index: 2;
  aspect-ratio: 1;
  box-sizing: border-box;
  transform: translate(-50%, -50%);

  img {
    display: block;
  }
}

.d-seat--player {
  width: 19.25%;
  overflow: hidden;
  border: 1.069px solid rgba(255, 255, 255, 0.93);
  border-radius: 50%;
  box-shadow:
    0 0.563px 1.125px rgba(0, 0, 0, 0.26),
    0 2.25px 3.375px rgba(0, 0, 0, 0.55);

  img {
    width: 100%;
    height: 100%;
    object-fit: cover;
  }
}

.d-seat--empty {
  width: 18.72%;

  img {
    position: absolute;
    left: -9.375%;
    top: -3.125%;
    width: 118.75%;
    height: 118.75%;
    max-width: none;

    @include theme-light-own {
      left: -9.677%;
      top: -3.226%;
      width: 119.355%;
      height: 119.355%;
    }
  }
}

.d-room-description {
  display: flex;
  flex-direction: column;
  gap: 0.103rem;
  padding: 0.154rem 0.256rem 0.026rem 0.231rem;
  color: #e1e3db;

  @include theme-light-own {
    color: #283125;
  }

  p {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.276rem;
    font-weight: 500;
    line-height: 1.45;
  }
}

.d-room-details {
  height: 1.41rem;
  padding: 0.128rem 0.18rem 0 0.256rem;
  overflow: hidden;
  background: linear-gradient(180deg, #1d1d22 0%, #1e1e23 50%, #1e1e23 100%);

  @include theme-light-own {
    background:
      linear-gradient(
        180deg,
        rgba(255, 254, 255, 0) 0%,
        rgba(255, 254, 255, 0) 66%,
        rgba(255, 254, 255, 0.018) 85%,
        rgba(255, 254, 255, 0.09) 94.5%,
        rgba(255, 254, 255, 0.21) 100%
      ),
      linear-gradient(
        90deg,
        rgba(255, 254, 255, 0.169) 0%,
        rgba(255, 254, 255, 0.106) 0.8%,
        rgba(255, 254, 255, 0.068) 1.6%,
        rgba(255, 254, 255, 0.046) 2.9%,
        rgba(255, 254, 255, 0.03) 4.9%,
        rgba(255, 254, 255, 0) 9.2%,
        rgba(255, 254, 255, 0) 91.4%,
        rgba(255, 254, 255, 0.022) 95.8%,
        rgba(255, 254, 255, 0.047) 97.7%,
        rgba(255, 254, 255, 0.117) 99.2%,
        rgba(255, 254, 255, 0.177) 100%
      ),
      linear-gradient(180deg, #f6f4ee 0%, #ecebe2 55%, #efede5 82%, #efede5 92%, #f1efe9 100%);
  }
}

.d-room-name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #ffffff;
  font-family: var(--c-d-font-strong);
  font-size: 0.323rem;
  font-weight: var(--c-d-strong);
  line-height: 0.41rem;
  text-shadow: 0 0.48px 0.85px rgba(0, 0, 0, 0.63);

  @include theme-light-own {
    color: #0d0e13;
    text-shadow: none;
  }
}

.d-room-row {
  display: flex;
  align-items: flex-start;
  gap: 0.1rem;
  margin-top: 0.026rem;
}

.d-room-meta {
  flex: 1;
  min-width: 0;
}

.d-room-sub,
.d-room-stakes {
  margin: 0;
  overflow: hidden;
  white-space: nowrap;
  color: #c3c1c2;
  font-size: 0.279rem;
  font-weight: 400;
  line-height: 0.359rem;
  text-shadow: 0 0.48px 0.85px rgba(0, 0, 0, 0.63);

  @include theme-light-own {
    color: #34363b;
    text-shadow: none;
  }
}

.d-room-sep {
  margin-inline: 0.45em;

  :root[data-locale='cn'] &,
  :root[data-locale='zh'] &,
  :root[data-locale='ja'] & {
    margin-inline: 0.28em;
  }
}

.d-room-stakes {
  display: flex;
  align-items: center;
  gap: 1em;
  margin-top: 0.105rem;
  font-size: 0.274rem;
}

.d-stake-value {
  margin-left: 0.25em;

  :root[data-locale='cn'] &,
  :root[data-locale='zh'] &,
  :root[data-locale='ja'] & {
    margin-left: 0;
  }
}

.d-join {
  flex: none;
  min-width: 1.026rem;
  height: 0.526rem;
  margin-top: 0.09rem;
  padding: 0 0.128rem;
  border: 0;
  border-radius: 0.195rem;
  background: linear-gradient(
    180deg,
    #90ff28 0%,
    #82f81b 10%,
    #81f919 50%,
    #82f91a 92%,
    #75eb15 100%
  );
  box-shadow: 0 0.65px 1px rgba(0, 0, 0, 0.65);
  color: #030602;
  font-family: var(--c-d-font-strong);
  font-size: 0.249rem;
  font-weight: var(--c-d-strong);
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;

  @include theme-light-own {
    height: 0.564rem;
    margin-top: 0.064rem;
    border-radius: 0.256rem;
    background: linear-gradient(180deg, #94ff0e 0%, #89fb09 50%, #82f800 100%);
    box-shadow: none;
    color: #101010;
    font-size: 0.272rem;
  }

  &:disabled {
    opacity: 0.6;
  }
}
</style>
