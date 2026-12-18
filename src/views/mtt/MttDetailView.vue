<script setup lang="ts">
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { syncPartnerWalletOutOnExit } from '@/session/partnerSession'
import HeaderBack from '@/components/HeaderBack/HeaderBack.vue'
import FilterTabbar from '@/components/Tabbar/FilterTabbar.vue'
import PrimaryButton from '@/components/Button/PrimaryButton.vue'
import { showGameToast } from '@/components/Toast'
import MttStatusTab from './components/MttStatusTab.vue'
import MttPlayersTab from './components/MttPlayersTab.vue'
import MttRewardsTab from './components/MttRewardsTab.vue'
import MttTablesTab from './components/MttTablesTab.vue'
import MttBlindsTab from './components/MttBlindsTab.vue'
import MttBuyinModal from './components/MttBuyinModal.vue'
import type { FilterTabOption } from '@/components/Tabbar/FilterTabbar.vue'
import {
  MttPlayerStatus,
  type MttBuyInRequest,
  type RoomcenterMttDetailData,
  type RoomcenterMttHunterRanksData,
  type RoomcenterMttRanksData,
  type RoomcenterMttRealPrize,
  type RoomcenterMttRoomRecord,
} from '@/api/models/roomcenter'
import {
  getRoomcenterMttDetailApi,
  getRoomcenterMttRegistrationRestrictionsApi,
  mttBuyInApi,
  mttQuitApi,
  mttRebuyApi,
  postRoomcenterMttHunterRanksApi,
  postRoomcenterMttRanksApi,
  postRoomcenterMttRealPrizeApi,
  postRoomcenterMttRoomsApi,
} from '@/api/roomcenter'
import { getLocale, t } from '@/i18n'
import {
  ensureMultiLanguageTemplateLoaded,
  multiLanguageTemplateVersion,
  resolveTemplateTextByKey,
} from '@/utils/multiLanguageTemplate'
import { toUnixSeconds } from '@/utils/time'
import { takeMttDetailForNavigation } from '@/utils/mttDetailHandoff'
import { getMttRegistrationLocation } from '@/utils/mttRegistration'
import { enterMtt, subscribeCocosMessages } from '@/bridge/core'
import {
  BRIDGE_ACTION,
  BRIDGE_MSG_TYPE,
  type BridgeMessage,
  type EnterMttPayload,
  type H5NavigatePayload,
} from '@bridge-protocol'
import { useGameStore } from '@/stores/game'
import { useMttListStore, useOfficialLobbyMttStore } from '@/stores/mttList'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import LoginSession from '@/session/loginSession'
import { requireRealUser } from '@/session/realUserGate'
import { createLogger } from '@/utils/logger'

type DetailTabName = 'status' | 'players' | 'rewards' | 'tables' | 'blinds'

const route = useRoute()
const router = useRouter()
const gameStore = useGameStore()
const mttListStore = useMttListStore()
const lobbyMttStore = useOfficialLobbyMttStore()
const { lobbyWallet } = useOfficialWebsite()
const registrationWallet = computed(() => route.query.from === 'official-lobby' ? lobbyWallet.value : null)
const log = createLogger('[mttDetail]')
const activeTab = ref<DetailTabName>('status')
const detailData = ref<RoomcenterMttDetailData | null>(null)
let loadedMatchId = 0
const btnLoading = ref(false)
const showBuyinModal = ref(false)
const buyinModalTitle = ref<string | undefined>(undefined)
const buyinJoinMode = ref<'apply' | 'rebuy' | 'addon'>('apply')
const tick = ref(0)
let tickTimer: ReturnType<typeof setInterval> | null = null
let stopCocosMessageListener: (() => void) | null = null
let detailRequest: Promise<void> | null = null
const navigatingToRecharge = ref(false)
let detailMounted = true

/* ===== 各 tab 子数据（提升到父级管理，跨 tab 切换时数据保留） ===== */
const MTT_LIST_PAGE_SIZE = 50

const rankLoading = ref(false)
const hunterLoading = ref(false)
const playersLoading = computed(() => rankLoading.value || hunterLoading.value)
const rankFinished = ref(false)
const hunterFinished = ref(false)
const rankData = ref<RoomcenterMttRanksData | null>(null)
const hunterData = ref<RoomcenterMttHunterRanksData | null>(null)
const playerRequestCode = ref<number | null>(null)

const tablesLoading = ref(false)
const tablesFinished = ref(false)
const roomList = ref<RoomcenterMttRoomRecord[]>([])

const rewardsLoading = ref(false)
const rewardData = ref<RoomcenterMttRealPrize | null>(null)

const matchId = computed(() => {
  const id = route.query.id
  const value = typeof id === 'string' ? Number(id) : 0
  return Number.isSafeInteger(value) && value > 0 ? value : 0
})

const pageTitle = computed(() => {
  // 详情和模板接口并行加载时，模板到达后需要重新计算 HeaderBack 标题。
  void multiLanguageTemplateVersion.value
  const rawName = detailData.value?.mtt?.name
  if (!rawName) return ''
  return resolveTemplateTextByKey(rawName, getLocale()) || t(rawName) || rawName
})

const tabs = computed<FilterTabOption[]>(() => {
  const mttTabTexts = t('UIMatchMTTDetailList').split('^')
  return [
    { name: 'status', title: t('UITexasReport_Label_AllBarSK') },
    { name: 'players', title: mttTabTexts[1] || t('UITexasReport_player') },
    { name: 'rewards', title: t('MTT_State_Reward') },
    { name: 'tables', title: t('UITexasReport_Label_AllBarPZ') },
    { name: 'blinds', title: t('UITexasReport_Label_AllBarMZ') },
  ]
})

const stateCode = computed(() => detailData.value?.state_code ?? -1)

const btnConfig = computed<{ text: string; active: boolean }>(() => {
  const s = stateCode.value
  const leftRebuy = detailData.value?.state?.left_rebuy_times ?? 0
  const rebuyTotal = detailData.value?.mtt?.rebuy_times ?? 0
  switch (s) {
    case MttPlayerStatus.WAITING_APPLY:
      return { text: t('mtt_btn_waiting_start'), active: false }
    case MttPlayerStatus.CAN_APPLY_NOT_START:
      return { text: t('MTT-Apply'), active: true }
    case MttPlayerStatus.CAN_APPLY_DELAY:
      return { text: t('mtt_btn_delay'), active: true }
    case MttPlayerStatus.APPLIED_NOT_START:
      return { text: t('UIMTT_Cancelbaoming'), active: true }
    case MttPlayerStatus.CAN_JOIN:
      return { text: t('mtt_btn_enter'), active: true }
    case MttPlayerStatus.CANNOT_APPLY_STARTED:
      return { text: t('mtt_btn_sign_up_deadline'), active: false }
    case MttPlayerStatus.LOSE_CAN_REBUY:
      return leftRebuy > 0
        ? { text: t('MTT_Rebuy'), active: true }
        : { text: `${t('MTT_Rebuy')} ${leftRebuy}/${rebuyTotal}`, active: false }
    case MttPlayerStatus.LOSE:
      return { text: `${t('MTT_Rebuy')} ${leftRebuy}/${rebuyTotal}`, active: false }
    case MttPlayerStatus.JOIN_COMPLETE:
    case MttPlayerStatus.NOT_JOIN_COMPLETE:
      return { text: t('Mtt_Complete'), active: false }
    case MttPlayerStatus.CANNOT_JOIN_OVERTIME:
      return { text: t('Mtt_CannotJoinOvertime'), active: false }
    default:
      return { text: t('MTT-Apply'), active: false }
  }
})

/* ===== 数据加载 ===== */

async function loadDetail(force = false): Promise<void> {
  if (!matchId.value) return
  if (detailRequest) {
    await detailRequest
    if (!force) return
  }
  const request = (async () => {
    const id = matchId.value
    if (!id) return
    try {
      const res = await getRoomcenterMttDetailApi(id)
      if (detailMounted && id === matchId.value && res.code === 0 && res.data) {
        loadedMatchId = id
        detailData.value = res.data
        log.debug('MTT detail participant response', {
          matchId: id,
          participants: res.data.mtt?.participants,
          stateCode: res.data.state_code,
        })
      }
    } catch (error) {
      console.error("[MttDetailView] " + t('UIPayWithdrawBtn01') + " MTT " + t('UIClub_DetailFail'), error)
    }
  })()
  detailRequest = request
  try {
    await request
  } finally {
    if (detailRequest === request) detailRequest = null
  }
}

function emptyRankData(): RoomcenterMttRanksData {
  return { alive: 0, total: 0, sb: 0, limit: 0, offset: 0, records: [] }
}

function emptyHunterData(): RoomcenterMttHunterRanksData {
  return { total: 0, sb: 0, limit: 0, offset: 0, records: [] }
}

async function loadRankList(reset = true): Promise<void> {
  if (!matchId.value) {
    rankData.value = emptyRankData()
    rankFinished.value = true
    playerRequestCode.value = null
    return
  }
  if (rankLoading.value || (!reset && rankFinished.value)) return

  const offset = reset ? 0 : (rankData.value?.records?.length ?? 0)
  rankLoading.value = true
  try {
    const response = await postRoomcenterMttRanksApi(
      matchId.value,
      { limit: MTT_LIST_PAGE_SIZE, offset },
      { suppressBusinessCodes: [10001] },
    )
    const code = Number(response.code ?? -1)
    if (Number(response.code) === 0 && response.data) {
      const records = Array.isArray(response.data.records) ? response.data.records : []
      rankData.value = {
        ...response.data,
        records: reset ? records : [...(rankData.value?.records ?? []), ...records],
      }
      rankFinished.value = records.length < MTT_LIST_PAGE_SIZE
      // 同步 alive / total 到 detailData，供其他 tab 共享
      syncRankDataToDetail(response.data)
      playerRequestCode.value = null
      return
    }
    if (reset) rankData.value = emptyRankData()
    rankFinished.value = true
    playerRequestCode.value = Number.isFinite(code) ? code : -1
  } catch {
    if (reset) rankData.value = emptyRankData()
    rankFinished.value = true
    playerRequestCode.value = null
  } finally {
    rankLoading.value = false
  }
}

async function loadHunterList(reset = true): Promise<void> {
  const hunterOn = (detailData.value?.mtt?.hunter_on ?? 0) === 1
  if (!matchId.value || !hunterOn) {
    hunterData.value = emptyHunterData()
    hunterFinished.value = true
    playerRequestCode.value = null
    return
  }
  if (hunterLoading.value || (!reset && hunterFinished.value)) return

  const offset = reset ? 0 : (hunterData.value?.records?.length ?? 0)
  hunterLoading.value = true
  try {
    const response = await postRoomcenterMttHunterRanksApi(
      matchId.value,
      { limit: MTT_LIST_PAGE_SIZE, offset },
      { suppressBusinessCodes: [10001] },
    )
    const code = Number(response.code ?? -1)
    if (Number(response.code) === 0 && response.data) {
      const records = Array.isArray(response.data.records) ? response.data.records : []
      hunterData.value = {
        ...response.data,
        records: reset ? records : [...(hunterData.value?.records ?? []), ...records],
      }
      hunterFinished.value = records.length < MTT_LIST_PAGE_SIZE
      playerRequestCode.value = null
      return
    }
    if (reset) hunterData.value = emptyHunterData()
    hunterFinished.value = true
    playerRequestCode.value = Number.isFinite(code) ? code : -1
  } catch {
    if (reset) hunterData.value = emptyHunterData()
    hunterFinished.value = true
    playerRequestCode.value = null
  } finally {
    hunterLoading.value = false
  }
}

async function loadPlayersData(mode: 'rank' | 'hunter' = 'rank'): Promise<void> {
  const hunterOn = (detailData.value?.mtt?.hunter_on ?? 0) === 1
  // 始终加载排名数据；hunter 模式下同时加载猎人榜
  const tasks: Promise<void>[] = [loadRankList(true)]
  if (mode === 'hunter' || hunterOn) {
    tasks.push(loadHunterList(true))
  }
  await Promise.all(tasks)
}

function loadMorePlayers(mode: 'rank' | 'hunter'): void {
  if (mode === 'hunter') void loadHunterList(false)
  else void loadRankList(false)
}

async function loadRoomsData(reset = true): Promise<void> {
  if (!matchId.value) {
    roomList.value = []
    tablesFinished.value = true
    return
  }
  if (tablesLoading.value || (!reset && tablesFinished.value)) return

  const offset = reset ? 0 : roomList.value.length
  tablesLoading.value = true
  try {
    const response = await postRoomcenterMttRoomsApi(
      matchId.value,
      { limit: MTT_LIST_PAGE_SIZE, offset },
      { suppressBusinessToast: true },
    )
    if (Number(response.code) === 0 && response.data) {
      const records = Array.isArray(response.data.records) ? response.data.records : []
      roomList.value = reset ? records : [...roomList.value, ...records]
      tablesFinished.value = records.length < MTT_LIST_PAGE_SIZE
      return
    }
    if (reset) roomList.value = []
    tablesFinished.value = true
  } catch {
    if (reset) roomList.value = []
    tablesFinished.value = true
  } finally {
    tablesLoading.value = false
  }
}

async function loadRewardsData(): Promise<void> {
  if (!matchId.value) {
    rewardData.value = null
    return
  }
  rewardsLoading.value = true
  try {
    const response = await postRoomcenterMttRealPrizeApi(matchId.value)
    if (Number(response.code) === 0 && response.data) {
      rewardData.value = response.data
      return
    }
    rewardData.value = null
  } catch {
    rewardData.value = null
  } finally {
    rewardsLoading.value = false
  }
}

/** 将 rankData 中的 alive / total 同步回 detailData，实现跨 tab 数据共享 */
function syncRankDataToDetail(ranks: RoomcenterMttRanksData): void {
  if (!detailData.value) return
  if (ranks.alive !== undefined && ranks.alive !== null) {
    detailData.value = { ...detailData.value, alive: ranks.alive }
  }
  if (ranks.total !== undefined && ranks.total !== null) {
    detailData.value = { ...detailData.value, enter_total: ranks.total }
  }
}

/** tab 切换时静默刷新对应子数据（已有数据则后台刷新，不展示 loading 占位） */
function loadActiveTabData(): void {
  if (activeTab.value === 'status') {
    refreshStatusAndRankData()
  } else if (activeTab.value === 'players') {
    void loadPlayersData()
  } else if (activeTab.value === 'tables') {
    void loadRoomsData()
  } else if (activeTab.value === 'rewards') {
    void loadRewardsData()
  }
}

function refreshStatusData(): void {
  void loadDetail()
}

function refreshStatusAndRankData(): void {
  void Promise.all([loadDetail(), loadRankList()])
}

function getButtonStateRefreshTime(): number {
  // 报名开放和允许进桌是两个独立时间点，均以服务端详情里的时间为准。
  if (stateCode.value === MttPlayerStatus.WAITING_APPLY) {
    return toUnixSeconds(detailData.value?.mtt?.apply_start_time)
  }
  if (stateCode.value === MttPlayerStatus.APPLIED_NOT_START) {
    return toUnixSeconds(detailData.value?.mtt?.enter_time)
  }
  return 0
}

// 到达按钮状态切换时间后重新拉详情，状态码仍由服务端决定。
watch(tick, () => {
  const refreshTime = getButtonStateRefreshTime()
  if (refreshTime > 0 && Math.floor(Date.now() / 1000) >= refreshTime) {
    void loadDetail()
  }
})

// tab 切换时静默刷新
watch(activeTab, () => {
  loadActiveTabData()
})

// 首次挂载时体验登录可能仍在进行；token 就绪或游客切真实账号后刷新当前详情。
watch(
  () => gameStore.sessionToken,
  (token, previousToken) => {
    if (token && token !== previousToken) {
      void ensureMultiLanguageTemplateLoaded()
      refreshStatusAndRankData()
    }
  },
)

onMounted(() => {
  // 兼容通过详情链接直达、尚未执行登录后后台同步的场景。
  if (gameStore.sessionToken) {
    void ensureMultiLanguageTemplateLoaded()
  }
  const initialDetail = takeMttDetailForNavigation(matchId.value, gameStore.sessionToken)
  if (initialDetail) {
    loadedMatchId = matchId.value
    detailData.value = initialDetail
    void loadRankList()
  } else {
    refreshStatusAndRankData()
  }
  // Cocos 返回 H5 时页面不会重新挂载，同时刷新淘汰状态和最终排名。
  stopCocosMessageListener = subscribeCocosMessages(
    (message: BridgeMessage) => {
      const navigation =
        message.action === BRIDGE_ACTION.H5_NAVIGATE
          ? (message.payload as H5NavigatePayload | undefined)
          : undefined
      // 桌内重购/坐下可能跳回仍挂载的同一详情页，重复导航也要刷新报名状态。
      const returningToCurrentMatch =
        navigation?.name === 'mtt-detail' &&
        String(navigation.query?.id) === String(matchId.value)
      if (message.action === BRIDGE_ACTION.H5_SHOW || returningToCurrentMatch) {
        refreshStatusAndRankData()
      }
    },
    { msgtype: BRIDGE_MSG_TYPE.H5 },
  )
  tickTimer = setInterval(() => {
    tick.value++
  }, 1000)
})

onUnmounted(() => {
  detailMounted = false
  if (tickTimer) clearInterval(tickTimer)
  stopCocosMessageListener?.()
  stopCocosMessageListener = null
})

async function handleBtnClick(): Promise<void> {
  if (btnLoading.value) return
  if (!requireRealUser(resumeMttActionAfterLogin)) return
  if (!btnConfig.value.active) return
  const s = stateCode.value

  // 报名：弹买入弹窗
  if (s === MttPlayerStatus.CAN_APPLY_NOT_START || s === MttPlayerStatus.CAN_APPLY_DELAY) {
    buyinJoinMode.value = 'apply'
    buyinModalTitle.value = undefined // 使用默认 UIMTTSignDialogBuyTitle
    showBuyinModal.value = true
    return
  }

  // 重购：先校验次数，弹买入弹窗（对齐 Unity MttRebuyAsync availableTimes < 1 检查）
  if (s === MttPlayerStatus.LOSE_CAN_REBUY) {
    const leftTimes = detailData.value?.state?.left_rebuy_times ?? 0
    if (leftTimes < 1) {
      // 按钮不可点时不应到达此处，防御性兜底
      return
    }
    buyinJoinMode.value = 'rebuy'
    buyinModalTitle.value = t('MTT_Rebuy')
    showBuyinModal.value = true
    return
  }

  // 进入牌桌：通知 Cocos 进入 MTT 房间（对齐 Unity ShowGameplayUI + EnterForegroundAsync）
  if (s === MttPlayerStatus.CAN_JOIN) {
    await enterCurrentMatch()
    return
  }

  // 取消报名
  if (s === MttPlayerStatus.APPLIED_NOT_START) {
    btnLoading.value = true
    try {
      const res = await mttQuitApi(matchId.value)
      if (res && res.code === 0) {
        mttListStore.setMttRegistered(matchId.value, false)
        await refreshRegistration()
      }
    } finally {
      btnLoading.value = false
    }
  }
}

async function resumeMttActionAfterLogin(): Promise<void> {
  // 登录后重新获取用户维度的报名状态，再从原按钮动作继续。
  await loadDetail(true)
  await handleBtnClick()
}

async function refreshRegistration(): Promise<void> {
  const wallet = registrationWallet.value
  await Promise.all([
    loadDetail(true),
    wallet ? lobbyMttStore.refresh(wallet) : mttListStore.refreshMttRecord(matchId.value),
  ])
}

async function handleBuyinConfirm(payload: {
  ticket: boolean
  ratio: number
  useFree: boolean
  clubId?: number
}): Promise<void> {
  if (btnLoading.value) return
  if (!requireRealUser(() => handleBuyinConfirm(payload))) return
  showBuyinModal.value = false
  const id = matchId.value
  const sessionToken = gameStore.sessionToken
  const mtt = detailData.value?.mtt
  btnLoading.value = true
  try {
    const isRebuy = buyinJoinMode.value === 'rebuy'
    const apiPayload: MttBuyInRequest = {
      ticket: payload.ticket,
      ratio: payload.ratio,
      use_free: payload.useFree,
      club_id: registrationWallet.value?.lobby_wallet_club_id ?? payload.clubId ?? mtt?.club_id ?? 0,
    }
    let restrictions = mtt
    if (!isRebuy && mtt?.limit_gps === undefined) {
      const res = await getRoomcenterMttRegistrationRestrictionsApi(id)
      if (!detailMounted || id !== matchId.value || sessionToken !== gameStore.sessionToken) return
      if (res.code !== 0) return
      restrictions = {
        ...mtt,
        limit_gps: res.data?.limit_gps,
        limit_gps_on: res.data?.limit_gps_on ?? mtt?.limit_gps_on,
        limit_gps_distance: res.data?.limit_gps_distance ?? mtt?.limit_gps_distance,
      }
    }
    if (!isRebuy && Number(restrictions?.limit_gps ?? restrictions?.limit_gps_on) === 1) {
      const { status, ...gps } = await getMttRegistrationLocation(navigator.geolocation)
      if (!detailMounted || id !== matchId.value || sessionToken !== gameStore.sessionToken) return
      if (status !== 'located') {
        const key =
          status === 'permission-denied' ? 'ServerErrorCode_10025' : 'ServerErrorCode_10026'
        showGameToast(key)
        return
      }
      Object.assign(apiPayload, gps)
    }
    const res = isRebuy
      ? await mttRebuyApi(id, apiPayload)
      : await mttBuyInApi(id, apiPayload, restrictions?.limit_gps_distance)
    if (res && res.code === 0) {
      if (!isRebuy) mttListStore.setMttRegistered(id, true)
      await refreshRegistration()
    }
  } finally {
    btnLoading.value = false
  }
}

async function handleBuyinRecharge(payload: { clubId: number }): Promise<void> {
  if (!requireRealUser(() => handleBuyinRecharge(payload))) return
  if (payload.clubId <= 0 || navigatingToRecharge.value) return
  navigatingToRecharge.value = true
  try {
    await router.push({
      path: '/wallet',
      query: {
        clubId: String(payload.clubId),
        from: 'mtt-registration',
      },
    })
  } finally {
    navigatingToRecharge.value = false
  }
}

/* ===== 子组件事件处理 ===== */
function handleHeaderBack(): void {
  if (gameStore.isPartnerTableOnlyMode) {
    void syncPartnerWalletOutOnExit('LEAVE_MTT_DETAIL')
    return
  }
  router.back()
}

function handlePlayersRefresh(mode: 'rank' | 'hunter'): void {
  void loadPlayersData(mode)
}

async function handleEnterTable(rid: number): Promise<void> {
  if (btnLoading.value || !Number.isSafeInteger(rid) || rid <= 0) return
  if (!gameStore.sessionToken) {
    requireRealUser(() => handleEnterTable(rid))
    return
  }
  await enterCurrentMatch(rid)
}

function currentEntryId(): number {
  if (!detailMounted || route.name !== 'mtt-detail') return 0
  const detailId = detailData.value?.mtt?.match_id
  // 仅在原详情仍挂载、请求和响应的比赛 ID 一致时，才允许补回丢失的 id。
  if (route.query.id === undefined) {
    return Number(detailId) === loadedMatchId ? loadedMatchId : 0
  }
  const id = matchId.value
  if (loadedMatchId && loadedMatchId !== id) return 0
  if (detailId != null && Number(detailId) !== id) return 0
  return id
}

async function enterCurrentMatch(rid?: number): Promise<void> {
  const id = currentEntryId()
  const token = gameStore.sessionToken
  if (!id || !token.trim()) {
    showGameToast(t('curr_not_enter'))
    return
  }
  const stillCurrent = () => currentEntryId() === id && gameStore.sessionToken === token
  btnLoading.value = true
  try {
    if (route.query.id === undefined) {
      await router.replace({ path: route.path, query: { ...route.query, id }, hash: route.hash })
      if (!stillCurrent() || matchId.value !== id) return
    }
    const wsPort = await LoginSession.EnsureWS().catch(() => 0)
    if (!stillCurrent()) return
    const payload: EnterMttPayload = {
      userName: gameStore.loginNickname || gameStore.loginAccount || 'guest',
      userId: gameStore.loginUserId || gameStore.loginAccount || '',
      token,
      websocketPort: typeof wsPort === 'number' ? wsPort : 0,
      from: 'h5-mtt',
      matchId: id,
      matchInfo: detailData.value?.mtt ?? {},
      ...(rid !== undefined ? { roomId: rid, isLookOn: true } : {}),
    }
    enterMtt(payload)
  } finally {
    btnLoading.value = false
  }
}
</script>

<template>
  <div class="mtt-detail-page">
    <div class="bg-overlay"></div>

    <!-- 顶部返回 -->
    <HeaderBack :title="pageTitle" @back="handleHeaderBack" />

    <!-- Tab 筛选 -->
    <FilterTabbar v-model="activeTab" :tabs="tabs" active-bg="pill" class="filter-bar" />

    <!-- 内容区 -->
    <div class="mtt-detail-content">
      <MttStatusTab
        v-if="activeTab === 'status'"
        :data="detailData"
        :rank-data="rankData"
        @refresh="refreshStatusData"
      />
      <MttPlayersTab
        v-else-if="activeTab === 'players'"
        :data="detailData"
        :match-id="matchId"
        :rank-data="rankData"
        :hunter-data="hunterData"
        :loading="playersLoading"
        :rank-finished="rankFinished"
        :hunter-finished="hunterFinished"
        :player-request-code="playerRequestCode"
        @refresh="handlePlayersRefresh"
        @load="loadMorePlayers"
      />
      <MttRewardsTab
        v-else-if="activeTab === 'rewards'"
        :data="detailData"
        :match-id="matchId"
        :reward-data="rewardData"
        :loading="rewardsLoading"
        @refresh="loadRewardsData"
      />
      <MttTablesTab
        v-else-if="activeTab === 'tables'"
        :data="detailData"
        :match-id="matchId"
        :room-list="roomList"
        :loading="tablesLoading"
        :finished="tablesFinished"
        @refresh="loadRoomsData"
        @load="loadRoomsData(false)"
        @enter-table="handleEnterTable"
      />
      <MttBlindsTab v-else-if="activeTab === 'blinds'" :data="detailData" :match-id="matchId" />
    </div>

    <!-- 底部报名按钮 -->
    <div class="detail-footer">
      <PrimaryButton
        glass
        :text="btnConfig.text"
        :disabled="!btnConfig.active || btnLoading"
        @click="handleBtnClick"
      />
    </div>

    <!-- 买入弹窗（报名/重购复用，join-mode 控制费用计算，title 控制标题） -->
    <MttBuyinModal
      v-model:show="showBuyinModal"
      :mtt="detailData?.mtt"
      :mtt-id="matchId"
      :lobby-wallet-club-id="registrationWallet?.lobby_wallet_club_id"
      :join-mode="buyinJoinMode"
      :title="buyinModalTitle"
      @confirm="handleBuyinConfirm"
      @recharge="handleBuyinRecharge"
    />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.filter-bar {
  margin: 0.3rem;
}
.mtt-detail-page {
  position: relative;
  height: 100dvh;
  html[data-channel-package='1'] & {
    height: var(--app-full-height, var(--app-viewport-height, 100dvh));
    min-height: var(--app-full-height, var(--app-viewport-height, 100dvh));
  }
  color: var(--c-text);
  background: url('@/assets/images/main_bg.webp') center / cover no-repeat;
  display: flex;
  flex-direction: column;
  overflow: hidden;

  @include theme-light-own {
    // 上游 theme-light 全局关闭，语义变量在 light 下没有取值，这里页面内自定义。
    --c-text: rgba(0, 0, 0, 1);
    --c-text-muted: rgba(0, 0, 0, 0.62);
    --c-surface: rgba(255, 255, 255, 1);
    --c-divider: rgba(0, 0, 0, 0.12);
    --c-border: rgba(0, 0, 0, 0.18);
    --c-brand: #05c297;
    --c-brand-rgb: 5, 194, 151;

    color: var(--c-text);
    background-image: url('@/assets/images/main_bg_light.webp');

    // HeaderBack 内部写死 color: #fff，继承覆盖不了。
    :deep(.back-trigger),
    :deep(.back-icon) {
      color: var(--c-text);
    }

    :deep(.title) {
      color: var(--c-text);
      text-shadow: none;
    }

    // FilterTabbar：容器转浅色，未选中文字转黑；选中胶囊转为绿色。
    :deep(.filter-tabbar) {
      background: rgba(255, 255, 255, 0.6);
    }

    :deep(.filter-tab__text) {
      color: rgba(0, 0, 0, 0.65);
    }

    :deep(.filter-tabbar--pill .filter-tab__item--active) {
      box-shadow:
        0 0 0.1rem 0.05rem rgba(5, 194, 151, 0.6) inset,
        inset 1px 1px 0px 0px rgba(255, 255, 255, 0.85),
        inset 3px 3px 0px -2px rgba(255, 255, 255, 0.3),
        inset -1px -1px 0px 0px rgba(255, 255, 255, 0.85),
        inset -3px -3px 0px -2px rgba(255, 255, 255, 0.3);

      .inner-content {
        background-color: #05c297;
        box-shadow: 0 0 0.1rem 0.05rem rgba(5, 194, 151, 0.6);
      }
    }

    :deep(.filter-tab__item--active) .filter-tab__text {
      color: #fff;
    }

    // GameTable 是公共组件，其 theme-light 不生效，这里按页面作用域覆盖。
    :deep(.game-table__header-inner) {
      background: #05c297;
      box-shadow: 0 0 0.1rem 0.05rem rgba(5, 194, 151, 0.6);
    }

    :deep(.game-table__row) {
      background: var(--c-surface);
    }

    :deep(.game-table__row--flat) {
      background: none;
      border-bottom-color: rgba(0, 0, 0, 0.11);
    }

    :deep(.game-table__cell-text) {
      color: rgba(0, 0, 0, 0.9);
    }

    :deep(.game-table__summary) {
      background: var(--c-surface);
      color: rgba(0, 0, 0, 0.72);
    }

    :deep(.game-table__finished-text) {
      color: rgba(0, 0, 0, 0.4);
    }

    :deep(.primary-btn--glass) {
      background: rgba(255, 255, 255, 0.8);
      border: 1px solid rgba(0, 0, 0, 0.1);
      box-shadow: 0 4px 12px rgba(0, 0, 0, 0.05);

      .primary-btn__text {
        color: rgba(0, 0, 0, 0.7);
        font-weight: 600;
      }

      &:not(.primary-btn--disabled) {
        background: linear-gradient(135deg, #05c297 0%, #049e7b 100%);
        border: none;
        box-shadow: 0 4px 14px rgba(5, 194, 151, 0.35);

        .primary-btn__text {
          color: #fff;
        }
      }
    }
  }
}

.bg-overlay {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background: none;

  @include theme-light-own {
    background: none;
  }
}

/* ===== 内容滚动区 ===== */
.mtt-detail-content {
  position: relative;
  z-index: 1;
  flex: 1;
  padding: 0 0.3rem 0.4rem;
  overflow-y: auto;
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior-y: contain;
  min-height: 0;
}

/* ===== 底部按钮 ===== */
.detail-footer {
  position: relative;
  z-index: 1;
  padding: 0.2rem 0.54rem 0.4rem;
  flex-shrink: 0;

  :deep(.primary-btn--glass:not(.primary-btn--disabled)) {
    background: rgba(65, 137, 80, 1);
    box-shadow: 0.03rem 0.04rem 0.07rem rgba(0, 0, 0, 0.18);
  }
}
</style>
