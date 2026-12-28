import dayjs from 'dayjs'
import { defineStore } from 'pinia'
import type { EnterTablePayload } from '@bridge-protocol'
import type { PartnerUiFlags } from '@/api/user'

import {
  normalizePartnerFeatures,
  resolvePartnerFeature,
  type PartnerBottomNavCount,
  type PartnerFeatureRule,
} from '@/session/partnerPolicy'
export type { PartnerFeatureRule } from '@/session/partnerPolicy'
import StorageKey from '@/constants/storageKey'
import { pushTokenClearToCocos, pushTokenToCocos } from '@/bridge/sync/tokenSync'
import { useRoomListStore } from '@/stores/roomList'
import { useMttListStore } from '@/stores/mttList'
import { useUserInfoStore } from '@/stores/userInfo'
import { useCasinoStore } from '@/stores/casino'
import { isChannelPackageHost } from '@/utils/channelPackage'
import { dzpkPersistStorage, localStore } from '@/utils/localStore'

interface GameState {
  sessionToken: string
  isGuestAccount: boolean
  websocketPort: number
  loginAccount: string
  loginNickname: string
  loginUserId: string
  syncedIdentityToken: string
  lastEnterTable: EnterTablePayload | null
  lastEnterAt: number
  lastBridgeAck: string
  lastBridgeAckAt: number
  partnerId: number
  partnerInitializing: boolean
  partnerSessionToken: string
  partnerUserId: string
  partnerClubId: number
  partnerEntryMode: number
  partnerRoomId: number
  partnerMatchId: number
  partnerReturnUrl: string
  partnerContainer: 'browser' | 'webview' | 'pwa'
  partnerUiFlags: PartnerUiFlags
  partnerFeatureMap: Record<string, PartnerFeatureRule>
  partnerBottomNavCount: PartnerBottomNavCount | undefined
  partnerWalletMode: string
}

export const useGameStore = defineStore('h5-game-store', {
    state: (): GameState => ({
      // 启动时从 dzpk_TOKEN 恢复 token，保证与 Cocos 键名一致。
      sessionToken: localStore.getItem<string>(StorageKey.TOKEN, '') || '',
      // 体验 token 与真实 token 都是有效 token，身份由体验登录来源及 user/info 判定。
      isGuestAccount: false,
      // 启动时恢复 websocket 端口缓存，对齐 Cocos LoginSession 的 SyncWS 能力。
      websocketPort: Number(localStore.getItem<number | string>(StorageKey.WS_PORT, 0)) || 0,
      loginAccount: '',
      loginNickname: '',
      loginUserId: '',
      syncedIdentityToken: '',
      lastEnterTable: null,
      lastEnterAt: 0,
      lastBridgeAck: '',
      lastBridgeAckAt: 0,
      partnerId: 0,
    partnerInitializing: false,
    partnerSessionToken: '',
      partnerUserId: '',
      partnerClubId: 0,
      partnerEntryMode: 0,
      partnerRoomId: 0,
      partnerMatchId: 0,
      partnerReturnUrl: '',
      partnerContainer: 'browser' as 'browser' | 'webview' | 'pwa',
      partnerUiFlags: {
        hide_recharge: false,
        hide_withdraw: false,
        hide_account_modify: false,
        hide_club_switch: false,
        hide_lobby: false,
      },
      partnerFeatureMap: {},
      partnerBottomNavCount: undefined,
      partnerWalletMode: '',
    }),
    getters: {
    isRealUser: (state): boolean => Boolean(state.sessionToken.trim()) && !state.isGuestAccount,
    isPartnerUser: (state): boolean =>
      state.partnerId > 0 &&
      state.partnerSessionToken === state.sessionToken &&
      !!state.sessionToken,
    shouldHideRecharge: (state): boolean =>
      resolvePartnerFeature(state, 'recharge')?.action === 'hide',
      isPartnerTableOnlyMode: (state): boolean =>
      state.partnerId > 0 &&
      state.partnerEntryMode === 2 &&
      state.partnerSessionToken === state.sessionToken &&
      !!state.sessionToken,
    getPartnerFeature:
      (state) =>
      (key: string): PartnerFeatureRule | null =>
        resolvePartnerFeature(state, key),
    isPartnerFeatureHidden:
      (state) =>
      (key: string): boolean =>
        resolvePartnerFeature(state, key)?.action === 'hide',
    getPartnerFeatureRedirectUrl:
      (state) =>
      (key: string): string => {
        const rule = resolvePartnerFeature(state, key)
        return rule?.action === 'redirect' ? rule.url || '' : ''
      },
    },
    actions: {
      setGuestAccount(isGuest: boolean): void {
        this.isGuestAccount = isGuest
        if (isGuest) {
        this.clearPartnerSession()
          useUserInfoStore().clearPrivateInfo()
        }
      },
      setSessionToken(token: string): void {
      if (this.partnerSessionToken && this.partnerSessionToken === this.sessionToken)
        this.partnerSessionToken = token
        this.sessionToken = token
        // 双写到本地存储，便于非 Pinia 场景也能读取同一 token key。
        localStore.setItem(StorageKey.TOKEN, token)
        // 同步到 Cocos：避免 H5 dzpk_h5_TOKEN 与 Cocos dzpk_cc_TOKEN 错开。
        if (token) {
          pushTokenToCocos(token)
        } else {
          pushTokenClearToCocos()
        }
      },
      setWebsocketPort(port: number): void {
        const safePort = Number.isFinite(port) && port > 0 ? Math.floor(port) : 0
        this.websocketPort = safePort
        if (safePort > 0) {
          localStore.setItem(StorageKey.WS_PORT, safePort)
          localStore.setItem(StorageKey.WS_PORT_UPDATED_AT, Date.now())
          return
        }
        localStore.removeItem(StorageKey.WS_PORT)
        localStore.removeItem(StorageKey.WS_PORT_UPDATED_AT)
      },
      setLoginUser(payload: { account: string; nickname: string; userId: string }): void {
        const previousUserId = this.loginUserId
        this.loginAccount = payload.account
        this.loginNickname = payload.nickname
        this.loginUserId = payload.userId
        // userId 真正就绪（从空 → 有值，或换号）时，两份动态列表都必须从
        // token 临时 scope 切到 user scope，不能依赖进入某个页面后才补拉。
        if (payload.userId && payload.userId !== previousUserId) {
          useRoomListStore().bootstrapRoomList()
          useMttListStore().bootstrapMttList()
        }
      },
      // 身份确认结果只在当前 SPA 会话内有效；token 变化或刷新页面后必须重新确认。
      shouldSyncIdentity(token: string): boolean {
        const safeToken = token.trim()
        if (!safeToken) {
          return false
        }
        return this.syncedIdentityToken !== safeToken
      },
      markIdentitySynced(token: string): void {
        const safeToken = token.trim()
        if (safeToken) {
          this.syncedIdentityToken = safeToken
        }
      },
      clearLogin(): void {
      this.partnerInitializing = false
      this.clearPartnerSession()
        // 仅清内存与同步状态；scope.meta 和 rooms 表保留，下次同账号登录走 hotSync 增量。
        useRoomListStore().clearRoomList()
        this.sessionToken = ''
        this.websocketPort = 0
        this.loginAccount = ''
        this.loginNickname = ''
        this.loginUserId = ''
        this.syncedIdentityToken = ''
        this.setGuestAccount(false)
        // 渠道俱乐部来自公开 default 接口，决定名称、Banner scope 和 h5_menu；
        // token 失效或退出登录只应清理用户私有资料，不能让渠道页退回默认文案和旧菜单。
        const userInfoStore = useUserInfoStore()
        if (isChannelPackageHost()) {
          userInfoStore.clearPrivateInfo()
        } else {
          userInfoStore.clearInfo()
        }
        useCasinoStore().$reset()
        // 退出登录时同步清理 dzpk_TOKEN。
        localStore.removeItem(StorageKey.TOKEN)
        localStore.removeItem(StorageKey.TOKEN_EXPIREAT)
        localStore.removeItem(StorageKey.WS_PORT)
        localStore.removeItem(StorageKey.WS_PORT_UPDATED_AT)
        // 同步到 Cocos：清空 LoginSession.Token + dzpk_cc_TOKEN。
        pushTokenClearToCocos()
        // 登录态清空时同步清理 MTT / 首页统计缓存。
        localStore.removeItem(StorageKey.MTT_LIST_CACHE)
        localStore.removeItem(StorageKey.HOME_ROOM_STATS_CACHE)
      },
      setLastEnterTable(payload: EnterTablePayload): void {
        this.lastEnterTable = payload
        this.lastEnterAt = dayjs().valueOf()
      },
      setBridgeAck(message: string): void {
        this.lastBridgeAck = message
        this.lastBridgeAckAt = dayjs().valueOf()
      },
      setPartnerSession(payload: {
        partnerId: number
        partnerUserId: string
        clubId: number
        entryMode: number
        roomId: number
        matchId: number
        returnUrl: string
        container?: 'browser' | 'webview' | 'pwa'
        uiFlags: PartnerUiFlags
      }): void {
      this.partnerFeatureMap = {}
      this.partnerBottomNavCount = undefined
      this.partnerWalletMode = ''
      this.partnerSessionToken = this.sessionToken
        this.partnerId = payload.partnerId
        this.partnerUserId = payload.partnerUserId
        this.partnerClubId = payload.clubId
        this.partnerEntryMode = payload.entryMode
        this.partnerRoomId = payload.roomId
        this.partnerMatchId = payload.matchId
        this.partnerReturnUrl = payload.returnUrl
        this.partnerContainer = payload.container ?? 'browser'
        this.partnerUiFlags = { ...payload.uiFlags }
      },
      setPartnerFeatures(rules: PartnerFeatureRule[] | Record<string, PartnerFeatureRule>): void {
      this.partnerFeatureMap = normalizePartnerFeatures(rules)
      },
      clearPartnerSession(): void {
      this.partnerSessionToken = ''
        this.partnerId = 0
        this.partnerUserId = ''
        this.partnerClubId = 0
        this.partnerEntryMode = 0
        this.partnerRoomId = 0
        this.partnerMatchId = 0
        this.partnerReturnUrl = ''
        this.partnerContainer = 'browser'
        if (typeof document !== 'undefined') {
          document.documentElement.removeAttribute('data-partner-container')
        }
        this.partnerUiFlags = {
          hide_recharge: false,
          hide_withdraw: false,
          hide_account_modify: false,
          hide_club_switch: false,
          hide_lobby: false,
        }
        this.partnerFeatureMap = {}
        this.partnerBottomNavCount = undefined
        this.partnerWalletMode = ''
      },
    },
    persist: {
    afterHydrate({ store }) {
      if (
        store.partnerId > 0 &&
        (!store.sessionToken || store.partnerSessionToken !== store.sessionToken)
      )
        store.clearPartnerSession()
    },
      // 与 Cocos StorageKey.LOGIN_DATA 对齐，最终落地为 dzpk_LOGIN_DATA。
      key: StorageKey.LOGIN_DATA,
      storage: dzpkPersistStorage,
      pick: [
        'sessionToken',
        'isGuestAccount',
        'websocketPort',
        'loginAccount',
        'loginNickname',
        'loginUserId',
        'lastEnterTable',
        'lastEnterAt',
        'partnerId',
      'partnerSessionToken',
        'partnerUserId',
        'partnerClubId',
        'partnerEntryMode',
        'partnerRoomId',
        'partnerMatchId',
        'partnerReturnUrl',
        'partnerContainer',
        'partnerUiFlags',
        'partnerFeatureMap',
      ],
    },
})
