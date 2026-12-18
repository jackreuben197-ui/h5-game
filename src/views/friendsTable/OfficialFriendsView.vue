<script setup lang="ts">
import { useMainTabActive } from '@/composables/useMainTabActive'
import { computed, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import { showGameToast } from '@/components/Toast'
import { t } from '@/i18n'
import type { RoomRecord } from '@/api/models/roomcenter'
import { useFriendsTableFeed } from '@/composables/useFriendsTableFeed'
import { useRoomListPageActive } from '@/composables/useRoomListPageActive'
import { useFriendTableEntry } from '@/composables/useFriendTableEntry'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { requireRealUser } from '@/session/realUserGate'
import { ROOM_ORIGIN_TYPE } from '@/utils/roomVisibility'
import { activeFriendsTableRooms, filterClubFriendsTableRooms } from '@/features/friendsTable/feed'
import { friendTableScope } from '@/features/friendsTable/presentation'
import OfficialFriendEntries from '@/components/FriendsTable/OfficialFriendEntries.vue'
import OfficialFriendTableRow from '@/components/FriendsTable/OfficialFriendTableRow.vue'
import AppSvgIcon from '@/components/Icon/AppSvgIcon.vue'
import diamondIcon from '@/assets/icons/icon_diamond.png'
import countRing from '@/assets/officialB/friends/entries/count-ring.svg'

const router = useRouter()
const game = useGameStore()
const user = useUserInfoStore()
const { lobbyContent } = useOfficialWebsite()
const { visibleRooms, resolveRoomClub, loading } = useFriendsTableFeed({ includeUnionRooms: true })
useRoomListPageActive()
const { enterFriendRoom } = useFriendTableEntry()
const joiningId = ref<string | null>(null)
const selectedFilter = ref<'all' | number>('all')
const now = ref(Date.now())
let clock: ReturnType<typeof setInterval> | undefined
const tableRooms = computed(() => activeFriendsTableRooms(visibleRooms.value, lobbyContent.value))
const clubs = computed(() =>
  game.isRealUser ? user.visibleClubList.filter((club) => Number(club.club_id) > 0) : [],
)
const clubFilters = computed(() =>
  clubs.value
    .map((club) => ({
  club,
  id: Number(club.club_id),
  name: club.club_name || t('UIClub_UnnamedClub'),
  rooms: filterClubFriendsTableRooms(tableRooms.value, club),
    }))
    .filter((option) => option.rooms.length > 0),
)
const selectedClubFilter = computed(() =>
  clubFilters.value.find((option) => option.id === selectedFilter.value),
)
const filteredRooms = computed(() =>
  selectedFilter.value === 'all' ? tableRooms.value : (selectedClubFilter.value?.rooms ?? []),
)
const diamonds = computed(() => (game.isRealUser ? (user.userInfo?.user.diamonds ?? 0) : 0))
watch(clubFilters, (options) => {
  if (
    typeof selectedFilter.value === 'number' &&
    !options.some((option) => option.id === selectedFilter.value)
  )
    selectedFilter.value = 'all'
})

function goToShop(): void {
  if (requireRealUser(goToShop)) void router.push('/mine/shop')
}
function scopeName(room: RoomRecord): string {
  const name = friendTableScope(room, clubs.value).name
  return name || (Number(room.origin_type) === ROOM_ORIGIN_TYPE.CLUB ? t('UIClub_UnnamedClub') : '')
}
function scopeAvatar(room: RoomRecord): string {
  return friendTableScope(room, clubs.value).avatar
}
async function joinRoom(room: RoomRecord): Promise<void> {
  if (!requireRealUser(() => joinRoom(room)) || joiningId.value) return
  const origin = Number(room.origin_type)
  const requiresClub = origin === ROOM_ORIGIN_TYPE.CLUB || origin === ROOM_ORIGIN_TYPE.UNION
  const club = requiresClub ? (selectedClubFilter.value?.club ?? resolveRoomClub(room)) : null
  if (requiresClub && !club) return
  if (Number(room.status) === 3 || Number(room.status) === 5) {
    showGameToast(
      t(Number(room.status) === 3 ? 'UIFriendsTable_TableDone' : 'UIFriendsTable_TableDone2'),
    )
    return
  }
  if (!club && Number(room.private_room) === 1) {
    showGameToast(t('UIFriendsTable_CodeEnter2'))
    return
  }
  joiningId.value = String(room.rid)
  try {
    await enterFriendRoom(room, Number(room.rid), club ?? undefined)
  } catch (error) {
    showGameToast(error instanceof Error ? error.message : t('UIChannelC_EnterFailed'))
  } finally {
    joiningId.value = null
  }
}
watch(useMainTabActive(), (active, _, onCleanup) => {
  if (!active) return
  now.value = Date.now()
  clock = setInterval(() => { now.value = Date.now() }, 1000)
  onCleanup(() => clearInterval(clock))
}, { immediate: true })
</script>

<template>
  <div class="page-shell official-friends-page">
    <div class="title-bar main-primary-header">
      <div class="title">{{ t('UILanding_Table2') }}</div>
      <button
        v-partner-feature="'shop'"
        type="button"
        class="currency-info main-primary-currency"
        :aria-label="t('UIMine_VIP_diamond')"
        @click="goToShop"
      >
        <div class="icon-diamond">
          <img :src="diamondIcon" :alt="t('UIMine_VIP_diamond')" />
        </div>
        <div class="num">{{ diamonds }}</div>
        <div class="icon-recharge">
          <AppSvgIcon
            class="icon-recharge-svg"
            name="plus-circle"
            :title="t('UIMine_WalletAdd_EjPOTlsz')"
          />
        </div>
      </button>
    </div>
    <OfficialFriendEntries />
    <section class="friends-tables" :aria-label="t('UIFriendsTable_CurrentTable')">
      <nav class="friends-club-filters" role="tablist" :aria-label="t('UIClub_Info')">
        <button
          type="button"
          role="tab"
          :aria-selected="selectedFilter === 'all'"
          @click="selectedFilter = 'all'"
        >
          <span>{{ t('UIMatch_GtO8YEdb') }}</span>
        </button>
        <button
          v-for="option in clubFilters"
          :key="option.id"
          type="button"
          role="tab"
          :aria-selected="selectedFilter === option.id"
          @click="selectedFilter = option.id"
        >
          <span>{{ option.name }}</span>
          <span class="friends-club-count">
            <span>{{ option.rooms.length }}</span>
            <img :src="countRing" alt="" />
          </span>
        </button>
      </nav>
      <div class="friends-table-list" role="tabpanel">
        <OfficialFriendTableRow
          v-for="room in filteredRooms"
          :key="String(room.rid)"
          :room="room"
          :scope-name="scopeName(room)"
          :scope-avatar="scopeAvatar(room)"
          :now="now"
          :joining="joiningId === String(room.rid)"
          @join="joinRoom"
        />
        <p v-if="!filteredRooms.length" class="friends-empty" role="status">
          {{ t(loading ? 'UIChannelC_Loading' : 'UIFriendsTable_NoTable') }}
        </p>
      </div>
    </section>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
@use '@/styles/primary_header' as *;
.official-friends-page {
  @include primary-header;
  position: relative;
  z-index: 2;
  display: flex;
  flex-direction: column;
  gap: 0.2133rem;
  min-width: 0;
  padding-inline: 0.3733rem;
  color: var(--c-text);
}
.currency-info { border: 0; color: inherit; font: inherit; cursor: pointer; }
.friends-tables { min-width: 0; margin-top: 0.08rem; }
.friends-club-filters { display: flex; align-items: center; gap: 0.16rem; min-width: 0; overflow-x: auto; scrollbar-width: none; &::-webkit-scrollbar { display: none; } }
.friends-club-filters > button { display: flex; flex: none; align-items: center; justify-content: center; gap: 0.0916rem; height: 0.8rem; padding: 0 0.3467rem; border: 0; border-radius: 0.458rem; background: transparent; color: inherit; font-family: inherit; font-size: 0.3467rem; font-weight: 500; line-height: 0.4533rem; white-space: nowrap; cursor: pointer; > span:first-child { display: flex; align-items: center; height: 0.64rem; opacity: 0.76; border-bottom: 1.203px solid transparent; } &[aria-selected='true'] > span:first-child { font-weight: 700; opacity: 1; border-bottom-color: #eaeaea; } }
.friends-club-count { position: relative; display: grid; flex: none; place-items: center; min-width: 0.678rem; height: 0.4746rem; > span { min-width: 0.5051rem; padding-inline: 0.08rem; border-radius: 0.1576rem; background: #48ceb4; color: #fff; font-size: 0.2475rem; line-height: 0.3152rem; text-align: center; } > img { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: fill; pointer-events: none; } }
.friends-table-list { display: flex; flex-direction: column; gap: 0.16rem; width: calc(100% - 0.3966rem); margin: 0.2933rem auto 0; }
.friends-empty { margin: 0; padding: 0.8rem 0.25rem; text-align: center; font-size: 0.36rem; }
.official-friends-page {
  @include theme-light-own {
    .title-bar .title { color: #132921; }
    .currency-info .num { color: #000; }
    .friends-empty { color: #7e8280; }
    .friends-club-filters { gap: 0.1333rem; }
    .friends-club-filters > button {
      height: 0.8135rem;
      padding: 0 0.3467rem;
      border: 0.922px solid transparent;
      border-radius: 0.4068rem;
      background: #fff;
      color: #191919;
      font-size: 0.339rem;
      font-weight: 700;
      line-height: 0.4915rem;
      > span:first-child { height: auto; opacity: 1; border-bottom: 0; }
      &[aria-selected='true'] { border-color: #68bda9; background: #ecfffa; }
    }
  }
}
</style>
