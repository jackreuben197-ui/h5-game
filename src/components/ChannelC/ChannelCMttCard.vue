<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import type { MttListRecord } from '@/api/models/roomcenter'
import { getMttStage, MTT_ARTWORK_HEIGHT, type CardSize } from '@/features/channelC/model'
import { formatDateTime } from '@/utils/time'
import { formatUC } from '@/utils/roomVisibility'
import { isMttRegistered } from '@/utils/mttRegistration'
import defaultLarge from '@/assets/channelC/mtt-default-large.png'
import defaultMedium from '@/assets/channelC/mtt-default-medium.png'
import defaultSmall from '@/assets/channelC/mtt-default-small.png'
import { getLocale, t } from '@/i18n'
import {
  multiLanguageTemplateVersion,
  resolveTemplateTextByKey,
} from '@/utils/multiLanguageTemplate'

const props = withDefaults(
  defineProps<{ match: MttListRecord; now: number; size?: CardSize; seriesName?: string }>(),
  {
    size: 'medium',
    seriesName: '',
  },
)
defineEmits<{ open: [match: MttListRecord] }>()
const matchName = computed(() => {
  void multiLanguageTemplateVersion.value
  const rawName = props.match.name || ''
  return (
    resolveTemplateTextByKey(rawName, getLocale()) || t(rawName) || `MTT #${props.match.match_id}`
  )
})
const failedCover = ref(false)
watch(
  () => props.match.mtt_banner_url_c,
  () => {
    failedCover.value = false
  },
)
const defaultCover = computed(
  () => ({ large: defaultLarge, medium: defaultMedium, small: defaultSmall })[props.size],
)
const cover = computed(() =>
  failedCover.value
    ? defaultCover.value
    : props.match.mtt_banner_url_c?.trim() || defaultCover.value,
)
const stage = computed(() => getMttStage(props.match, props.now))
const statusText = computed(() =>
  t(
    {
      registered: 'MTT_State_Registered',
      registering: 'MTT-Applying',
      waiting: 'UIChannelC_WaitingRegistration',
      running: 'UIChannelC_Running',
      finished: 'Mtt_Complete',
    }[stage.value],
  ),
)
const formatLabel = computed(() => t(props.seriesName || props.match.tournament_label || ''))
const actionText = computed(() =>
  t(isMttRegistered(props.match) ? 'MTT_State_Registered' : 'MTT-Apply'),
)
</script>

<template>
  <article class="c-mtt-card" @click="$emit('open', match)">
    <div class="c-mtt-art" :style="{ aspectRatio: `180 / ${MTT_ARTWORK_HEIGHT[size]}` }">
      <img class="c-mtt-cover" :src="cover" alt="" @error="failedCover = true" />
      <span class="c-mtt-status"><i :class="stage"></i>{{ statusText }}</span>
      <span v-if="formatLabel" class="c-mtt-format">{{ formatLabel }}</span>
    </div>
    <div class="c-mtt-details">
      <strong class="c-mtt-name" :title="matchName">
        {{ matchName }}
      </strong>
      <p v-fit-text="{ maxLines: 1, minScale: 0.7 }" class="c-prize">
        {{ t('UIMTT_zongjiangjin') }}
        <b>
          {{
            Number(formatUC(Number(match.prize_base_pool ?? match.prize_pool) || 0)).toLocaleString(
              'en-US',
            )
          }}
        </b>
      </p>
      <p class="c-mtt-time">
        {{
          t(
            'UIChannelC_StartAndPlayers',
            formatDateTime(match.start_time, 'DD/MM HH:mm'),
            match.participants || 0,
          )
        }}
      </p>
      <button class="c-mtt-action" type="button" @click.stop="$emit('open', match)">
        <span v-fit-text="{ maxLines: 1 }" class="c-mtt-action-label">{{ actionText }}</span>
      </button>
    </div>
  </article>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.c-mtt-card {
  overflow: hidden;
  border-radius: 0.256rem;
  background: #fff;
  color: #17191e;
  cursor: pointer;
}

.c-mtt-art {
  position: relative;
  overflow: hidden;
}

.c-mtt-cover {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.c-mtt-status,
.c-mtt-format {
  position: absolute;
  top: 0.18rem;
  display: flex;
  align-items: center;
  height: 0.487rem;
  padding: 0 0.18rem;
  border-radius: 0.5rem;
  background: #07102b;
  color: #fff;
  font-size: 0.256rem;
  font-weight: 500;
  line-height: 1;
}

.c-mtt-status {
  left: 0.18rem;
  gap: 0.1rem;
}

.c-mtt-status i {
  width: 0.205rem;
  height: 0.205rem;
  border-radius: 50%;
  background: #00e3ca;
}

.c-mtt-status i.waiting {
  background: #f2b74d;
}

.c-mtt-status i.registered {
  background: #00e3ae;
}

.c-mtt-format {
  right: 0.154rem;
  padding: 0 0.205rem;
}

.c-mtt-details {
  position: relative;
  height: 1.5385rem;
  padding: 0.128rem 0.205rem 0.1rem 0.23rem;
}

.c-mtt-name {
  display: block;
  max-width: calc(100% - 1.45rem);
  height: 0.41rem;
  font-size: 0.308rem;
  line-height: 0.41rem;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.c-prize {
  max-width: calc(100% - 1.45rem);
  margin: 0.025rem 0 0;
  white-space: nowrap;
  color: #86878e;
  font-size: 0.282rem;
  line-height: 0.46rem;
}

.c-prize b {
  color: #e78632;
  font-size: 0.36rem;
}

.c-mtt-time {
  margin: 0.025rem 0 0;
  color: #86878e;
  font-size: 0.2436rem;
  line-height: 0.333rem;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.c-mtt-action-label {
  display: block;
  box-sizing: border-box;
  width: 100%;
  padding: 0 0.06rem;
  white-space: nowrap;
}
.c-mtt-action {
  position: absolute;
  top: 0.18rem;
  right: 0.205rem;
  width: 1.36rem;
  height: 0.692rem;
  padding: 0;
  border: 0;
  border-radius: 0.205rem;
  background: #02cfbb;
  color: #fff;
  font-size: 0.282rem;
  font-weight: 700;
  cursor: pointer;
}

.c-mtt-card {
  @include theme-dark {
    background: rgba(255, 255, 255, 0.19);
    color: #fff;
  }

  @include version-d {
    font-family: var(--c-d-font);
  }

  @include version-d-dark {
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
    color: #ffffff;
  }

  @include version-d-light {
    border-radius: 8px;
    background: linear-gradient(
      180deg,
      rgb(246, 243, 237) 0%,
      rgb(231, 230, 219) 13%,
      rgb(232, 231, 220) 38%,
      rgb(233, 232, 220) 69%,
      rgb(235, 233, 224) 79%,
      rgb(235, 233, 224) 100%
    );
    box-shadow: 0 2px 4px rgba(88, 71, 53, 0.29);
    color: #0d0e13;
  }
}
.c-mtt-details {
  @include version-d-dark {
    background: linear-gradient(180deg, #1d1d22 0%, #1e1e23 50%, #1e1e23 100%);
  }

  @include version-d-light {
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
.c-mtt-name {
  @include version-d {
    font-family: var(--c-d-font-strong);
    font-weight: var(--c-d-strong);
  }

  @include version-d-dark {
    text-shadow: 0 0.48px 0.85px rgba(0, 0, 0, 0.63);
  }
}
.c-mtt-status,
.c-mtt-format {
  @include version-d {
    background: #07102b;
  }
}
.c-mtt-status i,
.c-mtt-status i.registered {
  @include version-d {
    background: #9aff00;
  }
}
.c-prize,
.c-mtt-time {
  @include theme-dark {
    color: #fff;
  }
}
.c-prize {
  @include version-d {
    color: #86878e;
  }
}
.c-mtt-time {
  @include version-d-dark {
    color: #b8b9c0;
  }

  @include version-d-light {
    color: #86878e;
  }
}
.c-prize b {
  @include theme-dark {
    color: var(--c-mtt-prize-dark, #e78632);
  }

  @include version-d {
    color: #e78632;
  }
}
.c-mtt-action {
  @include version-d {
    font-family: var(--c-d-font-strong);
    font-size: 0.282rem;
    font-weight: var(--c-d-strong);
  }

  @include version-d-dark {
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
  }

  @include version-d-light {
    background: linear-gradient(180deg, #94ff0e 0%, #89fb09 50%, #82f800 100%);
    color: #101010;
  }
}
</style>
