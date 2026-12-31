<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { t } from '@/i18n'
import type { MttFilter, MttGameplayFilter, PokerFilter } from '@/features/channelC/model'
import {
  computeCollapsedBlindsLayout,
  formatRoomBlind,
  type CollapsedBlindsLayout,
} from '@/features/channelC/filters'

const props = defineProps<{
  section: 'poker' | 'mtt'
  pokerGameplays: PokerFilter[]
  showPokerGameplayRow: boolean
  blinds: number[]
  showBlindRow: boolean
  mttGameplays: MttGameplayFilter[]
  showMttGameplayRow: boolean
  mttCategories: MttFilter[]
  showMttCategoryRow: boolean
}>()

const poker = defineModel<PokerFilter | null>('poker', { required: true })
const blind = defineModel<number | null>('blind', { required: true })
const mttGameplay = defineModel<MttGameplayFilter | null>('mttGameplay', { required: true })
const mtt = defineModel<MttFilter | null>('mtt', { required: true })

const GAMEPLAY_LABEL_KEYS: Record<PokerFilter, string> = {
  nlh: 'adaptation10022',
  plo: 'adaptation10009',
  short: 'PokerType_2',
  aof: 'BetType_2',
}

const MTT_CATEGORY_LABEL_KEYS: Record<MttFilter, string> = {
  free: 'MTT_List_Freegame',
  paid: 'UIChannelC_PaidMatches',
  hunter: 'MTT_List_Huntergame',
  snowball: 'UIChannelC_SnowballMatches',
}

const allLabel = computed(() => t('UIMatch_GtO8YEdb'))
const moreLabel = computed(() => t('UITexasMenu_More'))
const collapseLabel = computed(() => t('UIMinePutAway'))

const pokerGameplayOptions = computed(() =>
  props.pokerGameplays.map((value) => ({ value, label: t(GAMEPLAY_LABEL_KEYS[value]) })),
)
const mttGameplayOptions = computed(() =>
  props.mttGameplays.map((value) => ({ value, label: t(GAMEPLAY_LABEL_KEYS[value]) })),
)
const mttCategoryOptions = computed(() =>
  props.mttCategories.map((value) => ({ value, label: t(MTT_CATEGORY_LABEL_KEYS[value]) })),
)

const hasVisibleRows = computed(() =>
  props.section === 'poker'
    ? props.showPokerGameplayRow || props.showBlindRow
    : props.showMttGameplayRow || props.showMttCategoryRow,
)

const blindsExpanded = ref(false)
const blindsRowRef = ref<HTMLElement | null>(null)
const measureAllRef = ref<HTMLElement | null>(null)
const measureMoreRef = ref<HTMLElement | null>(null)
const measureBlindEls = new Map<number, HTMLElement>()
const collapsedLayout = ref<CollapsedBlindsLayout>({
  overflow: false,
  visibleBlinds: [...props.blinds],
})

let resizeObserver: ResizeObserver | null = null

function setMeasureBlindRef(value: number, el: unknown): void {
  if (el instanceof HTMLElement) {
    measureBlindEls.set(value, el)
  } else {
    measureBlindEls.delete(value)
  }
}

function measureBlinds(): void {
  if (props.section !== 'poker' || !props.showBlindRow || !props.blinds.length) {
    collapsedLayout.value = { overflow: false, visibleBlinds: [] }
    blindsExpanded.value = false
    return
  }

  const rowEl = blindsRowRef.value
  const allEl = measureAllRef.value
  const moreEl = measureMoreRef.value
  if (!rowEl || !allEl || !moreEl) {
    collapsedLayout.value = { overflow: false, visibleBlinds: [...props.blinds] }
    return
  }

  const containerWidth = rowEl.clientWidth
  const gap = parseFloat(getComputedStyle(rowEl).columnGap || '0') || 0
  const allWidth = allEl.getBoundingClientRect().width
  const moreWidth = moreEl.getBoundingClientRect().width
  const items = props.blinds.map((value) => ({
    value,
    width: measureBlindEls.get(value)?.getBoundingClientRect().width ?? 0,
  }))

  const layout = computeCollapsedBlindsLayout(
    containerWidth,
    allWidth,
    moreWidth,
    gap,
    items,
    blind.value,
  )
  collapsedLayout.value = layout
  if (!layout.overflow) {
    blindsExpanded.value = false
  }
}

const displayedBlinds = computed(() =>
  blindsExpanded.value ? props.blinds : collapsedLayout.value.visibleBlinds,
)

function selectBlind(value: number | null): void {
  blind.value = value
  blindsExpanded.value = false
}

function reveal(event: Event): void {
  const button = event.currentTarget as HTMLElement | null
  const line = button?.parentElement
  if (!button || !line || line.scrollWidth <= line.clientWidth) return
  const area = line.getBoundingClientRect()
  const rect = button.getBoundingClientRect()
  const inset = rect.height * 0.5
  if (rect.left < area.left) {
    line.scrollBy({ left: rect.left - area.left - inset, behavior: 'smooth' })
  } else if (rect.right > area.right) {
    line.scrollBy({ left: rect.right - area.right + inset, behavior: 'smooth' })
  }
}

function bindResizeObserver(): void {
  resizeObserver?.disconnect()
  resizeObserver = null
  if (typeof ResizeObserver === 'undefined' || !blindsRowRef.value) return
  resizeObserver = new ResizeObserver(() => {
    measureBlinds()
  })
  resizeObserver.observe(blindsRowRef.value)
}

onMounted(() => {
  void nextTick(() => {
    bindResizeObserver()
    measureBlinds()
  })
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
})

watch(blindsRowRef, () => {
  bindResizeObserver()
  void nextTick(measureBlinds)
})

watch(
  [() => props.section, () => props.showBlindRow, () => props.blinds, blind],
  () => {
    void nextTick(measureBlinds)
  },
  { flush: 'post' },
)

watch([poker, () => props.section], () => {
  blindsExpanded.value = false
})
</script>

<template>
  <div v-if="hasVisibleRows" data-swipe-lock class="c-filter-row" :class="`c-filter-row--${section}`">
    <template v-if="section === 'poker'">
      <div
        v-if="showPokerGameplayRow"
        class="c-filter-line c-filter-line--primary c-filter-line--stretch c-filter-line--scroll"
        role="group"
        :aria-label="t('UIChannelC_AllTables')"
      >
        <button
          type="button"
          class="c-filter"
          :class="{ selected: poker === null }"
          :aria-pressed="poker === null"
          @click="(poker = null), reveal($event)"
        >
          <span class="c-filter-label">{{ allLabel }}</span>
        </button>
        <button
          v-for="option in pokerGameplayOptions"
          :key="option.value"
          type="button"
          class="c-filter"
          :class="{ selected: poker === option.value }"
          :aria-pressed="poker === option.value"
          @click="(poker = option.value), reveal($event)"
        >
          <span class="c-filter-label">{{ option.label }}</span>
        </button>
      </div>

      <div
        v-if="showBlindRow"
        ref="blindsRowRef"
        class="c-filter-line c-filter-line--secondary"
        :class="blindsExpanded ? 'c-filter-line--expanded' : 'c-filter-line--collapsed c-filter-line--stretch'"
        role="group"
        :aria-label="t('adaptation20006')"
      >
        <button
          type="button"
          class="c-filter"
          :class="{ selected: blind === null }"
          :aria-pressed="blind === null"
          @click="selectBlind(null)"
        >
          <span class="c-filter-label">{{ allLabel }}</span>
        </button>
        <button
          v-for="value in displayedBlinds"
          :key="value"
          type="button"
          class="c-filter"
          :class="{ selected: blind === value }"
          :aria-pressed="blind === value"
          @click="selectBlind(value)"
        >
          <span class="c-filter-label">{{ formatRoomBlind(value) }}</span>
        </button>
        <button
          v-if="!blindsExpanded && collapsedLayout.overflow"
          type="button"
          class="c-filter c-filter--toggle"
          :aria-expanded="false"
          @click="blindsExpanded = true"
        >
          <span class="c-filter-label">{{ moreLabel }}</span>
          <van-icon name="arrow-down" />
        </button>
        <button
          v-else-if="blindsExpanded && collapsedLayout.overflow"
          type="button"
          class="c-filter c-filter--toggle"
          :aria-expanded="true"
          @click="blindsExpanded = false"
        >
          <span class="c-filter-label">{{ collapseLabel }}</span>
          <van-icon name="arrow-up" />
        </button>

        <!-- 离屏测量行：保持与真实胶囊相同字号与内边距，精确判断一行能否放下。 -->
        <div class="c-measure-row" aria-hidden="true">
          <span ref="measureAllRef" class="c-filter">{{ allLabel }}</span>
          <span
            v-for="value in blinds"
            :key="`m-${value}`"
            :ref="(el) => setMeasureBlindRef(value, el)"
            class="c-filter"
          >
            {{ formatRoomBlind(value) }}
          </span>
          <span ref="measureMoreRef" class="c-filter c-filter--toggle">
            <span>{{ moreLabel }}</span>
            <van-icon name="arrow-down" />
          </span>
        </div>
      </div>
    </template>

    <template v-else>
      <div
        v-if="showMttGameplayRow"
        class="c-filter-line c-filter-line--primary c-filter-line--stretch c-filter-line--scroll"
        role="group"
        :aria-label="t('UIChannelC_AllMatches')"
      >
        <button
          type="button"
          class="c-filter"
          :class="{ selected: mttGameplay === null }"
          :aria-pressed="mttGameplay === null"
          @click="(mttGameplay = null), reveal($event)"
        >
          <span class="c-filter-label">{{ allLabel }}</span>
        </button>
        <button
          v-for="option in mttGameplayOptions"
          :key="option.value"
          type="button"
          class="c-filter"
          :class="{ selected: mttGameplay === option.value }"
          :aria-pressed="mttGameplay === option.value"
          @click="(mttGameplay = option.value), reveal($event)"
        >
          <span class="c-filter-label">{{ option.label }}</span>
        </button>
      </div>

      <div
        v-if="showMttCategoryRow"
        class="c-filter-line c-filter-line--secondary c-filter-line--stretch c-filter-line--scroll"
        role="group"
        :aria-label="t('UIChannelC_AllMatches')"
      >
        <button
          type="button"
          class="c-filter"
          :class="{ selected: mtt === null }"
          :aria-pressed="mtt === null"
          @click="(mtt = null), reveal($event)"
        >
          <span class="c-filter-label">{{ allLabel }}</span>
        </button>
        <button
          v-for="option in mttCategoryOptions"
          :key="option.value"
          type="button"
          class="c-filter"
          :class="{ selected: mtt === option.value }"
          :aria-pressed="mtt === option.value"
          @click="(mtt = option.value), reveal($event)"
        >
          <span class="c-filter-label">{{ option.label }}</span>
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
  flex-direction: column;
  gap: 0.16rem;
  min-width: 0;
  margin: 0 calc(var(--c-page-gutter, 0.256rem) * -1);
  padding: 0.25rem 0.333rem;
  -webkit-backdrop-filter: blur(0.3rem);
  backdrop-filter: blur(0.3rem);

  @include version-d {
    gap: 0.1643rem;
    padding: 0.3286rem 0.1878rem;
  }

  @include version-d-light {
    top: 0.1643rem;
    box-sizing: border-box;
    margin: 0.1643rem calc(0.0704rem - var(--c-page-gutter, 0.256rem));
    padding: 0.1643rem 0.1174rem;
    border-radius: 0.5047rem;
    background: rgba(44, 46, 54, 0.86);
    box-shadow:
      0 0.1408rem 0.3286rem rgba(0, 0, 0, 0.28),
      inset 0 0 0 0.0176rem rgba(255, 255, 255, 0.55),
      inset 0 1px 0 rgba(255, 255, 255, 0.3);
    -webkit-backdrop-filter: blur(0.3521rem) saturate(180%);
    backdrop-filter: blur(0.3521rem) saturate(180%);
  }
}

.c-filter-line {
  position: relative;
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  gap: 0.128rem;
  width: 100%;
  min-width: 0;

  @include version-d {
    gap: 0.1526rem;
  }
}

.c-filter-line--expanded {
  flex-wrap: wrap;
}

.c-filter {
  display: inline-flex;
  flex: 0 0 auto;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-width: max-content;
  height: 0.744rem;
  padding: 0 0.22rem;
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
    height: 0.6808rem;
    padding: 0 0.2347rem;
    border-radius: 0.3521rem;
    background: rgba(255, 255, 255, 0.09);
    box-shadow:
      inset 0 0 0 0.5px rgba(255, 255, 255, 0.22),
      inset 0 1px 0 rgba(255, 255, 255, 0.2);
    -webkit-backdrop-filter: blur(0.3286rem) saturate(150%);
    backdrop-filter: blur(0.3286rem) saturate(150%);
    color: #fff;
    font-family: var(--c-d-font);
    font-size: 0.3169rem;
    font-weight: 500;
  }

  @include version-d-light {
    background: rgba(255, 255, 255, 0.16);
    box-shadow: inset 0 0 0 0.0176rem rgba(255, 255, 255, 0.95);
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}

.c-filter-label {
  min-width: 0;
  overflow: hidden;
  line-height: 1.4;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.c-filter-line--stretch > .c-filter {
  flex: 1 1 auto;
  min-width: 0;
  padding: 0 0.1rem;
}

.c-filter-line--scroll {
  overflow-x: auto;
  overscroll-behavior-x: contain;
  scrollbar-width: none;

  @include version-d {
    margin-block: -0.154rem;
    padding-block: 0.154rem;
    border-radius: 0.3521rem;
  }

  &::-webkit-scrollbar {
    display: none;
  }

  > .c-filter {
    flex-shrink: 0;
    min-width: max-content;
    padding-inline: 0.2rem;
  }
}

.c-filter.selected {
  background: #02cfbb;
  color: #fff;

  @include version-d {
    background: #7dff14;
    box-shadow: 0 0.0469rem 0.2347rem rgba(125, 255, 20, 0.45);
    color: #0b1402;
    font-family: var(--c-d-font-strong);
    font-weight: 700;
  }
}

.c-filter--toggle {
  gap: 0.05rem;

  .van-icon {
    flex: none;
    font-size: 0.28rem;
  }
}

.c-measure-row {
  position: absolute;
  top: 0;
  left: 0;
  display: flex;
  flex-wrap: nowrap;
  align-items: center;
  height: 0;
  overflow: hidden;
  visibility: hidden;
  pointer-events: none;
}

@media (min-width: 600px) {
  .c-filter-row {
    padding-inline: var(--c-page-gutter, 0.333rem);

    @include version-d-dark {
      padding-inline: var(--c-page-gutter, 0.333rem);
    }

    @include version-d-light {
      margin-inline: -0.1174rem;
      padding-inline: 0.1174rem;
    }
  }

  .c-filter-line--stretch > .c-filter {
    flex: 0 0 auto;
    padding-inline: 0.3rem;
  }

  .c-measure-row .c-filter {
    padding-inline: 0.3rem;
  }
}
</style>
