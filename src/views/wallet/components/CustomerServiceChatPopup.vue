<script setup lang="ts">
import { ref, onMounted, onUnmounted, nextTick, computed } from 'vue'
import { postChatSupportMessageListApi, postChatSupportMessageSendApi } from '@/api/chat'
import { t } from '@/i18n'
import { postClubFundOrderListApi } from '@/api/order'
import { postImossGameClientUploadImageApi } from '@/api/imoss'
import type { ChatSupportMessageListChatData } from '@/api/models/chat'
import { useUserInfoStore } from '@/stores/userInfo'
import { useAppConfigStore } from '@/stores/appConfig'
import { md5 } from 'js-md5'
import { showFailToast } from 'vant'
import customerServiceIcon from '@/assets/icons/customerserviceicon.png'
import micIcon from '@/assets/icons/wallet/ic_microphone_chat.png'
import sendIcon from '@/assets/icons/wallet/ic_send_chat.png'
import addIcon from '@/assets/icons/wallet/ic_add_chat.png'
import closeIcon from '@/assets/icons/wallet/ic_close_chat.png'

const props = withDefaults(
  defineProps<{
    tribeId: number
    supportUserId: number
    orderData?: any
    /** 多笔订单（充值+提现）一起展示；优先于 orderData */
    orders?: any[]
    /** 区分充值/提现，决定交易气泡的文案 */
    orderType?: 'recharge' | 'withdraw'
    /** 撮合聊天频道所属 club_id（联盟级频道为 0），优先于 currentClub */
    clubId?: number
    orderClubId?: number
    orderClub?: { club_name?: string; logo?: string }
  }>(),
  {
    orderType: 'recharge',
  },
)

const emit = defineEmits<{
  close: []
}>()

const userInfoStore = useUserInfoStore()
const appConfigStore = useAppConfigStore()

interface ImGameConfig {
  oss_key: string
  url: string
}

const imGameConfig = computed<ImGameConfig | null>(() => {
  const raw = appConfigStore.globalConfig?.im_game_config
  if (typeof raw !== 'string' || !raw.trim()) return null

  try {
    const parsed = JSON.parse(raw) as { oss_key?: unknown; url?: unknown }
    const ossKey = typeof parsed.oss_key === 'string' ? parsed.oss_key.trim() : ''
    const url = typeof parsed.url === 'string' ? parsed.url.trim() : ''
    return { oss_key: ossKey, url }
  } catch {
    return null
  }
})

async function resolveUploadRuntime() {
  const config = imGameConfig.value
  return {
    oss_key: config?.oss_key || '',
    base_url: config?.url || '',
  }
}

function getResponseCode(response: Record<string, unknown> | null | undefined): number {
  if (!response) return -1
  if (Number.isFinite(Number(response.code))) return Number(response.code)
  if (Number.isFinite(Number(response.status))) return Number(response.status)
  return -1
}

function pickFileUrl(rawData: unknown): string {
  if (!rawData || typeof rawData !== 'object') return ''
  const data = rawData as Record<string, unknown>
  const candidates = ['fileUrl', 'url', 'file_url']
  for (const key of candidates) {
    const value = data[key]
    if (typeof value === 'string' && value.trim()) return value.trim()
  }
  return ''
}

const chatClubId = computed<number | undefined>(() =>
  props.clubId != null
    ? props.clubId
    : userInfoStore.currentClub?.club_id != null
      ? Number(userInfoStore.currentClub.club_id)
      : undefined,
)

// 充值用 充值/付款 文案；提现用 提现/收款 文案。
function labelsFor(orderType?: string) {
  return orderType === 'withdraw'
    ? {
        user: t('UIRechargeUCChatRecord3'),
        coin: t('Wallet_OrderAmountWithdraw'),
        amount: t('UITribeRechargeUSDTRecord_WithdrawGold'),
        payType: t('UIRechargeUCChatRecord4'),
      }
    : {
        user: t('UIRechargeUCChatRecord1'),
        coin: t('UIWallet_Text5'),
        amount: t('UIWallet_Text6'),
        payType: t('UIWallet_Text7'),
      }
}

const orderList = computed<any[]>(() => {
  const list = props.orders?.length
    ? [...props.orders]
    : props.orderData
      ? [{ ...props.orderData, orderType: props.orderType }]
      : []
  // 从旧到新排序（旧的在上，新的在下，与聊天顺序一致）。
  return list.sort((a, b) => {
    const ta = parseOrderTime(a.create_time || a.order?.create_time)?.getTime() ?? 0
    const tb = parseOrderTime(b.create_time || b.order?.create_time)?.getTime() ?? 0
    return ta - tb
  })
})
const messages = ref<ChatSupportMessageListChatData[]>([])

interface ChatTransaction {
  user_info?: string
  amount?: number | string
  pay_price?: number | string
  type_name?: string
  order_no?: string
  timestamp?: number | string
}
type ChatMessageItem = ChatSupportMessageListChatData & { transaction?: ChatTransaction }

// 渲染用的消息流：解析 msg_type=6 的交易订单（extra 为订单 json），
// 并过滤掉已经在顶部作为“进行中”订单展示的同 order_no，避免重复。
const chatMessages = computed<ChatMessageItem[]>(() => {
  return messages.value
    .map((msg): ChatMessageItem => {
      if (msg.msg_type === 6) {
        let transaction: ChatTransaction = {}
        try {
          transaction = msg.extra ? JSON.parse(msg.extra) : {}
        } catch {
          transaction = {}
        }
        return { ...msg, transaction }
      }
      return msg
    })
    .filter((msg) => !(msg.msg_type === 1 && msg.text?.trim() === '失败'))
})

type TimelineItem =
  | { kind: 'order'; od: any; t: number }
  | { kind: 'msg'; msg: ChatMessageItem; t: number }

const historyOrderNos = computed<Set<string>>(() => {
  const s = new Set<string>()
  messages.value.forEach((m) => {
    if (m.msg_type === 6 && m.extra) {
      try {
        const no = JSON.parse(m.extra)?.order_no
        if (no) s.add(String(no))
      } catch {
        /* ignore */
      }
    }
  })
  return s
})

const timeline = computed<TimelineItem[]>(() => {
  const items: TimelineItem[] = []

  chatMessages.value.forEach((msg) => {
    items.push({ kind: 'msg', msg, t: toMs(msg.local_time || msg.time_token) ?? 0 })
  })

  orderList.value.forEach((od) => {
    const no = od.order_no || od.order?.order_no
    if (no && historyOrderNos.value.has(String(no))) return
    const t = parseOrderTime(od.create_time || od.order?.create_time)?.getTime() ?? Date.now()
    items.push({ kind: 'order', od, t })
  })

  return items.sort((a, b) => a.t - b.t)
})

function txLabels(msg: { sub_type?: number }) {
  return labelsFor(msg.sub_type === 2 ? 'withdraw' : 'recharge')
}
const inputText = ref('')
const orderStatus = ref<number>(1)
const messageContainer = ref<HTMLElement | null>(null)
const fileInput = ref<HTMLInputElement | null>(null)
let pollTimer: number | null = null
let statusTimer: number | null = null
let isInitialLoad = true

const isApproved = computed(() => orderStatus.value === 2)

const headerClub = computed(
  () =>
    props.orderClub ??
    userInfoStore.clubList.find((club) => Number(club.club_id) === props.orderClubId) ??
    userInfoStore.currentClub ??
    userInfoStore.clubList[0],
)

const clubName = computed(() => headerClub.value?.club_name || '')

const clubAvatar = computed(() => headerClub.value?.logo || customerServiceIcon)

async function checkOrderStatus() {
  const clubId = props.orderClubId ?? chatClubId.value
  const firstOrder = orderList.value[0]
  if (!firstOrder) {
    if (statusTimer) {
      clearInterval(statusTimer)
      statusTimer = null
    }
    return
  }
  const orderNo = firstOrder.order?.order_no || firstOrder.order_no

  try {
    const res = await postClubFundOrderListApi(
      {
        order_no: orderNo,
        my_order: true,
        limit: 1,
      },
      clubId,
    )

    if (res.code === 0 && res.data?.list?.length) {
      const order = res.data.list[0]
      orderStatus.value = order.status || 1
      if (orderStatus.value !== 1 && statusTimer) {
        clearInterval(statusTimer)
        statusTimer = null
      }
    }
  } catch (e) {
    console.error('Failed to check order status', e)
  }
}

async function loadMessages() {
  try {
    const res = await postChatSupportMessageListApi({
      tribe_id: props.tribeId,
      club_id: chatClubId.value,
      to_user_id: props.supportUserId,
      im_service_type: 4,
      limit: 50,
      set_read: true,
    })
    if (res.code === 0 && res.data?.list) {
      const newList = res.data.list.reverse()
      if (
        newList.length !== messages.value.length ||
        (newList.length > 0 &&
          newList[newList.length - 1].time_token !==
            messages.value[messages.value.length - 1]?.time_token)
      ) {
        // Only stick to bottom on the first load or when the user is already
        // near the bottom — don't yank them down while they scroll history.
        const stick = isInitialLoad || isNearBottom()
        messages.value = newList
        if (stick) scrollToBottom()
        isInitialLoad = false
      }
    }
  } catch (e) {
    console.error('Failed to load messages', e)
  }
}

async function sendMessage() {
  if (!inputText.value.trim()) return

  const text = inputText.value
  inputText.value = ''

  try {
    const res = await postChatSupportMessageSendApi({
      tribe_id: props.tribeId,
      club_id: chatClubId.value,
      to_user_id: props.supportUserId,
      im_service_type: 4,
      msg_type: 1,
      text: text,
    })
    if (res.code === 0) {
      await loadMessages()
      scrollToBottom()
    }
  } catch (e) {
    console.error('Failed to send message', e)
  }
}

async function onImageUpload(e: Event) {
  const file = (e.target as HTMLInputElement).files?.[0]
  if (!file) return

  try {
    const runtime = await resolveUploadRuntime()
    if (!runtime) return

    const formData = new FormData()
    formData.append('file', file)
    formData.append('fileType', '1')
    formData.append('check_code', md5(await file.arrayBuffer()))

    const uploadResponse = await postImossGameClientUploadImageApi(
      formData as unknown as Parameters<typeof postImossGameClientUploadImageApi>[0],
      runtime,
    )
    if (
      getResponseCode(uploadResponse as unknown as Record<string, unknown>) !== 0 ||
      !uploadResponse.data
    ) {
      showFailToast(uploadResponse.message || t('UIGlobalCustomerServiceChat_Fail2'))
      return
    }

    const url = pickFileUrl(uploadResponse.data)
    if (!url) return

    await postChatSupportMessageSendApi({
      tribe_id: props.tribeId,
      club_id: chatClubId.value,
      to_user_id: props.supportUserId,
      im_service_type: 4,
      msg_type: 2,
      url: url,
    })
    await loadMessages()
    scrollToBottom()
  } catch (err) {
    console.error('Image upload failed', err)
  }
}

function openUrl(url?: string) {
  if (url) window.open(url, '_blank')
}

function triggerUpload() {
  fileInput.value?.click()
}

function isNearBottom(threshold = 80) {
  const el = messageContainer.value
  if (!el) return true
  return el.scrollHeight - el.scrollTop - el.clientHeight < threshold
}

function handleInputEvent() {
  if (window.scrollX !== 0 || window.scrollY !== 0) {
    window.scrollTo(0, 0)
  }
}

function scrollToBottom() {
  handleInputEvent()
  nextTick(() => {
    if (messageContainer.value) {
      messageContainer.value.scrollTop = messageContainer.value.scrollHeight
    }
  })
}

function toMs(raw?: number): number | null {
  const n = Number(raw)
  if (!raw || Number.isNaN(n)) return null
  if (n >= 1e15) return Math.floor(n / 1e7) * 1000
  if (n >= 1e12) return n
  return n * 1000
}

function formatTime(timestamp?: number) {
  const ms = toMs(timestamp)
  if (ms == null) return ''
  const date = new Date(ms)
  if (Number.isNaN(date.getTime())) return ''
  return `${date.getHours().toString().padStart(2, '0')}:${date.getMinutes().toString().padStart(2, '0')}`
}

function parseOrderTime(raw?: unknown): Date | null {
  if (raw == null || raw === '') return null
  if (typeof raw === 'number') return new Date(raw < 1e12 ? raw * 1000 : raw)
  const s = String(raw).trim()
  if (/^\d+$/.test(s)) {
    const n = Number(s)
    return new Date(n < 1e12 ? n * 1000 : n)
  }
  const d = new Date(s.replace(' ', 'T'))
  return Number.isNaN(d.getTime()) ? null : d
}

function orderTimeText(raw?: unknown) {
  const d = parseOrderTime(raw)
  return d ? d.toLocaleString() : ''
}

function orderClockText(raw?: unknown) {
  const d = parseOrderTime(raw)
  if (!d) return ''
  return `${d.getHours().toString().padStart(2, '0')}:${d.getMinutes().toString().padStart(2, '0')}`
}

onMounted(() => {
  loadMessages()
  checkOrderStatus()
  pollTimer = window.setInterval(loadMessages, 5000)
  // 轮询订单状态：一旦不再是 pending(1)，checkOrderStatus 内部会自行停止
  statusTimer = window.setInterval(checkOrderStatus, 10000)
})

onUnmounted(() => {
  if (pollTimer) clearInterval(pollTimer)
  if (statusTimer) clearInterval(statusTimer)
})
</script>

<template>
  <Teleport to="body">
    <div class="chat-overlay">
      <div class="chat-container">
        <!-- Top Visual Header -->
        <div class="visual-header" @click="emit('close')"></div>

        <div class="chat-main-body">
          <!-- Floating Agent Card -->
          <div class="agent-floating-card">
            <div class="agent-info">
              <div class="agent-avatar-wrap">
                <!-- Figma SVG Ring -->
                <svg
                  class="avatar-ring"
                  width="61"
                  height="61"
                  viewBox="0 0 57 57"
                  fill="none"
                  xmlns="http://www.w3.org/2000/svg"
                >
                  <foreignObject x="-4.4941" y="-4.4941" width="65.381" height="65.3813">
                    <div
                      xmlns="http://www.w3.org/1999/xhtml"
                      style="backdrop-filter: blur(2.25px); height: 100%; width: 100%"
                    ></div>
                  </foreignObject>
                  <path
                    d="M28.196 0.150391C43.6857 0.150391 56.2427 12.7067 56.2429 28.1963C56.2429 43.686 43.6858 56.2432 28.196 56.2432C12.7065 56.243 0.150146 43.6859 0.150146 28.1963C0.150328 12.7068 12.7066 0.150572 28.196 0.150391ZM28.196 3.3291C14.4625 3.32928 3.32904 14.4627 3.32886 28.1963C3.32886 41.93 14.4623 53.0643 28.196 53.0645C41.9299 53.0645 53.0642 41.9301 53.0642 28.1963C53.064 14.4626 41.9298 3.3291 28.196 3.3291Z"
                    fill="currentColor"
                    fill-opacity="0.83"
                  />
                </svg>
                <img :src="clubAvatar" alt="agent" class="agent-avatar" />
              </div>
              <span class="agent-name">{{ clubName }}</span>
            </div>
          </div>

          <!-- Messages Area -->
          <div ref="messageContainer" class="messages-wrap">
            <div class="messages-inner">
              <template v-for="(item, idx) in timeline" :key="idx">
                <div v-if="item.kind === 'order'" class="message-row message-row--self">
                  <div class="bubble-wrapper">
                    <div class="transaction-bubble">
                      <div class="bubble-content">
                        <p>
                          {{ labelsFor(item.od.orderType).user }}：{{
                            userInfoStore.userInfo?.user.nickname
                          }}
                          / ID：{{ userInfoStore.userInfo?.user.un_id }}
                        </p>
                        <p>
                          {{ labelsFor(item.od.orderType).coin }}：{{
                            (item.od.gold_num || item.od.order?.gold_num || 0) / 100
                          }}
                        </p>
                        <p>
                          {{ labelsFor(item.od.orderType).amount }}：{{
                            item.od.pay_price ||
                            item.od.order?.pay_price ||
                            item.od.order?.amount ||
                            item.od.amount ||
                            0
                          }}
                        </p>
                        <p>
                          {{ labelsFor(item.od.orderType).payType }}：{{
                            item.od.usdt_address?.name ||
                            item.od.pay_type_name ||
                            t('UIWallet_Text3')
                          }}
                        </p>
                        <p>
                          {{ t('UIWallet_Text8') }}：{{
                            item.od.order_no || item.od.order?.order_no
                          }}
                        </p>
                        <p>
                          {{ t('UIWallet_Text9') }}：{{
                            orderTimeText(item.od.create_time || item.od.order?.create_time)
                          }}
                        </p>
                      </div>
                    </div>
                    <div class="bubble-footer">
                      <span>{{
                        orderClockText(item.od.create_time || item.od.order?.create_time)
                      }}</span>
                      <svg width="7.226" height="7.226" viewBox="0 0 8 8" fill="none">
                        <ellipse
                          cx="2.93052"
                          cy="2.91963"
                          rx="2.38865"
                          ry="2.42647"
                          stroke="var(--c-brand)"
                          stroke-width="0.955458"
                        />
                        <path
                          d="M4.63672 4.65283L6.68413 6.73266"
                          stroke="var(--c-brand)"
                          stroke-width="0.955458"
                          stroke-linecap="round"
                        />
                      </svg>
                      <span class="sender-name">{{ userInfoStore.userInfo?.user.nickname }}</span>
                    </div>
                  </div>
                </div>

                <div
                  v-else
                  class="message-row"
                  :class="{ 'message-row--self': item.msg.user_send || item.msg.msg_type === 6 }"
                >
                  <div
                    class="bubble-wrapper"
                    :class="{ 'bubble-wrapper--self': item.msg.user_send }"
                  >
                    <div v-if="item.msg.msg_type === 6" class="transaction-bubble">
                      <div class="bubble-content">
                        <p>
                          {{ txLabels(item.msg).user }}：{{
                            item.msg.transaction?.user_info ||
                            `${userInfoStore.userInfo?.user.nickname} / ID：${userInfoStore.userInfo?.user.un_id}`
                          }}
                        </p>
                        <p>
                          {{ txLabels(item.msg).coin }}：{{ item.msg.transaction?.amount || 0 }}
                        </p>
                        <p>
                          {{ txLabels(item.msg).amount }}：{{
                            item.msg.transaction?.pay_price || 0
                          }}
                        </p>
                        <p>
                          {{ txLabels(item.msg).payType }}：{{
                            item.msg.transaction?.type_name || '客服撮合'
                          }}
                        </p>
                        <p>{{ t('UIWallet_Text8') }}：{{ item.msg.transaction?.order_no }}</p>
                        <p>
                          {{ t('UIWallet_Text9') }}：{{
                            orderTimeText(item.msg.transaction?.timestamp)
                          }}
                        </p>
                      </div>
                    </div>
                    <div
                      v-else-if="item.msg.msg_type === 1"
                      class="text-bubble"
                      :class="{ 'text-bubble--self': item.msg.user_send }"
                    >
                      {{ item.msg.text }}
                    </div>
                    <div
                      v-else-if="item.msg.msg_type === 2"
                      class="image-bubble"
                      :class="{ 'image-bubble--self': item.msg.user_send }"
                    >
                      <img :src="item.msg.url" alt="image" @click="openUrl(item.msg.url)" />
                    </div>

                    <div class="bubble-footer">
                      <span>{{ formatTime(item.msg.local_time || item.msg.time_token) }}</span>
                      <template v-if="item.msg.user_send || item.msg.msg_type === 6">
                        <svg width="7.226" height="7.226" viewBox="0 0 8 8" fill="none">
                          <ellipse
                            cx="2.93052"
                            cy="2.91963"
                            rx="2.38865"
                            ry="2.42647"
                            stroke="#05c297"
                            stroke-width="0.955458"
                          />
                          <path
                            d="M4.63672 4.65283L6.68413 6.73266"
                            stroke="#05c297"
                            stroke-width="0.955458"
                            stroke-linecap="round"
                          />
                        </svg>
                        <span class="sender-name">{{ userInfoStore.userInfo?.user.nickname }}</span>
                      </template>
                      <template v-else>
                        <span class="sender-name">客服</span>
                      </template>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </div>

          <!-- Bottom Navigation -->
          <div class="bottom-nav">
            <button class="nav-icon-btn mic-btn">
              <img :src="micIcon" alt="mic" />
            </button>

            <div class="input-bar-wrap">
              <input
                v-model="inputText"
                type="text"
                :placeholder="t('UIWallet_Text10') + '...'"
                @focus="scrollToBottom"
                @input="handleInputEvent"
                @keyup="handleInputEvent"
                @keyup.enter="sendMessage"
              />
            </div>

            <button class="send-action-btn" @click="sendMessage">
              <img :src="sendIcon" alt="send" />
            </button>

            <button class="plus-btn" @click="triggerUpload">
              <img :src="addIcon" alt="add" />
            </button>

            <button class="close-chat-btn" @click="emit('close')">
              <img :src="closeIcon" alt="close" />
            </button>

            <input ref="fileInput" type="file" hidden accept="image/*" @change="onImageUpload" />
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.chat-overlay {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  bottom: var(--app-keyboard-inset, 0px);
  z-index: 200;
  display: flex;
  flex-direction: column;
  transition: bottom 0.1s ease-out;
  overflow: hidden;
  // background-image: url('@/assets/images/main_bg.webp');

  // Как у модалки логина: затемнённая подложка, поверх неё — стекло панели чата.
  @include theme-light-own {
    background-color: rgba(12, 12, 12, 0.6);
    backdrop-filter: blur(8px);
    -webkit-backdrop-filter: blur(8px);
  }
}

.chat-container {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
  z-index: 1;
  overflow: hidden;
}

.visual-header {
  height: 30vh;
  min-height: 60px;
  flex-shrink: 1;
  position: relative;
  transition:
    height 0.2s ease,
    min-height 0.2s ease;
}

:root[data-keyboard-open='1'] .visual-header,
html[data-keyboard-open='1'] .visual-header {
  height: 0 !important;
  min-height: 0 !important;
}

.chat-main-body {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  position: relative;
  z-index: 1;
  border: 0.02rem solid rgba(249, 249, 249, 0.14);
  border-top-left-radius: 0.8rem;
  border-top-right-radius: 0.8rem;
  box-shadow: 3.4px 4.3px 6.8px rgba(0, 0, 0, 0.25);
  overflow: hidden;
  background-image: url('@/assets/images/wallet/bg_sharp.webp');

  // Светлая тема: то же стекло, что и у модалки логина (light-panel).
  @include theme-light-own {
    @include light-panel($radius: 0.8rem 0.8rem 0 0);

    background-color: transparent;
    background-image: none !important;
  }
}

.chat-main-body::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: rgba(23, 23, 23, 0.5);
  backdrop-filter: blur(8.5px);
  -webkit-backdrop-filter: blur(8.5px);
  pointer-events: none;
  z-index: 1;
}

.chat-main-body::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 0.0255rem;
  background: linear-gradient(
    180deg,
    rgba(242, 242, 242, 0.4) 0%,
    rgba(255, 255, 255, 0) 50%,
    rgba(255, 255, 255, 0.5) 100%
  );
  -webkit-mask:
    linear-gradient(#fff 0 0) content-box,
    linear-gradient(#fff 0 0);
  mask:
    linear-gradient(#fff 0 0) content-box,
    linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  pointer-events: none;
  z-index: 4;
}

.agent-floating-card,
.messages-wrap,
.bottom-nav {
  position: relative;
  z-index: 3;
}

.agent-floating-card {
  position: absolute;
  top: 20px;
  left: 20px;
  right: 20px;
  height: auto;
  z-index: 10;
  border: 0.02rem solid rgba(249, 249, 249, 0.14);
  border-radius: 32px;
  box-shadow: 3.4px 4.3px 6.8px rgba(0, 0, 0, 0.25);
  padding: 8.4px 22px;
  display: flex;
  align-items: flex-start;
  gap: 15px;
  overflow: hidden;
}

.agent-floating-card::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: rgba(255, 255, 255, 0.03);
  backdrop-filter: blur(8.5px);
  -webkit-backdrop-filter: blur(8.5px);
  pointer-events: none;
  z-index: 0;
}

.agent-floating-card::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 0.0255rem;
  background: linear-gradient(
    180deg,
    rgba(242, 242, 242, 0.4) 0%,
    rgba(255, 255, 255, 0) 50%,
    rgba(255, 255, 255, 0.5) 100%
  );
  -webkit-mask:
    linear-gradient(#fff 0 0) content-box,
    linear-gradient(#fff 0 0);
  mask:
    linear-gradient(#fff 0 0) content-box,
    linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  pointer-events: none;
  z-index: 2;
}

.agent-floating-card > * {
  position: relative;
  z-index: 1;
}

.agent-info {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 4.8px;
}

.agent-avatar-wrap {
  position: relative;
  width: 36.6px;
  height: 36.6px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.avatar-ring {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 36.6px;
  height: 36.6px;
  pointer-events: none;
  color: rgba(255, 255, 255, 0.83);
}

.agent-avatar {
  width: 33px;
  height: 33px;
  border-radius: 50%;
  object-fit: cover;
  z-index: 1;
}

.agent-name {
  position: relative;
  display: flex;
  padding: 3.236px 2.516px;
  flex-direction: column;
  align-items: center;
  gap: 1.618px;
  border: 0.02rem solid rgba(249, 249, 249, 0.1);
  border-radius: 4.406px;
  background: rgba(170, 170, 170, 0.1);
  backdrop-filter: blur(18.5px);
  -webkit-backdrop-filter: blur(18.5px);
  color: #fff;
  font-size: 6.6px;
  font-weight: 500;
  margin-top: -0.24rem;
  white-space: nowrap;
}

.messages-wrap {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  -webkit-overflow-scrolling: touch;
  overscroll-behavior: contain;
  padding: 100px 20px 20px;
  display: flex;
  flex-direction: column;
}

.messages-inner {
  display: flex;
  flex-direction: column;
  margin-top: auto;
  gap: 20px;
}

.message-row {
  display: flex;
  width: 100%;
}

.message-row--self {
  justify-content: flex-end;
}

.bubble-wrapper {
  display: flex;
  flex-direction: column;
  max-width: 85%;
  width: fit-content;
  gap: 4px;
}

.bubble-wrapper--self {
  align-items: flex-end;
}

.transaction-bubble {
  display: flex;
  flex-direction: column;
  padding: 8.53px 14.622px;
  justify-content: center;
  align-items: flex-start;
  gap: 6.093px;
  border-radius: 23.457px;
  background: #1f9816;
  color: #f9f9f9;
}

.bubble-content p {
  margin: 0;
  color: #f9f9f9;
  font-feature-settings:
    'liga' off,
    'clig' off;
  font-family: 'HONOR Sans CN';
  font-size: 11.576px;
  font-style: normal;
  font-weight: 400;
  line-height: 140%;
  letter-spacing: 0.232px;
}

.bubble-footer {
  margin-top: 8px;
  display: flex;
  justify-content: flex-end;
  align-items: center;
  gap: 4px;
  color: #f9f9f9;
  font-family: 'HONOR Sans CN';
  font-size: 9.748px;
  font-weight: 400;
  line-height: 100%;
  letter-spacing: 0.195px;
}

.sender-name {
  font-weight: 600;
}

.text-bubble {
  width: fit-content;
  max-width: 100%;
  box-sizing: border-box;
  background: rgba(0, 0, 0, 0.2);
  border-radius: 20px 20px 20px 4px;
  padding: 6px 12px;
  color: #fff;
  font-size: 14px;
  word-break: break-word;
}

.text-bubble--self {
  background: #1f9816;
  border-radius: 20px 20px 4px 20px;

  @include theme-light-own {
    background: var(--wallet-l-accent);
    color: var(--wallet-l-on-accent);
  }
}

.image-bubble {
  background: rgba(255, 255, 255, 0.05);
  border-radius: 12px;
  padding: 4px;
  max-width: 200px;
}

.image-bubble img {
  width: 100%;
  border-radius: 8px;
}

.bottom-nav {
  height: 80px;
  padding: 0 15px;
  background: transparent;
  display: flex;
  align-items: center;
  gap: 5px;
  padding-bottom: env(safe-area-inset-bottom);
}

.nav-icon-btn {
  background: transparent;
  border: none;
  width: 40px;
  height: 40px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.mic-btn {
  width: 37.534px;
  height: 37.534px;
  padding: 0;
}

.bottom-nav button img {
  width: 100%;
  height: 100%;
  object-fit: contain;
  display: block;
  pointer-events: none;
}

.input-bar-wrap {
  flex: 1;
  min-width: 0;
  height: 37.534px;
  background: #0f0f0f;
  border-radius: 210.014px;
  padding: 3.36px 4.29px 3.36px 11.341px;
  display: flex;
  align-items: center;
  gap: 4.2px;
}

.input-bar-wrap input {
  flex: 1;
  background: transparent;
  border: none;
  color: var(--c-text);
  font-family: 'PingFang SC';
  font-size: 13.226px;
  font-weight: 400;
  line-height: 78%;
  letter-spacing: 0.265px;
  outline: none;

  &::placeholder {
    color: var(--c-text-muted);
  }
}

.send-action-btn {
  background: transparent;
  border: none;
  padding: 0;
  width: 37.331px;
  height: 37.331px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  color: #fff;

  &:active {
    opacity: 0.8;
  }
}

.plus-btn {
  background: transparent;
  border: none;
  padding: 0;
  width: 37.331px;
  height: 37.331px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;

  &:active {
    opacity: 0.8;
  }
}

.close-chat-btn {
  background: transparent;
  border: none;
  padding: 0;
  width: 38.403px;
  height: 38.403px;
  display: flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  color: #f3f3f3;

  &:active {
    opacity: 0.8;
  }
}

.chat-main-body {
  @include version-d-wallet-card;
}

.text-bubble--self {
  @include version-d-wallet-button;
}

.transaction-bubble {
  @include version-d-wallet-button;

  @include version-d {
    :deep(*) {
      color: var(--c-d-btn-text) !important;
    }
  }
}
</style>
