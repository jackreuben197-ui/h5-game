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
import handAa from '@/assets/channelD/lobby-hand-aa.svg'
import micIcon from '@/assets/channelD/lobby-mic.svg'
import videoIcon from '@/assets/channelD/lobby-video.svg'
import spadeLight from '@/assets/channelD/lobby-spade-light.svg'
import spadeDark from '@/assets/channelD/lobby-spade-dark.svg'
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
const SEAT_X = { left: 21.17, right: 79.08, farLeft: 19.22, farRight: 81.02, center: 50.12 }
const TABLE_SEATS: Record<number, ReadonlyArray<readonly [number, number]>> = {
  2: [
    [SEAT_X.center, 0],
    [SEAT_X.center, 1],
  ],
  3: [
    [SEAT_X.center, 0],
    [SEAT_X.right, 0.835],
    [SEAT_X.left, 0.835],
  ],
  4: [
    [SEAT_X.center, 0],
    [SEAT_X.farRight, 0.5],
    [SEAT_X.center, 1],
    [SEAT_X.farLeft, 0.5],
  ],
  5: [
    [SEAT_X.center, 0],
    [SEAT_X.farRight, 0.22],
    [SEAT_X.right, 0.835],
    [SEAT_X.left, 0.835],
    [SEAT_X.farLeft, 0.22],
  ],
  6: [
    [SEAT_X.center, 0],
    [SEAT_X.farRight, 0.22],
    [SEAT_X.farRight, 0.78],
    [SEAT_X.center, 1],
    [SEAT_X.farLeft, 0.78],
    [SEAT_X.farLeft, 0.22],
  ],
  7: [
    [SEAT_X.center, 0],
    [SEAT_X.right, 0.165],
    [SEAT_X.farRight, 0.5],
    [SEAT_X.right, 0.835],
    [SEAT_X.left, 0.835],
    [SEAT_X.farLeft, 0.5],
    [SEAT_X.left, 0.165],
  ],
  8: [
    [SEAT_X.center, 0],
    [SEAT_X.right, 0.165],
    [SEAT_X.farRight, 0.5],
    [SEAT_X.right, 0.835],
    [SEAT_X.center, 1],
    [SEAT_X.left, 0.835],
    [SEAT_X.farLeft, 0.5],
    [SEAT_X.left, 0.165],
  ],
  9: [
    [36, 0.034],
    [64.24, 0.034],
    [SEAT_X.farRight, 0.25],
    [SEAT_X.farRight, 0.56],
    [SEAT_X.right, 0.835],
    [SEAT_X.center, 1],
    [SEAT_X.left, 0.835],
    [SEAT_X.farLeft, 0.56],
    [SEAT_X.farLeft, 0.25],
  ],
}
const seatSlots = computed(() => {
  const slots = getVerticalTableSeats(props.room)
  const positions = TABLE_SEATS[slots.length] ?? TABLE_SEATS[9]!
  return slots.flatMap((slot, index) => {
    const position = positions[index]
    if (!position) return []
    const left = `${position[0]}%`
    const top = `calc((90 + ${position[1]} * var(--d-ring-h)) / var(--d-art-h) * 100%)`
    return [{ ...slot, left, top }]
  })
})
const ringMask = computed(() => {
  const holes = seatSlots.value
    .filter((slot) => !slot.user)
    .map(
      (slot) =>
        `radial-gradient(ellipse 8.6% calc(3535% / var(--d-art-h)) at ${slot.left} ${slot.top}, transparent 97%, #000 100%)`,
    )
  if (!holes.length) return undefined
  const image = holes.join(', ')
  return {
    maskImage: image,
    maskComposite: 'intersect',
    WebkitMaskImage: image,
    WebkitMaskComposite: 'source-in',
  }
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
    :class="{ 'd-poker-card--described': descriptions.length }"
    :aria-label="room.name || t('UITexasReport_Label_AllBarPZ')"
    :aria-busy="joining"
    @click="!joining && $emit('join', room)"
  >
    <div class="d-table-art">
      <div class="d-table-ring" :style="ringMask" aria-hidden="true"></div>

      <span class="d-status-dot" aria-hidden="true"></span>
      <span class="d-playing">{{ t('UIChannelC_Playing', playerCount, seatCount) }}</span>
      <span v-if="mediaType" class="d-media-icon" data-tabbar-refraction-live>
        <img
          :src="mediaType === 'video' ? videoIcon : micIcon"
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
        <img class="d-hand-aa" :src="handAa" alt="" aria-hidden="true" />
      </div>

      <template v-for="slot in seatSlots" :key="slot.seat">
        <div
          v-if="slot.user"
          class="d-seat d-seat--player"
          :data-seat="slot.seat"
          data-tabbar-refraction-live
          :style="{ left: slot.left, top: slot.top }"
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
          :style="{ left: slot.left, top: slot.top }"
        ></div>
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
  --d-art-h: 577;
  --d-ring-h: 429;
  position: relative;
  isolation: isolate;
  overflow: hidden;
  border-radius: 0.2582rem;
  background: rgba(255, 255, 255, 0.09);
  box-shadow:
    0 0.1408rem 0.3521rem rgba(0, 0, 0, 0.3),
    inset 0 0 0 0.5px rgba(255, 255, 255, 0.22),
    inset 0 1px 0 rgba(255, 255, 255, 0.2);
  -webkit-backdrop-filter: blur(0.3286rem) saturate(150%);
  backdrop-filter: blur(0.3286rem) saturate(150%);
  font-family: var(--c-d-font);
  cursor: pointer;

  @include theme-light-own {
    border-radius: 0.446rem;
    background: rgba(72, 75, 84, 0.66);
    box-shadow:
      0 0 0 0.5px rgba(0, 0, 0, 0.07),
      inset 0 0 0 0.0176rem rgba(255, 255, 255, 0.9);
    -webkit-backdrop-filter: blur(0.2582rem) saturate(170%);
    backdrop-filter: blur(0.2582rem) saturate(170%);
  }
}

.d-poker-card--described {
  --d-art-h: 521;
  --d-ring-h: 380;
}

.d-table-art {
  position: relative;
  width: 100%;
  aspect-ratio: 411 / var(--d-art-h);
}

.d-table-ring {
  position: absolute;
  inset: 0;
  pointer-events: none;

  &::before {
    content: '';
    position: absolute;
    top: calc(85 / var(--d-art-h) * 100%);
    left: 18.98%;
    width: 62.04%;
    height: calc(var(--d-ring-h) / var(--d-art-h) * 100%);
    border-radius: 999px;
    background: rgba(255, 255, 255, 0.06);
    box-shadow:
      inset 0 0 0 0.0352rem #7dff14,
      0 0 0.1878rem #7dff14,
      inset 0 0 0.2113rem rgba(125, 255, 20, 0.35);

    @include theme-light-own {
      background: rgba(20, 22, 26, 0.28);
      box-shadow: inset 0 0 0 0.0235rem #63c70d;
    }
  }
}

.d-status-dot {
  position: absolute;
  z-index: 3;
  top: 0.27rem;
  left: 0.2465rem;
  width: 0.1761rem;
  height: 0.1761rem;
  border-radius: 50%;
  background: #7dff14;
}

.d-playing {
  position: absolute;
  z-index: 3;
  top: 0.0939rem;
  left: 0.5634rem;
  right: 0.6338rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #ffffff;
  font-family: var(--c-d-font-strong);
  font-size: 0.27rem;
  font-weight: var(--c-d-strong);
  line-height: 0.5164rem;
}

.d-media-icon {
  position: absolute;
  z-index: 3;
  top: 0.1408rem;
  right: 0.1643rem;
  width: 0.446rem;
  height: 0.4695rem;
  display: flex;
  align-items: center;
  justify-content: center;

  img {
    max-width: 100%;
    height: 100%;
    display: block;
    object-fit: contain;
  }
}

.d-table-center {
  position: absolute;
  z-index: 2;
  top: calc(172 / var(--d-art-h) * 100%);
  left: 22%;
  right: 22%;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  margin-top: 0.1056rem;
  pointer-events: none;

  .d-poker-card--described & {
    top: calc(153 / var(--d-art-h) * 100%);
  }
}

.d-table-spade {
  display: block;
  flex: none;
  width: auto;
  height: 0.4812rem;
  margin-top: -0.0211rem;
  margin-bottom: -0.0493rem;

  @include theme-light-own {
    margin-top: 0.0704rem;
    margin-bottom: -0.1408rem;
  }
}

.d-table-mode {
  max-width: 100%;
  margin-top: 0.1643rem;
  padding: 0 0.12em 0 0.05em;
  color: #ffffff;
  font-family: 'Ubuntu derivative D2', var(--font-family-sans);
  font-size: 0.5164rem;
  font-weight: 700;
  font-style: italic;
  line-height: 0.6338rem;
  white-space: nowrap;
}

.d-table-mode--compact {
  font-size: 0.3991rem;
}

.d-table-mode--squid {
  font-size: 0.446rem;

  :root[data-locale='cn'] &,
  :root[data-locale='zh'] & {
    padding-inline: 0.12em;
    font-family: 'Noto Sans SC D2', var(--font-family-sans);
    font-size: 0.4225rem;
    font-style: normal;
    letter-spacing: 0.0117rem;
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
  width: 1.4085rem;
  height: 0.0235rem;
  margin-top: 0.0939rem;
  background: #7dff14;
}

.d-table-time {
  margin-top: 0.0587rem;
  color: #ffffff;
  font-family: 'Ubuntu derivative D2', var(--font-family-sans);
  font-size: 0.2934rem;
  font-weight: 500;
  line-height: 0.4225rem;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;

  @include theme-light-own {
    margin-top: 0.0939rem;
  }
}

.d-hand-aa {
  display: block;
  flex: none;
  width: 1.2676rem;
  height: 1.0798rem;
  margin-top: 0.1643rem;

  @include theme-light-own {
    margin-top: 0.1408rem;
  }
}

.d-seat {
  position: absolute;
  z-index: 2;
  width: 18%;
  aspect-ratio: 1;
  box-sizing: border-box;
  border-radius: 50%;
  transform: translate(-50%, -50%);
}

.d-seat--player {
  box-shadow:
    0 0 0 0.0235rem rgba(255, 255, 255, 0.6),
    0 0.0704rem 0.1643rem rgba(0, 0, 0, 0.4);

  img {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    object-fit: cover;
  }
}

.d-seat--empty {
  background:
    linear-gradient(rgba(255, 255, 255, 0.13), rgba(255, 255, 255, 0.13)),
    rgba(125, 255, 20, 0.13);
  box-shadow:
    0 0.1408rem 0.3521rem rgba(0, 0, 0, 0.3),
    inset 0 0 0 0.5px rgba(255, 255, 255, 0.22),
    inset 0 1px 0 rgba(255, 255, 255, 0.2);

  @include theme-light-own {
    background: rgba(236, 238, 243, 0.55);
    box-shadow:
      0 0 0 0.5px rgba(0, 0, 0, 0.06),
      inset 0 0 0 0.0176rem rgba(255, 255, 255, 0.95),
      0 0.0939rem 0.2817rem rgba(0, 0, 0, 0.07);
  }

  &::before,
  &::after {
    content: '';
    position: absolute;
    left: 50%;
    background: #bfc1ce;
    transform: translateX(-50%);

    @include theme-light-own {
      background: #aaaabb;
    }
  }

  &::before {
    top: 24%;
    width: 25%;
    height: 25%;
    border-radius: 50%;
  }

  &::after {
    top: 53.5%;
    width: 47.2%;
    height: 22.2%;
    border-radius: 50% 50% 12% 12% / 100% 100% 25% 25%;
  }
}

.d-room-description {
  padding: 0 0.2347rem;
  color: #ffffff;

  @include theme-light-own {
    padding-bottom: 0.1408rem;
  }

  p {
    margin: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: 0.2465rem;
    font-weight: 500;
    line-height: 0.446rem;
  }
}

.d-room-details {
  height: 1.4437rem;
  box-sizing: border-box;
  padding: 0.0587rem 0.1408rem 0 0.2347rem;
  overflow: hidden;
  background: rgba(255, 255, 255, 0.08);
  box-shadow: inset 0 0.5px 0 rgba(255, 255, 255, 0.18);

  @include theme-light-own {
    box-shadow: none;
  }
}

.d-room-name {
  display: block;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #ffffff;
  font-family: var(--c-d-font-strong);
  font-size: 0.3169rem;
  font-weight: 700;
  line-height: 0.493rem;
}

.d-room-row {
  display: flex;
  align-items: flex-start;
  gap: 0.0939rem;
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
  color: #d0d3dc;
  font-size: 0.2582rem;
  font-weight: 400;
  line-height: 0.3873rem;

  @include theme-light-own {
    color: #e4e5ea;
  }
}

.d-room-sep {
  margin-inline: 0.45em;
}

.d-room-stakes {
  display: flex;
  align-items: center;
  gap: 1em;
}

.d-stake-value {
  margin-left: 0.25em;
}

.d-join {
  flex: none;
  min-width: 1.0211rem;
  height: 0.5282rem;
  margin-top: 0.0704rem;
  margin-bottom: 0.2113rem;
  padding: 0 0.1291rem;
  border: 0;
  border-radius: 0.1878rem;
  background: rgba(125, 255, 20, 0.92);
  box-shadow:
    0 0.0469rem 0.2113rem rgba(125, 255, 20, 0.35),
    inset 0 0 0 0.5px #d5ffb0;
  color: #0b1402;
  font-family: var(--c-d-font-strong);
  font-size: 0.2465rem;
  font-weight: 700;
  line-height: 1.2;
  white-space: nowrap;
  cursor: pointer;

  &:disabled {
    opacity: 0.6;
  }
}
</style>
