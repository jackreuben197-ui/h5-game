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
  copyStorageToMainDomain,
  extractInviteCodeFromSubdomain,
  hasClubLinkParams,
  isChannelPackageHost,
  isClubLinkContext,
  isOfficialPackageHost,
  isPlatformQrCodeHost,
  isPrivateDomainMode,
  isTemporaryInviteHost,
  resolveAgentInviteCode,
  resolveInviteCode,
  resolveUrlClubId,
  resolveUrlClubRandomId,
} from '@/utils/channelPackage'
import { resolveTelegramClubRandomId } from '@/utils/telegramStartParam'
import { applySafariWebAppConfig } from '@/utils/safariWebApp'

export type ClubInfo = OrgClubData

interface UserInfoState {
  userInfo: UserInfoData | null
  clubList: ClubInfo[]
  channelDefaultClub: ClubInfo | null
  currentClubId: string
  clubAgentInvitations: Record<string, string>
  isChannelDefaultClubResolved: boolean
}

function normalizeClubId(value: unknown): string {
  return value === undefined || value === null ? '' : String(value).trim()
}

function resolveSafariBaseUrl(hostname: string): string {
  const normalizedHostname = hostname.trim().toLowerCase()
  if (
    !normalizedHostname ||
    isOfficialPackageHost(normalizedHostname) ||
    isPlatformQrCodeHost(normalizedHostname)
  ) {
    return ''
  }
  return normalizedHostname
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
  const raw = club as Record<string, unknown>
  const safariLabel =
    club.safari_label ||
    raw.safari_name ||
    raw.safari_title ||
    raw.desktop_name ||
    raw.app_name ||
    ''
  const safariIconUrl = club.safari_icon_url || raw.safari_icon || ''

  return {
    ...club,
    club_id: clubId,
    club_name: String(club.club_name || ''),
    logo: String(club.logo || ''),
    safari_icon_url: String(safariIconUrl),
    safari_label: String(safariLabel),
    safari_base_url: String(club.safari_base_url || ''),
    app_download_url: normalizeAppDownloadUrl(club.app_download_url),
    room_logo: String(club.room_logo || ''),
    tribe_random_id: toSafeInt(club.tribe_random_id),
    banner: String(club.banner || ''),
    random_id: toSafeInt(club.random_id),
    support_im_rid: String(club.support_im_rid || ''),
    club_members: toSafeInt(raw.club_members),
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
    isChannelDefaultClubResolved: channelDefaultClubLoaded,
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

      const subDomainInviteCode = resolveInviteCode()
      // 独立自定义域名没有邀请码前缀，必须用 default 接口返回的 club_id 固定当前俱乐部。
      // 否则登录/体验账号的俱乐部列表会默认选中第一项，把页面重新渲染成官方包。
      if (!subDomainInviteCode && isChannelPackageHost()) {
        const channelClubId = normalizeClubId(this.channelDefaultClub?.club_id)
        if (channelClubId) {
          const targetClub = normalized.find(
            (item) => normalizeClubId(item.club_id) === channelClubId,
          )
          if (targetClub) {
            this.channelDefaultClub = {
              ...this.channelDefaultClub,
              ...targetClub,
              invitation_code: targetClub.invitation_code || this.channelDefaultClub?.invitation_code,
              diamond_room_switch:
                targetClub.diamond_room_switch ?? this.channelDefaultClub?.diamond_room_switch,
              h5_menu: targetClub.h5_menu ?? this.channelDefaultClub?.h5_menu,
              app_download_url: normalizeAppDownloadUrl(
                (fromCache ? undefined : targetClub.app_download_url) ??
                  this.channelDefaultClub?.app_download_url,
              ),
            }
            this.currentClubId = channelClubId
          } else {
            // 未加入自定义域名对应的俱乐部时，保留公开俱乐部配置用于游客页面，
            // 但不能选中账号名下的其他俱乐部。
            this.currentClubId = ''
          }
          return
        }
      }

      if (subDomainInviteCode) {
        const targetClub = normalized.find(
          (item) => item.invitation_code?.toLowerCase() === subDomainInviteCode.toLowerCase(),
        )
        if (targetClub) {
          const previousDownloadUrl =
            normalizeClubId(this.channelDefaultClub?.club_id) === normalizeClubId(targetClub.club_id)
              ? this.channelDefaultClub?.app_download_url
              : undefined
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
          this.currentClubId = normalizeClubId(targetClub.club_id)
          return
        } else {
          this.currentClubId = ''
          copyStorageToMainDomain()
          return
        }
      } else if (!isPrivateDomainMode()) {
        this.channelDefaultClub = null
        channelDefaultClubLoaded = false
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
      if (club) {
        this.isChannelDefaultClubResolved = true
        applySafariWebAppConfig(club)
      }
    },
    async resolveAuthInviteCode(initialInviteCode = ''): Promise<string> {
      // 域名列表只影响邀请码的解析来源，拿不到列表时沿用内置域名继续，不能阻塞登录。
      await useAppConfigStore().ensurePlatformDomainsReady()
      const inviteCode = resolveAgentInviteCode() || resolveInviteCode() || initialInviteCode
      if (inviteCode || !isPrivateDomainMode()) return inviteCode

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
      if (
        getEntryLocation().hostname === 'localhost' &&
        !isChannelPackageHost('localhost') &&
        !hasClubLinkParams()
      ) {
        this.channelDefaultClub = null
        channelDefaultClubLoaded = false
        this.isChannelDefaultClubResolved = true
        applySafariWebAppConfig(null)
        return null
      }
      await useAppConfigStore().ensurePlatformDomainsReady()
      const entry = readChannelClubContext()
      const hostname = entry.hostname
      if (channelDefaultClubContext?.key !== entry.key) {
        if (channelDefaultClubContext || isTemporaryInviteHost(hostname)) {
          this.channelDefaultClub = null
          this.currentClubId = ''
        }
        channelDefaultClubContext = entry
        channelDefaultClubLoaded = false
        channelDefaultClubInFlight = null
      }
      if (channelDefaultClubLoaded) {
        this.isChannelDefaultClubResolved = true
        applySafariWebAppConfig(this.channelDefaultClub)
        return this.channelDefaultClub
      }
      if (channelDefaultClubInFlight) {
        return channelDefaultClubInFlight
      }

      const isCurrentContext = () =>
        channelDefaultClubInFlight === request && entry.key === readChannelClubContext().key
      const request: Promise<ClubInfo | null> = Promise.resolve().then(async () => {
        try {
          // “邀请码.二维码域名”必须按邀请码查询，不能当成俱乐部独立 CNAME 域名。
          const channelInviteCode = extractInviteCodeFromSubdomain(hostname)
          const baseUrl = channelInviteCode ? '' : resolveSafariBaseUrl(hostname)
          // 主域名既不是渠道子域名、解析不出自定义域名，也不含俱乐部参数，不发默认俱乐部请求。
          if (!isClubLinkContext(hostname) && !baseUrl) {
            this.channelDefaultClub = null
            channelDefaultClubLoaded = false
            this.isChannelDefaultClubResolved = true
            applySafariWebAppConfig(null)
            return null
          }

          const localInviteCode =
            import.meta.env?.DEV && (hostname === 'localhost' || hostname.startsWith('127.'))
              ? resolveInviteCode(hostname)
              : ''
          const resolvedChannelInviteCode =
            localInviteCode || extractInviteCodeFromSubdomain(hostname)
          const resolvedBaseUrl = resolvedChannelInviteCode ? '' : resolveSafariBaseUrl(hostname)
          // Channel subdomain / Telegram club_<code> links resolve to an invite_code; Telegram
          // game links (login_/home_<roomId>_<clubRandomId>) resolve to a club random id. Both
          // select the same private-domain club via /org/club/default.
          const inviteCode =
            resolvedChannelInviteCode || (resolvedBaseUrl ? '' : entry.inviteCode)
          const urlClubId = resolveUrlClubId()
          const clubRandomId =
            resolveUrlClubRandomId() || Number(resolveTelegramClubRandomId()) || 0
          const payload = resolvedBaseUrl
            ? { base_url: resolvedBaseUrl }
            : inviteCode
              ? { invite_code: inviteCode }
              : urlClubId
                ? ({ club_id: urlClubId } as Record<string, unknown>)
                : clubRandomId
                  ? { random_id: clubRandomId }
                  : {}

          const isPartnerEntry = Boolean(peekPartnerLaunchParams() || useGameStore().isPartnerUser)
          const response = await postOrgClubDefaultApi(
            payload,
            isPartnerEntry ? { suppressBusinessToast: true, suppressErrorToast: true } : undefined,
          )
          if (!isCurrentContext()) return null
          if (Number(response.code) !== 0) {
            throw new Error(String(response.msg || '渠道俱乐部加载失败'))
          }
          const rawClub = (response.data?.club || {}) as OrgClubSearchInfoData
          const resData = response.data as Record<string, unknown> | undefined
          const rawObj = rawClub as Record<string, unknown>
          const safariLabel =
            rawClub.safari_label ||
            resData?.safari_label ||
            rawObj.desktop_name ||
            rawObj.safari_name ||
            rawObj.app_name
          const safariIconUrl =
            rawClub.safari_icon_url ||
            resData?.safari_icon_url ||
            rawObj.desktop_icon ||
            rawObj.safari_icon ||
            rawObj.app_icon
          const safariBaseUrl = rawClub.safari_base_url || resData?.safari_base_url
          const club = normalizeDefaultClub({
            ...rawClub,
            safari_label: typeof safariLabel === 'string' ? safariLabel : rawClub.safari_label,
            safari_icon_url:
              typeof safariIconUrl === 'string' ? safariIconUrl : rawClub.safari_icon_url,
            safari_base_url:
              typeof safariBaseUrl === 'string' ? safariBaseUrl : rawClub.safari_base_url,
          })
          const responseH5Menu = Number(response.data?.h5_menu)
          if (club && club.h5_menu === undefined && Number.isFinite(responseH5Menu)) {
            club.h5_menu = responseH5Menu
          }
          if (club && club.diamond_room_switch === undefined) {
            club.diamond_room_switch = Number(response.data?.diamond_room_switch) === 1 ? 1 : 2
          }
          this.channelDefaultClub = club
          channelDefaultClubLoaded = true
          this.isChannelDefaultClubResolved = true
          applySafariWebAppConfig(club)
          return club
        } catch (error) {
          console.warn('[userInfo] ensureChannelDefaultClub failed:', error)
          if (!isCurrentContext()) return null
          this.isChannelDefaultClubResolved = true
          applySafariWebAppConfig(this.channelDefaultClub)
          return this.channelDefaultClub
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
