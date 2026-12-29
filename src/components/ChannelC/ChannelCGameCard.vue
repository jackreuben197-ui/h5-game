<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ExtendGameRecord } from '@/api/casino'
import { getGameImage, type GameCardSize } from '@/features/channelC/model'
import { t } from '@/i18n'

const props = defineProps<{ game: ExtendGameRecord; size?: GameCardSize }>()
defineEmits<{ play: [game: ExtendGameRecord] }>()
const name = computed(() => props.game.game_name || '')
const cover = computed(() => getGameImage(props.game, props.size))
const failedCover = ref(false)
const showCover = computed(() => Boolean(cover.value) && !failedCover.value)
</script>

<template>
  <article
    class="c-game-card"
    :class="[size && `c-game-card--${size}`, { 'c-game-card--empty': !showCover }]"
    @click="$emit('play', game)"
  >
    <img
      v-if="showCover"
      class="c-game-cover"
      :src="cover"
      :alt="name"
      loading="lazy"
      @error="failedCover = true"
    />
    <div v-else class="c-game-cover c-game-cover--empty" />
    <div class="c-game-details">
      <strong class="c-game-name" :title="name">{{ name }}</strong>
      <button type="button" class="c-game-join" @click.stop="$emit('play', game)">
        <span v-fit-text="{ maxLines: 1, minScale: 0.5 }">{{ t('UIChannelC_JoinShort') }}</span>
      </button>
    </div>
  </article>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.c-game-card {
  overflow: hidden;
  border-radius: 0.24rem;
  background: #fff;
  cursor: pointer;

  @include theme-dark {
    background: rgba(255, 255, 255, 0.19);
  }

  @include version-d-dark {
    background: rgba(255, 255, 255, 0.09);
    box-shadow:
      0 0.1408rem 0.3521rem rgba(0, 0, 0, 0.3),
      inset 0 0 0 0.5px rgba(255, 255, 255, 0.22),
      inset 0 1px 0 rgba(255, 255, 255, 0.2);
    -webkit-backdrop-filter: blur(0.3286rem) saturate(150%);
    backdrop-filter: blur(0.3286rem) saturate(150%);
  }
}
.c-game-cover {
  display: block;
  width: 100%;
  aspect-ratio: 183 / 146.25;
  object-fit: cover;
}
.c-game-card--empty {
  @include theme-light-own {
    box-shadow:
      0 0 0 1px rgba(0, 0, 0, 0.08),
      0 2px 8px rgba(0, 0, 0, 0.06);
  }
}
.c-game-cover--empty {
  background: linear-gradient(150deg, rgba(60, 80, 100, 0.2), rgba(60, 80, 100, 0.1));

  @include theme-dark {
    background: rgba(255, 255, 255, 0.08);
  }
}
.c-game-card--xlarge .c-game-cover {
  aspect-ratio: 175 / 380;
}
.c-game-card--large .c-game-cover {
  aspect-ratio: 175 / 190;
}
.c-game-card--medium .c-game-cover {
  aspect-ratio: 175 / 146;
}
.c-game-card--small .c-game-cover {
  aspect-ratio: 175 / 116;
}
.c-game-details {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.1rem;
  height: 0.685rem;
  padding: 0 0.2055rem 0 0.274rem;
}
.c-game-name {
  min-width: 0;
  overflow: hidden;
  color: #080808;
  font-size: 0.325rem;
  text-overflow: ellipsis;
  white-space: nowrap;

  @include theme-dark {
    color: #fff;
  }
}
.c-game-join {
  flex: none;
  width: 1.0616rem;
  height: 0.565rem;
  padding: 0 0.04rem;
  border: 0;
  border-radius: 0.154rem;
  background: #12c5a5;
  color: #fff;
  font-size: 0.291rem;
  font-weight: 500;
  cursor: pointer;

  @include version-d {
    background: rgba(125, 255, 20, 0.92);
    box-shadow:
      0 0.0469rem 0.2113rem rgba(125, 255, 20, 0.35),
      inset 0 0 0 0.5px #d5ffb0;
    color: #0b1402;
    font-weight: 700;
  }

  span {
    display: block;
    white-space: nowrap;
  }
}
</style>
