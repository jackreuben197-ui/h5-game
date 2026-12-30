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
  <div v-if="hasVisibleRows" class="c-filter-bar">
    <template v-if="section === 'poker'">
      <div
        v-if="showPokerGameplayRow"
        class="c-filter-line c-filter-line--primary c-filter-line--stretch"
        role="group"
        :aria-label="t('UIChannelC_AllTables')"
      >
        <button
          type="button"
          class="c-filter"
          :class="{ selected: poker === null }"
          :aria-pressed="poker === null"
          @click="poker = null"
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
          @click="poker = option.value"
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
        class="c-filter-line c-filter-line--primary c-filter-line--stretch"
        role="group"
        :aria-label="t('UIChannelC_AllMatches')"
      >
        <button
          type="button"
          class="c-filter"
          :class="{ selected: mttGameplay === null }"
          :aria-pressed="mttGameplay === null"
          @click="mttGameplay = null"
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
          @click="mttGameplay = option.value"
        >
          <span class="c-filter-label">{{ option.label }}</span>
        </button>
      </div>

      <div
        v-if="showMttCategoryRow"
        class="c-filter-line c-filter-line--secondary c-filter-line--stretch"
        role="group"
        :aria-label="t('UIChannelC_AllMatches')"
      >
        <button
          type="button"
          class="c-filter"
          :class="{ selected: mtt === null }"
          :aria-pressed="mtt === null"
          @click="mtt = null"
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
          @click="mtt = option.value"
        >
          <span class="c-filter-label">{{ option.label }}</span>
        </button>
      </div>
    </template>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.c-filter-bar {
  position: sticky;
  top: var(--app-content-safe-area-top, env(safe-area-inset-top, 0px));
  z-index: 3;
  display: flex;
  flex-direction: column;
  gap: 0.16rem;
  min-width: 0;
  margin: 0 -0.256rem;
  padding: 0 0.256rem 0.22rem;
  background: transparent;
  -webkit-backdrop-filter: blur(16px);
  backdrop-filter: blur(16px);
}

.c-filter-line {
  position: relative;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.16rem;
  width: 100%;
  min-width: 0;
}

.c-filter-line--collapsed,
.c-filter-line--stretch {
  flex-wrap: nowrap;
}

.c-filter-line--expanded {
  flex-wrap: wrap;
}

.c-filter {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  box-sizing: border-box;
  min-width: max-content;
  height: 0.7467rem;
  padding: 0 0.24rem;
  border: 0;
  border-radius: 999px;
  background: #fff;
  color: #17191e;
  font: inherit;
  font-size: 0.3467rem;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;

  @include version-d-dark {
    background: #373448;
    color: #fff;
  }

  @include version-d-light {
    background: #fff;
    color: #181c23;
  }
}

.c-filter-label {
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.c-filter-line--primary .c-filter {
  height: 0.8533rem;
  font-size: 0.3733rem;
}

.c-filter-line--secondary .c-filter {
  height: 0.7467rem;
  font-size: 0.3467rem;
}

.c-filter-line--stretch > .c-filter {
  flex: 1 1 0;
  min-width: 0;
  padding: 0 0.1rem;
}

.c-filter.selected {
  background: #69beff;
  color: #fff;

  @include version-d-dark {
    background: #bca4ff;
    color: #14181f;
  }

  @include version-d-light {
    background: #7455d8;
    color: #fff;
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
  gap: 0.16rem;
  height: 0;
  overflow: hidden;
  visibility: hidden;
  pointer-events: none;

  .c-filter {
    flex: 0 0 auto;
    min-width: max-content;
    padding: 0 0.24rem;
  }
}
</style>
