<script setup lang="ts">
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
import { useRoomListStore } from '@/stores/roomList'
import { refreshAccountBalances } from '@/session/balanceSync'
import { buildChannelCFeed, type ChannelCSection } from '@/features/channelC/model'
import {
  readChannelCListScroll,
  saveChannelCListScroll,
} from '@/features/channelC/listState'
import ChannelCHeader from './ChannelCHeader.vue'
import ChannelCFilters from './ChannelCFilters.vue'
import ChannelCWaterfall from './ChannelCWaterfall.vue'
import HomeBannerSwiper from '@/components/HomeBannerSwiper.vue'

const ChannelCOverlays = defineAsyncComponent(() => import('./ChannelCOverlays.vue'))
const OfficialActivityDialog = defineAsyncComponent(() => import('@/components/OfficialActivityDialog.vue'))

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
const { officialLink, lobbyContent } = useOfficialWebsite()
const { isVersionD, isVersionDNoBottomNav, showVersionDMatchTab } = useChannelBottomMenu()
const isChannelD = computed(() => !props.official && isVersionD.value)
const isApiV3 = computed(() => !props.official && isVersionDNoBottomNav.value)
const showActivity = ref(false)
const channelAction = ref<{ key: ChannelCAction }>()
const { club, clubId, tribeId, visibleRooms, visibleMatches, tournamentSeries, lobbyMatchesLoading } =
  useChannelCFeed(() => props.section !== 'poker')
const showOfficialTabs = computed(
  () => (props.official || isApiV3.value) && visibleRooms.value.length > 0 && visibleMatches.value.length > 0,
)
const isOfficialLobbyEmpty = computed(
  () => (props.official || isApiV3.value) && visibleRooms.value.length === 0 && visibleMatches.value.length === 0,
)
const section = computed<ChannelCSection>(() => {
  if (!props.official && !isApiV3.value) return props.section
  return resolveOfficialLobbySection(route.query.section, visibleRooms.value.length, visibleMatches.value.length)
})
const officialTabs = computed(() =>
  isApiV3.value
    ? [
        { name: 'home', title: t('UIOfficialB_Popular') },
        { name: 'mtt', title: t('UITabbarMatch') },
        { name: 'poker', title: t('UITexasReport_Label_AllBarPZ') },
      ]
    : [
        { name: 'home', title: t('UIOfficialB_Popular') },
        { name: 'poker', title: t('UITexasReport_Label_AllBarPZ') },
        { name: 'mtt', title: t('UITabbarMatch') },
      ],
)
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
  if (!isApiV3.value || !showOfficialTabs.value || event.touches.length !== 1) {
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
const contentReady = computed(() => dataReady.value && !lobbyMatchesLoading.value)
const { banners, fetchLobbyBannerImages, refreshLobbyBanner } = useLobbyBannerImages()
const roomStore = useRoomListStore()
const root = ref<HTMLElement | null>(null)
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

let lastScrollTop = 0
let scrollElement: HTMLElement | null = null
let scrollRestored = false
let restoreFrame: number | undefined

function container(): HTMLElement | null {
  return root.value?.closest<HTMLElement>('.main-layout-content') ?? null
}
function scrollKey(targetSection: ChannelCSection = section.value) {
  return `${props.official ? 'official-b' : 'channel-c'}-${targetSection}`
}
function savedScroll(targetSection: ChannelCSection = section.value) {
  return (!props.official && readChannelCListScroll(targetSection)) || roomStore.getScrollPosition(scrollKey(targetSection))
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
  if (restoreFrame !== undefined || scrollRestored || !contentReady.value) return
  restoreFrame = requestAnimationFrame(() => {
    restoreFrame = undefined
    const element = container()
    if (!element || !contentReady.value) return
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
function activate() {
  if (!clock)
    clock = setInterval(() => {
      now.value = Date.now()
    }, 1000)
  bindScrollTracking()
  void restoreScroll()
}
function deactivate() {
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
onDeactivated(deactivate)
onBeforeUnmount(deactivate)
watch(
  [contentReady, () => cards.value.length],
  () => {
    if (contentReady.value && !scrollRestored) void restoreScroll()
  },
  { flush: 'post' },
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
    :class="{ 'channel-c-page--club-management': section === 'home' && clubManagement }"
    @touchstart.passive="handleSectionTouchStart"
    @touchend.passive="handleSectionTouchEnd"
    @touchcancel.passive="resetSectionTouch"
  >
    <ChannelCHeader
      v-if="official || isApiV3 || section === 'home'"
      :official="official"
      :version-d="isChannelD"
      :banners="banners"
      :refresh-banner="refreshLobbyBanner"
      :club-name="club?.club_name || ''"
      @action="handleAction"
      @ready="$emit('ready')"
    />
    <HomeBannerSwiper
      v-if="showVersionDSectionBanner"
      variant="d"
      :show-theme-switch="false"
      :banners="banners"
      :alt="club?.club_name || 'Banner'"
      fallback=""
      :refresh="refreshLobbyBanner"
    />
    <div v-if="(official || isApiV3) && showOfficialTabs && contentReady" class="official-sections" role="tablist" :aria-label="t('UILobby_Menu_menu_btn_lobby')">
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
    <ChannelCFilters
      v-if="section !== 'home' || isVersionDHomeMatches"
      v-model:poker="pokerFilter"
      v-model:blind="blindFilter"
      v-model:mtt-gameplay="mttGameplayFilter"
      v-model:mtt="mttFilter"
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
    <div v-if="!contentReady" class="c-empty"><van-loading size="24" />{{ t('UIChannelC_Loading') }}</div>
    <ChannelCWaterfall
      v-else-if="cards.length"
      :cards="cards"
      :label="listLabel"
      :now="now"
      :desktop-icon-url="official ? officialLink?.desktop_icon : club?.safari_icon_url"
      :official="official"
      :version-d="isChannelD"
      :joining-id="joiningId"
      @join="joinRoom"
      @open="openMatch"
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
      <button v-if="section !== 'home' || isVersionDHomeMatches" type="button" @click="resetFilters">
        {{ t('UIChannelC_ResetFilters') }}
      </button>
    </div>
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
    font-weight: 700;
    line-height: 1;
    opacity: 0.7;
    cursor: pointer;
    @include theme-light { color: #17191e; }
    &[aria-selected='true'] { border-bottom-color: currentColor; opacity: 1; }
  }
}
.channel-c-page {
  width: 100%;
  max-width: 10rem;
  margin: 0 auto;
  padding: 0 0.256rem 0.25rem;
}
@media (max-width: 599px) {
  .channel-c-page--club-management {
    // 为右下角管理入口留出空间，末张卡片仍可完整滚出。
    padding-bottom: 1.2rem;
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
  background: #69beff;
  font: inherit;
  cursor: pointer;

  @include version-d {
    background: var(--c-d-btn-bg);
    color: var(--c-d-btn-text);
  }
}
</style>
