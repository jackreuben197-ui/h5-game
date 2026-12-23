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
import gameType6Plus from '@/assets/icons/game_type_6+.png'
import gameTypeNlh from '@/assets/icons/game_type_nlh.png'
import gameTypePlo from '@/assets/icons/game_type_plo.png'
import tabBg from '@/assets/icons/game_type_tab_bg.png'
import { t } from '@/i18n'
import { openGlobalCustomerServiceChat } from '@/components/GlobalCustomerServiceChat/channel'
import { isChannelPackageHost } from '@/utils/channelPackage'
import ClubZoneQuickActions from '@/components/Club/ClubZoneQuickActions.vue'
import ChannelClubManageFloatingButton from '@/components/Club/ChannelClubManageFloatingButton.vue'
import ChannelClubInfoPanel from '@/components/Club/ChannelClubInfoPanel.vue'
import ClubIntroductionBar from '@/components/Club/ClubIntroductionBar.vue'
import HomeBannerSwiper from '@/components/HomeBannerSwiper.vue'
import HomeTopBar from '@/components/HomeTopBar.vue'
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
const isChannelPackage = isChannelPackageHost()
const { isVersionB: isChannelMenuVersionB } = useChannelBottomMenu()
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
const selectedClub = computed(() =>
    isChannelPackage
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
  if (!props.embedded && isChannelPackage) {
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
  if (!props.embedded) return groupListRef.value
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
    .filter((room) => Number(room.game_type) < 6)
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
  if (gameType === 0 && pokerType === POKER_TYPE_SHORT) return t('6+')
  if ([1, 2, 3].includes(gameType)) return t('UITexasInfo_Omaha')
  if (gameType === 0) return t('UITexasInfo_Texas')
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
    class="room-list-page themeType2"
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
        <HomeTopBar v-if="isChannelMenuVersionB" standalone />
        <HeaderBack v-else :title="t('UIHomePokerArea')" show-back extra-padding @back="handleBack">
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
                v-if="selectedClub?.support_im_rid"
                v-partner-feature="'customer_service'"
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
      <GameTypeTabbar
        v-model="activeTab"
        :class="{ 'zone-document-filters': !props.embedded }"
        :tabs="[
          { name: 'all', title: t('UIMatch_GtO8YEdb') },
          { name: 'texas', title: t('UITexasInfo_Texas') },
          { name: 'omaha', title: t('UITexasInfo_Omaha') },
          { name: 'sixPlus', title: t('6+') },
        ]"
      />

      <section ref="groupListRef" class="group-list" :class="{ 'zone-document-list': !props.embedded }">
        <PokerTableGroupCard
          v-for="group in groupedRecords"
          :key="group.groupKey"
          :group="group"
          :expanded="expandedMap[group.groupKey] === true"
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
    <MainBottomTab v-if="isChannelMenuVersionB && !props.embedded" :refraction-source="pageRef" />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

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

  @include theme-light {
    color: #222;
    background-image: url('@/assets/images/main_bg_light.png');
  }
}

.room-list-page--embedded {
  height: auto;
  min-height: 0;
  overflow: visible;
  color: #fff;
  background-image: none;

  @include theme-light {
    color: #000;
    background-image: none;
  }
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

  @include theme-light {
    background:
      radial-gradient(circle at 8% 4%, rgba(105, 190, 255, 0.2), transparent 30%),
      radial-gradient(circle at 92% 9%, rgba(105, 190, 255, 0.14), transparent 26%);
  }
}

.action-wrap {
  display: flex;
  align-items: center;
  gap: 0.26rem;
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
  padding-right: 0.38rem;
  padding-bottom: 0.5333rem;
  padding-left: 0.38rem;
  background: rgba(255, 255, 255, 0.24);
  -webkit-backdrop-filter: blur(0.3533rem) saturate(1.04);
  backdrop-filter: blur(0.3533rem) saturate(1.04);

  @include theme-light {
    background: rgba(255, 255, 255, 0.72);
  }
}

.room-list-page--embedded .group-list {
  min-height: auto;
  max-height: none;
  overflow: visible;
  padding-right: 0;
  padding-bottom: 0.2rem;
  padding-left: 0;
  background: rgba(255, 255, 255, 0.24);
  -webkit-backdrop-filter: blur(0.3533rem) saturate(1.04);
  backdrop-filter: blur(0.3533rem) saturate(1.04);

  @include theme-light {
    background: #fff;
    -webkit-backdrop-filter: none;
    backdrop-filter: none;
  }
}

.room-list-page--channel-menu-b .group-list {
  --zone-list-bottom-space: 2.8rem;
  padding-bottom: calc(env(safe-area-inset-bottom) + 2.8rem);
}

.empty-wrap {
  padding: 1.4933rem 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.2133rem;
  font-size: 0.3467rem;
  color: rgba(255, 255, 255, 0.82);

  @include theme-light {
    color: rgba(34, 34, 34, 0.58);
  }
}
</style>
