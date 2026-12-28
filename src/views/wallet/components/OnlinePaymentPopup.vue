<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { showToast } from 'vant'
import { t, ucLabel } from '@/i18n'
import { useWalletStore } from '@/stores/wallet'
import { useUserInfoStore } from '@/stores/userInfo'
import { postRechargeGoldApi, postOrderUserClubOrderCancelApi } from '@/api/order'
import sharpBgUrl from '@/assets/images/wallet/bg_sharp.webp'
import icCoins from '@/assets/icons/wallet/ic_coins.png'
import PopupCloseButton from './PopupCloseButton.vue'
import { generateQrCodeUrl } from '@/utils/qrcode'

const props = defineProps<{
  goldCount: number
  rate: number
  feeRate: number
  feeType?: number
  discount?: number
  payId: number
  priceId: number
  initialStep?: number
  initialOrderNo?: string
  initialQrCode?: string
  initialPayAddress?: string
  initialPaymentUrl?: string
  payPrice?: number
  initialTimeLeft?: number
}>()

const emit = defineEmits<{
  close: []
  success: [orderNo: string]
  unfinishedOrder: []
}>()

const walletStore = useWalletStore()
const userInfoStore = useUserInfoStore()

const step = ref(props.initialStep || 1) // 1: Input name, 2: Display order/QR code
const userName = ref('')
const loading = ref(false)

const orderNo = ref(props.initialOrderNo || '')
const qrCodeUrl = ref(props.initialQrCode || '')
const payAddress = ref(props.initialPayAddress || '')
const paymentUrl = ref(props.initialPaymentUrl || '')

const timeLeft = ref(props.initialTimeLeft ?? 900) // 15-minute countdown (900s)
let timer: number | null = null

const showFullQr = ref(false)

const priceData = computed(() => {
  return walletStore.calculateOnlinePaymentPrice(
    props.goldCount,
    props.rate,
    props.feeRate,
    props.feeType || 0,
    props.discount || 0,
  )
})

const formattedPrice = computed(() => {
  return walletStore.formatUsdtPrice(props.payPrice ?? priceData.value.totalUiPrice)
})

const formattedTime = computed(() => {
  const mins = Math.floor(timeLeft.value / 60)
  const secs = timeLeft.value % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
})

function startTimer() {
  if (timer) clearInterval(timer)
  timeLeft.value = props.initialTimeLeft ?? 900
  timer = window.setInterval(() => {
    if (timeLeft.value > 0) {
      timeLeft.value--
    } else {
      if (timer) clearInterval(timer)
    }
  }, 1000)
}

function copyText(text: string) {
  if (!text) {
    showToast({ message: t('UIWallet_NoRecipientAccount'), duration: 1200, position: 'bottom' })
    return
  }
  if (navigator.clipboard) {
    navigator.clipboard.writeText(text).catch(() => fallbackCopy(text))
  } else {
    fallbackCopy(text)
  }
  showToast({ message: t('adaptation10106') || '已复制', duration: 800, position: 'bottom' })
}

function getRecipientAccount() {
  const target = paymentUrl.value || payAddress.value
  if (!target) {
    showToast({ message: t('UIWallet_NoRecipientAccount'), duration: 1200, position: 'bottom' })
    return
  }
  if (/^https?:\/\//i.test(target)) {
    window.location.href = target
    return
  }
  copyText(target)
}

function fallbackCopy(text: string) {
  const el = document.createElement('textarea')
  el.value = text
  el.style.position = 'fixed'
  el.style.opacity = '0'
  document.body.appendChild(el)
  el.select()
  document.execCommand('copy')
  document.body.removeChild(el)
}

function isImageSource(value: string): boolean {
  return /^data:image\//i.test(value) || /\.(png|jpe?g|gif|svg|webp|bmp)(\?|$)/i.test(value)
}

async function resolveQrCode(data: any): Promise<string> {
  const direct = data.usdt_address?.qr_code || data.qrcode || data.qr_code || data.pay_type_qr_code || ''
  if (direct && isImageSource(direct)) return direct

  const link =
    data.qrCode || direct || data.payUrl || data.pay_url || data.payment_url || data.usdt_address?.address || ''
  if (!link) return ''
  try {
    return await generateQrCodeUrl(link, { size: 720, margin: 2 })
  } catch (e) {
    console.error('Failed to generate QR code', e)
    return isImageSource(link) ? link : ''
  }
}

async function handleRegister() {
  if (!userName.value.trim()) return
  loading.value = true

  const currentClub = userInfoStore.currentClub ?? userInfoStore.clubList[0]
  const clubId = currentClub?.club_id ? Number(currentClub.club_id) : undefined

  try {
    const centPrice = Math.round(priceData.value.totalUiPrice * 100)
    const res = await postRechargeGoldApi(
      {
        amount: props.goldCount,
        legal_tender: centPrice,
        gold_type: 1,
        pay_id: props.payId,
        price_id: props.priceId,
        pay_price: centPrice / 100,
        pay_address: '',
        pay_address_save: false,
        order_no: '',
        name: userName.value.trim(),
      },
      clubId,
      // 「订单审核中」提示只在客服撮合充值时弹出，其它充值方式静默处理。
      { suppressBusinessCodes: [20066, 90016] }
    )

    if (res.code === 0 && res.data) {
      orderNo.value = res.data.order_no || res.data.order?.order_no || ''
      qrCodeUrl.value = await resolveQrCode(res.data)
      payAddress.value = res.data.usdt_address?.address || ''
      paymentUrl.value = ((res.data as any).payment_url || (res.data as any).payUrl || (res.data as any).qrCode || '') as string
      step.value = 2
      startTimer()
      emit('success', orderNo.value)
    } else if (res.code === 20066 || res.code === 90016) {
      emit('unfinishedOrder')
    } else {
      alert(res.message || t('UIWallet_DepositFailedRetry'))
    }
  } catch (e) {
    console.error('Failed to submit recharge', e)
    alert(t('UIWallet_DepositFailedRetry'))
  } finally {
    loading.value = false
  }
}

async function handleCancel() {
  if (!orderNo.value) return
  loading.value = true
  try {
    const res = await postOrderUserClubOrderCancelApi({ order_no: orderNo.value })
    if (res.code === 0) {
      emit('close')
    } else {
      alert(res.message || t('UIWallet_CancelFailed'))
    }
  } catch (e) {
    console.error('Cancel order failed', e)
    alert(t('UIWallet_CancelFailedRetry'))
  } finally {
    loading.value = false
  }
}

function handleClose() {
  emit('close')
}

onMounted(async () => {
  if (step.value === 2) {
    if (!qrCodeUrl.value && (paymentUrl.value || payAddress.value)) {
      qrCodeUrl.value = await resolveQrCode({
        qrCode: props.initialQrCode,
        payment_url: paymentUrl.value,
        pay_type_address: payAddress.value,
      })
    }
    startTimer()
  }
})

onUnmounted(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <Teleport to="body">
    <div
      class="overlay"

      @click.self="handleClose"
    >
     <!-- :style="{ backgroundImage: `url(${sharpBgUrl})` }" -->
      <div class="card" >
        <!-- :style="{ backgroundImage: `url(${sharpBgUrl})` }" -->
        <div class="card__inner">
          <!-- Header -->
          <div class="header">
            <h2 class="header__title">{{ t('UIMineMallUSDTShopPayDialogSurePay') }}</h2>
            <div class="header__info">
              <p>{{ t('UIMine_WalletPlatform_fee_s') }}：{{ props.feeRate > 0 ? (props.feeRate * 100).toFixed(2).replace(/\.00$/, '') + '%' : '0' }}</p>
              <p>{{ t('UIWallet_Current') }}: 1{{ ucLabel() }}={{ props.rate || 1 }}</p>
            </div>
            <PopupCloseButton @close="handleClose" />
          </div>

          <!-- Divider -->
          <!-- <div class="divider"></div> -->

          <!-- Phase 1 Layout -->
          <template v-if="step === 1">
            <!-- Amount in Red -->
            <div class="amount-container amount-container--red">
              <span class="amount-val">{{ formattedPrice }}</span>
            </div>

            <h3 class="phase-title">{{ t('UIMineMallUSDTShopPayDialogSurePay') }}</h3>

            <!-- Name Input Field -->
            <div class="input-section">
              <label class="input-label">{{ t('UIWallet_NameRequired') }}</label>
              <div class="input-wrapper">
                <input
                  v-model="userName"
                  type="text"
                  :placeholder="t('UIWallet_InputRealName')"
                  class="name-input"
                />
              </div>
              <p class="input-tip">
                {{ t('UIWallet_NameTip') }}
              </p>
            </div>

            <!-- Submit Action Button -->
            <div class="submit-action">
              <button
                class="action-btn action-btn--submit"

                @click="handleRegister"
              >
                {{ loading ? t('UIWallet_Submitting') : t('UIMineMallUSDTShopDiamondPayTip') }}
              </button>
               <!-- :disabled="!userName.trim() || loading" -->
            </div>
          </template>

          <!-- Phase 2 Layout -->
          <template v-else>
            <!-- Amount in White -->
            <div class="amount-container amount-container--white">
              <span class="amount-val">{{ formattedPrice }}</span>
            </div>

            <h3 class="phase-title">{{ t('UIMineMallUSDTShopPayDialogPayGoldTip') }}</h3>

            <!-- Details list -->
            <div class="details-section">
              <!-- Order Number Row -->
              <div class="info-row">
                <div class="info-row__left">
                  <span class="info-row__label">{{ t('uititleOreder001') }}</span>
                  <span class="info-row__tag">{{ t('uititleOreder001') }}</span>
                </div>
                <div class="info-row__right" @click="copyText(orderNo)">
                  <span class="info-row__value">{{ orderNo }}</span>
                </div>
              </div>

              <!-- QR Code & Scanner Row -->
              <div class="info-row info-row--qr" @click="getRecipientAccount">
                <div class="info-row__left">
                  <span class="info-row__label">{{ t('UIWallet_RecipientAccountTip') }}</span>
                </div>
                <div class="info-row__right" @click.stop>
                  <img
                    v-if="qrCodeUrl"
                    :src="qrCodeUrl"
                    alt="QR Code"
                    class="info-row__qr-img"
                    @click="showFullQr = true"
                  />
                  <div v-else class="info-row__qr-placeholder"></div>
                </div>
              </div>

              <p class="input-tip">
                {{ t('UIWallet_NameTip') }}
              </p>
            </div>

            <!-- Actions Row -->
            <div class="actions-row">
              <button
                class="action-btn action-btn--cancel"
                :disabled="loading"
                @click="handleCancel"
              >
                {{ t('UIWallet_Cancel') }}
              </button>
              <div class="action-btn action-btn--paying">
                <span>{{ t('UIMineMallUSDTShopDiamondPay') }}</span>
                <span class="paying-timer">{{ formattedTime }}</span>
              </div>
            </div>
          </template>
        </div>
      </div>
    </div>

    <!-- Zoomed QR Overlay -->
    <div v-if="showFullQr && qrCodeUrl" class="qr-zoom-overlay" @click="showFullQr = false">
      <div class="qr-zoom-card">
        <img :src="qrCodeUrl" alt="QR Code Full" class="qr-zoom-img" />
        <p class="qr-zoom-tip">{{ t('UIWallet_QrPayTip') }}</p>
      </div>
    </div>
  </Teleport>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.overlay {
  position: fixed;
  inset: 0;
  z-index: 100;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
  background: rgba(23, 23, 23, 0.70);

  @include theme-light-own {
    background: rgba(12, 12, 12, 0.6);
  }
}

.overlay::before {
  content: '';
  position: absolute;
  inset: 0;
  z-index: 0;
  pointer-events: none;
  backdrop-filter: blur(4px);
  -webkit-backdrop-filter: blur(4px);
  background: rgba(12, 12, 12, 0.20);
}

.card {
  position: relative;
  z-index: 1;
  display: flex;
  width: 324px;
  max-width: calc(100vw - 24px);
  padding: 16px 14px;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 16px;
  border: 0.96px solid rgba(242, 242, 242, 0.4);
  border-radius: clamp(24px, 8vw, 32px);
  box-shadow:
    3.4px 4.3px 6.9px rgba(0, 0, 0, 0.25),
    0 0 8.6px #000 inset,
    2.1px 4.25px 17.2px rgba(242, 242, 242, 0.9) inset;
  overflow: hidden;
  background-size: cover;
  background-position: center;

  // Светлая тема: то же стекло, что и у модалки логина (light-panel), без растровой подложки.
  @include theme-light-own {
    @include light-panel;

    background-image: none !important;
  }
}

.card::after {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  background: rgba(0, 0, 0, 0.5);
  box-shadow:
    0.0919rem 0.1149rem 0.1838rem 0 rgba(0, 0, 0, 0.25),
    0 0 0.2298rem 0 #000 inset,
    0.0566rem 0.1132rem 0.4596rem 0 rgba(242, 242, 242, 0.90) inset;
  backdrop-filter: blur(7.580729961395264px);
  -webkit-backdrop-filter: blur(7.580729961395264px);
  pointer-events: none;
  z-index: 1;

  @include theme-light-own {
    background: rgba(135, 134, 134, 0.032) !important;
    backdrop-filter: blur(0.58px) !important;
    -webkit-backdrop-filter: blur(0.58px) !important;
  }
}

.card::before {
  content: '';
  position: absolute;
  inset: 0;
  border-radius: inherit;
  padding: 0.0255rem;
  background: linear-gradient(180deg, rgba(242, 242, 242, 0.40) 0%, rgba(255, 255, 255, 0) 50%, rgba(255, 255, 255, 0.50) 100%);
  -webkit-mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  mask: linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0);
  -webkit-mask-composite: xor;
  mask-composite: exclude;
  pointer-events: none;
  z-index: 2;
}

.card__inner {
  position: relative;
  z-index: 3;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 16px;
  width: 100%;
}

.header {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 8px;
}

.header .header__title {
  font-size: clamp(13px, 3.8vw, 15px);
  line-height: 1.25;
  text-align: left;
  white-space: nowrap;
  flex-shrink: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  margin: 0;
  margin-right: auto;
}

.header__title {
  color: #FFF;
  font-family: "HONOR Sans CN";
  font-weight: 500;
  letter-spacing: 0.2px;
  font-feature-settings: 'liga' off, 'clig' off;
}

.header__info {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  justify-content: center;
  gap: 2px;
  flex-shrink: 0;
  max-width: 52%;
  margin-right: 4px;
}

.header__info p {
  margin: 0;
  font-size: 10px;
  font-weight: 400;
  line-height: 1.25;
  letter-spacing: 0.1px;
  white-space: nowrap;
  color: #FFF;
  font-family: "HONOR Sans CN";
  font-feature-settings: 'liga' off, 'clig' off;
}

.divider {
  width: 100%;
  height: 1px;
  background-image: linear-gradient(to right, rgba(255, 255, 255, 0.3) 50%, transparent 50%);
  background-size: 10px 1px;
  margin: 0;
}

.amount-container {
  position: relative;
  width: calc(100% + 30.798px);
  margin-left: -15.399px;
  margin-right: -15.399px;
  height: 45.58px;
  display: flex;
  align-items: center;
  justify-content: center;
  background: linear-gradient(97deg, rgba(255, 255, 255, 0.10) 21.11%, rgba(230, 230, 230, 0.10) 71.43%);

  @include theme-light-own {
    background: linear-gradient(97deg, #1f1f1f 21.11%, #191919 71.43%);
  }
}

.amount-val {
  text-align: center;
  text-shadow: 0 4px 4px rgba(0, 0, 0, 0.25);
  font-family: "Keania One", cursive;
  font-size: 29.361px;
  font-weight: 400;
  line-height: 100%;
  font-feature-settings: 'liga' off, 'clig' off;
}

.amount-container--red .amount-val {
  color: #FF4A4A;
}

.amount-container--white .amount-val {
  color: #FFF;
}

.phase-title {
  color: rgba(255, 255, 255, 0.9);
  font-family: "HONOR Sans CN";
  font-size: 16px;
  font-weight: 400;
  margin: 0;
  text-align: center;
}

.input-section {
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: 100%;
}

.input-label {
  color: #FFF;
  font-family: "HONOR Sans CN";
  font-size: 14px;
  font-weight: 590;
  opacity: 0.9;
}

.input-wrapper {
  width: 100%;
  height: 48px;
  border-radius: 24px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.15);
  display: flex;
  align-items: center;
  padding: 0 16px;
  box-sizing: border-box;
}

.name-input {
  width: 100%;
  background: transparent;
  border: none;
  outline: none;
  color: #FFF;
  font-family: "HONOR Sans CN";
  font-size: 14px;
}

.name-input::placeholder {
  color: rgba(255, 255, 255, 0.35);
}

.input-tip {
  color: rgba(255, 255, 255, 0.5);
  font-family: "HONOR Sans CN";
  font-size: 10px;
  line-height: 1.4;
  margin: 4px 0 0 0;
}

.submit-action {
  width: 100%;

}

.action-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 100%;
  height: 48px;
  border-radius: 24px;
  font-family: "HONOR Sans CN";
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
  transition: all 0.2s ease;
  border: none;
  outline: none;

}

.action-btn:active {
  transform: scale(0.98);
  opacity: 0.9;
}

.action-btn--submit {
  border: 0.648px solid rgba(242, 242, 242, 0.80);
  background: linear-gradient(97deg, rgba(255, 255, 255, 0.1) 21.11%, rgba(230, 230, 230, 0.1) 71.43%) !important;
  color: rgba(120, 228, 144, 1);

  @include theme-light-own {
    background: var(--wallet-l-accent) !important;
    color: var(--wallet-l-on-accent);
  }
}

.action-btn--submit:disabled {
  opacity: 0.5;
  cursor: not-allowed;
  transform: none;
}

.details-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
  width: 100%;
}

.info-row {
  display: flex;
  justify-content: space-between;
  align-items: center;
  width: 100%;
  height: 46px;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.1);
  border-radius: 23px;
  padding: 0 16px;
  box-sizing: border-box;
  cursor: pointer;
}

.info-row__left {
  display: flex;
  align-items: center;
  flex: 1;
  min-width: 0;
}

.info-row__label {
  color: rgba(255, 255, 255, 0.9);
  font-family: "HONOR Sans CN";
  font-size: 12px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.info-row__tag {
  background: #007AFF;
  color: #FFF;
  font-family: "HONOR Sans CN";
  font-size: 9px;
  font-weight: 600;
  padding: 2px 6px;
  border-radius: 6px;
  margin-left: 6px;
  line-height: 1;
}

.info-row__right {
  display: flex;
  align-items: center;
}

.info-row__value {
  color: rgba(255, 255, 255, 0.7);
  font-family: monospace;
  font-size: 11px;
  background: rgba(255, 255, 255, 0.1);
  padding: 4px 10px;
  border-radius: 12px;
}

.info-row--qr {
  height: 54px;
}

.info-row__qr-img {
  width: 36px;
  height: 36px;
  border-radius: 4px;
  cursor: pointer;
  background: #FFF;
  padding: 2px;
  box-sizing: border-box;
  object-fit: contain;
}

.info-row__qr-placeholder {
  width: 36px;
  height: 36px;
  border-radius: 4px;
  background: rgba(255, 255, 255, 0.1);
}

.actions-row {
  display: flex;
  gap: 12px;
  width: 100%;
}

.action-btn--cancel {
  flex: 1;
  background: rgba(255, 255, 255, 0.08);
  border: 1px solid rgba(255, 255, 255, 0.1);
  color: #FFF;
}

.action-btn--paying {
  flex: 1.2;
  border: 0.5px solid rgba(242, 242, 242, 0.80);
  background: rgba(255, 255, 255, 0.08);
  color: rgba(120, 228, 144, 1);

  @include theme-light-own {
    background: var(--wallet-l-accent);
    color: var(--wallet-l-on-accent);
  }
  display: flex;
  flex-direction: column;
  justify-content: center;
  align-items: center;
  gap: 2px;
}

.paying-timer {
  font-size: 10px;
  font-weight: 400;
  opacity: 0.9;
}

.qr-zoom-overlay {
  position: fixed;
  inset: 0;
  z-index: 300;
  background: rgba(0, 0, 0, 0.8);
  display: flex;
  align-items: center;
  justify-content: center;
}

.qr-zoom-card {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 15px;
}

.qr-zoom-img {
  width: 220px;
  height: 220px;
  background: #FFF;
  padding: 10px;
  border-radius: 12px;
}

.qr-zoom-tip {
  color: #FFF;
  font-size: 14px;
  font-family: "HONOR Sans CN";
}

.card {
  @include version-d-wallet-card;
}

.action-btn--submit,
.action-btn--paying {
  @include version-d-wallet-button;
}
</style>
