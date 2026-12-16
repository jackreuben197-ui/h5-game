import { computed, onScopeDispose, ref, watch } from 'vue'
import { postRoomcenterFriendRoomsApi } from '@/api/roomcenter'
import type { RoomcenterFriendRoomRecord } from '@/api/models/roomcenter'
import { useGameStore } from '@/stores/game'
import { useRoomListStore } from '@/stores/roomList'
import { useLobbyFeed } from '@/composables/useLobbyFeed'
import { mergeFriendsTableRooms } from '@/features/friendsTable/feed'

/** 好友桌按 rid 合并 HTTP 与 WS 数据，官网 B 还纳入俱乐部可见的联盟桌。 */
export function useFriendsTableFeed({ includeClubRooms = true, includeUnionRooms = false } = {}) {
  const game = useGameStore()
  const rooms = useRoomListStore()
  const { visibleClubRooms, visibleRooms: lobbyRooms, resolveRoomClub } = useLobbyFeed()
  const apiRooms = ref<RoomcenterFriendRoomRecord[]>([])
  const loading = ref(false)
  let generation = 0

  const visibleRooms = computed(() => game.isRealUser
    ? mergeFriendsTableRooms(apiRooms.value, rooms.records, [
      ...(includeClubRooms ? visibleClubRooms.value : []),
      ...(includeUnionRooms ? lobbyRooms.value : []),
    ])
    : [])

  async function refresh(): Promise<void> {
    const current = ++generation
    if (!game.isRealUser) return
    loading.value = true
    try {
      const response = await postRoomcenterFriendRoomsApi({ limit: 200, offset: 0 })
      if (current !== generation) return
      if (Number(response.code) === 0 && Array.isArray(response.data?.records)) {
        apiRooms.value = response.data.records
      }
    } catch (error) {
      if (current === generation) console.warn('[friendsTable] fetch rooms failed:', error)
    } finally {
      if (current === generation) loading.value = false
    }
  }

  watch(
    () => game.isRealUser ? JSON.stringify([game.loginUserId, game.sessionToken]) : '',
    (identity) => {
      generation += 1
      apiRooms.value = []
      loading.value = false
      if (!identity) return
      void rooms.bootstrapRoomList()
      void refresh()
    },
    { immediate: true, flush: 'sync' },
  )
  onScopeDispose(() => { generation += 1 })

  return { visibleRooms, resolveRoomClub, loading, refresh }
}
