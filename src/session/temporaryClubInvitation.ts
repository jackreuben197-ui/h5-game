import { postOrgClubDefaultApi, postOrgClubJoinApi } from '@/api/org'
import { getUserClubApi } from '@/api/user'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { pinia } from '@/stores/pinia'
import { isOfficialLinkEntry, isTemporaryInviteHost, resolveInviteCode } from '@/utils/channelPackage'
import { getEntryLocation } from '@/utils/entryLocation'
import { readOfficialChannel } from '../features/officialLink/config.ts'

// 免审核直接入会、需审批提交申请；同一账号和俱乐部在本次页面会话中只成功提交一次。
const applications = new Map<string, Promise<void>>()
const submittedApplications = new Set<string>()

/** 临时入口和品牌官网的明确俱乐部邀请自动申请，普通私域入口保持现有行为。 */
export async function ensureTemporaryInvitedClubMembership(token: string): Promise<void> {
  const official = isOfficialLinkEntry()
  if (!isTemporaryInviteHost() && !official) return
  const channel = readOfficialChannel(getEntryLocation().href)
  const inviteCode = resolveInviteCode()
  if (!inviteCode) return
  const gameStore = useGameStore(pinia)
  const isCurrentInvitation = () =>
    gameStore.sessionToken.trim() === token &&
    !gameStore.isGuestAccount &&
    isOfficialLinkEntry() === official &&
    (official || isTemporaryInviteHost()) &&
    readOfficialChannel(getEntryLocation().href) === channel &&
    resolveInviteCode() === inviteCode
  if (!token || !isCurrentInvitation()) return

  const userInfoStore = useUserInfoStore(pinia)
  // Official lookups must not replace the lobby's branding or private-menu context.
  const club = official
    ? await postOrgClubDefaultApi({ invite_code: inviteCode }).then(response => {
        if (Number(response.code) !== 0) {
          throw new Error(String(response.message || response.msg || '俱乐部加载失败'))
        }
        return response.data?.club
      })
    : await userInfoStore.ensureChannelDefaultClub()
  if (!isCurrentInvitation() || !club) return
  const clubId = Number(club.club_id)
  if (!Number.isSafeInteger(clubId) || clubId <= 0) return
  if (userInfoStore.clubList.some((item) => Number(item.club_id) === clubId)) return

  const key = `${token}:${clubId}`
  const existing = applications.get(key)
  if (existing) return existing
  if (submittedApplications.has(key)) return
  const application = (async () => {
    const response = await postOrgClubJoinApi({ club_id: clubId }, token)
    if (Number(response.code) !== 0) {
      throw new Error(String(response.message || response.msg || '俱乐部入会申请失败'))
    }
    submittedApplications.add(key)
    // 服务端返回成功不等于已成为成员；重新读取真实列表，不在本地伪造入会结果。
    if (isCurrentInvitation()) await getUserClubApi(token)
  })()
  applications.set(key, application)
  try {
    await application
  } finally {
    applications.delete(key)
  }
}
