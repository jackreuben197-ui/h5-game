<script setup lang="ts">
import { computed } from 'vue'
import { t } from '@/i18n'
import type { MttFilter, PokerFilter } from '@/features/channelC/model'
import {
  formatRoomBlind,
  toggleFilterValue,
  type ChannelCFilterOption,
} from '@/features/channelC/filters'
import ChannelCMultiSelect from './ChannelCMultiSelect.vue'

const props = defineProps<{
  section: 'poker' | 'mtt'
  blinds: number[]
  tournamentTypes: ChannelCFilterOption<number>[]
  versionD?: boolean
}>()
const poker = defineModel<PokerFilter[]>('poker', { required: true })
const blind = defineModel<number[]>('blind', { required: true })
const tournament = defineModel<number[]>('tournament', { required: true })
const mtt = defineModel<MttFilter[]>('mtt', { required: true })
const pokerOptions = computed<ChannelCFilterOption<PokerFilter>[]>(() => [
  { value: 'nlh', label: t('adaptation10022') },
  { value: 'plo', label: t('adaptation10009') },
  { value: 'short', label: t('PokerType_2') },
])
const tournamentOptions = computed(() =>
  props.tournamentTypes.map((option) => ({ ...option, label: t(option.label) })),
)
const mttOptions = [
  { value: 'free', label: 'MTT_List_Freegame' },
  { value: 'paid', label: 'UIChannelC_PaidMatches' },
  { value: 'hunter', label: 'MTT_List_Huntergame' },
  { value: 'snowball', label: 'UIChannelC_SnowballMatches' },
] as const

function reveal(event: Event) {
  if (!props.versionD) return
  const button = event.currentTarget as HTMLElement | null
  const box = button?.parentElement
  if (!button || !box) return
  const area = box.getBoundingClientRect()
  const rect = button.getBoundingClientRect()
  const inset = rect.height * 0.2
  if (rect.left < area.left) {
    box.scrollBy({ left: rect.left - area.left - inset, behavior: 'smooth' })
  } else if (rect.right > area.right) {
    box.scrollBy({ left: rect.right - area.right + inset, behavior: 'smooth' })
  }
}
</script>

<template>
  <div class="c-filter-row" :class="`c-filter-row--${section}`">
    <template v-if="section === 'poker'">
      <ChannelCMultiSelect
        v-model="poker"
        :all-label="t('UIChannelC_AllTables')"
        :options="pokerOptions"
      />
      <div class="c-filter-options" role="group" :aria-label="t('adaptation20006')">
        <button
          v-for="value in blinds"
          :key="value"
          type="button"
          class="c-filter"
          :class="{ selected: blind.includes(value) }"
          :aria-pressed="blind.includes(value)"
          @click="(blind = toggleFilterValue(blind, value)), reveal($event)"
        >
          {{ formatRoomBlind(value) }}
        </button>
      </div>
    </template>
    <template v-else>
      <ChannelCMultiSelect
        v-model="tournament"
        :all-label="t('UIChannelC_AllMatchesShort')"
        :options="tournamentOptions"
      />
      <div class="c-filter-options" role="group" :aria-label="t('UIChannelC_AllMatches')">
        <button
          v-for="option in mttOptions"
          :key="option.value"
          type="button"
          class="c-filter"
          :class="{ selected: mtt.includes(option.value) }"
          :aria-pressed="mtt.includes(option.value)"
          @click="(mtt = toggleFilterValue(mtt, option.value)), reveal($event)"
        >
          {{ t(option.label) }}
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.c-filter-row {
  position: sticky;
  top: 0;
  z-index: 3;
  display: flex;
  align-items: center;
  gap: 0.128rem;
  min-width: 0;
  margin: 0 calc(var(--c-page-gutter, 0.256rem) * -1);
  padding: 0.25rem 0.333rem;
  -webkit-backdrop-filter: blur(0.3rem);
  backdrop-filter: blur(0.3rem);
}
.c-filter-options {
  display: flex;
  flex: 1;
  gap: 0.128rem;
  min-width: 0;
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}
.c-filter {
  flex: 1 0 calc((100% - 0.512rem) / 5);
  min-width: max-content;
  box-sizing: border-box;
  padding: 0.227rem 0.22rem;
  border: 0;
  border-radius: 0.44rem;
  background: #fff;
  color: #000;
  font: inherit;
  font-size: 0.29rem;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;

  @include version-d {
    position: relative;
    flex: none;
    min-width: 1.333rem;
    height: 0.821rem;
    padding: 0 0.308rem;
    border-radius: 0.256rem;
    color: #fff;
    font-family: var(--c-d-font);
    font-size: 0.346rem;
    font-weight: 500;
    line-height: 0.462rem;
  }

  @include version-d-dark {
    background: linear-gradient(180deg, #202125 0%, #1b1c21 100%);
    box-shadow: inset 0 0 0 0.6px rgba(181, 181, 185, 0.4);
  }

  @include version-d-light {
    background: linear-gradient(180deg, #2d2d2d 0%, #292a2a 50%, #242425 100%);
  }
}
.c-filter-row--poker .c-filter {
  padding-inline: 0.108rem;

  @include version-d {
    padding-inline: 0.308rem;
  }
}
.c-filter.selected {
  background: #02cfbb;
  color: #fff;

  @include version-d {
    background: linear-gradient(180deg, #91ff0e 0%, #89fa0d 50%, #83f607 100%);
    box-shadow: none;
    color: #101108;
    font-family: var(--c-d-font-strong);
    font-weight: var(--c-d-strong);
  }

  @include version-d-dark {
    background: linear-gradient(180deg, #8bfd22 0%, #83f81c 50%, #7df318 100%);
  }
}
.c-filter-row {
  @include version-d {
    gap: 0.154rem;
    padding: 0.154rem 0.154rem 0.205rem;
  }
}
.c-filter-options {
  @include version-d {
    gap: 0.154rem;
    margin-block: -0.154rem;
    padding-block: 0.154rem;
  }
}
.c-filter::after {
  @include version-d {
    content: '';
    position: absolute;
    inset: -0.154rem 0;
  }
}
@media (min-width: 600px) {
  .c-filter-row {
    padding-inline: var(--c-page-gutter, 0.333rem);

    @include version-d {
      padding-inline: var(--c-page-gutter, 0.333rem);
    }
  }
  .c-filter,
  .c-filter-row--poker .c-filter {
    flex: 0 0 auto;
    padding-inline: 0.3rem;
  }
}
.c-filter-row {
  @include version-d {
    gap: 0.1878rem;
    padding: 0.3286rem 0.1878rem;
  }

  @include version-d-light {
    top: 0.1408rem;
    height: 1.0094rem;
    box-sizing: border-box;
    margin: 0.1408rem calc(0.1408rem - var(--c-page-gutter, 0.256rem)) 0.1643rem;
    padding: 0 0.1526rem;
    border-radius: 0.5047rem;
    background: rgba(44, 46, 54, 0.86);
    box-shadow:
      0 0.1408rem 0.3286rem rgba(0, 0, 0, 0.28),
      inset 0 0 0 0.0176rem rgba(255, 255, 255, 0.55),
      inset 0 1px 0 rgba(255, 255, 255, 0.3);
    -webkit-backdrop-filter: blur(0.3521rem) saturate(180%);
    backdrop-filter: blur(0.3521rem) saturate(180%);
  }

  .c-filter-options {
    @include version-d {
      gap: 0.1526rem;
      border-radius: 0.3521rem;
    }
  }

  .c-filter,
  :deep(.c-multiselect) {
    @include version-d {
      height: 0.6808rem;
      border-radius: 0.3521rem;
      font-size: 0.3169rem;
    }

    @include version-d-light {
      height: 0.6221rem;
    }
  }

  .c-filter {
    @include version-d {
      min-width: 1.2441rem;
      padding-inline: 0.2347rem;
      background: rgba(255, 255, 255, 0.09);
      box-shadow:
        inset 0 0 0 0.5px rgba(255, 255, 255, 0.22),
        inset 0 1px 0 rgba(255, 255, 255, 0.2);
      -webkit-backdrop-filter: blur(0.3286rem) saturate(150%);
      backdrop-filter: blur(0.3286rem) saturate(150%);
    }

    @include version-d-light {
      background: rgba(255, 255, 255, 0.16);
      box-shadow: inset 0 0 0 0.0176rem rgba(255, 255, 255, 0.95);
      -webkit-backdrop-filter: none;
      backdrop-filter: none;
    }
  }

  .c-filter.selected,
  :deep(.c-multiselect),
  :deep(.c-multiselect.selected) {
    @include version-d {
      background: #7dff14;
      box-shadow: 0 0.0469rem 0.2347rem rgba(125, 255, 20, 0.45);
      color: #0b1402;
      font-family: var(--c-d-font-strong);
      font-weight: 700;
    }
  }

  :deep(.c-multiselect) {
    @include version-d {
      min-width: 2.1244rem;
      max-width: 3.6rem;
      padding-inline: 0.3169rem 0.27rem;
      font-size: 0.3052rem;
    }

    .c-multiselect-chevron--black {
      @include version-d {
        display: block;
        width: 0.2347rem;
        height: 0.1408rem;
        content: url('@/assets/channelD/lobby-chevron.svg');
      }
    }

    .c-multiselect-chevron--white {
      @include version-d {
        display: none;
      }
    }
  }
}
@media (min-width: 600px) {
  .c-filter-row {
    @include version-d-dark {
      padding-inline: var(--c-page-gutter, 0.333rem);
    }

    @include version-d-light {
      margin-inline: 0;
    }
  }
}
</style>
