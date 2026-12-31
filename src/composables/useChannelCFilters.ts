import { computed, ref, unref, watch, type Ref } from 'vue'
import type { MttListRecord, RoomRecord } from '@/api/models/roomcenter'
import type { MttFilter, MttGameplayFilter, PokerFilter } from '@/features/channelC/model'
import {
  getAvailableMttCategories,
  getAvailableMttGameplays,
  getAvailablePokerGameplays,
  getRoomBlindOptions,
  matchesPokerFilters,
  matchesTournamentFilters,
  shouldShowMttCategoryRow,
  shouldShowMttGameplayRow,
  shouldShowPokerGameplayRow,
} from '@/features/channelC/filters'
import {
  readChannelCListFilters,
  saveChannelCListFilters,
  type ChannelCListFilters,
} from '@/features/channelC/listState'

export function useChannelCFilters(
  rooms: Ref<RoomRecord[]>,
  matches: Ref<MttListRecord[]>,
  persist: boolean | Ref<boolean> = false,
) {
  const shouldPersist = computed(() => unref(persist))
  const initialFilters: ChannelCListFilters | null = shouldPersist.value
    ? readChannelCListFilters()
    : null

  // null 表示「全部」；两行均为单选。
  const pokerFilter = ref<PokerFilter | null>(initialFilters?.poker ?? null)
  const blindFilter = ref<number | null>(initialFilters?.blind ?? null)
  const mttGameplayFilter = ref<MttGameplayFilter | null>(initialFilters?.mttGameplay ?? null)
  const mttFilter = ref<MttFilter | null>(initialFilters?.mtt ?? null)

  function applyFilterState(state: ChannelCListFilters): void {
    pokerFilter.value = state.poker
    blindFilter.value = state.blind
    mttGameplayFilter.value = state.mttGameplay
    mttFilter.value = state.mtt
  }

  watch(shouldPersist, (enabled) => {
    if (enabled) applyFilterState(readChannelCListFilters())
  })

  // 同步落盘，保证用户筛选后立刻进入详情也不会丢失当前条件。
  watch(
    [pokerFilter, blindFilter, mttGameplayFilter, mttFilter],
    () => {
      if (!shouldPersist.value) return
      saveChannelCListFilters({
        poker: pokerFilter.value,
        blind: blindFilter.value,
        mttGameplay: mttGameplayFilter.value,
        mtt: mttFilter.value,
      })
    },
    { flush: 'sync' },
  )

  const pokerGameplays = computed(() => getAvailablePokerGameplays(rooms.value))
  const showPokerGameplayRow = computed(() => shouldShowPokerGameplayRow(rooms.value))
  const blinds = computed(() => getRoomBlindOptions(rooms.value, pokerFilter.value))
  const showBlindRow = computed(() => blinds.value.length > 1)

  const mttGameplays = computed(() => getAvailableMttGameplays(matches.value))
  const showMttGameplayRow = computed(() => shouldShowMttGameplayRow(matches.value))
  const mttCategories = computed(() =>
    getAvailableMttCategories(matches.value, mttGameplayFilter.value),
  )
  const showMttCategoryRow = computed(() =>
    shouldShowMttCategoryRow(matches.value, mttGameplayFilter.value),
  )

  const filteredRooms = computed(() =>
    rooms.value.filter((room) => matchesPokerFilters(room, pokerFilter.value, blindFilter.value)),
  )
  const filteredMatches = computed(() =>
    matches.value.filter((match) =>
      matchesTournamentFilters(match, mttGameplayFilter.value, mttFilter.value),
    ),
  )

  // 数据变化或切换第一行玩法导致当前选中项失效时，自动回退到「全部」。
  watch([pokerGameplays, showPokerGameplayRow], ([options, visible]) => {
    if (pokerFilter.value !== null && (!visible || !options.includes(pokerFilter.value))) {
      pokerFilter.value = null
    }
  })
  watch([blinds, showBlindRow], ([values, visible]) => {
    if (blindFilter.value !== null && (!visible || !values.includes(blindFilter.value))) {
      blindFilter.value = null
    }
  })
  watch([mttGameplays, showMttGameplayRow], ([options, visible]) => {
    if (
      mttGameplayFilter.value !== null &&
      (!visible || !options.includes(mttGameplayFilter.value))
    ) {
      mttGameplayFilter.value = null
    }
  })
  watch([mttCategories, showMttCategoryRow], ([options, visible]) => {
    if (mttFilter.value !== null && (!visible || !options.includes(mttFilter.value))) {
      mttFilter.value = null
    }
  })

  function resetFilters() {
    pokerFilter.value = null
    blindFilter.value = null
    mttGameplayFilter.value = null
    mttFilter.value = null
  }

  return {
    pokerFilter,
    blindFilter,
    mttGameplayFilter,
    mttFilter,
    pokerGameplays,
    showPokerGameplayRow,
    blinds,
    showBlindRow,
    mttGameplays,
    showMttGameplayRow,
    mttCategories,
    showMttCategoryRow,
    filteredRooms,
    filteredMatches,
    resetFilters,
  }
}
