import { defineStore } from 'pinia'
import type { UserInfoData, UserInfoUser } from '@/api/models/user'
import type { OrgClubSearchInfoData, OrgClubData } from '@/api/models/org'
import { postOrgClubDefaultApi } from '@/api/org'
import StorageKey from '@/constants/storageKey'
import { dzpkPersistStorage } from '@/utils/localStore'
import { useAppConfigStore } from '@/stores/appConfig'
import { useGameStore } from '@/stores/game'
import { peekPartnerLaunchParams } from '@/session/partnerParams'
import { getEntryLocation } from '@/utils/entryLocation'
import { isHiddenOfficialLobbyWalletClub } from '@/features/officialLink/config'
import { normalizeAppDownloadUrl } from '../utils/appDownloadUrl.ts'
import {
  isChannelPackageHost,
  isTemporaryInviteHost,
  resolveAgentInviteCode,
  resolveInviteCode,
} from '@/utils/channelPackage'

export type ClubInfo = OrgClubData

interface UserInfoState {
  userInfo: UserInfoData | null
  clubList: ClubInfo[]
  channelDefaultClub: ClubInfo | null
  currentClubId: string
  clubAgentInvitations: Record<string, string>
}

function normalizeClubId(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim()
}

function toSafeInt(value: unknown): number {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return 0
  }
  return Math.floor(num)
}

function normalizeDefaultClub(club: OrgClubSearchInfoData | undefined): ClubInfo | null {
  if (!club) {
    return null
  }
  const clubId = toSafeInt(club.club_id)
  if (clubId <= 0) {
    return null
  }
  return {
    ...club,
    club_id: clubId,
    club_name: String(club.club_name || ''),
    logo: String(club.logo || ''),
    safari_icon_url: String(club.safari_icon_url || ''),
    safari_label: String(club.safari_label || ''),
    safari_base_url: String(club.safari_base_url || ''),
    app_download_url: normalizeAppDownloadUrl(club.app_download_url),
    room_logo: String(club.room_logo || ''),
    tribe_random_id: toSafeInt(club.tribe_random_id),
    banner: String(club.banner || ''),
    random_id: toSafeInt(club.random_id),
    support_im_rid: String(club.support_im_rid || ''),
    club_members: toSafeInt((club as Record<string, unknown>).club_members),
  }
}

// 当前 SPA 会话内的去重缓存，刷新页面后重置；与持久化的 channelDefaultClub 配合：
// - 已 loaded 直接返回 store 中的值
// - 有 in-flight 请求时并发调用共享同一个 promise
let channelDefaultClubLoaded = false
let channelDefaultClubInFlight: Promise<ClubInfo | null> | null = null
let channelDefaultClubContext: { hostname: string; inviteCode: string; key: string } | null = null

function readChannelClubContext() {
  const hostname = getEntryLocation().hostname.toLowerCase().replace(/\.$/, '')
  // 私域链接进入 SPA 后可能省略 hash 中的一次性邀请码。
  const previousInvite = !isTemporaryInviteHost(hostname) && channelDefaultClubContext?.hostname === hostname
    ? channelDefaultClubContext.inviteCode : ''
  const inviteCode = resolveInviteCode(hostname) || previousInvite
  return { hostname, inviteCode, key: JSON.stringify([hostname, inviteCode]) }
}

export const useUserInfoStore = defineStore('h5-userInfo-store', {
  state: (): UserInfoState => ({
    userInfo: null,
    clubList: [],
    channelDefaultClub: null,
    currentClubId: '',
    clubAgentInvitations: {},
  }),
  getters: {
    visibleClubList(state): ClubInfo[] {
      const link = useAppConfigStore().officialLink
      return link?.lobby_wallet_club_id
        ? state.clubList.filter((club) => !isHiddenOfficialLobbyWalletClub(link, club))
        : state.clubList
    },
    currentJoinedClub(): ClubInfo | null {
      return this.currentClub
    },
    partnerClub(state): ClubInfo | null {
      const game = useGameStore()
      if (!game.isPartnerUser || !(game.partnerClubId > 0)) return null
      const id = normalizeClubId(game.partnerClubId)
      return (
        state.clubList.find((club) => normalizeClubId(club.club_id) === id) ??
        (normalizeClubId(state.channelDefaultClub?.club_id) === id ? state.channelDefaultClub : null)
      )
    },
    currentClub(state): ClubInfo | null {
      if (!state.currentClubId) {
        return null
      }
      return (
        this.visibleClubList.find(
          (club) => normalizeClubId(club.club_id) === state.currentClubId,
        ) || null
      )
    },
  },
  actions: {
    setUserInfo(userInfo: UserInfoData | null): void {
      this.userInfo = userInfo
    },
    syncUserFields(fields: Partial<UserInfoUser>): boolean {
      if (!this.userInfo?.user) {
        return false
      }

      this.userInfo = {
        ...this.userInfo,
        user: {
          ...this.userInfo.user,
          ...fields,
        },
      }
      return true
    },
    setClubList(list: ClubInfo[], fromCache = false): void {
      const link = useAppConfigStore().officialLink
      const normalized = (Array.isArray(list) ? list : []).filter(
        (club): club is ClubInfo =>
          Boolean(club) &&
          typeof club === 'object' &&
          normalizeClubId(club.club_id) !== '' &&
          !isHiddenOfficialLobbyWalletClub(link, club),
      )

      this.clubList = normalized

      const isChannel = isChannelPackageHost()
      const inviteCode = resolveInviteCode().toLowerCase()
      const channelClubId = isChannel ? normalizeClubId(this.channelDefaultClub?.club_id) : ''
      if (isChannel || inviteCode) {
        // 渠道俱乐部以 default 返回的 ID 为准，用户列表可能未返回邀请码。
        const targetClub = normalized.find((item) =>
            channelClubId
              ? normalizeClubId(item.club_id) === channelClubId
              : inviteCode !== '' && item.invitation_code?.toLowerCase() === inviteCode,
        )
        if (targetClub) {
          const previousDownloadUrl = channelClubId === normalizeClubId(targetClub.club_id)
            ? this.channelDefaultClub?.app_download_url : undefined
          this.channelDefaultClub = {
            ...this.channelDefaultClub,
            ...targetClub,
            invitation_code: targetClub.invitation_code || this.channelDefaultClub?.invitation_code,
            diamond_room_switch:
              targetClub.diamond_room_switch ?? this.channelDefaultClub?.diamond_room_switch,
            h5_menu: targetClub.h5_menu ?? this.channelDefaultClub?.h5_menu,
            app_download_url: normalizeAppDownloadUrl(
              (fromCache ? undefined : targetClub.app_download_url) ?? previousDownloadUrl,
            ),
          }
        }
        // 未加入时保留公开渠道资料，只清除当前成员俱乐部。
        this.currentClubId = normalizeClubId(targetClub?.club_id)
        return
      }

      if (!normalized.length) {
        this.currentClubId = ''
        return
      }

      const currentExists = normalized.some(
        (club) => normalizeClubId(club.club_id) === this.currentClubId,
      )
      if (currentExists) {
        return
      }

      // 默认选中第一个俱乐部。
      this.currentClubId = normalizeClubId(normalized[0].club_id)
    },
    setChannelDefaultClub(club: ClubInfo | null): void {
      this.channelDefaultClub = club
    },
    async resolveAuthInviteCode(initialInviteCode = ''): Promise<string> {
      if (!(await useAppConfigStore().ensurePlatformDomainsReady())) {
        throw new Error('平台域名配置加载失败')
      }
      const inviteCode = resolveAgentInviteCode() || resolveInviteCode() || initialInviteCode
      if (inviteCode || !isChannelPackageHost()) return inviteCode

      const club = await this.ensureChannelDefaultClub()
      return club?.invitation_code?.trim() || ''
    },
    async ensureChannelAppDownloadUrl(): Promise<string | undefined> {
      await this.ensureChannelDefaultClub()
      if (channelDefaultClubLoaded && channelDefaultClubContext?.key === readChannelClubContext().key) {
        return normalizeAppDownloadUrl(this.channelDefaultClub?.app_download_url)
      }
    },
    async ensureChannelDefaultClub(): Promise<ClubInfo | null> {
      const hostname = getEntryLocation().hostname.toLowerCase().replace(/\.$/, '')

      // 域名配置会影响邀请码的解析，先确认域名范围，再用实际请求参数区分俱乐部。
      if (hostname === 'localhost' && !isChannelPackageHost(hostname)) return null
      const appConfig = useAppConfigStore()
      if (!(await appConfig.ensurePlatformDomainsReady())) {
        return isTemporaryInviteHost(hostname) ? null : this.channelDefaultClub
      }
      const entry = readChannelClubContext()
      if (!isChannelPackageHost(entry.hostname)) return null
      if (channelDefaultClubContext?.key !== entry.key) {
        if (channelDefaultClubContext || isTemporaryInviteHost(entry.hostname)) {
          this.channelDefaultClub = null
          this.currentClubId = ''
        }
        channelDefaultClubContext = entry
        channelDefaultClubLoaded = false
        channelDefaultClubInFlight = null
      }
      if (channelDefaultClubLoaded) {
        return this.channelDefaultClub
      }
      if (channelDefaultClubInFlight) {
        return channelDefaultClubInFlight
      }

      const isCurrentContext = () => channelDefaultClubInFlight === request &&
        entry.key === readChannelClubContext().key && isChannelPackageHost()
      const request: Promise<ClubInfo | null> = Promise.resolve().then(async () => {
        try {
          const isPartnerEntry = Boolean(peekPartnerLaunchParams() || useGameStore().isPartnerUser)
          const response = await postOrgClubDefaultApi(
            entry.inviteCode ? { invite_code: entry.inviteCode } : { base_url: entry.hostname },
            isPartnerEntry ? { suppressBusinessToast: true, suppressErrorToast: true } : undefined,
          )
          if (!isCurrentContext()) return null
          if (Number(response.code) !== 0) {
            throw new Error(String(response.msg || '渠道俱乐部加载失败'))
          }
          const club = normalizeDefaultClub(response.data?.club)
          const responseH5Menu = Number(response.data?.h5_menu)
          if (club && club.h5_menu === undefined && Number.isFinite(responseH5Menu)) {
            club.h5_menu = responseH5Menu
          }
          if (club && club.diamond_room_switch === undefined) {
            club.diamond_room_switch = Number(response.data?.diamond_room_switch) === 1 ? 1 : 2
          }
          this.channelDefaultClub = club
          channelDefaultClubLoaded = true
          return club
        } catch (error) {
          console.warn('[userInfo] ensureChannelDefaultClub failed:', error)
          // 刷新时可能已从持久化状态恢复出有效渠道配置；网络抖动不能把名称、
          // Banner scope 和 h5_menu 一起清空。loaded 保持 false，后续调用仍可重试。
          return isCurrentContext() ? this.channelDefaultClub : null
        } finally {
          if (channelDefaultClubInFlight === request) channelDefaultClubInFlight = null
        }
      })

      channelDefaultClubInFlight = request
      return request
    },
    setCurrentClubById(clubId: number | string): boolean {
      const targetId = normalizeClubId(clubId)
      const session = useGameStore()
      if (
        session.isPartnerUser &&
        session.isPartnerFeatureHidden('club_switch') &&
        targetId !== String(session.partnerClubId)
      )
        return false
      if (!targetId) {
        return false
      }

      const exists = this.visibleClubList.some((club) => normalizeClubId(club.club_id) === targetId)
      if (!exists) {
        return false
      }

      this.currentClubId = targetId
      return true
    },
    setCurrentClub(club: ClubInfo | null): boolean {
      if (!club || club.club_id === undefined || club.club_id === null) {
        return false
      }
      return this.setCurrentClubById(club.club_id)
    },
    syncCurrentClubFields(fields: Partial<ClubInfo>): boolean {
      if (!this.currentClubId || !fields || typeof fields !== 'object') {
        return false
      }

      const index = this.clubList.findIndex(
        (club) => normalizeClubId(club.club_id) === this.currentClubId,
      )
      if (index < 0) {
        return false
      }

      const nextClub: ClubInfo = {
        ...this.clubList[index],
        ...fields,
      }
      const nextList = [...this.clubList]
      nextList[index] = nextClub
      this.clubList = nextList
      return true
    },
    syncClubGold(clubId: number, gold: number): boolean {
      if (!Number.isFinite(clubId) || clubId <= 0 || !Number.isFinite(gold)) {
        return false
      }

      const normalizedClubId = normalizeClubId(clubId)
      const normalizedGold = Math.max(0, Number(gold))
      let updated = false
      const index = this.clubList.findIndex(
        (club) => normalizeClubId(club.club_id) === normalizedClubId,
      )
      if (index >= 0) {
        const nextList = [...this.clubList]
        nextList[index] = {
          ...nextList[index],
          user_gold: normalizedGold,
        }
        this.clubList = nextList
        updated = true
      }

      if (normalizeClubId(this.channelDefaultClub?.club_id) === normalizedClubId) {
        this.channelDefaultClub = {
          ...this.channelDefaultClub,
          user_gold: normalizedGold,
        } as ClubInfo
        updated = true
      }

      return updated
    },
    syncCurrentClubDiamond(diamond: number): boolean {
      if (!this.currentClubId || !Number.isFinite(diamond)) {
        return false
      }

      const normalized = Math.max(0, Number(diamond))
      return this.syncCurrentClubFields({
        user_gold: normalized,
        diamonds: normalized,
      })
    },
    syncUserDiamond(diamond: number): boolean {
      if (!this.userInfo?.user || !Number.isFinite(diamond)) {
        return false
      }

      this.userInfo = {
        ...this.userInfo,
        user: {
          ...this.userInfo.user,
          diamonds: Math.max(0, Number(diamond)),
        },
      }
      return true
    },
    clearInfo(): void {
      this.userInfo = null
      this.clubList = []
      this.channelDefaultClub = null
      this.currentClubId = ''
      this.clubAgentInvitations = {}
      channelDefaultClubLoaded = false
      channelDefaultClubInFlight = null
      channelDefaultClubContext = null
    },
    clearPrivateInfo(): void {
      // 游客预览仍需保留渠道俱乐部的公开资料，只清真实账号维度的数据。
      this.userInfo = null
      this.clubList = []
      this.currentClubId = ''
      this.clubAgentInvitations = {}
    },
    setClubAgentInvitation(clubRandomId: number | string | null | undefined, link: string): void {
      const cacheKey = normalizeClubId(clubRandomId)
      if (!cacheKey) {
        return
      }

      const normalized = (link || '').trim()
      if (!normalized) {
        delete this.clubAgentInvitations[cacheKey]
        return
      }

      this.clubAgentInvitations[cacheKey] = normalized
    },
    getClubAgentInvitation(clubRandomId: number | string | null | undefined): string {
      const cacheKey = normalizeClubId(clubRandomId)
      if (!cacheKey) {
        return ''
      }

      return this.clubAgentInvitations[cacheKey] || ''
    },
    syncCurrentClubDesc(desc: string): boolean {
      if (!this.currentClubId || typeof desc !== 'string') {
        return false
      }

      const normalized = desc.trim()
      return this.syncCurrentClubFields({
        desc: normalized,
      })
    },
  },
  persist: {
    key: StorageKey.USER_DATA,
    storage: dzpkPersistStorage,
    pick: ['userInfo', 'clubList', 'channelDefaultClub', 'currentClubId', 'clubAgentInvitations'],
  },
})
