import { computed, ref } from 'vue'
import { postRoomcenterInvitationRoomApi } from '@/api/roomcenter'
import { showGameToast } from '@/components/Toast'
import { t } from '@/i18n'
import { enterTable } from '@/bridge/core'
import type { EnterTablePayload } from '@bridge-protocol'
import LoginSession from '@/session/loginSession'
import { useGameStore } from '@/stores/game'
import { type ClubInfo, useUserInfoStore } from '@/stores/userInfo'
import { requireRealUser } from '@/session/realUserGate'
import { isChannelDiamondFreeMode } from '@/utils/channelPackage'

export const FRIEND_INVITE_CODE_LENGTH = 7

/** 官网页与原朋友桌入口共用邀请码校验、连接建立和进桌消息。 */
export function useFriendTableEntry() {
  const gameStore = useGameStore()
  const userInfoStore = useUserInfoStore()
  const joinLoading = ref(false)
  const channelClubId = computed(() => isChannelDiamondFreeMode()
    ? Math.max(0, Math.floor(Number(userInfoStore.channelDefaultClub?.club_id) || 0)) : 0)
  const channelClubRandomId = computed(() => isChannelDiamondFreeMode()
    ? Math.max(0, Math.floor(Number(userInfoStore.channelDefaultClub?.random_id) || 0)) : 0)

  async function joinByInvitationCode(code: string): Promise<boolean> {
    if (!requireRealUser(() => joinByInvitationCode(code))) return false
    if (joinLoading.value) {
      return false
    }

    if (!/^\d{7}$/.test(code)) {
      showGameToast(t('UIFriendsTable_JoinRoomNumberWrong', code))
      return false
    }

    if (!gameStore.sessionToken) {
      showGameToast(t('tokenFail'))
      return false
    }

    joinLoading.value = true
    try {
      const response = await postRoomcenterInvitationRoomApi({ code })
      if (Number(response.code) !== 0) {
        return false
      }

      const invitationData = response.data || {}
      const normalRoom = invitationData.data
      const sngRoom = invitationData.sng_data
      const mttRoom = invitationData.mtt_data

      // 对齐 Unity JoinRoom：三者都为空视为邀请码无效。
      if (!normalRoom && !sngRoom && !mttRoom) {
        showGameToast(t('UIFriendsTable_JoinRoomNumberWrong', code))
        return false
      }

      // 对齐当前 H5 能力：仅处理普通朋友桌；SNG/MTT 先给出提示。
      if (!normalRoom) {
        showGameToast(t('UIFriendsTable_Code') + " H5 " + t('UICopyFriendRoomEnterRoom'))
        return false
      }

      if (Number(normalRoom.private_room) === 1) {
        showGameToast(t('UIFriendsTable_CodeEnter'))
        return false
      }

      const rid = Number(normalRoom.rid)
      if (!Number.isFinite(rid) || rid <= 0) {
        showGameToast(t('UIFriendsTable_JoinRoomNumberWrong', code))
        return false
      }

      await enterFriendRoom(normalRoom, rid)
      return true
    } catch (error) {
      const message = error instanceof Error ? error.message : t('UIFriendsTable_JoinTableGameFail')
      showGameToast(message)
      return false
    } finally {
      joinLoading.value = false
    }
  }

  async function enterFriendRoom(roomInfo: unknown, roomId: number, club?: ClubInfo): Promise<void> {
    if (!requireRealUser(() => enterFriendRoom(roomInfo, roomId, club))) return

    // 端口已缓存不等于连接已建立；等待 OPEN 后再向 Cocos 下发进桌消息。
    const wsPort = await LoginSession.EnsureWS()

    const payload: EnterTablePayload = {
      userName: gameStore.loginNickname || gameStore.loginAccount || 'guest',
      userId: gameStore.loginUserId || gameStore.loginAccount || '',
      token: gameStore.sessionToken,
      websocketPort: wsPort,
      from: 'h5-friends-table',
      clubId: channelClubId.value,
      clubRandomId: channelClubRandomId.value,
      roomId: String(roomId),
      roomName:
        String((roomInfo as Record<string, unknown>)?.name || '').trim() ||
        String((roomInfo as Record<string, unknown>)?.invitation_code || '').trim() ||
        `room_${roomId}`,
      roomInfo,
    }

    if (club) {
      payload.from = 'h5-club-table'
      payload.clubId = Number(club.club_id) || 0
      payload.clubRandomId = Number(club.random_id) || 0
    }

    enterTable(payload)
    gameStore.setLastEnterTable(payload)
  }

  return { joinLoading, joinByInvitationCode, enterFriendRoom }
}
