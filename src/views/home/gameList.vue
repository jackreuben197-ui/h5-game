<script setup lang="ts">
import { useLobbyFeed } from '@/composables/useLobbyFeed'
import { useRoomListPageActive } from '@/composables/useRoomListPageActive'
import {
  computed,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onDeactivated,
  onMounted,
  reactive,
  ref,
  watch,
  type CSSProperties,
} from 'vue'
import { onBeforeRouteLeave, useRouter } from 'vue-router'
import { showFailToast } from 'vant'
import { enterTable } from '@/bridge/core'
import type { EnterTablePayload } from '@bridge-protocol'
import StorageKey from '@/constants/storageKey'
import LoginSession from '@/session/loginSession'
import type { RoomRecord } from '@/api/models/roomcenter'
import { useGameStore } from '@/stores/game'
import { useRoomListStore } from '@/stores/roomList'
import { useUserInfoStore } from '@/stores/userInfo'
import { localStore } from '@/utils/localStore'
import { getRoomPlayerCount } from '@/utils/roomVisibility'
import serviceIcon from '@/assets/icons/icon_server.png'
import walletIcon from '@/assets/icons/icon_wallet.png'
import gameType6Plus from '@/assets/icons/game_type_6+.svg'
import gameTypeNlh from '@/assets/icons/game_type_nlh.svg'
import gameTypePlo from '@/assets/icons/game_type_plo.svg'
import tabBg from '@/assets/icons/game_type_tab_bg.png'
import { t } from '@/i18n'
import { openGlobalCustomerServiceChat } from '@/components/GlobalCustomerServiceChat/channel'
import { isPrivateDomainMode } from '@/utils/channelPackage'
import ClubZoneQuickActions from '@/components/Club/ClubZoneQuickActions.vue'
import ChannelClubManageFloatingButton from '@/components/Club/ChannelClubManageFloatingButton.vue'
import ChannelClubInfoPanel from '@/components/Club/ChannelClubInfoPanel.vue'
import ChannelClubInviteButton from '@/components/Club/ChannelClubInviteButton.vue'
import ClubIntroductionBar from '@/components/Club/ClubIntroductionBar.vue'
import HomeBannerSwiper from '@/components/HomeBannerSwiper.vue'
import HomeTopBar from '@/components/HomeTopBar.vue'
import { resolveScrollHost } from '@/utils/scrollHost'
import MainBottomTab from '@/components/Tabbar/MainBottomTab.vue'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { useChannelCVersionRouting } from '@/composables/useChannelCVersionRouting'
import { useLobbyBannerImages } from '@/composables/useLobbyBannerImages'
import { requireRealUser } from '@/session/realUserGate'
import { ensureExperienceSession, ensureExperienceSessionReady } from '@/session/experienceSession'
import { getZoneDocumentScroller, useZoneStickyHeader } from '@/utils/zoneDocumentScroll'

interface Props {
  embedded?: boolean
  scrollKey?: string
}

const props = withDefaults(defineProps<Props>(), {
  embedded: false,
  scrollKey: 'poker-zone',
})

type GameTypeTabName = 'all' | 'texas' | 'omaha' | 'sixPlus'
const POKER_TYPE_LONG = 0
const POKER_TYPE_SHORT = 2

interface RoomGroupViewModel {
  groupKey: string
  gameType: number
  pokerType: number
  sb: number
  rooms: RoomRecord[]
  gameName: string
  iconImage: string
  tableCount: number
  playerCount: number
}

interface RoomGroupExpandedCachePayload {
  version: number
  updatedAt: number
  expandedMap: Record<string, boolean>
}

const ROOM_GROUP_EXPANDED_CACHE_VERSION = 1

const router = useRouter()
useChannelCVersionRouting()
const gameStore = useGameStore()
const { visibleRooms, resolveRoomClub } = useLobbyFeed()
useRoomListPageActive()
const roomListStore = useRoomListStore()
const userInfoStore = useUserInfoStore()
const isChannelPackage = computed(() => isPrivateDomainMode())
const { isVersionB: isChannelMenuVersionB } = useChannelBottomMenu()
const showTabsInvite = computed(
  () => isChannelPackage.value && (props.embedded || isChannelMenuVersionB.value),
)
const { banners, fetchLobbyBannerImages, refreshLobbyBanner } = useLobbyBannerImages()

// 顶部右侧切换风格开关：和旧版保持一致。
const savedActiveTab = roomListStore.getActiveListTab(props.scrollKey)
const activeTab = ref<GameTypeTabName>(
  ['all', 'texas', 'omaha', 'sixPlus'].includes(savedActiveTab)
    ? (savedActiveTab as GameTypeTabName)
    : 'all',
)
const expandedMap = reactive<Record<string, boolean>>({})
const pageRef = ref<HTMLElement | null>(null)
const groupListRef = ref<HTMLElement | null>(null)
const zoneHeader = useZoneStickyHeader()
const usesDocumentScroll = !props.embedded && Boolean(getZoneDocumentScroller())
let scrollRestored = false
const pageStyle = computed<CSSProperties>(() => ({
  '--tab-bg': `url(${tabBg})`,
}))
const selectedClub = computed(
  () =>
    isChannelPackage.value
      ? (userInfoStore.channelDefaultClub ?? userInfoStore.currentClub)
      : (userInfoStore.currentClub ?? userInfoStore.channelDefaultClub),
)
const selectedClubId = computed(() => toSafeInt(selectedClub.value?.club_id))
const selectedTribeId = computed(() =>
  toSafeInt((selectedClub.value as Record<string, unknown> | null)?.tribe_id),
)

const filteredRecords = computed(() => {
  return visibleRooms.value.filter(
    (room) => Number(room.game_type) < 5 && matchTabRoom(room, activeTab.value),
  )
})

// 按 game_type + poker_type + 小盲分组，生成分组卡片展示模型。
const groupedRecords = computed<RoomGroupViewModel[]>(() => {
  const groupedMap: Record<string, RoomGroupViewModel> = {}

  filteredRecords.value.forEach((room) => {
    const gameType = Number(room.game_type) || 0
    const pokerType = Number(room.poker_type) || 0
    const sb = Number(room.sb) || 0
    const groupKey = `${gameType}_${pokerType}_${sb}`

    if (!groupedMap[groupKey]) {
      groupedMap[groupKey] = {
        groupKey,
        gameType,
        pokerType,
        sb,
        rooms: [],
        gameName: '',
        iconImage: '',
        tableCount: 0,
        playerCount: 0,
      }
    }

    groupedMap[groupKey].rooms.push(room)
  })

  return Object.values(groupedMap)
    .map((group) => {
      const playerCount = group.rooms.reduce((sum, room) => sum + getRoomPlayerCount(room), 0)

      return {
        ...group,
        gameName: getGameName(group.gameType, group.pokerType),
        iconImage: getGameIconImage(group.gameType, group.pokerType),
        tableCount: group.rooms.length,
        playerCount,
      }
    })
    .sort((a, b) => {
      if (a.gameType !== b.gameType) return a.gameType - b.gameType
      if (a.pokerType !== b.pokerType) return a.pokerType - b.pokerType
      return a.sb - b.sb
    })
})

onMounted(() => {
  if (usesDocumentScroll) {
    window.addEventListener('h5:visibility-change', restoreVisibleDocumentScroll)
    void restoreScrollPosition()
  }
  if (!props.embedded && isChannelPackage.value) {
    void fetchLobbyBannerImages().catch((error) => {
      console.warn('[poker-list] fetch lobby banner failed:', error)
    })
  }
  void ensureExperienceSession()
    .catch((error) => {
      console.warn('[poker-list] resolve session identity failed:', error)
    })
    .finally(() => {
      bootstrapRoomList()
      if (!usesDocumentScroll || !scrollRestored) void restoreScrollPosition()
    })
})

onActivated(() => {
  void restoreScrollPosition()
})

onDeactivated(saveScrollPosition)
onBeforeRouteLeave(() => {
  if (usesDocumentScroll && getZoneDocumentScroller()) saveScrollPosition()
})
onBeforeUnmount(() => {
  if (usesDocumentScroll) {
    window.removeEventListener('h5:visibility-change', restoreVisibleDocumentScroll)
  } else {
    saveScrollPosition()
  }
})

function getScrollContainer(): Element | null {
  if (usesDocumentScroll) return getZoneDocumentScroller()
  if (!props.embedded) return resolveScrollHost(groupListRef.value)
  return pageRef.value?.closest<HTMLElement>('.main-layout-content') || null
}

function restoreVisibleDocumentScroll(): void {
  if (getZoneDocumentScroller()) void restoreScrollPosition()
}

function saveScrollPosition(): void {
  const container = getScrollContainer()
  if (container && (!usesDocumentScroll || scrollRestored)) {
    roomListStore.saveScrollPosition(props.scrollKey, container.scrollTop)
  }
}

async function restoreScrollPosition(): Promise<void> {
  await nextTick()
  const container = getScrollContainer()
  if (!container) return
  const scrollTop = roomListStore.getScrollPosition(props.scrollKey)
  requestAnimationFrame(() => {
    if (!pageRef.value || getScrollContainer() !== container) return
    container.scrollTop = scrollTop
    scrollRestored = scrollTop === 0 || container.scrollTop >= scrollTop - 1 || groupedRecords.value.length > 0
  })
}

watch(
  groupedRecords,
  () => {
    if (usesDocumentScroll && !scrollRestored) void restoreScrollPosition()
  },
  { flush: 'post' },
)

// 进入页面先用缓存秒开，再静默刷新最新数据。
function bootstrapRoomList(): void {
  roomListStore.bootstrapRoomList()
  restoreRoomGroupExpandedCache()
  syncExpandedMapWithRecords(roomListStore.records)
}

watch(
  () => roomListStore.records,
  (records) => {
    syncExpandedMapWithRecords(records)
    // 房间结构变化后同步一次展开状态缓存，防止无效 key 累积。
    persistRoomGroupExpandedCache()
  },
  {
    deep: false,
  },
)

watch(activeTab, (tab) => {
  roomListStore.saveActiveListTab(props.scrollKey, tab)
})

// 缓存分组展开状态，避免静默刷新后折叠状态丢失。
function persistRoomGroupExpandedCache(): void {
  const payload: RoomGroupExpandedCachePayload = {
    version: ROOM_GROUP_EXPANDED_CACHE_VERSION,
    updatedAt: Date.now(),
    expandedMap: { ...expandedMap },
  }
  localStore.setItem(StorageKey.ROOM_GROUP_EXPANDED_CACHE, payload)
}

// 恢复上次分组展开状态（按 groupKey 记忆）。
function restoreRoomGroupExpandedCache(): void {
  const cached = localStore.getItem<RoomGroupExpandedCachePayload | null>(
    StorageKey.ROOM_GROUP_EXPANDED_CACHE,
    null,
  )
  if (!cached || typeof cached !== 'object') {
    return
  }
  if (
    cached.version !== ROOM_GROUP_EXPANDED_CACHE_VERSION ||
    !cached.expandedMap ||
    typeof cached.expandedMap !== 'object'
  ) {
    return
  }

  Object.keys(expandedMap).forEach((key) => {
    delete expandedMap[key]
  })
  Object.entries(cached.expandedMap).forEach(([key, value]) => {
    expandedMap[key] = value === true
  })
}

// 只保留当前列表存在的分组 key，避免缓存越积越多。
function syncExpandedMapWithRecords(records: RoomRecord[]): void {
  const validGroupKeySet = new Set<string>()
  records
    .filter((room) => Number(room.game_type) < 5)
    .forEach((room) => {
      validGroupKeySet.add(buildGroupKey(room))
    })

  Object.keys(expandedMap).forEach((groupKey) => {
    if (!validGroupKeySet.has(groupKey)) {
      delete expandedMap[groupKey]
    }
  })
}

function buildGroupKey(room: RoomRecord): string {
  const gameType = Number(room.game_type) || 0
  const pokerType = Number(room.poker_type) || 0
  const sb = Number(room.sb) || 0
  return `${gameType}_${pokerType}_${sb}`
}

async function handleTableClick(room: RoomRecord): Promise<void> {
  saveScrollPosition()
  try {
    if (!(await ensureExperienceSessionReady())) {
      throw new Error(t('UIClub_Fetch') + ' token ' + t('UIClub_Fail3'))
    }
  } catch (error) {
    showFailToast(error instanceof Error ? error.message : t('UIClub_Fail3'))
    return
  }

  let wsPort = 0
  try {
    // 即使已有端口缓存也必须等待连接真正 OPEN，不能在 CONNECTING 阶段通知 Cocos 进桌。
    wsPort = await LoginSession.EnsureWS()
  } catch (error) {
    const message =
      error instanceof Error ? error.message : t('UIClub_Fetch') + ' websocket ' + t('UIClub_Fail3')
    showFailToast(message)
    return
  }

  // 进入牌桌参数固定：名称 + 用户ID + token；附带房间信息用于切桌定位。
  const entryClub = resolveRoomClub(room)
  const payload: EnterTablePayload = {
    userName: gameStore.loginNickname || gameStore.loginAccount || 'guest',
    userId: gameStore.loginUserId || gameStore.loginAccount || '',
    token: gameStore.sessionToken,
    websocketPort: wsPort,
    from: 'h5-club-table',
    clubId: toSafeInt(entryClub?.club_id),
    clubRandomId: toSafeInt(entryClub?.random_id),
    roomId: String(room.rid ?? ''),
    roomName: String(room.name ?? ''),
    roomInfo: room,
  }

  enterTable(payload)
  gameStore.setLastEnterTable(payload)
  // showSuccessToast(`已请求进入牌桌：${room.name || room.rid}`)
}

function handleToggleGroup(groupKey: string): void {
  const expanded = expandedMap[groupKey] === true
  expandedMap[groupKey] = !expanded
  persistRoomGroupExpandedCache()
}

function matchTabRoom(room: RoomRecord, tabName: GameTypeTabName): boolean {
  const gameType = Number(room.game_type) || 0
  const pokerType = Number(room.poker_type) || 0

  if (tabName === 'all') return true
  if (tabName === 'texas') return gameType === 0 && pokerType === POKER_TYPE_LONG
  if (tabName === 'omaha') return [1, 2, 3].includes(gameType) && pokerType === POKER_TYPE_LONG
  if (tabName === 'sixPlus') return pokerType === POKER_TYPE_SHORT
  return true
}

function getGameName(gameType: number, pokerType: number): string {
  if (gameType === 0 && pokerType === POKER_TYPE_SHORT) return t('UIFriendsTable_Create_6P')
  if ([1, 2, 3].includes(gameType)) return t('adaptation10009')
  if (gameType === 0) return t('UIClub_Text19')
  return '--'
}

function getGameIconImage(gameType: number, pokerType: number): string {
  if (gameType === 0 && pokerType === POKER_TYPE_SHORT) return gameType6Plus
  if ([1, 2, 3].includes(gameType)) return gameTypePlo
  return gameTypeNlh
}

function toSafeInt(value: unknown): number {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return 0
  }
  return Math.floor(num)
}
function handleBack() {
  router.push('/home')
}
function handleRecharge(): void {
  if (!requireRealUser(handleRecharge)) return
  void router.push('/wallet')
}
function handleOpenCustomerService(): void {
  const clubId = selectedClubId.value
  if (clubId <= 0) {
    showFailToast(t('UIClub_CurrentClubNo'))
    return
  }

  openGlobalCustomerServiceChat({
    imServiceType: 1,
    clubId,
    tribeId: selectedTribeId.value,
  })
}
</script>

<template>
  <div
    ref="pageRef"
    class="room-list-page poker-zone-page themeType2"
    :class="{
      'room-list-page--embedded': props.embedded,
      'room-list-page--channel-menu-b': isChannelMenuVersionB && !props.embedded,
      'zone-document-page': !props.embedded,
    }"
    :style="pageStyle"
  >
    <div v-if="!props.embedded" class="bg-overlay"></div>

    <div class="room-list-stage" :class="{ 'zone-document-stage': !props.embedded }">
      <div v-if="!props.embedded" ref="zoneHeader" class="zone-document-header">
        <HomeTopBar v-if="isChannelMenuVersionB" standalone sticky hide-invite />
        <HeaderBack
          v-else
          :title="t('UIHomePokerArea')"
          show-back
          extra-padding
          @back="handleBack"
        >
          <template #right>
            <div class="action-wrap">
              <TopActionButton
                v-partner-feature="'recharge'"
                :name="t('UIGuildFund_RechargeText')"
                :icon="walletIcon"
                icon-alt="wallet"
                @click="handleRecharge"
              />
              <TopActionButton
                v-partner-feature="'customer_service'"
                v-if="selectedClub?.support_im_rid"
                :name="t('UIMineMain01')"
                :icon="serviceIcon"
                icon-alt="service"
                @click="handleOpenCustomerService"
              />
            </div>
          </template>
        </HeaderBack>
      </div>
      <template v-if="isChannelPackage && isChannelMenuVersionB && !props.embedded">
        <div class="channel-club-banner">
          <HomeBannerSwiper :banners="banners" :refresh="refreshLobbyBanner" />
        </div>
        <ClubIntroductionBar standalone />
        <ChannelClubInfoPanel class="channel-club-info" />
      </template>
      <ClubZoneQuickActions v-else-if="isChannelPackage && !props.embedded" />
      <div
        class="game-type-row"
        :class="{
          'game-type-row--invite': showTabsInvite,
          'zone-document-filters': !props.embedded,
        }"
      >
        <GameTypeTabbar
          v-model="activeTab"
          class="game-type-row__tabs"
          :class="{ 'home-embedded-tabs': props.embedded }"
          :tabs="[
            { name: 'all', title: t('UIMatch_GtO8YEdb') },
            { name: 'texas', title: t('UITexasInfo_Texas') },
            { name: 'omaha', title: t('UITexasInfo_Omaha') },
            { name: 'sixPlus', title: t('6+') },
          ]"
        />
        <ChannelClubInviteButton v-if="showTabsInvite" inline class="game-type-row__invite" />
      </div>

      <section ref="groupListRef" class="group-list" :class="{ 'zone-document-list': !props.embedded }">
        <PokerTableGroupCard
          v-for="group in groupedRecords"
          :key="group.groupKey"
          :group="group"
          :expanded="expandedMap[group.groupKey] === true"
          :force-light="props.embedded"
          @toggle="handleToggleGroup"
          @table-click="handleTableClick"
        />

        <div v-if="!groupedRecords.length" class="empty-wrap">
          <VanIcon name="search" />
          <span>
            {{ t('UINoGameTip') }}
          </span>
        </div>
      </section>
    </div>
    <ChannelClubManageFloatingButton v-if="!props.embedded" />
    <MainBottomTab v-if="isChannelMenuVersionB && !props.embedded" />
  </div>
</template>

<style scoped lang="scss">
.room-list-page {
  position: relative;
  height: 100dvh;
  min-height: 100dvh;
  html[data-channel-package='1'] &:not(.room-list-page--embedded) {
    height: var(--app-full-height, var(--app-viewport-height, 100dvh));
    min-height: var(--app-full-height, var(--app-viewport-height, 100dvh));
  }
  color: #fff;
  overflow: hidden;
  background: url('@/assets/images/main_bg.webp') center / cover no-repeat;
}

.room-list-page--embedded {
  height: auto;
  min-height: 0;
  overflow: visible;
  background-image: none;
}

.room-list-stage {
  position: relative;
  z-index: 1;
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
}

.room-list-page--embedded .room-list-stage {
  display: block;
  height: auto;
}

.bg-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background:
    radial-gradient(circle at 15% 92%, rgba(255, 173, 212, 0.32), transparent 34%),
    radial-gradient(circle at 88% 84%, rgba(102, 227, 255, 0.28), transparent 34%),
    radial-gradient(circle at 50% 56%, rgba(255, 255, 255, 0.12), transparent 48%);
}

.action-wrap {
  display: flex;
  align-items: center;
  gap: 0.26rem;
  margin-right: 0.25rem;
}

.channel-club-banner {
  flex: 0 0 auto;
  margin: 0.12rem 0.38rem 0;
  overflow: hidden;
  border-radius: 0.8rem;
}

.channel-club-info {
  flex: 0 0 auto;
  margin: 0.24rem 0.38rem;
}

.game-type-row {
  flex: 0 0 auto;
}

.game-type-row--invite {
  display: flex;
  align-items: flex-end;

  .game-type-row__tabs {
    flex: 1 1 auto;
    min-width: 0;
  }

  :deep(.game-type-row__invite) {
    margin: 0 0.4rem 0.06rem 0.12rem;
  }
}

html[data-main-layout='content'] .game-type-row--invite {
  position: relative;
  display: block;

  :deep(.game-type-row__invite) {
    position: absolute;
    right: 0.4rem;
    bottom: 0.06rem;
    margin: 0;
  }
}

.group-list {
  position: relative;
  z-index: 1;
  flex: 1 1 auto;
  min-height: 0;
  margin-top: 0;
  padding-top: 0;
  max-height: none;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 0;
  align-self: stretch;
  border-radius: 0.533rem 0.533rem 0 0;
  padding: 0.2rem 0 0.8rem;
  background: rgba(34, 34, 34, 0.5);
  backdrop-filter: blur(0.2213rem);
}

.room-list-page--embedded .group-list {
  min-height: auto;
  max-height: none;
  overflow: visible;
  padding-right: 0;
  padding-bottom: 0.2rem;
  padding-left: 0;
}

.room-list-page--channel-menu-b .room-list-stage {
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  touch-action: pan-y;
  overscroll-behavior-y: contain;
  scrollbar-width: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.room-list-page--channel-menu-b .group-list {
  --zone-list-bottom-space: 2.8rem;
  flex: 1 0 auto;
  overflow: visible;
  padding-bottom: calc(env(safe-area-inset-bottom) + 2.8rem);
}

.room-list-page--embedded :deep(.home-embedded-tabs),
.room-list-page--embedded :deep(.home-embedded-tabs .van-tabs__wrap),
.room-list-page--embedded :deep(.home-embedded-tabs .van-tabs__nav) {
  background: transparent !important;
  background-image: none !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
}

.empty-wrap {
  padding: 1.4933rem 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.2133rem;
  font-size: 0.3467rem;
  color: rgba(255, 255, 255, 0.82);
}
</style>

<style lang="scss">
:root[data-theme='light'] .poker-zone-page {
  --c-brand: #05c297;
  --c-brand-rgb: 5, 194, 151;

  color: rgba(0, 0, 0, 1);
  background-image: url('@/assets/images/main_bg_light.webp');

  .back-trigger,
  .back-icon {
    color: rgba(0, 0, 0, 1);
  }

  .title {
    text-shadow: none;
  }

  .room-tabs {
    --tab-active-bg: url('@/assets/images/game_type_tab_active_bg_light.svg') !important;
    --van-tab-text-color: rgba(34, 34, 34, 0.72);
    --van-tab-active-text-color: #111;

    .van-tab {
      color: rgba(34, 34, 34, 0.72) !important;
    }

    .van-tab--active {
      color: #111 !important;
    }
  }

  .group-list {
    background: rgba(255, 255, 255, 0.72);

    .group-item {
      &::after {
        background: rgba(0, 0, 0, 0.12);
      }

      .count-text {
        color: rgba(0, 0, 0, 0.72);
      }

      .count-icon {
        filter: brightness(0);
        opacity: 0.72;
      }

      .toggle-btn {
        background: rgba(34, 34, 34, 0.16);
      }

      .toggle-icon {
        filter: brightness(0);
      }
    }

    .table-main {
      background: rgba(34, 34, 34, 0.16);
      box-shadow: 0 0.08rem 0.2rem rgba(70, 79, 88, 0.08);
    }

    .table-name {
      border-color: rgba(0, 0, 0, 0.06);
      background: rgba(0, 0, 0, 0.05);
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
    }

    .table-bg {
      background: rgba(49, 49, 49, 0.2);
      -webkit-mask: url('@/assets/images/game_list_card_table_bg.png') center / 100% 100% no-repeat;
      mask: url('@/assets/images/game_list_card_table_bg.png') center / 100% 100% no-repeat;
    }

    .table-center {
      background: rgba(0, 0, 0, 0.22);
      color: #fff;
    }

    .seat-name {
      color: #fff;
    }

    .meta-icon[alt='time'] {
      filter: brightness(0);
    }
  }

  .empty-wrap {
    color: rgba(0, 0, 0, 0.6);
  }
}
</style>
