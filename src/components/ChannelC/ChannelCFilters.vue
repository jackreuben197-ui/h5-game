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
</style>
