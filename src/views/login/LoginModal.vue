<script setup lang="ts">
import { md5 } from 'js-md5'
import { computed, onUnmounted, reactive, ref, watch } from 'vue'
import { useRouter } from 'vue-router'
import {
  BRIDGE_ACTION,
  BRIDGE_MSG_TYPE,
  H5_LOGIN_CONTEXT,
  TABLE_SITDOWN_AUTH_CANCEL_REASON,
  TABLE_SITDOWN_AUTH_STATE,
} from '@bridge-protocol'
import {
  loginApi,
  loginV2Api,
  postUserCheckEmailApi,
  postUserModifyPasswordApi,
  postUserQuickRegisterApi,
  postUserRegisterApi,
  postUserSendEmailCodeApi,
} from '@/api/user'
import StorageKey from '@/constants/storageKey'
import { localStore } from '@/utils/localStore'
import { useGameStore } from '@/stores/game'
import { useLoginModalStore } from '@/stores/loginModal'
import { useUserInfoStore } from '@/stores/userInfo'
import { syncPostAuthData } from '@/session/postAuthSync'
import LoginSession from '@/session/loginSession'
import {
  bootstrapCurrentSessionLists,
  ensureExperienceSession,
  logoutCurrentSession,
  suspendExperienceSessionInitialization,
} from '@/session/experienceSession'
import { completeCocosTableSitdownAuth } from '@/session/cocosTableSitdownAuth'
import { sendBridgeMessage } from '@/bridge/core'
import { setH5TableAuthOverlay, setH5Visible } from '@/bridge/channels/uiChannel'
import { clearPendingRealUserAction, takePendingRealUserAction } from '@/session/realUserGate'
import { SUPPORTED_LOCALES_OPTIONS, getLocale, setLocale, t, toServerLangId, type LocaleCode } from '@/i18n'
import PrimaryButton from '@/components/Button/PrimaryButton.vue'
import loginModalBg from '@/assets/images/main_bg2.png'
import icPhone from '@/assets/icons/ic_phone.svg'
import icLock from '@/assets/icons/ic_lock.svg'
import icKey from '@/assets/icons/ic_key.svg'
import icEye from '@/assets/icons/ic_eye.svg'
import icGlobe from '@/assets/icons/ic_globe.svg'
import { showGameToast } from '@/components/Toast'
import { ApiBusinessError } from '@/utils/apiError'
import { LOGIN_FAILED_CODE, resolveLoginErrorText } from './loginErrorText'
import { Loading } from 'vant'
import { DEBUG_ACCOUNTS, type DebugAccount } from '@/constants/debugAccounts'
import {
  resolveInviteCode,
  resolveInviterRandomId,
  resolveTraceHash,
  shouldOpenRegisterMode,
  resolveAgentInviteCode,
  clearAgentInviteCodeCache,
  isTemporaryInviteHost,
} from '@/utils/channelPackage'
import { withPlayerInviter } from '@/utils/playerInvitation'
import ProtocolView from './components/ProtocolView.vue'

type PageMode = 'login' | 'register' | 'forgot'
type ContactType = 'account' | 'email'

const LOGIN_ACCOUNT_TYPE_KEY = 'LAST_LOGIN_ACCOUNT_TYPE'
const LOGIN_EMAIL_KEY = 'USER_Email'
const LOGIN_PHONE_PASSWORD_KEY = 'USER_USERPASSWORD'
const LOGIN_EMAIL_PASSWORD_KEY = 'USER_USEREMAILPASSWORD'
const LOGIN_TYPE_PHONE = 1
const LOGIN_TYPE_EMAIL = 2

const PROTOCOL_TYPE_AGREEMENT = 3

const router = useRouter()
const gameStore = useGameStore()
const loginModalStore = useLoginModalStore()

const pageMode = ref<PageMode>('login')
const contactType = ref<ContactType>('account')
const form = reactive({
  account: '',
  email: '',
  code: '',
  password: '',
})
const currentLang = ref<LocaleCode>(getLocale())
const showPassword = ref(false)
// const agreed = ref(false)
const showLanguageModal = ref(false)
// const showProtocolConfifm = ref(false)
const showDebugAccountDialog = ref(false)
// const showProtocolPanel = ref(false)
// const pendingAgreementSubmit = ref(false)
const loading = ref(false)
const errorText = ref('')
const errorVisible = ref(false)
let errorTimer: ReturnType<typeof setTimeout> | null = null
const tableAuthCompleted = ref(false)
const tableAuthDestination = ref<'table' | 'official-home' | ''>('')
const inviteCodeFromChannel = ref('')
const traceHashFromChannel = ref('')

const handleSelectLang = (lang: string) => {
  const matched = SUPPORTED_LOCALES_OPTIONS.find((item) => item.value === lang)?.value
  const next = (matched || getLocale()) as LocaleCode
  setLocale(next)
  currentLang.value = next
  showLanguageModal.value = false
}

const otpCountdown = ref(0)
const otpSending = ref(false)
let otpTimer: ReturnType<typeof setInterval> | null = null

onUnmounted(() => {
  if (otpTimer) clearInterval(otpTimer)
  if (errorTimer) clearTimeout(errorTimer)
})

function showError(text: string) {
  if (!text) return
  if (errorTimer) clearTimeout(errorTimer)
  errorText.value = text
  errorVisible.value = true
  errorTimer = setTimeout(() => {
    errorVisible.value = false
  }, 4000)
}

function clearError() {
  if (errorTimer) clearTimeout(errorTimer)
  errorTimer = null
  errorVisible.value = false
  errorText.value = ''
}

hydrateFormFromLocal()
applyChannelInviteContext()

watch(
  () => loginModalStore.visible,
  (visible) => {
    if (!visible) {
      const closingContext = loginModalStore.context
      // showProtocolPanel.value = false
      showLanguageModal.value = false
      // showProtocolConfifm.value = false
      showDebugAccountDialog.value = false
      clearError()
      // pendingAgreementSubmit.value = false
      // 关闭未登录态弹窗（含点击遮罩关闭）时清空残留的跳转目标，避免下次登录被错误带跳。
      loginModalStore.mode = ''
      loginModalStore.pendingRedirect = ''
      clearPendingRealUserAction()
      if (closingContext === H5_LOGIN_CONTEXT.TABLE_SITDOWN) {
        if (!tableAuthCompleted.value) {
          sendBridgeMessage(
            BRIDGE_ACTION.TABLE_SITDOWN_AUTH,
            {
              state: TABLE_SITDOWN_AUTH_STATE.CANCELLED,
              reason: TABLE_SITDOWN_AUTH_CANCEL_REASON.LOGIN_CANCELLED,
            },
            { msgtype: BRIDGE_MSG_TYPE.H5 },
          )
        }
        // 原桌恢复时隐藏 H5 显示 Cocos Loading；取消入座时保留 H5。
        setH5TableAuthOverlay(false)
        setH5Visible(tableAuthDestination.value === 'official-home')
      }
      loginModalStore.resetContext()
      tableAuthCompleted.value = false
      tableAuthDestination.value = ''
      return
    }
    if (loginModalStore.context === H5_LOGIN_CONTEXT.TABLE_SITDOWN) {
      tableAuthCompleted.value = false
      tableAuthDestination.value = ''
    }
    // 每次打开同步一次最新缓存（避免外部修改导致状态过期）。
    if (isTemporaryInviteHost()) applyChannelInviteContext()
    currentLang.value = getLocale()
    hydrateFormFromLocal()
    applyChannelInviteContext()
    if (loginModalStore.mode) {
      goMode(loginModalStore.mode)
    } else if (shouldOpenRegisterMode() && pageMode.value === 'login') {
      goMode('register')
    }
  },
)

const contactValue = computed(() => (contactType.value === 'account' ? form.account : form.email))

const contactPlaceholder = computed(() =>
  contactType.value === 'account' ? t('UILogin_Account') : t('UILogin_InputEmail'),
)

// const needAgreement = computed(() => pageMode.value !== 'forgot')

const canSubmit = computed(() => {
  if (!contactValue.value.trim()) return false
  if (form.password.trim().length < 6) return false
  if (pageMode.value === 'login') return true
  if (contactType.value === 'email') {
    if (!form.code.trim()) return false
    if (form.code.trim().length !== 4) return false
  }
  return true
})

const submitText = computed(() => {
  if (pageMode.value === 'register') return t('UILogin_Register')
  if (pageMode.value === 'forgot') return t('UILogin_RetrievePWD')
  return t('UILogin_BtnLogin')
})

const otpBtnText = computed(() => {
  if (otpCountdown.value > 0) return `${otpCountdown.value}s`
  return t('UILogin_GetCode')
})

const isAccount = computed(() => contactType.value === 'account')

const contactModel = computed({
  get: () => (contactType.value === 'account' ? form.account : form.email),
  set: (val: string) => {
    if (contactType.value === 'account') {
      form.account = val
    } else {
      form.email = val
    }
  },
})

const quickDebugAccounts = computed(() => DEBUG_ACCOUNTS.slice(0, 20))

function switchContact(type: ContactType) {
  if (contactType.value === type) return
  clearError()
  resetOtpCountdown()
  form.code = ''
  if (type === 'account' && pageMode.value === 'forgot') {
    pageMode.value = 'login'
  }
  localStore.setItem(LOGIN_ACCOUNT_TYPE_KEY, type === 'account' ? LOGIN_TYPE_PHONE : LOGIN_TYPE_EMAIL)
  if (pageMode.value === 'login') {
    form.password = readSavedPassword(type)
  } else {
    form.password = ''
  }
  contactType.value = type
}

function goMode(mode: PageMode) {
  if (pageMode.value === mode) return
  clearError()
  resetOtpCountdown()
  form.code = ''
  pageMode.value = mode
}

function togglePassword() {
  showPassword.value = !showPassword.value
}

async function sendOtp() {
  if (otpCountdown.value > 0 || otpSending.value) return
  const target = contactValue.value.trim()
  if (!validateContactOnly(target)) {
    return
  }

  otpSending.value = true
  try {
    if (contactType.value === 'account') {
      showGameToast(t('UILogin_AccountNoOtp'))
      return
    } else {
      const check = await postUserCheckEmailApi({ email: target })

      if (pageMode.value === 'forgot' && check.code === 0) {
        showError(t('UILogin_EmaliNoRegister'))
        return
      }
      if (pageMode.value === 'register' && check.code !== 0) {
        throw new ApiBusinessError(check.code, check.message)
      }

      const result = await postUserSendEmailCodeApi({
        lang: toServerLangId(currentLang.value),
        email: target,
      })
      if (result.code !== 0) {
        throw new ApiBusinessError(result.code, result.message)
      }
    }
    startOtpCountdown()
    showGameToast(t('UILogin_1007'))
  } catch (error) {
    console.warn('[login-modal] sendOtp error:', error)
    showError(resolveLoginErrorText(error, contactType.value))
  } finally {
    otpSending.value = false
  }
}

function startOtpCountdown() {
  if (otpTimer) clearInterval(otpTimer)
  otpCountdown.value = 60
  otpTimer = setInterval(() => {
    otpCountdown.value--
    if (otpCountdown.value <= 0) {
      if (otpTimer) clearInterval(otpTimer)
      otpTimer = null
    }
  }, 1000)
}

function resetOtpCountdown() {
  otpCountdown.value = 0
  if (otpTimer) {
    clearInterval(otpTimer)
    otpTimer = null
  }
}

async function handleSubmit() {
  if (loading.value) return
  if (!canSubmit.value) return
  // if (needAgreement.value && !agreed.value) {
  //   pendingAgreementSubmit.value = true
  //   showProtocolConfifm.value = true
  //   return
  // }
  await runSubmitFlow()
}

async function runSubmitFlow() {
  const target = contactValue.value.trim()
  clearError()
  if (!validateBeforeSubmit(target)) return
  loading.value = true
  try {
    if (pageMode.value === 'login') {
      await handleLogin(target)
    } else if (pageMode.value === 'register') {
      await handleRegister(target)
    } else {
      await handleForgot(target)
    }
  } catch (error) {
    console.warn('[login-modal] handleSubmit error:', error)
    showError(resolveLoginErrorText(error, contactType.value))
  } finally {
    loading.value = false
    // pendingAgreementSubmit.value = false
  }
}

// function openProtocolPanel(): void {
//   showProtocolPanel.value = true
// }

// function onProtocolPanelBack(): void {
//   showProtocolPanel.value = false
// }

// function onAgreementIndicatorClick(): void {
//   agreed.value = !agreed.value
// }

// function onAgreementTextClick(): void {
//   openProtocolPanel()
// }

// function onProtocolConfirm(): void {
//   agreed.value = true
//   showProtocolConfifm.value = false
//   if (pendingAgreementSubmit.value) {
//     void runSubmitFlow()
//   }
// }

// function onProtocolCancel(): void {
//   pendingAgreementSubmit.value = false
//   showProtocolConfifm.value = false
// }

function openDebugAccountDialog(): void {
  showDebugAccountDialog.value = true
}

function applyDebugAccount(account: DebugAccount): void {
  pageMode.value = 'login'
  contactType.value = 'account'
  form.account = account.account
  form.password = account.password
  // agreed.value = true
  showDebugAccountDialog.value = false
}

async function handleLogin(target: string) {
  const restoreGuestOnFailure = gameStore.isGuestAccount && Boolean(gameStore.sessionToken)
  const resumeExperienceSession = suspendExperienceSessionInitialization()

  try {
    await runLoginTransaction(target, restoreGuestOnFailure)
  } catch (error) {
    resumeExperienceSession()
    if (restoreGuestOnFailure && !gameStore.sessionToken.trim()) {
      await ensureExperienceSession()
    }
    throw error
  } finally {
    resumeExperienceSession()
  }
}

async function runLoginTransaction(target: string, replacingExperienceAccount: boolean) {
  if (replacingExperienceAccount) {
    await logoutCurrentSession()
  }

  const agentCode = resolveAgentInviteCode()
  const effectiveInviteCode = await useUserInfoStore().resolveAuthInviteCode(inviteCodeFromChannel.value)
  const effectiveTraceHash = traceHashFromChannel.value || resolveTraceHash() || agentCode

  let res
  if (contactType.value === 'account') {
    res = await loginApi({
      qk_account: target,
      password: md5(form.password.trim()),
      device_id: 'ios',
      platform: 5,
      system_language: 'en-US',
      ...(effectiveInviteCode ? { invite_code: effectiveInviteCode } : {}),
      ...(effectiveTraceHash ? { trace_hash: effectiveTraceHash } : {}),
    })
  } else {
    res = await loginV2Api({
      email: target,
      password: md5(form.password.trim()),
      invite_code: effectiveInviteCode || undefined,
      trace_hash: effectiveTraceHash || undefined,
      system_language: localeToServerLang(currentLang.value),
    })
  }
  const token = String(res.token || '').trim()
  if (!token) {
    throw new ApiBusinessError(LOGIN_FAILED_CODE)
  }

  // 先写 TOKEN_EXPIREAT，再 setSessionToken：后者会把最新 expireAt 一并同步给 Cocos。
  const expireAt = Number((res as Record<string, unknown>).expire_at || 0)
  if (Number.isFinite(expireAt) && expireAt > 0) {
    localStore.setItem(StorageKey.TOKEN_EXPIREAT, expireAt)
  }

  if (loginModalStore.context === H5_LOGIN_CONTEXT.TABLE_SITDOWN) {
    const authResult = await completeCocosTableSitdownAuth({
      realToken: token,
      account: target,
      expireAt,
    })
    persistLoginDraft()
    tableAuthDestination.value = authResult.destination
    tableAuthCompleted.value = true
    loginModalStore.close()
    clearAgentInviteCodeCache()
    return
  }

  // 游客 token → 真实 token 时必须断开旧 WS，避免复用游客会话的端口/连接。
  if (gameStore.sessionToken && gameStore.sessionToken !== token) {
    LoginSession.ClearWS()
  }
  gameStore.setGuestAccount(false)
  gameStore.clearPartnerSession()
  gameStore.setSessionToken(token)
  gameStore.setLoginUser({ account: target, nickname: target, userId: '' })
  persistLoginDraft()

  // 弹窗以完整身份切换为成功边界，避免先关闭后再由页面补齐用户态。
  const syncResult = await syncPostAuthData()
  if (
    (syncResult.websocketRequired && !syncResult.websocketSynced) ||
    !syncResult.userInfoSynced ||
    !syncResult.userClubSynced ||
    gameStore.sessionToken.trim() !== token ||
    gameStore.isGuestAccount ||
    !gameStore.loginUserId.trim()
  ) {
    throw new Error(t('UIClub_Text71'))
  }

  // 登录成功边界必须包含当前 user scope 的牌桌与赛事初始化。否则弹窗关闭时
  // 页面仍可能显示 token 临时 scope 的空列表，要等切换页面才会被重新拉起。
  await bootstrapCurrentSessionLists()
  if (gameStore.sessionToken.trim() !== token || gameStore.isGuestAccount) {
    throw new Error(t('UIClub_Text71'))
  }

  const pendingRedirect = loginModalStore.consumePendingRedirect()
  if (pendingRedirect) {
    await router.replace(pendingRedirect)
  }
  // 先取出待续接动作，避免关闭弹窗的 watcher 把它当作用户取消而清掉。
  const pendingAction = takePendingRealUserAction()
  loginModalStore.close()
  clearAgentInviteCodeCache()
  if (pendingAction) {
    void Promise.resolve(pendingAction()).catch((error) => {
      console.warn('[login] resume pending action failed:', error)
    })
  }
}

async function handleRegister(target: string) {
  const agentCode = resolveAgentInviteCode()
  // 自定义域名没有邀请码子域名前缀，使用渠道俱乐部默认接口返回的邀请码。
  const effectiveInviteCode = await useUserInfoStore().resolveAuthInviteCode(inviteCodeFromChannel.value)
  const effectiveTraceHash = traceHashFromChannel.value || resolveTraceHash() || agentCode
  const password = md5(form.password.trim())
  const baseExtra: { invite_code?: string; trace_hash?: string } = {}
  if (effectiveInviteCode) baseExtra.invite_code = effectiveInviteCode
  if (effectiveTraceHash) baseExtra.trace_hash = effectiveTraceHash
  const inviterRandomId = resolveInviterRandomId(effectiveInviteCode)

  let res
  if (contactType.value === 'account') {
    res = await postUserQuickRegisterApi(
      withPlayerInviter(
        { qk_account: target, password, code: '1111', system_language: 'en-US', device_id: 'ios', platform: 5, ...baseExtra },
        inviterRandomId,
      ),
      { suppressBusinessToast: true },
    )
  } else {
    res = await postUserRegisterApi(
      withPlayerInviter(
        { email: target, password, code: form.code.trim(), platform: 5, ...baseExtra },
        inviterRandomId,
      ),
      { suppressBusinessToast: true },
    )
  }
  if (res.code !== 0) {
    throw new ApiBusinessError(res.code, res.message)
  }
  await handleLogin(target)
}

async function handleForgot(target: string) {
  if (contactType.value === 'account') {
    showGameToast('Account password recovery is disabled.')
    return
  }

  const payload: Record<string, unknown> = {
    password: md5(form.password.trim()),
    code: form.code.trim(),
    email: target,
  }
  const res = await postUserModifyPasswordApi(payload)
  if (res.code !== 0) {
    throw new ApiBusinessError(res.code, res.message)
  }
  showGameToast(t('UILogin_1009'))
  pageMode.value = 'login'
  resetOtpCountdown()
}

function validateContactOnly(target: string): boolean {
  if (!target) {
    showError(contactType.value === 'account' ? t('UILogin_Account') : t('UILogin_InputEmail'))
    return false
  }
  if (contactType.value === 'account' && target.length <= 3) {
    showError(t('UILogin_Account'))
    return false
  }
  if (contactType.value === 'email' && !isEmail(target)) {
    showError(t('UILogin_InputEmail'))
    return false
  }
  return true
}

function validateBeforeSubmit(target: string): boolean {
  if (!validateContactOnly(target)) return false
  if (form.password.trim().length < 6) {
    showError(t('UILogin_1002'))
    return false
  }
  if (pageMode.value !== 'login' && contactType.value === 'email') {
    const code = form.code.trim()
    if (!code) {
      showError(t('UILogin_1008'))
      return false
    }
    if (code.length !== 4) {
      showError(t('error1001'))
      return false
    }
  }
  return true
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)
}


function readSavedPassword(type: ContactType): string {
  if (type === 'account') {
    return readLocalString(LOGIN_PHONE_PASSWORD_KEY)
  }
  return readLocalString(LOGIN_EMAIL_PASSWORD_KEY)
}

function readLocalString(key: string, fallback = ''): string {
  const value = localStore.getItem<string>(key, fallback)
  return typeof value === 'string' ? value : fallback
}

function hydrateFormFromLocal() {
  const storedType = Number(
    localStore.getItem<number | string>(LOGIN_ACCOUNT_TYPE_KEY, LOGIN_TYPE_PHONE),
  )
  contactType.value = storedType === LOGIN_TYPE_EMAIL ? 'email' : 'account'
  form.account = readLocalString(
    StorageKey.KEY_PHONE,
    gameStore.isRealUser ? gameStore.loginAccount || '' : '',
  )
  form.email = readLocalString(LOGIN_EMAIL_KEY)
  form.password = readSavedPassword(contactType.value)
}

function persistLoginDraft() {
  const password = form.password.trim()
  localStore.setItem(
    LOGIN_ACCOUNT_TYPE_KEY,
    contactType.value === 'account' ? LOGIN_TYPE_PHONE : LOGIN_TYPE_EMAIL,
  )
  if (contactType.value === 'account') {
    localStore.setItem(StorageKey.KEY_PHONE, form.account.trim())
    localStore.setItem(LOGIN_PHONE_PASSWORD_KEY, password)
    return
  }
  localStore.setItem(LOGIN_EMAIL_KEY, form.email.trim())
  localStore.setItem(LOGIN_EMAIL_PASSWORD_KEY, password)
}

function localeToServerLang(locale: string): string {
  if (locale === 'cn') return 'zh_CN'
  if (locale === 'zh') return 'zh_TW'
  if (locale === 'pt') return 'pt_BR'
  if (locale === 'de') return 'de_DE'
  if (locale === 'es') return 'es_ES'
  if (locale === 'fr') return 'fr_FR'
  if (locale === 'hi') return 'hi_IN'
  if (locale === 'it') return 'it_IT'
  if (locale === 'ja') return 'ja_JP'
  if (locale === 'ko') return 'ko_KR'
  if (locale === 'ru') return 'ru_RU'
  if (locale === 'th') return 'th_TH'
  if (locale === 'vi') return 'vi_VN'
  return 'en_US'
}

function applyChannelInviteContext(): void {
  inviteCodeFromChannel.value = resolveInviteCode()
  traceHashFromChannel.value = resolveTraceHash() || resolveAgentInviteCode()

  if (shouldOpenRegisterMode() && pageMode.value === 'login') {
    pageMode.value = 'register'
  }
}
</script>

<template>
  <GameDialog
    v-model:show="loginModalStore.visible"
    class="login-dialog"
    :show-close-button="true"
    :show-footer="false"
    :show-confirm-button="false"
    :close-on-click-overlay="true"
    :before-close="() => !loading"
    dialog-width="9rem"
    body-max-height="min(14rem, calc(100dvh - 1.6rem))"
    style="top: 50%"
    :bg-image="loginModalBg"
    @close="loginModalStore.close()"
  >
    <!-- <span class="debug-trigger" @click="openDebugAccountDialog">DEV</span> -->
    <div class="login-form">
      <div class="tab-row">
        <button
          :class="['tab-item', { 'tab-item--active': contactType === 'account' }]"
          @click="switchContact('account')"
        >
          {{ pageMode === 'register' ? t('UIloginPhone_Registertext') : t('UIloginPhone_logintext') }}
        </button>
        <button
          :class="['tab-item', { 'tab-item--active': contactType === 'email' }]"
          @click="switchContact('email')"
        >
          {{ pageMode === 'register' ? t('UIloginEmail_Registertext') : t('UIloginEmail_logintext') }}
        </button>
      </div>

      <div class="form-fields">
        <div :class="['input-row', { 'input-row--filled': !!contactModel.trim() }]">
          <div class="input-icon-wrap">
            <img class="input-icon" :src="icPhone" alt="" />
          </div>
          <div class="input-inner">
            <input
              v-model="contactModel"
              class="input-field"
              type="text"
              :placeholder="contactPlaceholder"
              autocomplete="off"
            />
            <button
              v-if="pageMode !== 'login' && contactType === 'email'"
              :class="['otp-btn', { 'otp-btn--disabled': otpCountdown > 0 || otpSending }]"
              :disabled="otpCountdown > 0 || otpSending"
              @click.prevent="sendOtp"
            >
              <Loading v-if="otpSending" size="20px" />
              <span v-else>{{ otpBtnText }}</span>
            </button>
          </div>
        </div>

        <div
          v-if="pageMode !== 'login' && contactType === 'email'"
          :class="['input-row', { 'input-row--filled': !!form.code.trim() }]"
        >
          <div class="input-icon-wrap">
            <img class="input-icon" :src="icLock" alt="" />
          </div>
          <div class="input-inner input-inner--plain">
            <input
              v-model="form.code"
              class="input-field"
              type="text"
              :placeholder="t('UILogin_Code')"
              autocomplete="off"
            />
          </div>
        </div>

        <div :class="['input-row', { 'input-row--filled': !!form.password.trim() }]">
          <div class="input-icon-wrap">
            <img class="input-icon" :src="icKey" alt="" />
          </div>
          <div class="input-inner input-inner--plain">
            <input
              v-model="form.password"
              class="input-field"
              :type="showPassword ? 'text' : 'password'"
              :placeholder="pageMode === 'forgot' ? t('UILogin_NewPW') : t('UILogin_InputPW')"
              autocomplete="off"
            />
            <button class="eye-btn" @click.prevent="togglePassword">
              <img :src="icEye" alt="" :style="{ opacity: showPassword ? 1 : 0.4 }" />
            </button>
          </div>
        </div>
      </div>

      <Transition name="snackbar">
        <div v-if="errorVisible" class="error-snackbar">{{ errorText }}</div>
      </Transition>

      <div class="bottom-area">
        <div
          v-if="pageMode === 'register' && contactType === 'account'"
          v-fit-text="{ maxLines: 3 }"
          class="register-tip"
        >
          {{ t('UILogin_AccountRegisterTip') }}
        </div>
        <div class="action-links">
          <button v-if="pageMode === 'login' && contactType === 'email'" class="link-btn" @click="goMode('forgot')">
            {{ t('UILogin_Forget') }}
          </button>
          <span v-else></span>
          <button
            class="link-btn link-btn--right"
            @click="goMode(pageMode === 'login' ? 'register' : 'login')"
          >
            {{ pageMode === 'login' ? t('UILogin_Register') : t('UILogin_BtnLogin') }}
          </button>
        </div>

        <!-- <div v-if="needAgreement" class="agreement-row">
          <span
            :class="['radio-circle', { 'radio-circle--checked': agreed }]"
            @click="onAgreementIndicatorClick"
          ></span>
          <span class="agreement-text agreement-text--link" @click="onAgreementTextClick">
            {{ t('UILogin_ReadOK') }}
          </span>
        </div> -->

        <PrimaryButton
          :text="submitText"
          :disabled="!canSubmit"
          :loading="loading"
          @click="handleSubmit"
        />
      </div>
    </div>
  </GameDialog>



  <!-- <Teleport to="body">
    <div v-if="showProtocolPanel" class="login-fullscreen-panel">
      <ProtocolView :type="PROTOCOL_TYPE_AGREEMENT" @back="onProtocolPanelBack" />
    </div>
  </Teleport> -->

  <GameDialog
    v-model:show="showLanguageModal"
    :show-confirm-button="false"
    :close-on-click-overlay="true"
    body-max-height="60vh"
  >
    <div
      v-for="lang in SUPPORTED_LOCALES_OPTIONS"
      :key="lang.value"
      class="language-item"
      @click="handleSelectLang(lang.value)"
    >
      <span>{{ lang.label }}</span>
      <span
        :class="['radio-circle', { 'radio-circle--checked': lang.value == currentLang }]"
      ></span>
    </div>
  </GameDialog>

  <GameDialog
    v-model:show="showDebugAccountDialog"
    :title="t('UILogin_No')"
    :show-confirm-button="false"
    :close-on-click-overlay="true"
  >
    <div
      v-for="item in quickDebugAccounts"
      :key="item.account"
      class="debug-account-item"
      @click="applyDebugAccount(item)"
    >
      <span>{{ item.account }}</span>
      <span class="ml-5">{{ item.nickname }}</span>
    </div>
  </GameDialog>

  <!-- <GameDialog
    v-model:show="showProtocolConfifm"
    :title="t('UILoginConfirmTitle')"
    :close-on-click-overlay="true"
    :show-cancel-button="true"
    :confirm-button-text="t('adaptation20085')"
    :cancel-button-text="t('UIPrivacyDisagree')"
    @confirm="onProtocolConfirm"
    @cancel="onProtocolCancel"
  >
    <div>
      <span>{{ t('UILoginConfirmContent') }}</span>
      <span class="text-primary ml-2 protocol-link" @click="onAgreementTextClick">
        {{ t('UIMine_Setting_UserSecret') }}
      </span>
    </div>
  </GameDialog> -->
</template>

<style scoped lang="scss">
.login-fullscreen-panel {
  position: fixed;
  inset: 0;
  z-index: 3000;
  background: #000;
}

.login-title-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 0.1rem;
}

.debug-trigger {
  position: absolute;
  left: 0;
  top: 0.3rem;
  color: rgba(255, 255, 255, 0.65);
  font-size: 0.34rem;
  font-family: 'Afacad', sans-serif;
  // line-height: 0.9rem;
  // min-width: 1rem;
  cursor: pointer;
}

.lang-btn {
  display: flex;
  align-items: center;
  gap: 0.3rem;
  border: 0;
  background: transparent;
  cursor: pointer;
  padding: 0.13rem;

  img {
    width: 0.5rem;
    height: 0.52rem;
  }
}

.lang-text {
  font-size: 0.4rem;
  font-weight: 500;
  color: #fff;
}

.language-item {
  align-items: center;
  justify-content: space-between;
  height: 1.2rem;
  margin: 0 0.1rem 0;
  border-bottom: 0.2px solid rgba(255, 255, 255, 0.2);
  display: flex;
  .radio-circle {
    width: 0.42rem;
    height: 0.42rem;
    &--checked {
      &::after {
        width: 0.26rem;
        height: 0.26rem;
      }
    }
  }
}

.debug-account-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  height: 1.1rem;
  border-bottom: 0.2px solid rgba(255, 255, 255, 0.2);
  padding: 0 0.08rem;
  cursor: pointer;
}

.login-form {
  display: flex;
  flex-direction: column;
  text-align: left;
}

.tab-row {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.53rem;
  margin-bottom: 0.5rem;
}

.tab-item {
  border: 0;
  background: transparent;
  font-size: 0.45rem;
  font-family: 'HONOR Sans CN', sans-serif;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.7);
  cursor: pointer;
  padding: 0.13rem 0 0;
  position: relative;

  &--active {
    color: #fff;
    font-weight: 700;

    &::after {
      content: '';
      position: absolute;
      bottom: -0.07rem;
      left: 0;
      right: 0;
      height: 0.033rem;
      background: #fff;
    }
  }
}

.form-fields {
  display: flex;
  flex-direction: column;
  gap: 0.59rem;
}

.input-row {
  display: flex;
  align-items: center;
  height: 1.44rem;
  background: rgba(0, 0, 0, 0.2);
  border-radius: 1.69rem;
  padding-left: 0.41rem;
  position: relative;
  transition: background 0.2s;

  &--filled {
    background: rgba(62, 173, 6, 0.65);
  }
}

.input-icon-wrap {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: center;
  width: 0.56rem;
  height: 0.56rem;
  z-index: 2;
}

.input-icon {
  width: 0.53rem;
  height: 0.53rem;
}

.input-inner {
  flex: 1;
  height: 100%;
  background: rgba(255, 255, 255, 0.8);
  border-radius: 1.69rem;
  display: flex;
  align-items: center;
  margin-left: 0.16rem;
  padding-right: 0.21rem;
  min-width: 0;

  &--plain {
    padding-right: 0.53rem;
  }
}

.area-code-btn {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 0.11rem;
  height: 0.91rem;
  padding: 0 0.2rem;
  margin-left: 0.25rem;
  background: rgba(0, 0, 0, 0.12);
  border-radius: 1.27rem;
  border: 0;
  cursor: pointer;

  span {
    font-size: 0.33rem;
    margin: 0 0.1rem;
    font-weight: 500;
    font-family: 'Afacad', sans-serif;
    color: #000;
  }

  img {
    width: 0.24rem;
    height: 0.13rem;
    margin-left: 0.05rem;
  }
}

.input-field {
  flex: 1;
  height: 100%;
  border: 0;
  background: transparent;
  outline: none;
  font-size: 0.38rem;
  font-weight: 500;
  font-family: 'Afacad', sans-serif;
  color: #000;
  padding-left: 0.5rem;
  min-width: 0;

  &::placeholder {
    color: rgba(0, 0, 0, 0.38);
  }
}
.input-field-phone {
  padding-left: 0.1rem;
}

.otp-btn {
  flex-shrink: 0;
  height: 0.91rem;
  padding: 0 0.27rem;
  min-width: 2rem;
  background: linear-gradient(157deg, #55f329 0%, #3ead06 100%);
  border-radius: 1.27rem;
  border: 0;
  cursor: pointer;
  font-size: 0.34rem;
  font-weight: 500;
  font-family: 'Afacad', sans-serif;
  color: #fff;
  white-space: nowrap;

  &--disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }
}

.eye-btn {
  flex-shrink: 0;
  width: 0.59rem;
  height: 0.59rem;
  border: 0;
  background: transparent;
  cursor: pointer;
  display: flex;
  align-items: center;
  justify-content: center;

  img {
    width: 0.59rem;
    height: 0.56rem;
    pointer-events: none;
  }
}

.error-snackbar {
  background: rgba(250, 43, 75, 0.18);
  border-radius: 0.4rem;
  padding: 0.2rem 0.36rem;
  margin-top: 0.32rem;
  font-size: 0.3rem;
  font-weight: 500;
  line-height: 1.35;
  color: #fff;
  text-align: center;
  word-break: break-word;
  box-shadow: inset 0 0 0 1px rgba(250, 43, 75, 0.45);
}

.snackbar-enter-active,
.snackbar-leave-active {
  transition:
    opacity 0.25s ease,
    transform 0.25s ease;
}

.snackbar-enter-from,
.snackbar-leave-to {
  opacity: 0;
  transform: translateY(-0.16rem);
}

.bottom-area {
  margin-top: 0.6rem;
  display: flex;
  flex-direction: column;
  gap: 0.27rem;
}

.action-links {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 0 0.05rem;
}

.link-btn {
  border: 0;
  background: transparent;
  font-size: 0.41rem;
  font-weight: 500;
  min-width: 2.5rem;
  font-family: 'PingFang SC', 'HONOR Sans CN', sans-serif;
  color: #f9f9f9;
  cursor: pointer;
  padding: 0.08rem 0.1rem;

  text-align: center;
  background: rgba(0, 0, 0, 0.15);
  border-radius: 0.42rem;
}

.agreement-row {
  display: flex;
  align-items: center;
  gap: 0.13rem;
  padding: 0 0.13rem;
}

.radio-circle {
  width: 0.35rem;
  height: 0.35rem;
  &--checked {
    &::after {
      width: 0.22rem;
      height: 0.22rem;
    }
  }
}

.agreement-text {
  font-size: 0.27rem;
  font-weight: 500;
  color: #fff;
  font-family: 'PingFang SC', 'HONOR Sans CN', sans-serif;
}

.agreement-text--link {
  cursor: pointer;
}

.protocol-link {
  cursor: pointer;
}

.primary-btn {
  height: 1.44rem;
}

.register-tip {
  background: rgba(220, 38, 38, 0.08);
  backdrop-filter: blur(8.5px);
  -webkit-backdrop-filter: blur(8.5px);
  border: 0.5px solid rgba(249, 249, 249, 0.08);
  border-radius: 0.8rem;
  padding: 0.12rem 0.26rem;
  font-size: 0.3rem;
  font-weight: 400;
  font-family: 'PingFang SC', 'HONOR Sans CN', sans-serif;
  color: rgba(255, 255, 255, 0.85);
  line-height: 1.5;
  text-align: center;
}

// Short foldable cover screens keep the complete login form in view.
// Preserve a 44px touch target while reducing the tall portrait spacing.
@media (max-height: 500px) {
  .tab-row {
    margin-bottom: 10px;
  }
  .form-fields {
    gap: 10px;
  }
  .input-row,
  .primary-btn {
    height: 44px;
    flex-shrink: 0;
  }
  .bottom-area {
    margin-top: 12px;
    gap: 8px;
  }
}
</style>

<style lang="scss">
@use '@/styles/mixins' as *;

:root[data-theme='light'] .login-dialog {
  @include light-panel-dialog;

  .input-row--filled {
    background: #05c297;
  }

  .otp-btn {
    background: #05c297;
  }

  .primary-btn {
    background: #05c297;
    border: 0.5px solid rgba(242, 242, 242, 0.8);
    color: #fbfbfb;
  }

  .register-tip {
    background: rgba(255, 255, 255, 0.8);
    border-color: transparent;
    color: rgba(15, 8, 8, 0.69);
  }
}
</style>
