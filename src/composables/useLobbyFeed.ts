import { computed } from 'vue'
import type { RoomRecord } from '@/api/models/roomcenter'
import { useAppConfigStore } from '@/stores/appConfig'
import { useMttListStore } from '@/stores/mttList'
import { useRoomListStore } from '@/stores/roomList'
import { type ClubInfo, useUserInfoStore } from '@/stores/userInfo'
import { usePlatformDiamondVisibility } from '@/composables/usePlatformDiamondVisibility'
import { isChannelPackageHost } from '@/utils/channelPackage'
import { isMttRecordVisible } from '@/utils/mttVisibility'
import { checkIsShowForClubAndTribe, ROOM_ORIGIN_TYPE } from '@/utils/roomVisibility'

function toSafeInt(value: unknown): number {
  const num = Number(value)
  return Number.isFinite(num) ? Math.floor(num) : 0
}

/** 官网大厅仅平台/联盟内容；好友桌另取俱乐部桌。渠道仍使用入口俱乐部的原有范围。 */
export function useLobbyFeed() {
  const appConfigStore = useAppConfigStore()
  const mttListStore = useMttListStore()
  const roomListStore = useRoomListStore()
  const userInfoStore = useUserInfoStore()
  const displayPlatformDiamond = usePlatformDiamondVisibility()
  const isChannelPackage = computed(() => {
    void appConfigStore.globalConfig
    return isChannelPackageHost()
  })
  const visibilityClubs = computed<Array<ClubInfo | null>>(() => {
    if (isChannelPackage.value) {
      return [userInfoStore.channelDefaultClub ?? userInfoStore.currentClub]
    }
    const clubs = userInfoStore.clubList.filter((club) => toSafeInt(club.club_id) > 0)
    // 未加入俱乐部时仅展示平台内容，不借用缓存的当前俱乐部扩大可见范围。
    return clubs.length ? clubs : [null]
  })

  function isRoomVisibleForClub(room: RoomRecord, club: ClubInfo | null): boolean {
    return checkIsShowForClubAndTribe(
      room,
      toSafeInt(club?.club_id),
      toSafeInt(club?.tribe_id),
      true,
      displayPlatformDiamond.value,
    )
  }

  function isLobbyOrigin(origin: unknown): boolean {
    return isChannelPackage.value ||
      toSafeInt(origin) === ROOM_ORIGIN_TYPE.PLATFORM ||
      toSafeInt(origin) === ROOM_ORIGIN_TYPE.UNION
  }

  // 在原始列表上筛选一次，同一联盟经多个俱乐部可见时也只展示一份。
  const visibleRooms = computed(() =>
    roomListStore.records.filter((room) =>
      isLobbyOrigin(room.origin_type) &&
      visibilityClubs.value.some((club) => isRoomVisibleForClub(room, club)),
    ),
  )
  // 创建时的类型 3（外部）和 5（内部）在列表中均返回 origin_type=3。
  const visibleClubRooms = computed(() =>
    roomListStore.records.filter((room) =>
      toSafeInt(room.origin_type) === ROOM_ORIGIN_TYPE.CLUB &&
      visibilityClubs.value.some((club) => isRoomVisibleForClub(room, club)),
    ),
  )
  const visibleMatches = computed(() =>
    mttListStore.records.filter((record) =>
      isLobbyOrigin(mttListStore.mttIdMetaMap[toSafeInt(record.match_id)]?.origin_type ?? record.origin_type) &&
      visibilityClubs.value.some((club) =>
        isMttRecordVisible(
          record,
          mttListStore.mttIdMetaMap[toSafeInt(record.match_id)],
          toSafeInt(club?.club_id),
          toSafeInt(club?.tribe_id),
          appConfigStore.clubDisplayPlatformMtt,
          displayPlatformDiamond.value,
        ),
      ),
    ),
  )

  function resolveRoomClub(room: RoomRecord): ClubInfo | null {
    const clubs = visibilityClubs.value
    const currentClubId = toSafeInt(userInfoStore.currentClub?.club_id)
    // 当前俱乐部可进桌时优先使用；跨联盟牌桌选用实际匹配的已加入俱乐部。
    const currentClub = clubs.find(
      (club) => toSafeInt(club?.club_id) === currentClubId && isRoomVisibleForClub(room, club),
    )
    return currentClub ?? clubs.find((club) => isRoomVisibleForClub(room, club)) ?? null
  }

  return { visibleRooms, visibleClubRooms, visibleMatches, resolveRoomClub }
}
