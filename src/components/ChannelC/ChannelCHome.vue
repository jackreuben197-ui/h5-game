<script setup lang="ts">
import { useMainTabActive } from '@/composables/useMainTabActive'
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  ref,
  toRef,
  watch,
} from 'vue'
import type { ExtendGameRecord } from '@/api/casino'
import { showGameToast } from '@/components/Toast'
import { t } from '@/i18n'
import { useRoute, useRouter } from 'vue-router'
import { resolveOfficialLobbySection } from '@/features/officialLink/lobby'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import type { ChannelCAction } from '@/features/channelC/rewards'
import { useChannelCFeed } from '@/composables/useChannelCFeed'
import { useRoomListPageActive } from '@/composables/useRoomListPageActive'
import { useChannelCFilters } from '@/composables/useChannelCFilters'
import { useChannelCDataReady } from '@/composables/useChannelCDataReady'
import { useChannelCNavigation } from '@/composables/useChannelCNavigation'
import { useChannelCVersionRouting } from '@/composables/useChannelCVersionRouting'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { useLobbyBannerImages } from '@/composables/useLobbyBannerImages'
import { useCasinoGameLaunch } from '@/composables/useCasinoGameLaunch'
import { useRoomListStore } from '@/stores/roomList'
import { useCasinoStore } from '@/stores/casino'
import { useGameStore } from '@/stores/game'
import type { OfficialLobbyGames } from '@/stores/officialLobbyGames'
import {
  getCategoryPermissionStatus,
  resolveFallbackCategory,
  shouldShowCategoryTabs,
  type CategoryPermissionStatus,
} from '@/features/casino/categories'
import { refreshAccountBalances } from '@/session/balanceSync'
import { buildChannelCFeed, type ChannelCSection } from '@/features/channelC/model'
import {
  readChannelCListScroll,
  saveChannelCListScroll,
} from '@/features/channelC/listState'
import ChannelCHeader from './ChannelCHeader.vue'
import ChannelCFilters from './ChannelCFilters.vue'
import ChannelCWaterfall from './ChannelCWaterfall.vue'
import ChannelCCasinoShortcuts from './ChannelCCasinoShortcuts.vue'
import LiveWinsTicker, { type LiveWinItem } from '@/components/LiveWinsTicker.vue'
import { useLiveWins, useLiveWinsPolling } from '@/composables/useLiveWins'
import CasinoPromoBanner from '@/components/CasinoPromoBanner.vue'

const CasinoView = defineAsyncComponent(() => import('@/views/home/CasinoView.vue'))
const ChannelCOverlays = defineAsyncComponent(() => import('./ChannelCOverlays.vue'))
const OfficialActivityDialog = defineAsyncComponent(
  () => import('@/components/OfficialActivityDialog.vue'),
)

const props = withDefaults(
  defineProps<{
    section?: ChannelCSection
    ready?: boolean
    clubManagement?: boolean
    official?: boolean
  }>(),
  {
    section: 'home',
    ready: undefined,
    clubManagement: false,
    official: false,
  },
)
defineEmits<{ ready: [] }>()
const route = useRoute()
const router = useRouter()
const { officialLink, lobbyWallet, lobbyContent } = useOfficialWebsite()
const lobbyMode = computed(() => props.official && Boolean(lobbyWallet.value))
const lobbyClubId = computed(() => lobbyWallet.value?.lobby_wallet_club_id ?? 0)
const emptyLobbyGames: OfficialLobbyGames = { records: [], byType: {} }
const { isVersionD, isVersionDNoBottomNav, showVersionDMatchTab } = useChannelBottomMenu()
const isChannelD = computed(() => !props.official && isVersionD.value)
const isApiV3 = computed(() => !props.official && isVersionDNoBottomNav.value)
const showActivity = ref(false)
const channelAction = ref<{ key: ChannelCAction }>()
const {
  club,
  clubId,
  tribeId,
  visibleRooms,
  visibleMatches,
  tournamentSeries,
  popularGames,
  lobbyMatchesLoading,
  lobbyGames,
  lobbyGamesLoading,
} = useChannelCFeed(() => props.section !== 'poker')
const roomStore = useRoomListStore()
const casinoStore = useCasinoStore()
const gameStore = useGameStore()
const activeCasinoClubId = computed(() =>
  lobbyMode.value ? lobbyClubId.value : !props.official ? clubId.value : 0,
)
const SHORTCUT_CATEGORY_KEYS = ['zhenren', 'dianzi', 'tiyu', 'buyu', 'minigame'] as const
type ShortcutThirdPartyCategory = (typeof SHORTCUT_CATEGORY_KEYS)[number]

const categoryStatusMap = computed<Record<ShortcutThirdPartyCategory, CategoryPermissionStatus>>(() => {
  const targetClubId = activeCasinoClubId.value
  const popularRecords = lobbyMode.value ? (lobbyGames.value?.records ?? []) : casinoStore.gameRecords
  const popularByType = lobbyMode.value ? (lobbyGames.value?.byType ?? {}) : casinoStore.popularGamesByType
  const availabilityInput = {
    popularRecords,
    popularByType,
    getCachedCategoryGames: (cat: Parameters<typeof casinoStore.getCachedCategoryGames>[0]) =>
      targetClubId > 0 ? casinoStore.getCachedCategoryGames(cat, targetClubId, false) : undefined,
    isCategorySettled: (cat: Parameters<typeof casinoStore.isCategorySettled>[0]) =>
      targetClubId > 0 ? casinoStore.isCategorySettled(cat, targetClubId, false) : true,
    mergeBoardIntoMinigame: true,
  }
  return {
    zhenren: getCategoryPermissionStatus('zhenren', availabilityInput),
    dianzi: getCategoryPermissionStatus('dianzi', availabilityInput),
    tiyu: getCategoryPermissionStatus('tiyu', availabilityInput),
    buyu: getCategoryPermissionStatus('buyu', availabilityInput),
    minigame: getCategoryPermissionStatus('minigame', availabilityInput),
  }
})
const enabledCasinoCategories = computed<ShortcutThirdPartyCategory[]>(() =>
  SHORTCUT_CATEGORY_KEYS.filter((key) => categoryStatusMap.value[key] === 'enabled'),
)
const showOfficialTabs = computed(() => {
  if (isApiV3.value) return visibleRooms.value.length > 0 && visibleMatches.value.length > 0
  if (!props.official) return false
  if (lobbyMode.value && enabledCasinoCategories.value.length > 0) {
    return visibleRooms.value.length > 0
  }
  return visibleRooms.value.length > 0 && visibleMatches.value.length > 0
})
const isOfficialLobbyEmpty = computed(
  () =>
    (props.official || isApiV3.value) &&
    visibleRooms.value.length === 0 &&
    visibleMatches.value.length === 0 &&
    !(lobbyMode.value && enabledCasinoCategories.value.length > 0),
)
const section = computed<ChannelCSection>(() => {
  if (!props.official && !isApiV3.value) return props.section
  if (lobbyMode.value && enabledCasinoCategories.value.length > 0) {
    if (route.query.section === 'poker' && visibleRooms.value.length > 0) return 'poker'
    if (route.query.section === 'mtt' && visibleMatches.value.length > 0) return 'mtt'
    return 'home'
  }
  return resolveOfficialLobbySection(
    route.query.section,
    visibleRooms.value.length,
    visibleMatches.value.length,
  )
})
const officialTabs = computed(() => {
  const poker = visibleRooms.value.length > 0
    ? [{ name: 'poker', title: t('UITexasReport_Label_AllBarPZ') }]
    : []
  const mtt = visibleMatches.value.length > 0
    ? [{ name: 'mtt', title: t('UITabbarMatch') }]
    : []
  return [
    { name: 'home', title: t('UIOfficialB_Popular') },
    ...(isApiV3.value ? [...mtt, ...poker] : [...poker, ...mtt]),
  ]
})
function changeSection(value: string) {
  void router.replace({ query: { ...route.query, section: value === 'home' ? undefined : value } })
}
function handleAction(action: ChannelCAction) {
  if (props.official) {
    if (action === 'notice') showActivity.value = true
    return
  }
  channelAction.value = { key: action }
}
const isVersionDHomeMatches = computed(
  () => isChannelD.value && !showVersionDMatchTab.value && !isApiV3.value && section.value === 'home',
)
const showVersionDSectionBanner = computed(
  () => isChannelD.value && !isApiV3.value && section.value !== 'home' && banners.value.length > 0,
)
let sectionSwipeStart: { x: number; y: number; time: number } | null = null

function handleSectionTouchStart(event: TouchEvent) {
  if (
    !isApiV3.value ||
    !showOfficialTabs.value ||
    showCasino.value ||
    event.touches.length !== 1
  ) {
    sectionSwipeStart = null
    return
  }
  const target = event.target as Element | null
  if (target?.closest('[data-banner-swipe], input, textarea, [data-swipe-lock]')) {
    sectionSwipeStart = null
    return
  }
  const touch = event.touches[0]
  sectionSwipeStart = { x: touch.clientX, y: touch.clientY, time: Date.now() }
}

function handleSectionTouchEnd(event: TouchEvent) {
  const start = sectionSwipeStart
  sectionSwipeStart = null
  if (!start || !isApiV3.value || !showOfficialTabs.value || event.changedTouches.length !== 1) return
  const touch = event.changedTouches[0]
  const dx = touch.clientX - start.x
  const dy = touch.clientY - start.y
  const elapsed = Date.now() - start.time
  if (Math.abs(dx) < 56 || Math.abs(dx) <= Math.abs(dy) * 1.5 || elapsed > 600) return
  const tabs = officialTabs.value
  const currentIndex = tabs.findIndex((item) => item.name === section.value)
  if (currentIndex < 0) return
  const nextIndex = dx < 0 ? currentIndex + 1 : currentIndex - 1
  const nextTab = tabs[nextIndex]
  if (nextTab) changeSection(nextTab.name)
}

function resetSectionTouch() {
  sectionSwipeStart = null
}
useRoomListPageActive(
  () => (isChannelD.value || !lobbyContent.value) &&
    section.value !== 'mtt' && !isVersionDHomeMatches.value,
)
useChannelCVersionRouting()
const dataReady = useChannelCDataReady(toRef(props, 'ready'))
const feedReady = computed(
  () => dataReady.value && !lobbyMatchesLoading.value && !lobbyGamesLoading.value,
)
const { liveWinItems, liveWinInterval, findLiveWinGame } = useLiveWins(clubId)
useLiveWinsPolling(computed(() => section.value === 'home' && !props.official && !isChannelD.value))
const { play } = useCasinoGameLaunch()
const { banners, isBannerLoaded, fetchLobbyBannerImages, refreshLobbyBanner } = useLobbyBannerImages('c')
const root = ref<HTMLElement | null>(null)
const filterSentinel = ref<HTMLElement | null>(null)
const filtersStuck = ref(false)
let filterObserver: IntersectionObserver | undefined
const persistFilters = computed(
  () => (section.value !== 'home' || isVersionDHomeMatches.value) && !props.official,
)
const {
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
} = useChannelCFilters(visibleRooms, visibleMatches, persistFilters)
const casinoCategory = ref('hot')
const showCasinoShortcuts = computed(() => {
  if (!lobbyMode.value && (section.value !== 'home' || props.official)) return false
  if (lobbyMode.value && showOfficialTabs.value && section.value !== 'home') return false
  const includeMtt = lobbyMode.value && !showOfficialTabs.value && visibleMatches.value.length > 0
  const keys = includeMtt
    ? ['hot', 'mtt', ...enabledCasinoCategories.value]
    : ['hot', ...enabledCasinoCategories.value]
  return shouldShowCategoryTabs(keys)
})
const showCasino = computed(
  () =>
    section.value === 'home' &&
    (!props.official || lobbyMode.value) &&
    casinoCategory.value !== 'hot' &&
    enabledCasinoCategories.value.includes(casinoCategory.value as ShortcutThirdPartyCategory),
)
function selectShortcut(key: string) {
  if (key === 'mtt') {
    changeSection('mtt')
    return
  }
  casinoCategory.value = key
  if (section.value !== 'home') changeSection('home')
}
const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined

const tournamentName = computed(() => t(visibleMatches.value[0]?.name || 'MTT'))
const cards = computed(() =>
  isVersionDHomeMatches.value
    ? buildChannelCFeed([], filteredMatches.value, 'mtt', now.value, tournamentSeries.value)
    : buildChannelCFeed(
        section.value === 'poker' ? filteredRooms.value : visibleRooms.value,
        section.value === 'mtt' ? filteredMatches.value : visibleMatches.value,
        section.value,
        now.value,
        tournamentSeries.value,
        props.official && !lobbyMode.value ? [] : popularGames.value,
        lobbyMode.value ? 3 : 1,
      ),
)
const listLabel = computed(() =>
  t(
    isVersionDHomeMatches.value
      ? 'UIChannelC_AllMatches'
      : section.value === 'home'
        ? 'UIChannelC_Recommendations'
        : section.value === 'poker'
          ? 'UIChannelC_AllTables'
          : 'UIChannelC_AllMatches',
  ),
)
const { joiningId, joinRoom, openMatch } = useChannelCNavigation(saveScroll)

function playGame(game: ExtendGameRecord) {
  saveScroll()
  play(game, (lobbyMode.value ? lobbyClubId.value : clubId.value) || undefined)
}
function playLiveWin(item: LiveWinItem) {
  const game = findLiveWinGame(item)
  if (game) playGame(game)
  else showGameToast(t('UICasino_ClubNotEnabled'))
}

let lastScrollTop = 0
let scrollElement: HTMLElement | null = null
let scrollRestored = false
let restoreFrame: number | undefined

function container(): HTMLElement | null {
  return root.value?.closest<HTMLElement>('.main-layout-content') ?? null
}
function holdHeight() {
  if (root.value) root.value.style.minHeight = `${root.value.offsetHeight}px`
}
function releaseHeight() {
  if (root.value) root.value.style.minHeight = ''
}
function scrollKey(targetSection: ChannelCSection = section.value) {
  return `${props.official ? 'official-b' : 'channel-c'}-${targetSection}`
}
function savedScroll(targetSection: ChannelCSection = section.value) {
  return (
    (!props.official && readChannelCListScroll(targetSection)) ||
    roomStore.getScrollPosition(scrollKey(targetSection))
  )
}
function handleContainerScroll(event: Event) {
  lastScrollTop = Math.max(0, (event.currentTarget as HTMLElement | null)?.scrollTop || 0)
}
function unbindScrollTracking() {
  scrollElement?.removeEventListener('scroll', handleContainerScroll)
  scrollElement = null
}
function bindScrollTracking() {
  const element = container()
  if (element === scrollElement) return
  unbindScrollTracking()
  scrollElement = element
  if (element) {
    lastScrollTop = Math.max(element.scrollTop, savedScroll())
    element.addEventListener('scroll', handleContainerScroll, { passive: true })
  }
}
function saveScroll(targetSection: ChannelCSection = section.value) {
  const currentTop = Math.max(0, container()?.scrollTop || 0)
  const scrollTop = currentTop > 0 ? currentTop : lastScrollTop
  roomStore.saveScrollPosition(scrollKey(targetSection), scrollTop)
  if (!props.official) saveChannelCListScroll(targetSection, scrollTop)
}
function cancelScheduledRestore() {
  if (restoreFrame !== undefined) cancelAnimationFrame(restoreFrame)
  restoreFrame = undefined
}
function scheduleRestore() {
  if (restoreFrame !== undefined || scrollRestored || !feedReady.value) return
  restoreFrame = requestAnimationFrame(() => {
    restoreFrame = undefined
    const element = container()
    if (!element || !feedReady.value) return
    const target = savedScroll()
    const position = Math.min(target, Math.max(0, element.scrollHeight - element.clientHeight))
    element.scrollTop = position
    lastScrollTop = position
    // 卡片尚未渲染时保留未恢复状态，等 cards.length 变化后再次尝试。
    scrollRestored = target === 0 || cards.value.length > 0 || position >= target - 1
  })
}
async function restoreScroll() {
  scrollRestored = false
  cancelScheduledRestore()
  await nextTick()
  scheduleRestore()
}
const tabActive = useMainTabActive()
function activate() {
  if (!tabActive.value || clock) return
  if (!clock)
    clock = setInterval(() => {
      now.value = Date.now()
    }, 1000)
  bindScrollTracking()
  void restoreScroll()
}
function deactivate() {
  if (!clock) return
  saveScroll()
  cancelScheduledRestore()
  unbindScrollTracking()
  clearInterval(clock)
  clock = undefined
}

onMounted(() => {
  activate()
  if ((section.value === 'home' || isApiV3.value || isChannelD.value) && !props.official) {
    void fetchLobbyBannerImages()
  }
})
onActivated(() => {
  activate()
  if (isChannelD.value && !props.official) void fetchLobbyBannerImages()
  if (isApiV3.value) void refreshAccountBalances(true)
})
watch(tabActive, visible => visible ? activate() : deactivate(), { flush: 'post' })
onDeactivated(deactivate)
onBeforeUnmount(deactivate)
onBeforeUnmount(() => filterObserver?.disconnect())
watch(filterSentinel, (sentinel) => {
  filterObserver?.disconnect()
  filterObserver = undefined
  filtersStuck.value = false
  if (!sentinel || typeof IntersectionObserver === 'undefined') return
  const offset = parseFloat(getComputedStyle(document.documentElement).fontSize) * 0.25
  filterObserver = new IntersectionObserver(
    ([entry]) => {
      filtersStuck.value =
        !entry.isIntersecting && entry.boundingClientRect.top < (entry.rootBounds?.top ?? 0) + offset
    },
    { rootMargin: `-${offset}px 0px 0px 0px` },
  )
  filterObserver.observe(sentinel)
})
watch(
  [feedReady, () => cards.value.length],
  () => {
    if (feedReady.value && !scrollRestored) void restoreScroll()
  },
  { flush: 'post' },
)
watch(
  [activeCasinoClubId, () => gameStore.sessionToken],
  ([id]) => {
    if (id > 0) void casinoStore.prefetchCategoryGames(id, false)
  },
  { immediate: true },
)
watch(
  [activeCasinoClubId, () => gameStore.sessionToken, categoryStatusMap, enabledCasinoCategories, showCasinoShortcuts],
  () => {
    if (casinoCategory.value === 'hot') return
    const isAnyLoading = Object.values(categoryStatusMap.value).some((status) => status === 'loading')
    if (!showCasinoShortcuts.value && !isAnyLoading) {
      casinoCategory.value = 'hot'
      return
    }
    const visibleKeys = ['hot', ...enabledCasinoCategories.value]
    const currentStatus =
      categoryStatusMap.value[casinoCategory.value as ShortcutThirdPartyCategory] ?? 'disabled'
    const fallback = resolveFallbackCategory(casinoCategory.value, currentStatus, visibleKeys)
    if (fallback) {
      casinoCategory.value = fallback
    }
  },
  { immediate: true },
)
watch(
  section,
  (_next, previous) => {
    saveScroll(previous)
    channelAction.value = undefined
    if (!props.official) resetFilters()
    lastScrollTop = 0
    void restoreScroll()
  },
)
</script>

<template>
  <div
    ref="root"
    class="channel-c-page"
    :class="{
      'channel-c-page--official': official,
      'channel-c-page--club-management': section === 'home' && clubManagement,
      'channel-c-page--mtt': section === 'mtt',
      'channel-c-page--poker': section === 'poker',
      'channel-c-page--home': section === 'home',
    }"
    @touchstart.passive="handleSectionTouchStart"
    @touchend.passive="handleSectionTouchEnd"
    @touchcancel.passive="resetSectionTouch"
  >
    <ChannelCHeader
      v-if="official || isApiV3 || section === 'home'"
      :official="official"
      :version-d="isChannelD"
      :banners="banners"
      :banner-loaded="isBannerLoaded"
      :refresh-banner="refreshLobbyBanner"
      :club-name="club?.club_name || ''"
      @action="handleAction"
      @ready="$emit('ready')"
    />
    <CasinoPromoBanner
      v-if="showVersionDSectionBanner"
      class="c-section-banner"
      :banners="banners"
      fallback-image=""
      :loaded="isBannerLoaded"
      immersive
      :refresh="refreshLobbyBanner"
    />
    <div
      v-if="(official || isApiV3) && showOfficialTabs && feedReady"
      class="official-sections"
      role="tablist"
      :aria-label="t('UILobby_Menu_menu_btn_lobby')"
    >
      <button
        v-for="tab in officialTabs"
        :key="tab.name"
        type="button"
        role="tab"
        :aria-selected="section === tab.name"
        @click="changeSection(tab.name)"
      >
        {{ tab.title }}
      </button>
    </div>
    <LiveWinsTicker
      v-if="section === 'home' && !official && !isChannelD && liveWinItems.length"
      class="c-live-wins"
      :items="liveWinItems"
      :slide-interval="liveWinInterval"
      @click-card="playLiveWin"
    />
    <ChannelCCasinoShortcuts
      v-if="showCasinoShortcuts"
      data-swipe-lock
      :lobby="lobbyMode && !showOfficialTabs && visibleMatches.length > 0"
      :enabled-categories="enabledCasinoCategories"
      :active="lobbyMode && section === 'mtt' ? 'mtt' : casinoCategory"
      @select="selectShortcut"
    />
    <div
      v-if="(official || isApiV3) && section !== 'home'"
      ref="filterSentinel"
      class="c-filter-sentinel"
      aria-hidden="true"
    ></div>
    <ChannelCFilters
      v-if="section !== 'home' || isVersionDHomeMatches"
      v-model:poker="pokerFilter"
      v-model:blind="blindFilter"
      v-model:mtt-gameplay="mttGameplayFilter"
      v-model:mtt="mttFilter"
      :class="{ 'c-filter-row--stuck': filtersStuck }"
      :section="isVersionDHomeMatches ? 'mtt' : section === 'poker' ? 'poker' : 'mtt'"
      :poker-gameplays="pokerGameplays"
      :show-poker-gameplay-row="showPokerGameplayRow"
      :blinds="blinds"
      :show-blind-row="showBlindRow"
      :mtt-gameplays="mttGameplays"
      :show-mtt-gameplay-row="showMttGameplayRow"
      :mtt-categories="mttCategories"
      :show-mtt-category-row="showMttCategoryRow"
    />
    <Transition
      name="c-content"
      mode="out-in"
      @before-leave="holdHeight"
      @after-enter="releaseHeight"
      @enter-cancelled="releaseHeight"
    >
      <CasinoView
        v-if="showCasino"
        :hide-header="true"
        :club-id="lobbyMode ? lobbyClubId : clubId"
        :category="casinoCategory"
        :popular="lobbyMode ? (lobbyGames ?? emptyLobbyGames) : undefined"
      />
      <div v-else-if="!feedReady" class="c-empty">
        <van-loading size="24" />{{ t('UIChannelC_Loading') }}
      </div>
      <ChannelCWaterfall
        v-else-if="cards.length"
        :cards="cards"
        :label="listLabel"
        :now="now"
        :desktop-icon-url="official ? officialLink?.desktop_icon : club?.safari_icon_url"
        :official="official"
        :game-slots="lobbyMode"
        :version-d="isChannelD"
        :joining-id="joiningId"
        @join="joinRoom"
        @open="openMatch"
        @play="playGame"
      />
      <div v-else class="c-empty">
        <van-icon name="search" size="32" />
        <p>
          {{
            t(
              isOfficialLobbyEmpty
                ? 'adaptation10086'
                : section === 'home' && !isVersionDHomeMatches
                  ? 'UIChannelC_NoRecommendations'
                  : 'UIChannelC_NoResults',
            )
          }}
        </p>
        <button
          v-if="section !== 'home' || isVersionDHomeMatches"
          type="button"
          @click="resetFilters"
        >
          {{ t('UIChannelC_ResetFilters') }}
        </button>
      </div>
    </Transition>
    <OfficialActivityDialog v-if="official && showActivity" v-model:show="showActivity" />
    <ChannelCOverlays
      v-if="(section === 'home' || isApiV3) && !official && channelAction"
      :action="channelAction"
      :club-id="clubId"
      :tribe-id="tribeId"
      :club-name="club?.club_name || ''"
      :announcement="club?.announcement || ''"
      :tournament-name="tournamentName"
    />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.official-sections {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 0.77rem;
  margin-bottom: 0.2rem;
  padding: 0 1.03rem;
  button {
    padding: 0.08rem 0;
    border: 0;
    border-bottom: 1.2px solid transparent;
    background: transparent;
    color: #fff;
    font: inherit;
    font-size: 0.36rem;
    font-weight: 500;
    line-height: 1;
    opacity: 0.7;
    cursor: pointer;
    @include theme-light-own {
      color: #17191e;
    }
    &[aria-selected='true'] {
      border-bottom-color: currentColor;
      opacity: 1;
      font-weight: 700;
    }
  }
}
.channel-c-page {
  width: 100%;
  max-width: 10rem;
  margin: 0 auto;
  padding: 0 var(--c-page-gutter, 0.256rem) 0.25rem;
}
.channel-c-page--mtt {
  --c-page-gutter: 0.282rem;
  --c-waterfall-column-gap: 0.205rem;
  --c-mtt-prize-dark: #fff;
}
.casino-promo-banner-container.c-section-banner {
  --banner-ratio: 372 / 236;
  --banner-img-ratio: 372 / 69;
  margin: 0.051rem -0.025rem 0.205rem;

  :deep(.banner-viewport) {
    border: 0;
    border-radius: 0.256rem;
  }
}
@media (max-width: 599px) {
  .casino-promo-banner-container.c-section-banner {
    margin: 0 calc(var(--c-page-gutter, 0.256rem) * -1) 0.05rem;

    :deep(.banner-viewport) {
      border-radius: 0;
    }
  }
}
@media (min-width: 600px) {
  .casino-promo-banner-container.c-section-banner :deep(.banner-viewport) {
    max-height: clamp(100px, 9vw, 130px);
  }
}
.channel-c-page--poker .c-filter-row {
  margin-bottom: 0.115rem;

  @include version-d {
    margin-bottom: 0;
  }
}
.channel-c-page .c-filter-row {
  @include version-d {
    margin-bottom: 0;
  }

  @include version-d-light {
    margin-bottom: 0.1643rem;
  }
}
@media (max-width: 599px) {
  .channel-c-page--poker,
  .channel-c-page--mtt {
    @include version-d {
      --c-page-gutter: 0.1174rem;
      --c-waterfall-column-gap: 0.1174rem;
      --c-waterfall-row-gap: 0.1408rem;
    }
  }
  .channel-c-page--home .c-waterfall {
    @include version-d {
      --c-waterfall-column-gap: 0.1174rem;
      --c-waterfall-row-gap: 0.1408rem;
      margin-inline: calc(0.1174rem - var(--c-page-gutter, 0.256rem));
    }
  }
}
.channel-c-page--official .c-filter-row {
  top: 0.25rem;
  padding-top: 0;
  -webkit-backdrop-filter: none;
  backdrop-filter: none;
  &::before {
    content: '';
    position: absolute;
    inset: -0.25rem 0 0;
    z-index: -1;
    -webkit-backdrop-filter: blur(0.3rem);
    backdrop-filter: blur(0.3rem);
    opacity: 0;
    pointer-events: none;
    transition: opacity 0.15s ease;
  }
  &.c-filter-row--stuck::before {
    opacity: 1;
  }
}
@media (max-width: 599px) {
  .channel-c-page--club-management {
    // 为右下角管理入口留出空间，末张卡片仍可完整滚出。
    padding-bottom: 1.2rem;
  }
}
.channel-c-page .c-live-wins {
  margin: 0 0.0513rem 0.128rem;
}
@media (min-width: 600px) {
  .channel-c-page {
    --c-page-gutter: var(--main-page-gutter, 0.8rem);
    max-width: calc(var(--main-content-max, 1360px) + var(--c-page-gutter) * 2);
    padding-top: var(--main-page-top, 24px);
    padding-bottom: 42px;
  }
  .channel-c-page .c-live-wins {
    --live-wins-scale: 1.25;
  }
}
.c-empty {
  display: flex;
  min-height: 5rem;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.25rem;
  color: var(--c-text-muted);
  font-size: 0.34rem;
}
.c-empty button {
  padding: 0.15rem 0.4rem;
  border: 0;
  border-radius: 0.3rem;
  color: #fff;
  background: #02cfbb;
  font: inherit;
  cursor: pointer;

  @include version-d {
    background: var(--c-d-btn-bg);
    color: var(--c-d-btn-text);
  }
}
.c-content-enter-active {
  transition:
    opacity 0.22s ease,
    transform 0.22s ease;
}
.c-content-leave-active {
  transition: opacity 0.12s ease;
}
.c-content-enter-from {
  opacity: 0;
  transform: translateY(0.2rem);
}
.c-content-leave-to {
  opacity: 0;
}
</style>
