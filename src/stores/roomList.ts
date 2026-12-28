import { countIO, StoreGroup } from '../utils/crashIO.ts'
import { cancelLobbyJob, deferLobbyJob, lobbyPaused, storageStats } from '@/utils/lobbyStorage'
import { shouldPauseSessionPreview } from '../session/previewSession.ts'
import { roomCreatorPatch, roomDisplayPatch } from '@/utils/lobbyDisplayFields'
import { defineStore } from 'pinia'
import { toRaw } from 'vue'
import type { HttpRequestOptionsExt } from '@/api/http'
import type { RoomRecord, RoomcenterUserContrastRoomInfo } from '@/api/models/roomcenter'
import {
  getRoomIdsApi,
  getRoomsDetailApi,
  postRoomcenterUserContrastRoomsApi,
} from '@/api/roomcenter'
import { Code, subscribeH5WsCode, subscribeH5WsCodes } from '@/bridge/ws'
import {
  decodeRoomChangeNotifyFromRawPacket,
  ROOM_CHANGE_TYPE,
  type WsRoomChangeNotifyPayload,
} from '@/bridge/ws/roomChangeNotify'
import { decodeHoldemPacket } from '@/bridge/ws/holdemPacket'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { isPrivateDomainMode } from '@/utils/channelPackage'
import {
  commitRoomList,
  loadRoomsByRids,
  readScopeMeta,
  ROOM_LIST_DATA_VERSION,
  SCOPE_GUEST,
  scopeForUser,
  type ScopeMeta,
  type RoomListScope,
} from '@/utils/roomListCache'
import { isRoomParticipated, sortRoomRecordsForDisplay } from '@/utils/roomListSort'
import { createLogger } from '@/utils/logger'
import { ServerMessageSeated } from '@silenthill/agreement-web'

const log = createLogger('[roomList]')

// 对齐 Unity GameRoomRequestPresenterBase._requestMasCount = 80。
const DETAIL_BATCH_SIZE = 80

// 与 Unity 的「活跃可见状态」对齐：CREATED_NOT_START / STARTING / FORCE_CLOSE / ABOUT_TO_CLOSE。
const ROOM_STATUS = {
  CREATED_NOT_START: 1,
  STARTING: 2,
  FORCE_CLOSE: 3,
  ABOUT_TO_CLOSE: 4,
} as const

interface RoomListState {
  records: RoomRecord[]
  scrollPositions: Record<string, number>
  activeListTabs: Record<string, string>
}

const PENDING_SESSION_SCOPE = scopeForUser('0')

// 当前已激活的 scope（'guest' / 'user_${uid}'）。scope 切换时重置内存与同步状态。
let activeScope: RoomListScope = ''
let bootstrappedScope: RoomListScope = ''
let bootstrappingPromise: Promise<void> | null = null
let bootstrappingScope: RoomListScope = ''
// 当前 scope 的 ws 最后时间戳，热启动 contrast/rooms 的 last_time 参数。
let lastNotifyTs = 0

const roomDetailLoadingRidSet = new Set<string>()

let stopRoomChangeNotifyListener: (() => void) | null = null
let stopClubMemberChangeListeners: (() => void) | null = null
let stopSelfSeatedListener: (() => void) | null = null

// 旧版 ROOM_LIST_CACHE 一次性清理。
let legacyLocalStorageCleaned = false
const LEGACY_ROOM_LIST_CACHE_KEY = 'dzpk_h5_ROOM_LIST_CACHE'

function cleanupLegacyLocalStorageOnce(): void {
  if (legacyLocalStorageCleaned) return
  legacyLocalStorageCleaned = true
  try {
    window.localStorage.removeItem(LEGACY_ROOM_LIST_CACHE_KEY)
  } catch {
    // localStorage 不可用时忽略。
  }
}

const CHANNEL_GUEST_SCOPE: RoomListScope = 'channel_guest'

function toSafeInt(value: unknown): number {
  const num = Number(value)
  if (!Number.isFinite(num)) {
    return 0
  }
  return Math.floor(num)
}

function isUnauthenticatedMode(): boolean {
  const gameStore = useGameStore()
  return !gameStore.sessionToken.trim() && !isPrivateDomainMode()
}

async function resolveGuestClubRid(): Promise<number> {
  if (!isPrivateDomainMode()) {
    return 0
  }

  const userInfoStore = useUserInfoStore()
  const cachedRid = toSafeInt(userInfoStore.channelDefaultClub?.random_id)
  if (cachedRid > 0) {
    return cachedRid
  }

  const club = await userInfoStore.ensureChannelDefaultClub()
  return toSafeInt(club?.random_id)
}

function isChannelGuestScope(scope: RoomListScope): boolean {
  return scope === CHANNEL_GUEST_SCOPE
}

// uid 已就绪 → user scope；否则 guest scope（含「已登录但 userId 还没回来」的过渡态）。
// userId 就绪后 game.ts 的 setLoginUser 会主动再触发一次 bootstrap，自然切换到 user scope。
function resolveScope(): RoomListScope {
  const gameStore = useGameStore()
  // 体验账号虽然拥有服务端分配的独立 uid，但列表权限仍属于游客。
  // 必须优先落到渠道游客 scope，否则首启 user/info 返回 uid 后会错误切到
  // /user/rooms 数据流，出现普通桌为空而 MTT 仍有数据的错位。
  if (isPrivateDomainMode() && gameStore.isGuestAccount) {
    return CHANNEL_GUEST_SCOPE
  }
  const uid = String(gameStore.loginUserId || '').trim()
  if (uid) return scopeForUser(uid)
  if (!gameStore.sessionToken.trim() && isPrivateDomainMode()) {
    return CHANNEL_GUEST_SCOPE
  }
  if (gameStore.sessionToken.trim()) return PENDING_SESSION_SCOPE
  return SCOPE_GUEST
}

function safeRid(record: RoomRecord): string {
  return String(record.rid ?? '')
}

function chunkArray<T>(arr: T[], size: number): T[][] {
  if (size <= 0) return [arr]
  const out: T[][] = []
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size))
  }
  return out
}

// Room objects are replaced on changes. Never retain a second copy of the full list.
let saved = new WeakSet<RoomRecord>()
let committed: ScopeMeta | undefined
let timer: ReturnType<typeof setTimeout> | undefined
let saving = Promise.resolve()
type List = { records: RoomRecord[] }

function resetCacheState() {
  clearTimeout(timer)
  timer = undefined
  cancelLobbyJob('sort')
  cancelLobbyJob('rooms')
  cancelLobbyJob('membership')
  saved = new WeakSet()
  committed = undefined
}

// Apply incoming values immediately but defer re-sorting the hidden list until return.
function displayRooms(list: List, records: RoomRecord[]) {
  const generation = saved
  const sort = () => {
    if (generation === saved && !deferLobbyJob('sort', sort))
      list.records = sortRoomRecordsForDisplay(list.records)
  }
  list.records = deferLobbyJob('sort', sort) ? records : sortRoomRecordsForDisplay(records)
}

function sameRoom(a: RoomRecord, b: RoomRecord) {
  // A newer server timestamp alone does not change the displayed data.
  return Object.keys(b).every(k => {
    if (k === '__wsUpdateTime') return true
    const key = k as keyof RoomRecord
    return a[key] === b[key]
      || (typeof b[key] === 'object' && JSON.stringify(a[key]) === JSON.stringify(b[key]))
  })
}

function schedulePersist(scope: RoomListScope, list: List) {
  if (!scope || scope !== activeScope) return
  clearTimeout(timer)
  if (deferLobbyJob('rooms', () => schedulePersist(scope, list))) {
    storageStats.deferred++
    return
  }
  timer = setTimeout(() => { void flushPersist(scope, list) }, 200)
}

function flushPersist(scope: RoomListScope, list: List) {
  const generation = saved
  const current = () => scope === activeScope && generation === saved && scope === resolveScope()
  saving = saving.then(async () => {
    if (!current()) return
    if (lobbyPaused()) return schedulePersist(scope, list)
    const start = performance.now()
    const records = list.records.map(r => toRaw(r))
    const changed = records.filter(r => !saved.has(r) && safeRid(r))
    const meta = {
      version: ROOM_LIST_DATA_VERSION,
      rids: records.map(safeRid).filter(Boolean),
      participatedRids: records.filter(isRoomParticipated).map(safeRid).filter(Boolean),
      lastNotifyTs,
      lastFullFetchAt: Date.now(),
    }
    if (!changed.length && committed?.version === meta.version && committed.lastNotifyTs === lastNotifyTs
      && committed.rids.join(',') === meta.rids.join(',')
      && committed.participatedRids.join(',') === meta.participatedRids.join(',')) return

    // Only serialize changed rows. Never pass a nested Vue proxy to IndexedDB.
    const encoder = new TextEncoder()
    let bytes = encoder.encode(JSON.stringify(meta)).length
    const entries = changed.map((r): [string, RoomRecord] => {
      const json = JSON.stringify(r)
      bytes += encoder.encode(json).length
      return [safeRid(r), JSON.parse(json)]
    })
    const ok = await commitRoomList(scope, meta, entries, () => current() && !lobbyPaused())
      .catch(error => {
        if (current()) countIO(StoreGroup.Rooms, 0, performance.now() - start, true)
        throw error
      })
    if (!current()) return
    if (!ok) return schedulePersist(scope, list)
    countIO(StoreGroup.Rooms, bytes, performance.now() - start)
    changed.forEach(r => saved.add(r))
    committed = meta
    storageStats.batches++
    storageStats.rooms += entries.length
    storageStats.bytes += bytes
    storageStats.maxMs = Math.max(storageStats.maxMs, Math.round(performance.now() - start))
  }).catch(error => {
    storageStats.failures++
    log.warn('room cache write failed', error)
  })
  return saving
}

export const useRoomListStore = defineStore('h5-room-list-store', {
  state: (): RoomListState => ({
    records: [],
    scrollPositions: {},
    activeListTabs: {},
  }),
  actions: {
    saveScrollPosition(key: string, scrollTop: number): void {
      if (!key) return
      this.scrollPositions[key] = Math.max(0, Number(scrollTop) || 0)
    },

    getScrollPosition(key: string): number {
      return Math.max(0, Number(this.scrollPositions[key]) || 0)
    },

    saveActiveListTab(key: string, tab: string): void {
      if (key && tab) this.activeListTabs[key] = tab
    },

    getActiveListTab(key: string): string {
      return this.activeListTabs[key] || ''
    },

    bootstrapRoomList(recoveryOptions?: HttpRequestOptionsExt): Promise<void> {
      if (shouldPauseSessionPreview(useGameStore().sessionToken)) return Promise.resolve()
      cleanupLegacyLocalStorageOnce()
      if (isUnauthenticatedMode()) {
        this.records = []
        resetCacheState()
        activeScope = ''
        bootstrappedScope = ''
        bootstrappingPromise = null
        bootstrappingScope = ''
        lastNotifyTs = 0
        return Promise.resolve()
      }

      const scope = resolveScope()
      this.ensureRoomChangeNotifyListener()
      this.ensureClubMemberChangeListeners()
      this.ensureSelfSeatedListener()
      log.debug('bootstrap scope:', scope, 'active:', activeScope, 'bootstrapped:', bootstrappedScope)

      if (scope !== activeScope) {
        // scope 切换：清掉内存与同步状态，让新 scope 重新从 IndexedDB 恢复。
        resetCacheState()
        activeScope = scope
        bootstrappedScope = ''
        lastNotifyTs = 0
        this.records = []
      }
      if (bootstrappingPromise && bootstrappingScope === scope) return bootstrappingPromise
      if (bootstrappedScope === scope && !recoveryOptions) return Promise.resolve()

      // 身份识别期间可能从临时 scope 切到渠道游客 scope。允许新 scope 立即启动，
      // 但旧任务完成时只能清理自己，不能把新任务的 promise/状态覆盖掉。
      let currentTask: Promise<void>
      const sync = bootstrappedScope === scope
        ? this.hotSync(scope, this.records.map(safeRid), recoveryOptions)
        : this.runInitialSync(scope, recoveryOptions)
      currentTask = sync
        .then(() => {
          if (scope === activeScope) {
            bootstrappedScope = scope
          }
        })
        .catch((error) => {
          log.warn('initial sync failed:', error)
        })
        .finally(() => {
          if (bootstrappingPromise !== currentTask) return
          bootstrappingPromise = null
          bootstrappingScope = ''
          // 同步期间身份发生切换时，按当前 scope 再补一次，旧结果已由各阶段的
          // scope 校验丢弃。
          if (scope !== activeScope && activeScope && activeScope !== bootstrappedScope) {
            void this.bootstrapRoomList()
          }
        })
      bootstrappingPromise = currentTask
      bootstrappingScope = scope
      return currentTask
    },

    async runInitialSync(scope: RoomListScope, options?: HttpRequestOptionsExt): Promise<void> {
      const meta = await readScopeMeta(scope)
      if (scope !== activeScope) return

      const hasLocalCache =
        meta &&
        meta.version === ROOM_LIST_DATA_VERSION &&
        Array.isArray(meta.rids) &&
        Array.isArray(meta.participatedRids) &&
        meta.rids.length > 0

      if (hasLocalCache) {
        committed = meta!
        lastNotifyTs = Number(meta!.lastNotifyTs || 0)
        const cached = await loadRoomsByRids<RoomRecord>(meta!.rids)
        if (scope !== activeScope) return
        if (cached.length) {
          const participatedRids = new Set(meta!.participatedRids)
          // 房间基础信息全局共享，参与状态按当前用户 scope 恢复，避免切号串数据。
          const scopedRecords = cached.map((room) => ({
            ...room,
            participation_status: participatedRids.has(safeRid(room)) ? 1 : 0,
          }))
          // 先把缓存灌入内存，让 UI 秒开；重排一次兜底旧缓存的顺序。
          scopedRecords.forEach(r => saved.add(r))
          this.records = sortRoomRecordsForDisplay(scopedRecords)
        }
        await this.hotSync(scope, meta!.rids, options)
        return
      }
      await this.coldSync(scope, options)
    },

    // 冷启动：getRoomIdsApi → 分批 80 拉详情 → rooms 共享表 + scope.rids 整表替换。
    async coldSync(scope: RoomListScope, options?: HttpRequestOptionsExt): Promise<void> {
      const idRes = await getRoomIdsApi({}, options)
      if (scope !== activeScope || Number(idRes.code) !== 0) return

      const idRecords = Array.isArray(idRes.data?.records) ? idRes.data.records : []
      const roomIds = idRecords
        .map((item) => Number(item?.rid))
        .filter((id) => Number.isFinite(id) && id > 0)

      if (!roomIds.length) {
        this.records = []
        await flushPersist(scope, this)
        return
      }

      const batches = chunkArray(roomIds, DETAIL_BATCH_SIZE)
      const collected: RoomRecord[] = []
      for (const batch of batches) {
        if (scope !== activeScope) return
        try {
          const detailRes = await getRoomsDetailApi({ room_ids: batch, room_type: 0 }, options)
          const records =
            Number(detailRes.code) === 0 && Array.isArray(detailRes.data?.records)
              ? detailRes.data.records
              : []
          if (Array.isArray(records)) collected.push(...records)
        } catch (error) {
          log.warn('cold sync batch failed:', error)
        }
      }

      if (scope !== activeScope) return
      // 统一排序：参与过未满桌 > 其他未满桌 > 参与过满桌 > 其他满桌，同级按创建时间倒序。
      // flushPersist 会按此顺序写 scope.rids，缓存恢复时顺序天然正确。
      const sorted = sortRoomRecordsForDisplay(collected)
      this.records = sorted
      await flushPersist(scope, this)
    },

    // 热启动：并行拉「当前可见 rid 集合」+「本地已知房间的变化」。
    async hotSync(scope: RoomListScope, localRids: string[], options?: HttpRequestOptionsExt): Promise<void> {
      const atRequest = new Map(this.records.map((room) => [safeRid(room), room]))
      const numericLocalRids = localRids
        .map((rid) => Number(rid))
        .filter((id) => Number.isFinite(id) && id > 0)

      let idRes: Awaited<ReturnType<typeof getRoomIdsApi>> | null = null
      let contrastRes: Awaited<ReturnType<typeof postRoomcenterUserContrastRoomsApi>> | null = null
      try {
        const result = await Promise.all([
          getRoomIdsApi({}, options),
          postRoomcenterUserContrastRoomsApi({
            room_ids: numericLocalRids,
            last_time: lastNotifyTs,
          }, options),
        ])
        idRes = result[0]
        contrastRes = result[1]
      } catch (error) {
        log.warn('hot sync request failed:', error)
        return
      }
      if (scope !== activeScope || Number(idRes?.code) !== 0) return

      if (Number(idRes?.code) !== 0 || !Array.isArray(idRes?.data?.records)) return
      const visibleRids = new Set<string>()
      if (Array.isArray(idRes?.data?.records)) {
        idRes.data.records.forEach((item) => {
          const rid = String(item?.rid ?? '').trim()
          if (rid) visibleRids.add(rid)
        })
      }

      const newRecordsCount = Array.isArray(contrastRes?.data?.records)
        ? contrastRes!.data.records!.length
        : 0
      const contrastsCount = Array.isArray(contrastRes?.data?.contrast_rooms)
        ? contrastRes!.data.contrast_rooms!.length
        : 0
      log.debug(
        'hotSync diff:',
        'localRids=', localRids.length,
        'visibleRids=', visibleRids.size,
        'newFromContrast=', newRecordsCount,
        'patchedFromContrast=', contrastsCount,
        'last_time=', lastNotifyTs,
      )

      // 本地有但服务端不再可见 → 仅从当前 scope 的可见列表移除，
      // rooms 共享表保留（其他用户/包可能仍然能看到）。
      const removedSet = new Set(localRids.filter((rid) => !visibleRids.has(rid)))
      if (removedSet.size) {
        this.records = this.records.filter((r) => !removedSet.has(safeRid(r)) || atRequest.get(safeRid(r)) !== r)
      }

      if (contrastRes && Number(contrastRes.code) === 0 && contrastRes.data) {
        // 新房间：完整 RoomRecord，写共享表 + 内存。
        const newRecords = Array.isArray(contrastRes.data.records) ? contrastRes.data.records : []
        const current = new Map(this.records.map((room) => [safeRid(room), room]))
        newRecords.forEach((r) => {
          const rid = safeRid(r)
          if (visibleRids.has(rid) && current.get(rid) === atRequest.get(rid)) {
            this.upsertRoomRecordInternal(r, 0)
          }
        })

        // 变化字段：按 rid 局部 patch 内存。共享表只在 flushPersist 整体写。
        const contrasts = Array.isArray(contrastRes.data.contrast_rooms)
          ? contrastRes.data.contrast_rooms
          : []
        contrasts.forEach((c) => {
          const rid = String(c.rid ?? '')
          if (current.get(rid) === atRequest.get(rid)) this.applyContrastPatch(c)
        })
      }

      // 兜底：服务端可见但本地不知道（contrast 也没回）的 rid 单独补详情。
      const knownRids = new Set(this.records.map(safeRid))
      const missingNumericRids: number[] = []
      visibleRids.forEach((rid) => {
        if (!knownRids.has(rid) && !atRequest.has(rid)) {
          const num = Number(rid)
          if (Number.isFinite(num) && num > 0) missingNumericRids.push(num)
        }
      })
      if (missingNumericRids.length) {
        const batches = chunkArray(missingNumericRids, DETAIL_BATCH_SIZE)
        for (const batch of batches) {
          if (scope !== activeScope) return
          try {
            const res = await getRoomsDetailApi({ room_ids: batch, room_type: 0 }, options)
            if (scope !== activeScope) return
            const list =
              Number(res.code) === 0 && Array.isArray(res.data?.records) ? res.data.records : []
            const currentRids = new Set(this.records.map(safeRid))
            list.forEach((r) => {
              if (!currentRids.has(safeRid(r))) this.upsertRoomRecordInternal(r, 0)
            })
          } catch (error) {
            log.warn('fill missing detail failed:', error)
          }
        }
      }

      if (scope !== activeScope) return
      await flushPersist(scope, this)
    },

    applyContrastPatch(payload: RoomcenterUserContrastRoomInfo): void {
      const rid = String(payload.rid ?? '').trim()
      if (!rid) return
      const status = Number(payload.status ?? 0)
      const isVisible =
        status === ROOM_STATUS.CREATED_NOT_START ||
        status === ROOM_STATUS.STARTING ||
        status === ROOM_STATUS.FORCE_CLOSE ||
        status === ROOM_STATUS.ABOUT_TO_CLOSE

      const list = this.records.slice()
      const index = list.findIndex((item) => safeRid(item) === rid)
      if (!isVisible) {
        if (index < 0) return
        list.splice(index, 1)
        this.records = list
        return
      }
      if (index < 0) return

      const current = list[index] as RoomRecord & { __wsUpdateTime?: number }
      const users = Array.isArray(payload.users) ? payload.users : current.users
      const participated =
        isRoomParticipated(current) || this.includesCurrentUser(users) ? 1 : 0
      list[index] = {
        ...current,
        ...roomDisplayPatch(payload),
        ...roomCreatorPatch(payload),
        status,
        empty_seat: Number(payload.empty_seat ?? current.empty_seat ?? 0),
        hand_num: Number(payload.hand_num ?? current.hand_num ?? 0),
        users,
        roomers: Array.isArray(users) ? users.length : current.roomers,
        participation_status: participated,
        relate_club_ids: payload.relate_club_ids ?? current.relate_club_ids ?? [],
        relate_tribe_club_list:
          payload.relate_tribe_club_list ?? current.relate_tribe_club_list ?? [],
      }
      if (sameRoom(current, list[index])) return
      // empty_seat 变化会影响满员分层，重排保持展示顺序正确。
      displayRooms(this, list)
    },

    // 退出登录或切号时调用：仅清内存与同步状态。
    // 注意：不删 scope.meta（rids + lastNotifyTs）也不删 rooms 表 —— 让下次同账号登录
    // 直接走 hotSync (contrast/rooms 带 last_time)，避免重复分批拉 rooms/list。
    // rooms 表是全局共享的，多用户/包都受益；如需手动清缓存可去 DevTools 删 db。
    clearRoomList(): void {
      this.records = []
      bootstrappedScope = ''
      bootstrappingPromise = null
      bootstrappingScope = ''
      lastNotifyTs = 0
      activeScope = ''
      resetCacheState()
    },

    applyRoomChangeNotifyMessage(rawBuffer: ArrayBufferLike): void {
      const payload = decodeRoomChangeNotifyFromRawPacket(rawBuffer)
      if (!payload) return

      storageStats.notifications++
      // 记录最新 WS 时间戳，用于下次冷启动后的增量同步参数 last_time。
      if (payload.sendTimestamp > lastNotifyTs) {
        lastNotifyTs = payload.sendTimestamp
      }

      if (payload.changeType === ROOM_CHANGE_TYPE.ADD) {
        this.applyRoomAddChange(payload)
        return
      }
      if (payload.changeType === ROOM_CHANGE_TYPE.UPDATE) {
        this.applyRoomUpdateChange(payload)
        return
      }
      log.debug('ignore unknown room change type', payload.changeType)
    },

    applyRoomAddChange(payload: WsRoomChangeNotifyPayload): void {
      const room = payload.room
      if (!room) return
      log.debug('ws ADD rid:', room.rid, 'ts:', payload.sendTimestamp)
      this.upsertRoomRecord(room, Number(payload.sendTimestamp || 0))
    },

    applyRoomUpdateChange(payload: WsRoomChangeNotifyPayload): void {
      const roomChange = payload.roomChange
      if (!roomChange) return

      const roomRid = String(roomChange.rid || '')
      if (!roomRid) return

      const status = Number(roomChange.status || 0)
      const isVisibleRoom =
        status === ROOM_STATUS.CREATED_NOT_START ||
        status === ROOM_STATUS.STARTING ||
        status === ROOM_STATUS.FORCE_CLOSE ||
        status === ROOM_STATUS.ABOUT_TO_CLOSE
      const nextTimestamp = Number(payload.sendTimestamp || 0)

      const currentList = this.records.slice()
      const index = currentList.findIndex((item) => safeRid(item) === roomRid)

      if (!isVisibleRoom) {
        if (index < 0) return
        currentList.splice(index, 1)
        this.records = currentList
        this.persistRoomListCache()
        return
      }

      if (index < 0) {
        // 对齐 Unity：更新包命中不到本地房间时，仅补这一个房间详情，不触发整表刷新。
        log.warn('room update missing local room, request one detail', roomChange.rid)
        void this.fetchRoomDetailByRid(Number(roomChange.rid || 0), nextTimestamp)
        return
      }

      const currentRoom = currentList[index] as RoomRecord & { __wsUpdateTime?: number }
      const currentTimestamp = Number(currentRoom.__wsUpdateTime || 0)
      if (nextTimestamp > 0 && currentTimestamp > nextTimestamp) {
        return
      }

      const users = Array.isArray(roomChange.users)
        ? roomChange.users.map((item) => ({
          id: item.id,
          un: item.un,
          name: item.name,
          avatar: item.avatar,
          seat: item.seat,
        }))
        : []
      const participated =
        isRoomParticipated(currentRoom) || this.includesCurrentUser(users) ? 1 : 0

      currentList[index] = {
        ...currentRoom,
        ...roomDisplayPatch(roomChange),
        status,
        empty_seat: Number(roomChange.empty_seat || 0),
        hand_num: Number(roomChange.hand_num || 0),
        users,
        roomers: users.length,
        participation_status: participated,
        relate_club_ids: roomChange.relate_club_ids || [],
        relate_tribe_club_list: roomChange.relate_tribe_club_list || [],
        __wsUpdateTime: nextTimestamp,
      }

      if (sameRoom(currentRoom, currentList[index])) {
        if (nextTimestamp) currentRoom.__wsUpdateTime = nextTimestamp
        return
      }
      displayRooms(this, currentList)
      this.persistRoomListCache()
    },

    async fetchRoomDetailByRid(rid: number, updateTimestamp = 0): Promise<void> {
      const roomId = Number(rid)
      if (!Number.isFinite(roomId) || roomId <= 0) return

      const roomRid = String(Math.floor(roomId))
      if (roomDetailLoadingRidSet.has(roomRid)) return

      const generation = saved
      roomDetailLoadingRidSet.add(roomRid)
      try {
        const detailRes = await getRoomsDetailApi({
          room_ids: [Math.floor(roomId)],
          room_type: 0,
        })
        const records =
          Number(detailRes.code) === 0 && Array.isArray(detailRes.data?.records)
            ? detailRes.data.records
            : []
        if (generation !== saved) return
        const room = records[0]
        if (!room) return
        this.upsertRoomRecord(room, updateTimestamp)
      } catch (error) {
        log.warn('fetch one room detail failed', { rid: roomId, error })
      } finally {
        roomDetailLoadingRidSet.delete(roomRid)
      }
    },

    upsertRoomRecord(room: RoomRecord, updateTimestamp = 0): void {
      this.upsertRoomRecordInternal(room, updateTimestamp)
      this.persistRoomListCache()
    },

    includesCurrentUser(users: RoomRecord['users']): boolean {
      if (!Array.isArray(users) || !users.length) return false
      const currentUserId = String(useGameStore().loginUserId || '').trim()
      if (!currentUserId) return false
      return users.some((user) => {
        const record = user as Record<string, unknown>
        return String(record.id ?? '').trim() === currentUserId
      })
    },

    // 对齐 Unity GameRoomComponent.OnSelfSitDown：坐下成功后立即把当前牌桌标记为参与过。
    // ROOM_CHANGE_NOTIFY 的精简结构不含 participation_status，不能等待它来修正。
    markRoomParticipated(rid: number | string): void {
      const roomRid = String(rid ?? '').trim()
      if (!roomRid) return

      const currentList = this.records.slice()
      const index = currentList.findIndex((item) => safeRid(item) === roomRid)
      if (index < 0 || isRoomParticipated(currentList[index])) return

      currentList[index] = {
        ...currentList[index],
        participation_status: 1,
      }
      displayRooms(this, currentList)
      this.persistRoomListCache()
    },

    // 不触发持久化的内部版本，供批量调用方在循环结束后统一 flush。
    upsertRoomRecordInternal(room: RoomRecord, updateTimestamp = 0): void {
      const roomRid = safeRid(room)
      if (!roomRid) return

      const nextRoom: RoomRecord & { __wsUpdateTime?: number } = {
        ...room,
        __wsUpdateTime: updateTimestamp > 0 ? updateTimestamp : undefined,
      }

      const currentList = this.records.slice()
      const index = currentList.findIndex((item) => safeRid(item) === roomRid)
      if (index >= 0) {
        const currentRoom = currentList[index] as RoomRecord & { __wsUpdateTime?: number }
        if (updateTimestamp > 0 && (currentRoom.__wsUpdateTime ?? 0) > updateTimestamp) return
        const mergedRoom: RoomRecord & { __wsUpdateTime?: number } = {
          ...currentRoom,
          ...nextRoom,
          ...roomCreatorPatch(currentRoom),
          ...roomCreatorPatch(nextRoom),
          __wsUpdateTime: Math.max(
            Number(currentRoom.__wsUpdateTime || 0),
            Number(nextRoom.__wsUpdateTime || 0),
          ) || undefined,
        }
        // 活跃牌桌内“参与过”是单向状态。坐下后的 HTTP/WS 详情可能仍短暂返回 0，
        // 不允许它把本地刚确认的 1 覆盖掉。
        if (isRoomParticipated(currentRoom) || isRoomParticipated(nextRoom)) {
          mergedRoom.participation_status = 1
        }
        if (sameRoom(currentRoom, mergedRoom)) {
          currentRoom.__wsUpdateTime = mergedRoom.__wsUpdateTime
          return
        }
        currentList[index] = mergedRoom
      } else {
        currentList.push(nextRoom)
      }

      // 新增/更新都可能改变优先级（参与状态、空位、创建时间），统一重排。
      displayRooms(this, currentList)
    },

    persistRoomListCache(): void {
      const scope = resolveScope()
      schedulePersist(scope, this)
    },

    ensureRoomChangeNotifyListener(): void {
      if (stopRoomChangeNotifyListener) return
      stopRoomChangeNotifyListener = subscribeH5WsCode(Code.MSG_S_ROOM_CHANGE_NOTIFY, (message) => {
        this.applyRoomChangeNotifyMessage(message.rawBuffer)
       })
     },

    ensureClubMemberChangeListeners(): void {
      if (stopClubMemberChangeListeners) return
      stopClubMemberChangeListeners = subscribeH5WsCodes(
        [Code.MSG_S_USER_JOIN_CLUB, Code.MSG_S_USER_KICKED_FROM_CLUB],
        () => {
          const scope = resolveScope()
          if (scope !== activeScope) return
          const generation = saved
          const refresh = () => {
            if (generation !== saved || scope !== activeScope || deferLobbyJob('membership', refresh)) return
            // Reconcile against live records instead of restoring an older disk snapshot.
            void this.hotSync(scope, this.records.map(safeRid)).catch(error => log.warn('membership refresh failed', error))
          }
          refresh()
        },
      )
    },

    ensureSelfSeatedListener(): void {
      if (stopSelfSeatedListener) return
      stopSelfSeatedListener = subscribeH5WsCode(Code.MSG_D_SEATED, (message) => {
        const packet = decodeHoldemPacket(message.rawBuffer)
        if (!packet?.roomId) return
        try {
          const seated = ServerMessageSeated.deserializeBinary(packet.body)
          if (Number(seated.getStatus()) !== 0) return
          this.markRoomParticipated(packet.roomId)
        } catch (error) {
          log.warn('decode self seated response failed', error)
        }
      })
    },
  },
})
