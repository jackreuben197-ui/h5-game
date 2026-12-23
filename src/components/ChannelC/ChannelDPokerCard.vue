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
import spadeLight from '@/assets/channelD/spade-outline-light.svg'
import spadeDark from '@/assets/channelD/spade-outline-dark.svg'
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
const spadeSrc = computed(() => (isDark.value ? spadeDark : spadeLight))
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
        <img class="d-table-spade" :src="spadeSrc" alt="" aria-hidden="true" />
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
          <p class="d-room-sub">
            {{ playerCount }}/{{ seatCount }} | {{ modeLabel }} | {{ elapsedTimeText }}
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
  border-radius: 0.205rem;
  background: linear-gradient(
    180deg,
    rgb(31, 30, 36) 0%,
    rgb(30, 29, 35) 14%,
    rgb(29, 28, 34) 65%,
    rgb(29, 28, 34) 88%,
    rgb(28, 27, 33) 100%
  );
  box-shadow: 0 1px 4px rgba(5, 5, 8, 0.12);
  cursor: pointer;

  @include theme-light-own {
    background: #f0efe8;
    box-shadow: 0 1.8px 5px rgba(89, 69, 49, 0.22);
  }
}

.d-table-art {
  position: relative;
  width: 100%;
  aspect-ratio: 187 / 264;
  overflow: hidden;
  background: linear-gradient(
    180deg,
    rgb(26, 26, 32) 0%,
    rgb(26, 27, 31) 2.8%,
    rgb(25, 27, 31) 9.4%,
    rgb(25, 26, 31) 19%,
    rgb(26, 27, 32) 39%,
    rgb(25, 25, 32) 84%,
    rgb(25, 26, 32) 91.5%,
    rgb(24, 25, 31) 96.2%,
    rgb(24, 25, 31) 100%
  );

  @include theme-light-own {
    background: linear-gradient(
      180deg,
      rgb(243, 242, 237) 0%,
      rgb(245, 244, 236) 2.8%,
      rgb(236, 235, 225) 9.4%,
      rgb(233, 232, 220) 19%,
      rgb(234, 233, 222) 39%,
      rgb(235, 234, 222) 84%,
      rgb(234, 234, 222) 91.5%,
      rgb(231, 229, 220) 96.2%,
      rgb(237, 236, 227) 100%
    );
  }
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
  top: 0.282rem;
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
  color: #f8fafc;
  font-size: 0.282rem;
  font-weight: 500;
  line-height: 1.2;

  @include theme-light-own {
    color: #111116;
    font-size: 0.295rem;
    font-weight: 700;
  }
}

.d-media-icon {
  position: absolute;
  z-index: 3;
  top: 0.154rem;
  right: 0.18rem;
  width: 0.41rem;
  height: 0.41rem;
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
  height: 0.51rem;
  margin-top: 0.17rem;
  filter: drop-shadow(0 1px 2px rgba(0, 0, 0, 0.62));
}

.d-table-mode {
  max-width: 82%;
  margin-top: -0.021rem;
  padding-inline: 0.12em;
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
  :root[data-locale='zh'] &,
  :root[data-locale='ja'] &,
  :root[data-locale='ko'] &,
  :root[data-locale='th'] &,
  :root[data-locale='hi'] &,
  :root[data-locale='vi'] & {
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
  width: 19.25%;
  aspect-ratio: 1;
  box-sizing: border-box;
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
  border: 1.069px solid rgba(255, 255, 255, 0.93);
  box-shadow:
    0 0.563px 1.125px rgba(0, 0, 0, 0.26),
    0 2.25px 3.375px rgba(0, 0, 0, 0.55);
}

.d-seat--empty {
  border: 0.755px solid rgba(255, 255, 255, 0.24);
  box-shadow:
    0 0.581px 1.161px rgba(0, 0, 0, 0.26),
    0 2.323px 3.484px rgba(0, 0, 0, 0.28);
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
  padding: 0.077rem 0.154rem 0 0.205rem;
  overflow: hidden;
  background:
    url('@/assets/channelD/info-dark.png') center / 100% 100% no-repeat,
    linear-gradient(180deg, rgb(30, 29, 35) 0%, rgb(29, 29, 35) 50%, rgb(30, 30, 36) 100%);

  @include theme-light-own {
    background:
      url('@/assets/channelD/info-light.png') center / 100% 100% no-repeat,
      linear-gradient(180deg, rgb(243, 241, 235) 0%, rgb(238, 236, 229) 53%, rgb(244, 242, 237) 100%);
  }
}

.d-room-name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #ffffff;
  font-size: 0.333rem;
  font-weight: 500;
  line-height: 1.2;

  @include theme-light-own {
    color: #101015;
    font-size: 0.346rem;
    font-weight: 700;
  }
}

.d-room-row {
  display: flex;
  align-items: flex-start;
  gap: 0.1rem;
  margin-top: 0.072rem;
}

.d-room-meta {
  flex: 1;
  min-width: 0;
}

.d-room-sub,
.d-room-stakes {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #c9c5c6;
  font-size: 0.272rem;
  font-weight: 400;
  line-height: 1.2;

  @include theme-light-own {
    color: #414147;
  }
}

.d-room-stakes {
  display: flex;
  align-items: center;
  gap: 0.24rem;
  margin-top: 0.033rem;

  :root[data-locale='cn'] &,
  :root[data-locale='zh'] & {
    margin-top: 0.138rem;
  }
}

.d-join {
  flex: none;
  min-width: 1.026rem;
  height: 0.564rem;
  padding: 0 0.218rem;
  border: 0;
  border-radius: 0.231rem;
  background:
    linear-gradient(
      180deg,
      rgba(124, 246, 20, 0.22) 0%,
      rgba(133, 253, 25, 0.08) 50%,
      rgba(136, 252, 25, 0.2) 100%
    ),
    linear-gradient(
      90deg,
      rgb(129, 248, 35) 0%,
      rgb(131, 249, 27) 25%,
      rgb(132, 249, 26) 50%,
      rgb(128, 248, 28) 75%,
      rgb(124, 247, 24) 100%
    );
  color: #101010;
  font-size: 0.295rem;
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;

  @include theme-light-own {
    background:
      linear-gradient(
        180deg,
        rgba(145, 255, 16, 0.18) 0%,
        rgba(139, 255, 5, 0.02) 50%,
        rgba(127, 243, 0, 0.32) 100%
      ),
      linear-gradient(
        90deg,
        rgb(139, 250, 7) 0%,
        rgb(139, 251, 10) 25%,
        rgb(144, 252, 12) 50%,
        rgb(136, 250, 8) 75%,
        rgb(135, 250, 4) 100%
      );
  }

  &:disabled {
    opacity: 0.6;
  }
}
</style>
