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
import micLight from '@/assets/channelD/mic-lime-light.svg'
import micDark from '@/assets/channelD/mic-lime-dark.svg'
import videoLight from '@/assets/channelD/video-lime-light.svg'
import videoDark from '@/assets/channelD/video-lime-dark.svg'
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
const videoSrc = computed(() => (isDark.value ? videoDark : videoLight))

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
            :src="mediaType === 'video' ? videoSrc : micSrc"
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
      <div class="d-room-meta">
        <strong class="d-room-name" :title="room.name">
          {{ room.name || t('UITexasReport_Label_AllBarPZ') }}
        </strong>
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
  </article>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.d-poker-card {
  position: relative;
  overflow: hidden;
  border: 0.75px solid rgba(222, 220, 238, 0.04);
  border-radius: 0.18rem;
  background: linear-gradient(
    180deg,
    rgb(31, 30, 36) 0%,
    rgb(30, 29, 35) 14%,
    rgb(29, 28, 34) 65%,
    rgb(29, 28, 34) 88%,
    rgb(28, 27, 33) 100%
  );
  box-shadow:
    0 2px 4px rgba(7, 6, 10, 0.19),
    0 0.8px 1.6px rgba(3, 2, 7, 0.21),
    inset 0 0.7px 1.3px rgba(237, 235, 255, 0.02);
  cursor: pointer;

  @include theme-light-own {
    border: 0.8px solid rgba(255, 255, 255, 0.91);
    background: #f0efe8;
    box-shadow:
      0 2.6px 5px rgba(81, 67, 51, 0.14),
      0 1px 2px rgba(73, 62, 50, 0.19),
      inset 0 1px 1.6px rgba(255, 255, 255, 0.6);
  }
}

.d-table-art {
  position: relative;
  width: 100%;
  aspect-ratio: 187 / 233;
  overflow: hidden;
  background: linear-gradient(
    180deg,
    rgb(26, 26, 32) 0%,
    rgb(25, 25, 31) 3.5%,
    rgb(24, 25, 30) 8%,
    rgb(23, 24, 29) 17%,
    rgb(24, 25, 30) 36%,
    rgb(24, 25, 30) 88%,
    rgb(22, 23, 28) 100%
  );

  @include theme-light-own {
    background: linear-gradient(
      180deg,
      rgb(243, 242, 237) 0%,
      rgb(240, 239, 233) 5.5%,
      rgb(230, 229, 220) 19%,
      rgb(231, 231, 220) 40%,
      rgb(235, 235, 225) 71%,
      rgb(232, 232, 220) 92%,
      rgb(238, 238, 230) 100%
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
  background: #94ff00;

  @include theme-light-own {
    background: #9aff00;
  }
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

  @include theme-light-own {
    color: #111116;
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
    rgb(53, 66, 56) 0%,
    rgb(43, 54, 51) 35%,
    rgb(41, 53, 51) 61%,
    rgb(20, 31, 27) 100%
  );
  box-shadow:
    0 1px 2px rgba(4, 8, 16, 0.4),
    0 3px 6px rgba(0, 0, 0, 0.56),
    inset 0 0 1px rgba(136, 149, 141, 0.14);

  @include theme-light-own {
    background: linear-gradient(
      180deg,
      rgb(181, 204, 166) 0%,
      rgb(130, 172, 104) 30%,
      rgb(96, 147, 69) 63%,
      rgb(38, 93, 27) 100%
    );
    box-shadow:
      0 3px 2.5px rgba(32, 45, 17, 0.25),
      inset 0 1px 1px rgba(223, 235, 199, 0.35);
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
    rgb(41, 71, 45) 0%,
    rgb(32, 68, 32) 35%,
    rgb(28, 63, 28) 68%,
    rgb(17, 50, 20) 100%
  );
  box-shadow: 0 0 3px rgba(28, 94, 37, 0.54);

  @include theme-light-own {
    background: linear-gradient(
      180deg,
      rgb(127, 192, 67) 0%,
      rgb(82, 164, 29) 35%,
      rgb(56, 136, 15) 68%,
      rgb(34, 101, 8) 100%
    );
    box-shadow: 0 0 4px rgba(100, 186, 23, 0.6);
  }
}

.d-table-ring-core {
  width: 100%;
  height: 100%;
  padding: 1.25%;
  border-radius: inherit;
  background: #abff32;
  box-shadow:
    0 0 4px rgba(52, 239, 0, 0.26),
    0 0 1.2px rgba(114, 241, 0, 0.46);

  @include theme-light-own {
    background: #a4ff14;
    box-shadow:
      0 0 5px rgba(112, 240, 0, 0.43),
      0 0 2px rgba(136, 255, 0, 0.87);
  }
}

.d-table-bevel {
  width: 100%;
  height: 100%;
  padding: 5.4%;
  border-radius: inherit;
  background: linear-gradient(
    180deg,
    rgb(33, 90, 24) 0%,
    rgb(27, 74, 31) 35%,
    rgb(25, 67, 27) 68%,
    rgb(17, 56, 23) 100%
  );
  box-shadow: inset 0 0 1.6px rgba(85, 205, 6, 0.23);

  @include theme-light-own {
    background: linear-gradient(180deg, #327a09 0%, #22670c 50%, #185410 100%);
    box-shadow: inset 0 0 1.5px rgba(128, 255, 0, 0.38);
  }
}

.d-table-felt {
  width: 100%;
  height: 100%;
  border-radius: inherit;
  background: linear-gradient(
    180deg,
    rgb(48, 51, 58) 0%,
    rgb(46, 49, 56) 15%,
    rgb(43, 46, 53) 20%,
    rgb(39, 41, 47) 32%,
    rgb(33, 34, 41) 54%,
    rgb(31, 31, 39) 67%,
    rgb(31, 33, 41) 84%,
    rgb(32, 35, 42) 100%
  );
  box-shadow: inset 0 0 5px rgba(8, 15, 20, 0.47);

  @include theme-light-own {
    background: linear-gradient(
      180deg,
      rgb(48, 57, 55) 0%,
      rgb(45, 54, 53) 23%,
      rgb(40, 49, 48) 39%,
      rgb(36, 45, 44) 58%,
      rgb(34, 43, 42) 100%
    );
    box-shadow: inset 0 0 6px rgba(2, 23, 15, 0.53);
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
  color: #94ff00;
  font-size: 0.48rem;
  font-weight: 700;
  line-height: 1;
  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.62);

  @include theme-light-own {
    color: #9aff00;
  }
}

.d-table-mode {
  color: #ffffff;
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

.d-table-mode--squid {
  max-width: 100%;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  font-size: 0.4rem;
  font-weight: 700;
  font-style: normal;
  line-height: 1.2;
  letter-spacing: 0;
}

.d-table-divider {
  width: 68%;
  height: 1.2px;
  margin: 0.03rem 0;
  background: linear-gradient(
    90deg,
    rgba(148, 255, 0, 0) 0%,
    rgb(148, 255, 0) 30%,
    rgb(148, 255, 0) 70%,
    rgba(148, 255, 0, 0) 100%
  );

  @include theme-light-own {
    background: linear-gradient(
      90deg,
      rgba(154, 255, 0, 0) 0%,
      rgb(154, 255, 0) 30%,
      rgb(154, 255, 0) 70%,
      rgba(154, 255, 0, 0) 100%
    );
  }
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
  border: 0.95px solid rgba(255, 255, 255, 0.93);
  box-shadow:
    0 0.5px 1px rgba(0, 0, 0, 0.26),
    0 2px 3px rgba(0, 0, 0, 0.55);
}

.d-seat--empty {
  width: 16.6%;
  border: 0.65px solid rgba(255, 255, 255, 0.24);
  box-shadow:
    0 0.5px 1px rgba(0, 0, 0, 0.26),
    0 2px 3px rgba(0, 0, 0, 0.28);
}

.d-room-description {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 0.14rem 0.2rem 0.1rem;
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
  background: linear-gradient(
    180deg,
    rgb(31, 30, 36) 0%,
    rgb(30, 29, 35) 14%,
    rgb(29, 28, 34) 65%,
    rgb(29, 28, 34) 88%,
    rgb(28, 27, 33) 100%
  );

  @include theme-light-own {
    background: linear-gradient(
      180deg,
      rgb(243, 243, 236) 0%,
      rgb(241, 240, 234) 27%,
      rgb(237, 237, 229) 67%,
      rgb(238, 238, 230) 86%,
      rgb(243, 241, 235) 100%
    );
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

  @include theme-light-own {
    color: #101015;
    font-weight: 700;
  }
}

.d-room-sub,
.d-room-stakes {
  margin: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  color: #c4c7cf;
  font-size: 0.272rem;
  font-weight: 400;
  line-height: 1.2;

  @include theme-light-own {
    color: #414147;
    font-size: 0.266rem;
  }
}

.d-room-stakes {
  display: flex;
  align-items: center;
  gap: 0.18rem;
}

.d-join {
  flex: none;
  min-width: 1.026rem;
  height: 0.564rem;
  padding: 0 0.18rem;
  border: 0;
  border-radius: 0.23rem;
  background: #9aff00;
  color: #101010;
  font-size: 0.295rem;
  font-weight: 700;
  line-height: 1;
  cursor: pointer;

  @include theme-light-own {
    min-width: 1.004rem;
    height: 0.552rem;
    border-radius: 0.226rem;
    font-size: 0.289rem;
  }

  &:disabled {
    opacity: 0.6;
  }
}
</style>
