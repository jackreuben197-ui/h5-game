<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { postMsgMessageTodoAllInfoApi } from '@/api/msg'
import { postClubFundAuditApi } from '@/api/order'
import { postRoomClubApplyAuditApi, postRoomcenterFriendRoomApplyAuditApi } from '@/api/roomcenter'
import { postOrgClubApproValJoinApi } from '@/api/org'
import { Code, subscribeH5WsCode } from '@/bridge/ws/messageCenter'
import { decodeTodoListNotify } from '@/bridge/ws/todoListNotify'
import type {
  ClubMemberJoinListRecord,
  ClubMemberOrderListOrderInfo,
  MsgMessageTodoAllInfoData,
  MsgMessageTodoAllInfoDataElement,
  MsgMessageTodoAllInfoResponseData,
  UserRoomSitApplyRecordsRecord,
} from '@/api/models/msg'
import { formatDateTime } from '@/utils/time'
import { formatUC } from '@/utils/roomVisibility'
import avatarDefault from '@/assets/images/default_avatar.png'
import iconPeople from '@/assets/icons/icon_people.png'
import iconBalance from '@/assets/icons/icon_credit_chip.png'
import mainBgUrl from '@/assets/images/main_bg.webp'
import mainBgLightUrl from '@/assets/images/main_bg_light.png'
import AppSvgIcon from '@/components/Icon/AppSvgIcon.vue'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { invalidateCreditCache, invalidateUcCache } from '@/utils/messageCenterCache'
import { foregroundRequestOptions, useForegroundRefresh } from '@/session/foregroundSync'
import { t } from '@/i18n'

type TodoSectionType = 'uc' | 'bringIn' | 'joinClub'

interface TodoSection {
  type: TodoSectionType
  title: string
}

const sectionDefs: TodoSection[] = [
  { type: 'uc', title: t('UIUIMSG_PlayerRecharge') },
  { type: 'bringIn', title: t('UIMessage_BuyInApply') },
  { type: 'joinClub', title: t('UIMSG_JoinClub') },
]

const visible = ref(false)
const loading = ref(false)
const data = ref<MsgMessageTodoAllInfoData>({})
const todoCountMap = ref<MsgMessageTodoAllInfoDataElement[]>([])
const gameStore = useGameStore()
const userInfoStore = useUserInfoStore()
let stopTodoWsListener: (() => void) | null = null
let todoRequest: { token: string; task: Promise<void> } | undefined

const watchedTodoTypes = [2, 3, 6] as const
const watchedTodoTypeSet = new Set<number>(watchedTodoTypes)

function parseAllInfoData(
  responseData: MsgMessageTodoAllInfoResponseData | undefined,
): MsgMessageTodoAllInfoData {
  if (!responseData) return {}
  const direct = responseData as MsgMessageTodoAllInfoData
  const nested = (responseData as { data?: MsgMessageTodoAllInfoData }).data
  if (nested && typeof nested === 'object') {
    return nested
  }
  return direct
}

function getList<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : []
}

const ucList = computed<ClubMemberOrderListOrderInfo[]>(() => getList(data.value.user_order_list))
const bringInList = computed<UserRoomSitApplyRecordsRecord[]>(() =>
  getList(data.value.room_bring_in_list),
)
const joinClubList = computed<ClubMemberJoinListRecord[]>(() =>
  getList(data.value.club_user_join_list),
)

const displaySections = computed(() => {
  return sectionDefs.filter((section) => {
    if (section.type === 'uc') return ucList.value.length > 0
    if (section.type === 'bringIn') return bringInList.value.length > 0
    return joinClubList.value.length > 0
  })
})

function normalizeTodoCountMap(source: unknown): MsgMessageTodoAllInfoDataElement[] {
  const mapped = getList<MsgMessageTodoAllInfoDataElement>(source)
  if (!mapped.length) return []

  return mapped
    .map((item) => ({
      type: Number(item.type ?? 0),
      num: Math.max(0, Number(item.num ?? 0)),
    }))
    .filter((item) => watchedTodoTypeSet.has(Number(item.type ?? 0)))
}

function buildFallbackTodoCountMap(): MsgMessageTodoAllInfoDataElement[] {
  return [
    { type: 2, num: ucList.value.length },
    { type: 3, num: joinClubList.value.length },
    { type: 6, num: bringInList.value.length },
  ]
}

function setTodoCountMapFromApi(): void {
  const normalized = normalizeTodoCountMap(data.value.num_map)
  todoCountMap.value = normalized.length ? normalized : buildFallbackTodoCountMap()
}

function updateTodoTypeCount(type: number, num: number): void {
  if (!watchedTodoTypeSet.has(type)) return

  const safeNum = Math.max(0, Number(num || 0))
  const list = [...todoCountMap.value]
  const index = list.findIndex((item) => Number(item.type ?? 0) === type)
  if (index >= 0) {
    list[index] = {
      ...list[index],
      type,
      num: safeNum,
    }
  } else {
    list.push({ type, num: safeNum })
  }
  todoCountMap.value = list
}

const totalCount = computed(() => {
  return todoCountMap.value.reduce((sum, item) => sum + Number(item.num ?? 0), 0)
})

const hasAnyTodo = computed(() => displaySections.value.length > 0)
const shouldShowFloat = computed(() => !!gameStore.sessionToken && totalCount.value > 0)

const pageBackgroundStyle = computed(() => ({
  '--todo-panel-bg-dark': `url(${mainBgUrl})`,
  '--todo-panel-bg-light': `url(${mainBgLightUrl})`,
}))

// 拖动相关状态
const floatPosition = ref({ top: '40%' })
let isDragging = false
let startY = 0
let startTop = 0

function onFloatPointerDown(event: PointerEvent): void {
  isDragging = true
  startY = event.clientY
  const computedTop = floatPosition.value.top
  startTop = parseFloat(computedTop) || 40
  ;(event.currentTarget as HTMLElement)?.setPointerCapture(event.pointerId)
}

function onFloatPointerMove(event: PointerEvent): void {
  if (!isDragging) return
  const deltaY = event.clientY - startY
  const percentageDelta = (deltaY / window.innerHeight) * 100
  const newTop = Math.max(5, Math.min(95, startTop + percentageDelta))
  floatPosition.value = { top: `${newTop}%` }
}

function onFloatPointerUp(): void {
  isDragging = false
}

function formatTime(value: unknown): string {
  return formatDateTime(value, 'YYYY/M/D  HH:mm:ss')
}

function formatUcAmount(value: unknown): string {
  return `+${formatUC(Number(value ?? 0))}`
}

function formatBringInAmount(value: unknown): string {
  return `+${formatUC(Number(value ?? 0))}`
}

function findTodoCount(counts: MsgMessageTodoAllInfoDataElement[], type: number) {
  return counts.find((item) => item.type === type)
}

function fetchTodoAllInfo(silent = false): Promise<void> | undefined {
  const token = gameStore.sessionToken.trim()
  if (!token || !gameStore.isRealUser) return
  if (todoRequest?.token === token) return todoRequest.task

  const countsAtStart = todoCountMap.value
  if (!silent) loading.value = true
  const task = postMsgMessageTodoAllInfoApi(
    { todo_types: [...watchedTodoTypes] },
    { ...(silent ? foregroundRequestOptions : {}), authToken: token },
  ).then((response) => {
    if (todoRequest?.task !== task || token !== gameStore.sessionToken.trim() || response.code !== 0) return
    const beforeCounts = todoCountMap.value
    const beforeUc = ucList.value
    const beforeBringIn = bringInList.value

    data.value = parseAllInfoData(response.data)
    setTodoCountMapFromApi()
    for (const type of watchedTodoTypes) {
      const latestPush = findTodoCount(beforeCounts, type)
      if (latestPush && latestPush !== findTodoCount(countsAtStart, type)) {
        updateTodoTypeCount(type, Number(latestPush.num || 0))
      }
    }

    const countChanged = (type: number) =>
      Number(findTodoCount(beforeCounts, type)?.num || 0) !==
      Number(findTodoCount(todoCountMap.value, type)?.num || 0)
    const ucChanged = beforeUc.map((item) => item.order_no).sort().join(',') !==
      ucList.value.map((item) => item.order_no).sort().join(',')
    if (countChanged(2) || ucChanged) {
      const clubIds = new Set([
        userInfoStore.currentClubId,
        ...beforeUc.map((item) => String(item.club_id || '')),
        ...ucList.value.map((item) => String(item.club_id || '')),
      ])
      for (const clubId of clubIds) {
        if (clubId) void invalidateUcCache(gameStore.loginUserId, clubId)
      }
    }
    if (countChanged(6) || beforeBringIn.map((item) => item.id).sort().join(',') !==
      bringInList.value.map((item) => item.id).sort().join(',')) {
      void invalidateCreditCache(gameStore.loginUserId)
    }
    if (totalCount.value <= 0) visible.value = false
  }).catch(() => {
    // 保留上一次成功快照，网络恢复后可以再次请求。
  }).finally(() => {
    if (todoRequest?.task === task) {
      todoRequest = undefined
      loading.value = false
    }
  })
  todoRequest = { token, task }
  return task
}

useForegroundRefresh(() => fetchTodoAllInfo(true), () => gameStore.isRealUser)

async function auditUc(item: ClubMemberOrderListOrderInfo, pass: boolean): Promise<void> {
  if (!item.order_no) return

  const response = await postClubFundAuditApi({
    order_no: item.order_no,
    audit_type: pass ? 1 : 2,
  })

  if (response.code === 0) {
    // 悬浮窗审核拿不到消息页里已映射好的列表，直接让对应俱乐部的缓存失效即可，
    // 下次打开消息页会重新拉取，不会读到已审核完的旧状态。
    void invalidateUcCache(gameStore.loginUserId, item.club_id)
    await fetchTodoAllInfo()
  }
}

async function auditBringIn(item: UserRoomSitApplyRecordsRecord, pass: boolean): Promise<void> {
  if (!item.id) return
  if (item.club_id === 0) {
    const response = await postRoomcenterFriendRoomApplyAuditApi({
      room_id: item.room_id,
      apply_id: item.id,
      action: pass ? 2 : 3,
    })
    if (response.code === 0) {
      void invalidateCreditCache(gameStore.loginUserId)
      await fetchTodoAllInfo()
    }
    return
  }

  const response = await postRoomClubApplyAuditApi({
    apply_id: item.id,
    audit_op: pass ? 2 : 3,
  })
  if (response.code === 0) {
    void invalidateCreditCache(gameStore.loginUserId)
    await fetchTodoAllInfo()
  }
}

async function auditJoinClub(item: ClubMemberJoinListRecord, pass: boolean): Promise<void> {
  if (!item.id) return

  const response = await postOrgClubApproValJoinApi({
    apply_id: item.id,
    audit_op: pass ? 2 : 3,
  })

  if (response.code === 0) {
    await fetchTodoAllInfo()
  }
}

function openPanel(): void {
  if (!shouldShowFloat.value) return
  void fetchTodoAllInfo()?.finally(() => {
    if (!hasAnyTodo.value) return
    visible.value = true
  })
}

function closePanel(): void {
  visible.value = false
}

watch(
  () => gameStore.sessionToken,
  (token) => {
    todoRequest = undefined
    loading.value = false
    data.value = {}
    todoCountMap.value = []
    visible.value = false
    if (token.trim()) {
      void fetchTodoAllInfo()
    }
  },
)

function initTodoWsListener(): void {
  if (stopTodoWsListener) return

  stopTodoWsListener = subscribeH5WsCode(Code.MSG_S_TODO_LIST, (message) => {
    const payload = decodeTodoListNotify(message.rawBuffer)
    if (!payload) return
    const type = Number(payload.type || 0)
    updateTodoTypeCount(type, Number(payload.num || 0))

    // 推送只带 type/num，不带俱乐部信息：带入/UC 数量变化可能来自其他管理员的审核，
    // 消息页缓存也要跟着失效，避免下次打开先看到一瞬间的过期状态。
    if (type === 2) {
      void invalidateUcCache(gameStore.loginUserId, userInfoStore.currentClubId)
    } else if (type === 6) {
      void invalidateCreditCache(gameStore.loginUserId)
    }

    if (totalCount.value <= 0) {
      visible.value = false
    }
  })
}

onMounted(() => {
  // 随机初始化垂直位置，避免多个悬浮窗重叠
  floatPosition.value = { top: `${30 + Math.random() * 30}%` }

  initTodoWsListener()
  void fetchTodoAllInfo()
})

onBeforeUnmount(() => {
  todoRequest = undefined
  stopTodoWsListener?.()
  stopTodoWsListener = null
})
</script>

<template>
  <div
    v-if="shouldShowFloat"
    class="todo-float-wrap"
    :style="floatPosition"
    @pointerdown="onFloatPointerDown"
    @pointermove="onFloatPointerMove"
    @pointerup="onFloatPointerUp"
    @pointerleave="onFloatPointerUp"
  >
    <button class="todo-float-btn" type="button" @click.stop="openPanel">
      <span class="todo-float-text">{{ t('UIGlobalMessageTodoNotice_Text') }}</span>
      <span v-if="totalCount > 0" class="todo-float-count">{{ totalCount }}</span>
    </button>
  </div>

  <div v-if="visible" class="todo-panel-mask">
    <div class="todo-panel" :style="pageBackgroundStyle">
      <div class="todo-panel-frost"></div>
      <div class="todo-panel-inner">
        <header class="todo-panel-header">
          <button class="back-btn" type="button" aria-label="back" @click="closePanel">‹</button>
          <h2>{{ t('UIMine_MsgSystemContent') }}</h2>
        </header>

        <div class="todo-content">
          <section v-if="ucList.length > 0" class="todo-section">
            <h3>{{ t('UIUIMSG_PlayerRecharge') }}</h3>
            <article
              v-for="item in ucList"
              :key="String(item.order_no ?? item.user_random_id ?? '')"
              class="todo-card"
            >
              <div class="card-top card-top--uc">
                <div class="meta-club">
                  <img :src="item.club_logo ? String(item.club_logo) : avatarDefault" alt="club" />
                  <span>{{ item.club_name || '--' }}</span>
                </div>
                <p class="meta-time">{{ formatTime(item.create_time) }}</p>
              </div>

              <div class="card-main">
                <div class="player-block">
                  <img
                    class="player-avatar"
                    :src="item.avatar ? String(item.avatar) : avatarDefault"
                    alt="avatar"
                  />
                  <div class="player-text">
                    <p class="player-name">{{ item.nickname || '--' }}</p>
                    <p class="player-id">ID: {{ item.user_random_id || '--' }}</p>
                  </div>
                </div>
                <div class="pending-actions">
                  <button
                    class="action-btn action-btn--ok"
                    type="button"
                    @click="auditUc(item, true)"
                  >
                    <AppSvgIcon name="audit-ok" class="action-icon action-icon--ok" />
                  </button>
                  <button
                    class="action-btn action-btn--deny"
                    type="button"
                    @click="auditUc(item, false)"
                  >
                    <AppSvgIcon name="audit-deny" class="action-icon action-icon--deny" />
                  </button>
                </div>
              </div>

              <div class="card-footer">
                <img :src="iconPeople" alt="uc" />
                <p>{{ t('UIPlatformrecharge') }}：{{ formatUcAmount(item.gold_num ?? item.amount) }}</p>
              </div>
            </article>
          </section>

          <section v-if="bringInList.length > 0" class="todo-section">
            <h3>{{ t('UIMessage_BuyInApply') }}</h3>
            <article v-for="item in bringInList" :key="String(item.id ?? '')" class="todo-card">
              <div class="card-top card-top--credit">
                <p class="meta-left">{{ t('adaptation10022') }} ID: {{ item.room_id || '--' }}</p>
                <p class="meta-time">{{ formatTime(item.create_time) }}</p>
                <div class="meta-club">
                  <img
                    v-if="item.sender_icon && item.sender_icon.search('https') > 0"
                    :src="item.sender_icon ? String(item.sender_icon) : avatarDefault"
                    alt="club"
                  />
                  <span>
                    {{
                      item.sender_name === 'FRIEND ROOM' ? item.room_name : item.sender_name || '--'
                    }}
                  </span>
                </div>
              </div>

              <div class="card-main">
                <div class="player-block">
                  <img
                    class="player-avatar"
                    :src="item.avatar ? String(item.avatar) : avatarDefault"
                    alt="avatar"
                  />
                  <div class="player-text">
                    <p class="player-name">{{ item.user_name || '--' }}</p>
                    <p class="player-id">ID: {{ item.user_random_id || '--' }}</p>
                  </div>
                </div>
                <div class="pending-actions">
                  <button
                    class="action-btn action-btn--ok"
                    type="button"
                    @click="auditBringIn(item, true)"
                  >
                    <AppSvgIcon name="audit-ok" class="action-icon action-icon--ok" />
                  </button>
                  <button
                    class="action-btn action-btn--deny"
                    type="button"
                    @click="auditBringIn(item, false)"
                  >
                    <AppSvgIcon name="audit-deny" class="action-icon action-icon--deny" />
                  </button>
                </div>
              </div>

              <div class="card-footer card-footer--credit">
                <img :src="iconBalance" alt="bring in" />
                <p>{{ t('UIMessage_BuyInApply') }}：{{ formatBringInAmount(item.bring_in) }}</p>
              </div>
            </article>
          </section>

          <section v-if="joinClubList.length > 0" class="todo-section">
            <h3>{{ t('UIMSG_JoinClub') }}</h3>
            <article
              v-for="item in joinClubList"
              :key="String(item.id ?? '')"
              class="todo-card todo-card--join"
            >
              <div class="card-main card-main--join">
                <div class="player-block">
                  <img
                    class="player-avatar"
                    :src="item.avatar ? String(item.avatar) : avatarDefault"
                    alt="avatar"
                  />
                  <div class="player-text">
                    <p class="player-name">{{ item.nickname || '--' }}</p>
                    <p class="player-id">ID: {{ item.user_random_id || '--' }}</p>
                  </div>
                </div>
                <div class="pending-actions">
                  <button
                    class="action-btn action-btn--ok"
                    type="button"
                    @click="auditJoinClub(item, true)"
                  >
                    <AppSvgIcon name="audit-ok" class="action-icon action-icon--ok" />
                  </button>
                  <button
                    class="action-btn action-btn--deny"
                    type="button"
                    @click="auditJoinClub(item, false)"
                  >
                    <AppSvgIcon name="audit-deny" class="action-icon action-icon--deny" />
                  </button>
                </div>
              </div>

              <div class="join-divider"></div>

              <div class="join-footer">
                <div class="meta-club">
                  <img :src="item.logo ? String(item.logo) : avatarDefault" alt="club" />
                  <span>{{ item.club_name || '--' }}</span>
                </div>
                <p class="meta-time">{{ formatTime(item.create_time) }}</p>
              </div>
            </article>
          </section>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.todo-float-wrap {
  position: fixed;
  right: -0.01rem;
  top: 40%;
  z-index: 120;
  touch-action: none;
  transition: top 0.15s ease-out;
}

.todo-float-btn {
  min-width: 2.2rem;
  height: 0.9rem;
  border: 0;
  border-radius: 0.45rem 0 0 0.45rem;
  padding: 0 0.35rem 0 0.45rem;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(
    148deg,
    rgba(var(--c-brand-rgb), 0.59) 7.5%,
    rgba(2, 122, 92, 0.59) 71.9%
  );
  color: #fff;
  position: relative;
  box-shadow: 0 0.08rem 0.24rem rgba(0, 0, 0, 0.28);

  @include theme-light {
    background: linear-gradient(148deg, rgba(5, 231, 174, 0.59) 7.5%, rgba(2, 122, 92, 0.59) 71.9%);
  }
}

.todo-float-text {
  font-size: 0.346rem;
  line-height: 1;
}

.todo-float-count {
  min-width: 0.42rem;
  height: 0.42rem;
  border-radius: 0.22rem;
  background: #ff132b;
  color: #fff;
  font-size: 0.28rem;
  line-height: 0.42rem;
  text-align: center;
  padding: 0 0.08rem;
  position: absolute;
  left: 0.04rem;
  top: -0.16rem;
}

.todo-panel-mask {
  position: fixed;
  inset: 0;
  z-index: 121;
}

.todo-panel {
  position: relative;
  width: 100%;
  height: 100dvh;
  overflow: hidden;
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
  background-color: var(--c-page);
  background-image: var(--todo-panel-bg-dark);

  @include theme-light {
    background-image: var(--todo-panel-bg-light);
  }
}

.todo-panel-frost {
  position: absolute;
  inset: 0;
  background: rgba(0, 0, 0, 0.2);
  backdrop-filter: blur(0.98rem);
  mix-blend-mode: luminosity;

  @include theme-light {
    background: transparent;
    backdrop-filter: none;
    mix-blend-mode: normal;
  }
}

.todo-panel-inner {
  position: relative;
  z-index: 1;
  height: 100%;
  display: flex;
  flex-direction: column;
}

.todo-panel-header {
  height: calc(env(safe-area-inset-top) + 1.46rem);
  padding: calc(env(safe-area-inset-top) + 0.34rem) 0.46rem 0.26rem;
  display: flex;
  align-items: center;
  gap: 0.12rem;

  h2 {
    margin: 0;
    color: #fff;
    font-size: 0.65rem;
    font-weight: 500;
    line-height: 1.2;

    @include theme-light {
      color: #000;
    }
  }
}

.back-btn {
  width: 0.7rem;
  height: 0.7rem;
  border: 0;
  background: transparent;
  color: #fff;
  font-size: 0.8rem;
  line-height: 1;
  padding: 0;

  @include theme-light {
    color: #000;
  }
}

.todo-content {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  -webkit-overflow-scrolling: touch;
  padding: 0.4rem 0.46rem calc(env(safe-area-inset-bottom) + 0.6rem);
  display: flex;
  flex-direction: column;
  gap: 0.46rem;
}

.todo-section {
  display: flex;
  flex-direction: column;
  gap: 0.24rem;

  h3 {
    margin: 0;
    font-size: 0.41rem;
    line-height: 1.4;
    color: #fff;
    font-weight: 500;

    @include theme-light {
      color: #000;
    }
  }
}

.todo-card {
  border-radius: 0.74rem;
  background: rgba(0, 0, 0, 0.2);
  backdrop-filter: blur(0.1rem);
  padding: 0.32rem 0.3rem;
  display: flex;
  flex-direction: column;
  gap: 0.28rem;

  @include theme-light {
    background: #fff;
    backdrop-filter: none;
  }
}

.card-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.12rem;
}

.card-top--credit {
  .meta-time {
    flex: 1;
    text-align: center;
  }
}

.meta-left,
.meta-time,
.meta-club span {
  margin: 0;
  font-size: 0.27rem;
  line-height: 1.4;
  color: #f3f3f3;

  @include theme-light {
    color: #000;
  }
}

.meta-club {
  display: inline-flex;
  align-items: center;
  gap: 0.11rem;

  img {
    width: 0.48rem;
    height: 0.48rem;
    border-radius: 50%;
    object-fit: cover;
  }
}

.card-main {
  border-radius: 4.23rem;
  min-height: 1.5rem;
  background: rgba(255, 255, 255, 0.14);
  padding-right: 0.28rem;
  display: flex;
  align-items: center;
  justify-content: space-between;

  @include theme-light {
    background: rgba(208, 208, 208, 0.66);
  }
}

.card-main--join {
  border-radius: 0;
  min-height: 1.58rem;
  background: transparent;
  padding-right: 0;

  @include theme-light {
    background: transparent;
  }
}

.card-main--join .action-btn {
  @include theme-light {
    background: rgba(208, 208, 208, 0.66);
  }
}

.player-block {
  display: inline-flex;
  align-items: center;
  gap: 0.21rem;
}

.player-avatar {
  width: 1.49rem;
  height: 1.5rem;
  border-radius: 50%;
  object-fit: cover;
}

.player-text {
  display: flex;
  flex-direction: column;
}

.player-name {
  margin: 0;
  font-size: 0.44rem;
  line-height: 1.1;
  color: #f3f3f3;

  @include theme-light {
    color: #000;
  }
}

.player-id {
  margin: 0.08rem 0 0;
  font-size: 0.304rem;
  line-height: 1;
  color: rgba(243, 243, 243, 0.5);

  @include theme-light {
    color: rgba(0, 0, 0, 0.5);
  }
}

.pending-actions {
  display: inline-flex;
  align-items: center;
  gap: 0.34rem;
}

.action-btn {
  width: 0.97rem;
  height: 0.97rem;
  border-radius: 50%;
  border: 0.013rem solid #fff;
  background: rgba(255, 255, 255, 0.2);
  color: #f3f3f3;
  font-size: 0.52rem;
  line-height: 1;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;

  @include theme-light {
    border-color: rgba(0, 0, 0, 0.08);
    background: #fff;
  }
}

.action-btn--ok {
  color: #fff;

  @include theme-light {
    color: #000;
  }
}

.action-btn--deny {
  color: #ef2846;
}

.action-icon {
  display: block;
  flex: none;
}

.action-icon--ok {
  width: 0.613rem;
  height: 0.613rem;
}

.action-icon--deny {
  width: 0.88rem;
  height: 0.88rem;
}

.card-footer {
  display: inline-flex;
  align-items: center;
  gap: 0.26rem;
  padding-left: 0.35rem;

  img {
    width: 0.72rem;
    height: 0.72rem;
  }

  p {
    margin: 0;
    font-size: 0.355rem;
    line-height: 1.2;
    color: #f9f9f9;

    @include theme-light {
      color: #000;
    }
  }
}

.card-footer--credit {
  img {
    width: 0.33rem;
    height: 0.33rem;
  }
}

.todo-card--join {
  gap: 0.2rem;
}

.join-divider {
  width: 100%;
  height: 0.013rem;
  background: rgba(255, 255, 255, 0.25);

  @include theme-light {
    background: rgba(0, 0, 0, 0.16);
  }
}

.join-footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
</style>
