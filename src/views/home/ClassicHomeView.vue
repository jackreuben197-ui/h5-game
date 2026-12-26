<script lang="ts">
let lastCommittedHomeContentMode: 'zones' | 'mtt' | 'poker' | 'casino' | null = null
</script>

<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type CSSProperties,
} from 'vue'
import { getCowboyRoomListApi } from '@/api/gc'
import type { RoomRecord } from '@/api/models/roomcenter'
import homeHeaderFallback from '@/assets/images/home_header_large.png'
import ChannelClubInfoPanel from '@/components/Club/ChannelClubInfoPanel.vue'
import ChannelClubInviteButton from '@/components/Club/ChannelClubInviteButton.vue'
import HomeBannerSwiper from '@/components/HomeBannerSwiper.vue'
import HomeTopBar from '@/components/HomeTopBar.vue'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { useHomeAnnouncement } from '@/composables/useHomeAnnouncement'
import { useLobbyBannerImages } from '@/composables/useLobbyBannerImages'
import { useLobbyFeed } from '@/composables/useLobbyFeed'
import StorageKey from '@/constants/storageKey'
import { t } from '@/i18n'
import { useCasinoStore } from '@/stores/casino'
import { useGameStore } from '@/stores/game'
import { type ClubInfo, useUserInfoStore } from '@/stores/userInfo'
import { waitForH5FirstPaint } from '@/utils/firstPaint'
import type { LobbyBanner } from '@/utils/lobbyBannerAssociation'
import { localStore } from '@/utils/localStore'
import { getRoomPlayerCount } from '@/utils/roomVisibility'

const ClassicHomeZones = defineAsyncComponent(() => import('./ClassicHomeZones.vue'))
const MttContent = defineAsyncComponent(() => import('@/components/Mtt/MttContent.vue'))
const PokerGameList = defineAsyncComponent(() => import('@/views/home/gameList.vue'))
const CasinoView = defineAsyncComponent(() => import('@/views/home/CasinoView.vue'))

const props = defineProps<{
  ready: boolean
  section: 'poker' | 'mtt' | null
}>()
const userInfoStore = useUserInfoStore()
const casinoStore = useCasinoStore()
const gameStore = useGameStore()
const { visibleRooms, visibleMatches } = useLobbyFeed()
const { isChannelPackage, isVersionB } = useChannelBottomMenu()

const noticeScrollRef = ref<HTMLElement | null>(null)
const noticeItemRef = ref<HTMLElement | null>(null)
const shouldScrollNotice = ref(false)
const noticeDistancePx = ref(0)
const noticeDurationSec = ref(0)

const NOTICE_SPEED_PX_PER_SEC = 40
const NOTICE_GAP_PX = 48

let noticeResizeObserver: ResizeObserver | null = null

interface ZoneStats {
  tables: number
  players: number
}

interface HomeZoneStats {
  poker: ZoneStats
  mahjong: ZoneStats
  mtt: ZoneStats
  miniGame?: ZoneStats
}

interface HomeRoomStatsCachePayload {
  version: number
  updatedAt: number
  stats: HomeZoneStats
}

const HOME_ROOM_STATS_CACHE_VERSION = 2

function createEmptyZoneStats(): HomeZoneStats {
  return {
    poker: { tables: 0, players: 0 },
    mahjong: { tables: 0, players: 0 },
    mtt: { tables: 0, players: 0 },
    miniGame: { tables: 0, players: 0 },
  }
}

// 兜底清洗每个玩法统计，避免脏缓存导致页面展示异常。
function normalizeZoneStats(raw: unknown): ZoneStats {
  const data = (raw || {}) as Record<string, unknown>
  return {
    tables: toSafeNumber(data.tables),
    players: toSafeNumber(data.players),
  }
}

// 从 unknown 恢复 HomeZoneStats，缺字段时回落到 0。
function normalizeHomeZoneStats(raw: unknown): HomeZoneStats {
  const data = (raw || {}) as Record<string, unknown>
  return {
    poker: normalizeZoneStats(data.poker),
    mahjong: normalizeZoneStats(data.mahjong),
    mtt: normalizeZoneStats(data.mtt),
  }
}

// 首屏优先读取缓存，避免从 0 闪到真实值。
function restoreHomeRoomStatsCache(): HomeZoneStats | null {
  // 渠道包的展示结果依赖 CMS 钻石开关；持久化统计没有携带该上下文，不能跨页面刷新复用。
  if (typeof window === 'undefined' || isChannelPackage.value) {
    return null
  }

  const cached = localStore.getItem<HomeRoomStatsCachePayload | null>(
    StorageKey.HOME_ROOM_STATS_CACHE,
    null,
  )
  if (!cached || typeof cached !== 'object') {
    return null
  }

  if (cached.version !== HOME_ROOM_STATS_CACHE_VERSION) {
    return null
  }

  return normalizeHomeZoneStats(cached.stats)
}

// 玩法统计更新后写入缓存，供下次进入首页秒开。
function persistHomeRoomStatsCache(stats: HomeZoneStats): void {
  if (typeof window === 'undefined') {
    return
  }

  const payload: HomeRoomStatsCachePayload = {
    version: HOME_ROOM_STATS_CACHE_VERSION,
    updatedAt: Date.now(),
    stats,
  }
  localStore.setItem(StorageKey.HOME_ROOM_STATS_CACHE, payload)
}

const homeRoomStats = ref<HomeZoneStats>(restoreHomeRoomStatsCache() || createEmptyZoneStats())
const currentClub = computed<ClubInfo | null>(() => {
  // 渠道入口只能展示 default 接口锁定的俱乐部；持久化的 currentClub 也可能来自官方包。
  if (isChannelPackage.value) {
    return userInfoStore.channelDefaultClub
  }
  if (userInfoStore.currentClub) {
    return userInfoStore.currentClub
  }
  return userInfoStore.clubList[0] || null
})

const { banners, isBannerLoaded, fetchLobbyBannerImages, refreshLobbyBanner } =
  useLobbyBannerImages()
const displayBanners = computed<LobbyBanner[]>(() => {
  if (!isBannerLoaded.value) return []
  return banners.value.length ? banners.value : [{ id: 0, clubId: 0, imageUrl: homeHeaderFallback }]
})
const isFallbackBanner = computed(
  () => !isChannelPackage.value && isBannerLoaded.value && !banners.value.length,
)
const { noticeText } = useHomeAnnouncement()
const noticeTrackStyle = computed<CSSProperties>(() => ({
  '--notice-gap': `${NOTICE_GAP_PX}px`,
  '--notice-distance': `${noticeDistancePx.value}px`,
  '--notice-duration': `${noticeDurationSec.value}s`,
}))
const channelCasinoClubId = computed(() =>
  isChannelPackage.value
    ? toSafeInt(currentClub.value?.club_id || userInfoStore.channelDefaultClub?.club_id)
    : 0,
)

// 渠道包下 casinoStore 按俱乐部维度取数，非空即代表后台给该俱乐部开了娱乐场/小游戏。
const hasChannelCasinoGames = computed(
  () => channelCasinoClubId.value > 0 && casinoStore.gameRecords.length > 0,
)

// 私域版首页三块内容：赛事 / 扑克 / 娱乐场。赛事、扑克按「是否创建了内容」判断，
// 娱乐场按俱乐部维度的游戏列表是否非空判断（没开权限时后台返回空）。
const channelSections = computed(() => ({
  mtt: homeRoomStats.value.mtt.tables > 0,
  poker: homeRoomStats.value.poker.tables > 0,
  casino: hasChannelCasinoGames.value,
}))

const channelSectionCount = computed(
  () => Object.values(channelSections.value).filter(Boolean).length,
)

type HomeContentMode = 'zones' | 'mtt' | 'poker' | 'casino'

// 私域版：只开一块内容时不给入口，直接铺列表；开两块及以上（以及一块都没有）时展示专区入口。
// 官方包继续沿用原有的「仅有赛事时直接展示 MTT」行为。
const homeContentModeRaw = computed<HomeContentMode>(() => {
  // 官方包布局固定为“游戏中心 + 热门游戏”，不随牌桌/赛事数量切版。
  if (!isChannelPackage.value) {
    return 'zones'
  }
  const pokerTables = homeRoomStats.value.poker.tables
  const mttTables = homeRoomStats.value.mtt.tables
  if (isVersionB.value) {
    // 私域 B 的底栏牌桌/赛事都是同一个首页，只通过查询参数选择首页内嵌列表。
    // 查询参数与当前可见数据不一致时回退到原落点规则，避免展示空的错误专区。
    if (props.section === 'poker' && pokerTables > 0) {
      return 'poker'
    }
    if (props.section === 'mtt' && (mttTables > 0 || pokerTables === 0)) {
      return 'mtt'
    }
    // 对齐原渠道 B 落点：有赛事时优先赛事；只有牌桌时才进入牌桌列表。
    return mttTables > 0 || pokerTables === 0 ? 'mtt' : 'poker'
  }
  if (channelSectionCount.value === 1) {
    if (channelSections.value.poker) {
      return 'poker'
    }
    if (channelSections.value.mtt) {
      return 'mtt'
    }
    return 'casino'
  }
  return 'zones'
})
// 渠道首屏不猜测布局：俱乐部配置、全局配置、牌桌和 MTT 稳定后再一次性展示。
const homeContentMode = ref<HomeContentMode>(lastCommittedHomeContentMode ?? 'zones')
const showOfficialHomeSections = computed(() => !isChannelPackage.value)
const showCasino = computed(() => !isChannelPackage.value || channelSections.value.casino)

function commitHomeContentMode(): void {
  homeContentMode.value = homeContentModeRaw.value
  lastCommittedHomeContentMode = homeContentMode.value
}

function toSafeNumber(value: unknown): number {
  const num = Number(value)
  return Number.isFinite(num) ? num : 0
}

function toSafeInt(value: unknown): number {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return 0
  }
  return Math.floor(num)
}

function classifyRoomToZone(room: RoomRecord): 'poker' | 'mahjong' | null {
  const gameType = Number(room.game_type)
  if (!Number.isFinite(gameType)) {
    return null
  }
  if (gameType <= 4) return 'poker'
  if (gameType === 6) return 'mahjong'
  return null
}

// 首页扑克/麻将统计直接复用共享牌桌列表，避免和 gameList 数据源分叉。
function refreshHomePokerMahjongStatsFromStore(): void {
  const nextStats = createEmptyZoneStats()
  visibleRooms.value.forEach((room) => {
    const zone = classifyRoomToZone(room)
    if (!zone) {
      return
    }

    nextStats[zone].tables += 1
    const playersNum = getRoomPlayerCount(room)
    nextStats[zone].players += playersNum
  })

  homeRoomStats.value = {
    ...homeRoomStats.value,
    poker: nextStats.poker,
    mahjong: nextStats.mahjong,
  }
  persistHomeRoomStatsCache(homeRoomStats.value)
}

// 首页 MTT 统计：和 MttContent 共享已按俱乐部/联盟可见性过滤的赛事，
// 保证「首页显示 N 桌 M 人」和「进入 MTT 列表后看到的赛事数 / 报名总人数」完全一致。
// tables = 可见赛事数；players = 可见赛事 participants 之和。
function refreshHomeMttStatsFromStore(): void {
  const visibleRecords = visibleMatches.value
  const players = visibleRecords.reduce((sum, item) => sum + toSafeNumber(item.participants), 0)

  homeRoomStats.value = {
    ...homeRoomStats.value,
    mtt: {
      tables: visibleRecords.length,
      players,
    },
  }
  persistHomeRoomStatsCache(homeRoomStats.value)
}

function extractCowboyOnlineCount(raw: unknown): number {
  if (!raw || typeof raw !== 'object') {
    return 0
  }
  const data = raw as Record<string, unknown>
  if ('online' in data) {
    return toSafeNumber(data.online)
  }

  const records = Array.isArray(data.records) ? data.records : []
  if (records.length) {
    return records.reduce((total, item) => {
      const record = item as Record<string, unknown>
      return total + toSafeNumber(record.online)
    }, 0)
  }

  return extractCowboyOnlineCount(data.data)
}

async function fetchHomeMiniGameStats(): Promise<void> {
  const response = await getCowboyRoomListApi({
    limit: 100,
    offset: 0,
  })
  const online = Number(response.code) === 0 ? extractCowboyOnlineCount(response.data) : 0

  homeRoomStats.value = {
    ...homeRoomStats.value,
    miniGame: {
      tables: 0,
      players: online,
    },
  }
  persistHomeRoomStatsCache(homeRoomStats.value)
}

async function updateNoticeMarquee(): Promise<void> {
  await nextTick()

  const containerWidth = noticeScrollRef.value?.clientWidth || 0
  const itemWidth = noticeItemRef.value?.scrollWidth || 0
  if (!containerWidth || !itemWidth) {
    shouldScrollNotice.value = false
    noticeDistancePx.value = 0
    noticeDurationSec.value = 0
    return
  }

  // 文本较短时保持静态展示，不触发滚动。
  if (itemWidth <= containerWidth) {
    shouldScrollNotice.value = false
    noticeDistancePx.value = 0
    noticeDurationSec.value = 0
    return
  }

  // 固定速度滚动：根据总位移距离自动算时长，保证长短文本速度一致。
  const distance = itemWidth + NOTICE_GAP_PX
  noticeDistancePx.value = distance
  noticeDurationSec.value = Number((distance / NOTICE_SPEED_PX_PER_SEC).toFixed(3))
  shouldScrollNotice.value = true
}

watch(noticeText, () => {
  void updateNoticeMarquee()
})

watch(
  () => props.section,
  () => {
    if (props.ready) commitHomeContentMode()
  },
)

watch(
  () => gameStore.isRealUser,
  (isRealUser) => {
    if (isRealUser) {
      void fetchHomeMiniGameStats().catch((error) => {
        console.warn('[home] fetch mini game stats failed:', error)
      })
    }
  },
)

watch(
  visibleRooms,
  () => {
    refreshHomePokerMahjongStatsFromStore()
    if (props.ready) {
      commitHomeContentMode()
    }
  },
  {
    deep: false,
  },
)

watch(
  visibleMatches,
  () => {
    refreshHomeMttStatsFromStore()
    if (props.ready) {
      commitHomeContentMode()
    }
  },
  {
    deep: false,
  },
)

if (visibleRooms.value.length) refreshHomePokerMahjongStatsFromStore()
if (visibleMatches.value.length) refreshHomeMttStatsFromStore()

watch(
  () => props.ready,
  (ready) => {
    if (!ready) return
    refreshHomePokerMahjongStatsFromStore()
    refreshHomeMttStatsFromStore()
    commitHomeContentMode()
    if (gameStore.isRealUser) {
      void fetchHomeMiniGameStats().catch((error) => {
        console.warn('[home] fetch mini game stats failed:', error)
      })
    }
  },
  { immediate: true },
)

async function loadBanners(): Promise<void> {
  try {
    await fetchLobbyBannerImages()
  } catch (error) {
    console.warn('[home] fetch lobby banner failed:', error)
  }
}

let initialBannersReady: Promise<void> | undefined
watch(
  () => props.ready,
  (ready) => {
    if (ready) void initialBannersReady?.then(loadBanners)
  },
  { once: true },
)

onMounted(() => {
  initialBannersReady = waitForH5FirstPaint().then(loadBanners)
  void updateNoticeMarquee()
  if (typeof ResizeObserver !== 'undefined' && noticeScrollRef.value) {
    noticeResizeObserver = new ResizeObserver(() => {
      void updateNoticeMarquee()
    })
    noticeResizeObserver.observe(noticeScrollRef.value)
  }
})

onBeforeUnmount(() => noticeResizeObserver?.disconnect())
</script>

<template>
  <div
    class="home-page"
    :class="{
      'home-page--fit': homeContentMode === 'zones',
      'home-page--mtt': ready && homeContentMode === 'mtt',
      'home-page--banner-capped':
        isChannelPackage && !(ready && homeContentMode === 'zones'),
      'is-version-b': isVersionB,
    }"
  >
    <!-- 0. 正式首页统一承载游客/真实账号；游客仅额外显示注册、登录入口。 -->
    <HomeTopBar :hide-invite="homeContentMode !== 'casino'" />

    <!-- 1. 顶部俱乐部介绍轮播图 -->
    <div class="home-header">
      <div class="home-header__inner">
        <HomeBannerSwiper :banners="displayBanners" :refresh="refreshLobbyBanner" />
        <Transition name="banner-fade">
          <div v-if="isFallbackBanner" class="home-header__hero">
            <div class="home-header__text">
              <p class="home-header__title">全民代理</p>
              <p class="home-header__subtitle">一键创建你的线上俱乐部</p>
            </div>
            <span class="home-header__pill">xypk.com</span>
          </div>
        </Transition>
      </div>
    </div>

    <!-- 2. 公告栏 -->
    <div class="notice-bar">
      <img class="notice-icon" src="@/assets/icons/icon_notice.svg" :alt="t('Serverbulletin')" />
      <div class="notice-marquee">
        <span class="notice-label mr-4"> {{ $txt('Serverbulletin') }}: </span>
        <div ref="noticeScrollRef" class="notice-scroll">
          <div
            class="notice-track"
            :class="{ 'is-scroll': shouldScrollNotice }"
            :style="noticeTrackStyle"
          >
            <span ref="noticeItemRef" class="notice-item">
              {{ noticeText }}
            </span>
            <span v-if="shouldScrollNotice" class="notice-item" aria-hidden="true">
              {{ noticeText }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <!-- 3. 俱乐部控件 -->
    <ChannelClubInfoPanel />

    <!-- 渠道包单类型直接展示列表；赛事和牌桌并存时展示专区入口。 -->
    <div class="home-swap-container" :aria-busy="isChannelPackage && !ready">
      <Transition name="home-swap">
        <div v-if="ready && homeContentMode === 'mtt'" key="mtt" class="home-swap-panel">
          <MttContent embedded class="home-mtt-content" scroll-key="home-mtt">
            <template #lead-action>
              <ChannelClubInviteButton inline />
            </template>
          </MttContent>
        </div>
        <div
          v-else-if="ready && homeContentMode === 'poker'"
          key="poker"
          class="home-poker-content home-swap-panel"
        >
          <PokerGameList embedded scroll-key="home-poker" />
        </div>
        <div
          v-else-if="ready && homeContentMode === 'casino'"
          key="casino"
          class="home-casino-content home-swap-panel"
        >
          <CasinoView :hide-header="true" :club-id="channelCasinoClubId" />
        </div>
        <ClassicHomeZones
          v-else-if="showOfficialHomeSections || ready"
          key="default"
          class="home-swap-panel"
          :poker-tables="homeRoomStats.poker.tables"
          :poker-players="homeRoomStats.poker.players"
          :mtt-tables="homeRoomStats.mtt.tables"
          :mtt-players="homeRoomStats.mtt.players"
          :casino-club-id="channelCasinoClubId"
          :show-casino="showCasino"
        />
      </Transition>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.home-page {
  display: flex;
  flex-direction: column;
  gap: 0.24rem;
  padding: 0 0.4rem calc(2.6rem + env(safe-area-inset-bottom));
  background: transparent;
  min-height: max-content;
  box-sizing: border-box;
  overscroll-behavior-y: none;
  scrollbar-width: none;
  &::-webkit-scrollbar {
    display: none;
  }

  &.is-version-b {
    padding-bottom: calc(2.5rem + env(safe-area-inset-bottom));
  }

  :deep(.group-item) {
    padding: 0.2667rem 0.2rem 0.45rem;
  }
}

.home-page--fit,
.home-page.home-page--mtt {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
  padding-bottom: 0;
  overflow: hidden;
}

.home-page--fit .notice-bar,
.home-page--fit .club-panel {
  flex-shrink: 0;
}

.home-page--fit .home-swap-container {
  flex: 1 0 auto;
  min-height: 0;
  display: flex;
  flex-direction: column;
}

.home-page--fit .home-default-sections {
  flex: 1 0 auto;
  min-height: 0;
}

.home-header {
  width: 100%;
  border-radius: 0.8rem;
  overflow: hidden;
  flex: 1 1 3.68rem;
  min-height: 0;
  max-height: 5.5rem;
}

@media (max-width: 599px) {
  .home-page--banner-capped .home-header {
    position: relative;
    flex: 0 0 3.68rem;
    max-height: 3.68rem;
  }

  .home-page--banner-capped .home-header__inner {
    position: absolute;
    inset: 0;
    width: auto;
    height: auto;
  }
}

.home-header__inner {
  position: relative;
  width: 100%;
  height: 100%;
  container-type: size;
}

.home-header__hero {
  position: absolute;
  left: 0;
  right: 0;
  top: 0.56rem;
  top: min(15.2cqh, 0.56rem);
  display: flex;
  flex-direction: column;
  align-items: center;
  z-index: 1;
  pointer-events: none;
}

.home-header__title,
.home-header__subtitle {
  margin: 0;
  font-family: 'HONOR Sans CN', sans-serif;
  font-weight: 700;
  font-size: 0.62rem;
  font-size: min(16.9cqh, 0.62rem);
  line-height: 1.2;
  letter-spacing: 0.01rem;
  color: #fff;
  text-align: center;
  white-space: nowrap;
}

.home-header__pill {
  margin-top: 0.26rem;
  margin-top: min(7.1cqh, 0.26rem);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding: 0.12rem 0.5rem;
  padding: min(3.3cqh, 0.12rem) min(13.6cqh, 0.5rem);
  border-radius: 999px;
  font-family: 'HONOR Sans CN', sans-serif;
  font-weight: 700;
  font-size: 0.6rem;
  font-size: min(16.3cqh, 0.6rem);
  color: #fff;
  white-space: nowrap;
  background: rgba(37, 37, 37, 0.49);
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
}

.home-header__text {
  display: flex;
  flex-direction: column;
  align-items: center;
}

@container (max-height: 2.6rem) {
  .home-header__hero {
    top: 0;
    bottom: 0;
    flex-direction: row;
    align-items: center;
    justify-content: space-between;
    padding: 0 0.5rem;
  }

  .home-header__text {
    align-items: flex-start;
  }

  .home-header__title,
  .home-header__subtitle {
    font-size: 0.46rem;
    text-align: left;
  }

  .home-header__pill {
    margin-top: 0;
    font-size: 0.4rem;
    padding: 0.1rem 0.4rem;
  }
}

@container (min-height: 4rem) {
  .home-header__hero {
    top: 0;
    bottom: 0;
    justify-content: center;
  }
}

.notice-bar {
  display: flex;
  align-items: center;
  gap: 0.06rem;
  padding: 0rem 0.18rem;
  border-radius: 1rem;
  height: 0.5rem;
  min-height: 0.5rem;
  position: relative;
  background: rgba(170, 170, 170, 0.1);
  border: 0.02rem solid rgba(249, 249, 249, 0.1);
  backdrop-filter: blur(18.5px);
  -webkit-backdrop-filter: blur(18.5px);
}

.notice-icon {
  width: 0.43rem;
  height: 0.43rem;
  flex-shrink: 0;
  filter: brightness(0) invert(1);
}

.notice-marquee {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
}

.notice-label {
  font-size: 0.28rem;
  color: #f9f9f9;
  white-space: nowrap;
  flex-shrink: 0;
}

.notice-scroll {
  position: relative;
  flex: 1;
  min-width: 0;
  overflow: hidden;
}

.notice-track {
  display: inline-flex;
  align-items: center;
  min-width: max-content;
  gap: var(--notice-gap, 48px);
  white-space: nowrap;
  will-change: transform;
}

.notice-track.is-scroll {
  animation: notice-scroll var(--notice-duration, 16s) linear infinite;
}

.notice-item {
  font-size: 0.28rem;
  line-height: 0.6rem;
  color: #f9f9f9;
  font-weight: 400;
  white-space: nowrap;
}

@keyframes notice-scroll {
  0% {
    transform: translateX(0);
  }
  100% {
    transform: translateX(calc(-1 * var(--notice-distance, 0px)));
  }
}

.home-swap-panel .home-mtt-content {
  padding: 0.1rem 0.38rem 0rem;

  :deep(.mtt-group) {
    margin-bottom: 0;
  }

  :deep(.mtt-group + .mtt-group) {
    margin-top: 0.32rem;
  }
}
// 默认模块 <=> MTT 列表切换用淡入淡出：改用 opacity，去掉 overflow:hidden，
// 否则容器会裁掉游戏中心横向滚动到屏幕边缘的“出血边”（与 dev_merge_0624 一致）。
.home-swap-container {
  position: relative;
  margin-left: -0.4rem;
  margin-right: -0.4rem;
  min-height: 5rem;
}

.home-page--mtt .home-swap-container {
  flex: 1 1 auto;
  min-height: 0;
  overflow: hidden;
}

.home-page--mtt .home-swap-panel {
  height: 100%;
  min-height: 0;
}

.home-page--mtt .home-mtt-content {
  height: 100%;
  min-height: 0;
  max-height: none;
  overflow-x: hidden;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  overscroll-behavior-y: contain;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.home-swap-panel {
  width: 100%;
}

.home-casino-content {
  padding: 0 0.4rem 1.2rem;
}

.home-swap-container .home-poker-content {
  :deep(.room-tabs) {
    margin-right: 0;
    margin-left: 0;
  }
  :deep(.group-list) {
    padding: 0 0.2rem;
  }
}

.home-swap-enter-active,
.home-swap-leave-active {
  transition: opacity 0.32s ease;
  will-change: opacity;
}

// 切换期间旧面板脱离流，避免撑高容器；新面板在流内决定容器高度。
.home-swap-leave-active {
  position: absolute;
  top: 0;
  left: 0;
  right: 0;
}

.home-swap-enter-from {
  opacity: 0;
}
.home-swap-enter-to {
  opacity: 1;
}
.home-swap-leave-from {
  opacity: 1;
}
.home-swap-leave-to {
  opacity: 0;
}

// PC/Desktop Overrides from outsource layout
@media (min-width: 600px) {
  .home-page {
    gap: 0.24rem;
  }
  .home-page--fit {
    height: auto;
    overflow: visible;
  }
  .home-page--fit .home-swap-container,
  .home-page--fit .home-default-sections {
    flex: none;
  }
  .home-header {
    flex: none;
    flex-shrink: 0;
    max-height: none;
  }
  .home-page.home-page--mtt {
    height: auto;
    overflow: visible;
  }
  .home-page.home-page--fit,
  .home-page.home-page--mtt {
    padding-bottom: 122px;
  }
  .home-page--mtt .home-swap-container {
    flex: none;
    overflow: visible;
  }
  .home-page--mtt .home-swap-panel,
  .home-page--mtt .home-mtt-content {
    height: auto;
  }
  .home-page--mtt .home-mtt-content {
    overflow: visible;
  }
  .main-layout--guest .home-page {
    padding-top: 8px;
  }
}

.banner-fade-enter-active,
.banner-fade-leave-active {
  transition: opacity 0.35s ease-in-out;
}

.banner-fade-enter-from,
.banner-fade-leave-to {
  opacity: 0;
}

</style>

<style lang="scss">
@media (min-width: 600px) {
  html[data-main-layout='primary'] .home-page {
    width: calc(100% - var(--main-page-gutter) * 2);
    max-width: var(--main-content-max);
    margin-right: auto;
    margin-left: auto;
  }

  html[data-main-layout='primary'] .home-page {
    display: block;
    padding: clamp(24px, 2.3611vw, 34px) 0 28px;
    height: auto;
    min-height: auto;
    overflow: visible;
  }

  html[data-main-layout='primary'] .home-page .top-bar {
    display: none;
  }

  html[data-main-layout='primary'] .home-page .create-table-btn {
    position: absolute;
    left: 50%;
    bottom: 90px;
    transform: translateX(-50%);
    pointer-events: auto;
  }

  html[data-main-layout='primary'] .home-header {
    aspect-ratio: 1360 / 270;
    border-radius: clamp(44px, 5.69vw, 82px);
    height: auto;
    max-height: none;
    flex: none;
    background: #f5f5f5;
  }

  html[data-main-layout='primary'] .notice-bar {
    height: clamp(25px, 2.4306vw, 35px);
    min-height: clamp(25px, 2.4306vw, 35px);
    margin-top: clamp(6px, 0.625vw, 9px);
    padding: 0 clamp(9px, 0.9028vw, 13px);
    gap: clamp(5px, 0.4861vw, 7px);
  }

  html[data-main-layout='primary'] .notice-icon {
    width: clamp(14px, 1.3194vw, 19px);
    height: clamp(14px, 1.3194vw, 19px);
  }

  html[data-main-layout='primary'] .notice-label,
  html[data-main-layout='primary'] .notice-item {
    font-size: clamp(14px, 1.39vw, 20px);
    line-height: clamp(25px, 2.4306vw, 35px);
  }

  html[data-main-layout='primary'] .home-swap-container {
    margin-left: 0;
    margin-right: 0;
  }
}
</style>
