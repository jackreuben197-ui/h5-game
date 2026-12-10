<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { showFailToast, showSuccessToast } from 'vant'
import type { OrgClubData } from '@/api/models/org'
import { postOrgClubInviTationApi, postOrgClubUserInfoApi } from '@/api/org'
import { postOssUploadImageApi } from '@/api/oss'
import GameDialog from '@/components/Dialog/GameDialog.vue'
import { useInviteShareExport } from '@/composables/useInviteShareExport'
import { t } from '@/i18n'
import { useUserInfoStore } from '@/stores/userInfo'
import {
  buildChannelAgentInviteUrl,
  buildChannelPlayerInviteUrl,
  buildChannelRegisterUrl,
  isPrivateDomainMode,
  resolveChannelClubInviteFields,
} from '@/utils/channelPackage'
import { extractInvitationCode } from '@/utils/clubInvitation'
import { isTelegramMiniAppEnv } from '@/utils/environment'
import { appendInvitationRandomId } from '@/utils/playerInvitation'
import { generateQrCodeUrl } from '@/utils/qrcode'
import imgInviteCover from '@/assets/images/club_invite_cover.png'
import imgModalClose from '@/assets/icons/modal_close.svg'

const props = defineProps<{ club: OrgClubData | null }>()
const showInvitePopup = defineModel<boolean>('show', { default: false })
const userInfoStore = useUserInfoStore()
const displayClub = computed(() => props.club)
const isAgent = computed(() => Number(displayClub.value?.user_level) === 4)
let inviteRequestId = 0
const imgInviteQr = ref('')
const agentInviteCode = ref('')
const agentShareNickname = ref('')
const agentShareRandomId = ref('')

const inviteModalRef = ref<HTMLElement | null>(null)
const inviteShareImage = ref('')
const savingInviteShare = ref(false)
let inviteShareGenerationId = 0
let telegramInviteShareUrl = ''
let inviteLongPressTimer: number | null = null
let inviteTouchStart: { x: number; y: number } | null = null
const { exporting: generatingInviteShare, generateImage: generateInviteShare } =
  useInviteShareExport({
    target: inviteModalRef,
    onError: (error) => {
      console.error('generateInviteShare error', error)
      showFailToast(t('UIClub_SaveFail2'))
    },
  })

const clubName = computed(() => displayClub.value?.club_name || t('UIClub_Creat_2LvGNmS7'))
const clubAlias = computed(() => displayClub.value?.tribe_name || 'XXXX')
const clubId = computed(() => String(displayClub.value?.random_id || '--'))
const shareAgentNickname = computed(() =>
  String(agentShareNickname.value || userInfoStore.userInfo?.user?.nickname || '--'),
)
const shareAgentId = computed(() =>
  String(agentShareRandomId.value || userInfoStore.userInfo?.user?.un_id || '--'),
)
function closeInvitePopup(): void {
  clearInviteLongPressTimer()
  inviteShareGenerationId += 1
  inviteShareImage.value = ''
  telegramInviteShareUrl = ''
  showInvitePopup.value = false
}

async function prepareInviteShareImage(): Promise<void> {
  if (
    !showInvitePopup.value ||
    !imgInviteQr.value ||
    inviteShareImage.value ||
    generatingInviteShare.value
  ) {
    return
  }

  const generationId = ++inviteShareGenerationId
  const imageUrl = await generateInviteShare()
  if (generationId === inviteShareGenerationId && showInvitePopup.value && imageUrl) {
    inviteShareImage.value = imageUrl
  }
}

function resolveUploadedImageUrl(raw: unknown): string {
  if (typeof raw === 'string') return raw.trim()
  if (!raw || typeof raw !== 'object') return ''

  const data = raw as Record<string, unknown>
  const candidates = [data.url, data.file_url, data.fileUrl, data.path, data.data]
  for (const candidate of candidates) {
    const resolved = resolveUploadedImageUrl(candidate)
    if (resolved) return resolved
  }
  return ''
}

async function uploadInviteShareImage(fileName: string): Promise<string> {
  if (telegramInviteShareUrl) return telegramInviteShareUrl

  const response = await fetch(inviteShareImage.value)
  const blob = await response.blob()
  const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' })
  const formData = new FormData()
  formData.append('file', file, fileName)
  const uploadResponse = await postOssUploadImageApi(
    formData as unknown as Parameters<typeof postOssUploadImageApi>[0],
  )
  if (uploadResponse.code !== 0) {
    throw new Error(uploadResponse.message || t('UIClub_SaveFail2'))
  }

  const uploadedUrl = resolveUploadedImageUrl(uploadResponse.data)
  if (!uploadedUrl) throw new Error(t('UIClub_SaveFail2'))
  const absoluteUrl = new URL(uploadedUrl, window.location.href).href
  if (!absoluteUrl.startsWith('https://')) throw new Error(t('UIClub_SaveFail2'))
  telegramInviteShareUrl = absoluteUrl
  return absoluteUrl
}

async function requestTelegramInviteDownload(fileName: string): Promise<void> {
  const webApp = window.Telegram?.WebApp
  if (
    !webApp ||
    typeof webApp.downloadFile !== 'function' ||
    typeof webApp.isVersionAtLeast !== 'function' ||
    !webApp.isVersionAtLeast('8.0')
  ) {
    throw new Error(t('UIClub_SaveFail2'))
  }

  const url = await uploadInviteShareImage(fileName)
  const downloadFile = webApp.downloadFile.bind(webApp)

  await new Promise<void>((resolve, reject) => {
    try {
      downloadFile({ url, file_name: fileName }, (accepted) => {
        if (accepted) showSuccessToast(t('UIClub_DoneSave'))
        resolve()
      })
    } catch (error) {
      reject(error)
    }
  })
}

async function downloadInviteShareImage(): Promise<void> {
  if (!inviteShareImage.value) return

  const fileName = `club-invite-${displayClub.value?.random_id || Date.now()}.jpg`
  if (isTelegramMiniAppEnv()) {
    if (savingInviteShare.value) return
    savingInviteShare.value = true
    try {
      await requestTelegramInviteDownload(fileName)
    } catch (error) {
      console.error('telegram invite image download failed', error)
      showFailToast(error instanceof Error ? error.message : t('UIClub_SaveFail2'))
    } finally {
      savingInviteShare.value = false
    }
    return
  }

  const link = document.createElement('a')
  link.href = inviteShareImage.value
  link.download = fileName
  document.body.appendChild(link)
  link.click()
  link.remove()
  showSuccessToast(t('UIClub_DoneSave'))
}

function clearInviteLongPressTimer(): void {
  if (inviteLongPressTimer !== null) {
    window.clearTimeout(inviteLongPressTimer)
    inviteLongPressTimer = null
  }
  inviteTouchStart = null
}

function onInviteShareTouchStart(event: TouchEvent): void {
  if (!isTelegramMiniAppEnv() || event.touches.length !== 1) return
  clearInviteLongPressTimer()
  const touch = event.touches[0]
  inviteTouchStart = { x: touch.clientX, y: touch.clientY }
  inviteLongPressTimer = window.setTimeout(() => {
    inviteLongPressTimer = null
    inviteTouchStart = null
    void downloadInviteShareImage()
  }, 650)
}

function onInviteShareTouchMove(event: TouchEvent): void {
  const touch = event.touches[0]
  if (!touch || !inviteTouchStart) return
  if (
    Math.abs(touch.clientX - inviteTouchStart.x) > 10 ||
    Math.abs(touch.clientY - inviteTouchStart.y) > 10
  ) {
    clearInviteLongPressTimer()
  }
}

watch(
  [showInvitePopup, imgInviteQr],
  () => {
    void prepareInviteShareImage()
  },
  { flush: 'post' },
)

async function generateInviteQrCode(requestId: number): Promise<void> {
  const currentClub = displayClub.value
  if (!currentClub?.club_id) return

  const inviteFields = resolveChannelClubInviteFields(
    currentClub,
    userInfoStore.channelDefaultClub,
  )
  let clubInviteCode = inviteFields.clubInviteCode
  if (!clubInviteCode) {
    try {
      const response = await postOrgClubInviTationApi({ club_id: currentClub.club_id })
      if (response.code !== 0) {
        console.error('generateInviteQrCode API error', response.msg)
        return
      }
      clubInviteCode = extractInvitationCode(response.data)
    } catch (error) {
      console.error('generateInviteQrCode error', error)
      return
    }
    if (requestId !== inviteRequestId || !showInvitePopup.value) return
  }

  const safariBaseUrl =
    inviteFields.safariBaseUrl ||
    String(userInfoStore.currentClub?.safari_base_url || '').trim()
  const inviterRandomId = userInfoStore.userInfo?.user?.un_id
  // 私域（渠道包 / Telegram 俱乐部）走渠道邀请链接，主站走注册链接并带上邀请人。
  const url = isAgent.value && agentInviteCode.value
    ? buildChannelAgentInviteUrl(
        agentInviteCode.value,
        clubInviteCode,
        safariBaseUrl,
        agentShareRandomId.value || inviterRandomId,
      )
    : isPrivateDomainMode()
      ? buildChannelPlayerInviteUrl(inviterRandomId, clubInviteCode, safariBaseUrl)
      : appendInvitationRandomId(
          buildChannelRegisterUrl({ inviteCode: clubInviteCode, safariBaseUrl }),
          inviterRandomId,
        )

  if (!url || (!clubInviteCode && !safariBaseUrl)) return

  try {
    const image = await generateQrCodeUrl(url, { size: 720, margin: 2 })
    if (requestId === inviteRequestId && showInvitePopup.value) imgInviteQr.value = image
  } catch (error) {
    console.error('generateInviteQrCode error', error)
  }
}

async function fetchAgentShareInfo(requestId: number): Promise<void> {
  agentInviteCode.value = ''
  agentShareNickname.value = ''
  agentShareRandomId.value = ''
  if (!isAgent.value) {
    return
  }

  const currentClub = displayClub.value
  const clubId = Number(currentClub?.club_id || 0)
  const userId = Number(currentClub?.user_id ?? userInfoStore.userInfo?.user?.id ?? 0)
  if (!clubId) {
    return
  }

  try {
    const response = await postOrgClubUserInfoApi({
      club_id: clubId,
      user_id: Number.isFinite(userId) && userId > 0 ? userId : undefined,
    })

    if (Number(response.code) !== 0 || !response.data) {
      console.error('fetchAgentShareInfo API error', response.msg)
      return
    }

    if (requestId !== inviteRequestId || !showInvitePopup.value) return
    agentInviteCode.value = String(
      response.data.invite_code || response.data.invitation_code || '',
    ).trim()
    agentShareNickname.value = String(response.data.user_info?.nickname || '').trim()
    agentShareRandomId.value = String(response.data.user_info?.random_id || '').trim()
  } catch (error) {
    console.error('fetchAgentShareInfo error', error)
  }
}

watch(
  [showInvitePopup, () => props.club, () => userInfoStore.userInfo?.user?.un_id],
  async ([visible]) => {
    const requestId = ++inviteRequestId
    clearInviteLongPressTimer()
    inviteShareGenerationId += 1
    imgInviteQr.value = ''
    inviteShareImage.value = ''
    telegramInviteShareUrl = ''
    if (!visible) return
    await fetchAgentShareInfo(requestId)
    if (requestId !== inviteRequestId || !showInvitePopup.value) return
    await generateInviteQrCode(requestId)
  },
  { immediate: true },
)

onBeforeUnmount(() => {
  inviteRequestId += 1
  inviteShareGenerationId += 1
  clearInviteLongPressTimer()
})
</script>

<template>
<GameDialog
  v-model:show="showInvitePopup"
  class="invite-game-dialog"
  :show-footer="false"
  :show-confirm-button="false"
  :close-on-click-overlay="true"
  dialog-width="9.1rem"
  body-max-height="16rem"
>
  <template #title>
    <header class="invite-modal__head">
      <h3>{{ t('UIClub_InviteLink') }}</h3>
      <button
        type="button"
        class="invite-modal__close"
        data-invite-export-ignore
        :aria-label="t('UIBackDialog_ticketsbtnClose')"
        @click="closeInvitePopup"
      >
        <img :src="imgModalClose" alt="" aria-hidden="true" />
      </button>
    </header>
  </template>

  <section class="invite-modal">
    <div ref="inviteModalRef" class="invite-modal__capture">
      <div class="invite-modal__body">
        <p class="invite-modal__subtitle">{{ t('UIClub_Of4') }}</p>
        <div class="invite-modal__cover-wrap">
          <img class="invite-modal__cover" :src="imgInviteCover" :alt="t('UIClub_Text102')" />
        </div>
        <div class="invite-modal__identity">
          <template v-if="isAgent">
            <div class="invite-modal__agent-info">
              <p class="invite-modal__agent-name">{{ shareAgentNickname }}</p>
              <p class="invite-modal__agent-id-row">
                <span class="invite-modal__id-tag">ID</span>
                <span>{{ shareAgentId }}</span>
              </p>
              <!-- <p class="invite-modal__club-name">{{ clubName }}</p> -->
            </div>
          </template>
          <template v-else>
            <p class="invite-modal__club-name">{{ clubName }}</p>
            <p class="invite-modal__club-alias">{{ clubAlias }}</p>
            <p class="invite-modal__id-row">
              <span class="invite-modal__id-tag">ID</span>
              <span>{{ clubId }}</span>
            </p>
          </template>
        </div>
      </div>

      <div class="invite-modal__qr-section">
        <div class="invite-modal__qr-wrap">
          <img
            v-if="imgInviteQr"
            class="invite-modal__qr"
            :src="imgInviteQr"
            :alt="t('UIClub_CodeJoinClub')"
          />
          <div v-else class="invite-modal__qr-placeholder" :aria-label="t('UIClub_Code9')">
            <span></span>
          </div>
        </div>
        <p class="invite-modal__qr-tip">
          {{ t('UIClub_CodeJoin') }}，{{ t('UIClub_Text103') }}
        </p>
      </div>
      <img
        v-if="inviteShareImage"
        class="invite-share-save-target"
        data-invite-export-ignore
        data-allow-native-menu="true"
        :src="inviteShareImage"
        :alt="t('UIClub_Text102')"
        @touchstart="onInviteShareTouchStart"
        @touchmove="onInviteShareTouchMove"
        @touchend="clearInviteLongPressTimer"
        @touchcancel="clearInviteLongPressTimer"
      />
    </div>
    <button
      type="button"
      class="modal-primary-btn invite-share-save-btn"
      data-invite-export-ignore
      :disabled="generatingInviteShare || savingInviteShare || !inviteShareImage"
    >
      <!-- 点击下载逻辑暂时停用，改为长按真实图片唤起浏览器原生保存菜单。 -->
      <img
        v-if="inviteShareImage"
        class="invite-share-save-btn__target"
        data-allow-native-menu="true"
        :src="inviteShareImage"
        :alt="t('UIClub_Text102')"
        @touchstart="onInviteShareTouchStart"
        @touchmove="onInviteShareTouchMove"
        @touchend="clearInviteLongPressTimer"
        @touchcancel="clearInviteLongPressTimer"
      />
      {{
        generatingInviteShare
          ? t('UIChannelC_Loading')
          : savingInviteShare
            ? t('UIClub_Save3') + '...'
            : t('UIClub_LongPressSaveToAlbum')
      }}
    </button>
  </section>
</GameDialog>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.invite-modal {
  position: relative;
  width: 100%;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 0.28rem;
}

.invite-modal__capture {
  position: relative;
  display: flex;
  flex-direction: column;
  gap: 0.4831rem;
  width: 100%;
  padding: 0;
  background: transparent;
}

.invite-share-save-target,
.invite-share-save-btn__target {
  position: absolute;
  z-index: 3;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0.001;
  -webkit-touch-callout: default !important;
  -webkit-user-select: auto;
  user-select: auto;
  -webkit-user-drag: auto;
}

.invite-share-save-btn {
  position: relative;
  overflow: hidden;
}

:global(#invite-share-export) {
  min-height: 0 !important;
  overflow: hidden !important;
  border: 0 !important;
  background: #242424 !important;
  background-image: none !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  filter: none !important;
  transform: none !important;
  color: #f9f9f9 !important;
}

:global(#invite-share-export::before),
:global(#invite-share-export::after),
:global(#invite-share-export *::before),
:global(#invite-share-export *::after) {
  display: none !important;
  content: none !important;
}

:global(#invite-share-export *) {
  animation: none !important;
  transition: none !important;
  box-shadow: none !important;
  backdrop-filter: none !important;
  -webkit-backdrop-filter: none !important;
  filter: none !important;
  -webkit-mask: none !important;
  mask: none !important;
  mix-blend-mode: normal !important;
}

:global(#invite-share-export .game-dialog__card-bg-gradient),
:global(#invite-share-export .game-dialog__card-bg-texture),
:global(#invite-share-export .game-dialog__card-bg-shadow) {
  display: none !important;
}

:global(#invite-share-export .invite-modal__body) {
  background: #2e3132 !important;
  border: 1px solid rgba(255, 255, 255, 0.14) !important;
}

:global(#invite-share-export .invite-modal__id-tag) {
  background: rgba(255, 255, 255, 0.72) !important;
  color: #222 !important;
}

:global(#invite-share-export .game-dialog__body) {
  max-height: none !important;
  overflow: visible !important;
  color: #f9f9f9 !important;
}

:global(#invite-share-export .invite-modal__head h3) {
  padding-left: 0 !important;
  color: #f9f9f9 !important;
}

:global(.invite-game-dialog .game-dialog__card) {
  padding: 0.4187rem 0.4106rem 0.6038rem;
  gap: 0.4831rem;
}

:global(.invite-game-dialog .game-dialog__body) {
  max-height: none !important;
  overflow: visible !important;
}

.invite-modal__head {
  width: 100%;
  display: grid;
  grid-template-columns: 1.0241rem 1fr 1.0241rem;
  align-items: center;
}

.invite-modal__head h3 {
  grid-column: 2;
  margin: 0;
  text-align: center;
  font-size: 0.41866rem;
  font-weight: 500;
  line-height: 1.4;
  padding: 0;
}

.invite-modal__close {
  grid-column: 3;
  width: 1.0241rem;
  height: 1.0241rem;
  border: 0;
  background: transparent;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.invite-modal__close img {
  width: 0.66rem;
  height: 0.66rem;
  object-fit: contain;
}

.invite-modal__body {
  padding: 0.3462rem 0.4187rem 0.1771rem;
  border-radius: 0.72464rem;
  background: linear-gradient(100deg, rgba(255, 255, 255, 0.08), rgba(230, 230, 230, 0.12));
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.3382rem;
}

.invite-modal__subtitle {
  margin: 0;
  font-size: 0.35565rem;
  line-height: 1.35;
}

.invite-modal__cover-wrap {
  width: 100%;
  height: 2.3752rem;
  border-radius: 0.58rem;
  overflow: hidden;
  border: 0.01778rem solid rgba(255, 255, 255, 0.14);
  margin-top: 0;
}

.invite-modal__cover {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.invite-modal__club-name {
  margin: 0;
  font-size: 0.35565rem;
  line-height: 1.35;
}

.invite-modal__agent-info {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.06rem;
  margin: 0;
}

.invite-modal__agent-name {
  margin: 0;
  font-size: 0.4rem;
  line-height: 1.25;
  font-weight: 700;
}

.invite-modal__agent-id-row {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 0.09333rem;
  font-size: 0.32293rem;
  line-height: 1;
  font-weight: 600;
}

.invite-modal__identity {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  width: 100%;
  gap: 0;
}

.invite-modal__club-alias {
  margin: 0;
  font-size: 0.48309rem;
  line-height: 1.2;
  font-weight: 700;
}

.invite-modal__id-row {
  margin: 0;
  display: inline-flex;
  align-items: center;
  gap: 0.09333rem;
  font-size: 0.32293rem;
  line-height: 1;
  font-weight: 600;
}

.invite-modal__id-tag {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 0.46rem;
  height: 0.3rem;
  padding: 0 0.12rem;
  border-radius: 0.13rem;
  background: rgba(255, 255, 255, 0.3);
  font-size: 0.23111rem;
  color: #444;
  font-weight: 600;
}

.invite-modal__qr-wrap {
  position: relative;
  width: 3.33333rem;
  height: 3.33333rem;
  margin: 0 auto;
  border-radius: 0.30747rem;
  background: #fff;
  padding: 0.10667rem;
  border: 0.10067rem solid var(--c-brand);
  overflow: hidden;

  @include theme-light {
    border-color: var(--c-brand);
  }
}

.invite-modal__qr-section {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 0.0966rem;
  width: 100%;
  background: transparent;
}

.invite-modal__qr {
  width: 100%;
  height: 100%;
  object-fit: contain;
}

.invite-modal__qr-placeholder {
  position: relative;
  width: 100%;
  height: 100%;
  border-radius: 0.12rem;
  overflow: hidden;
  background:
    linear-gradient(90deg, rgba(35, 35, 35, 0.08) 50%, transparent 50%) 0 0 / 0.28rem 0.28rem,
    linear-gradient(rgba(35, 35, 35, 0.08) 50%, transparent 50%) 0 0 / 0.28rem 0.28rem,
    #fff;
}

.invite-modal__qr-placeholder span {
  position: absolute;
  left: 50%;
  top: 50%;
  width: 0.58rem;
  height: 0.58rem;
  margin: -0.29rem 0 0 -0.29rem;
  border: 0.055rem solid rgba(105, 190, 255, 0.26);
  border-top-color: var(--c-brand);
  border-radius: 50%;
  animation: invite-qr-loading 0.8s linear infinite;
}

.invite-modal__qr-heart {
  position: absolute;
  left: 50%;
  top: 50%;
  transform: translate(-50%, -50%);
  width: 0.9888rem;
  height: 0.9888rem;
  border-radius: 50%;
  background: #fff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.invite-modal__qr-heart img {
  width: 0.64rem;
  height: 0.64rem;
  object-fit: contain;
}

.invite-modal__qr-tip {
  margin: 0;
  text-align: center;
  font-size: 0.314rem;
  font-weight: 500;
  line-height: 1.3;
  background: transparent;
}

.modal-primary-btn {
  width: 100%;
  min-height: 1.43581rem;
  border: 0;
  border-radius: 1.05574rem;
  font-size: 0.4rem;
  font-weight: 500;
  color: #fff;
  line-height: 1.2;
  padding: 0.2rem 0.4rem;
}

.modal-primary-btn {
  border: 0.01333rem solid rgba(242, 242, 242, 0.8);
  background: linear-gradient(153deg, #05e7ae 8%, #027a5c 72%);
  box-shadow: inset 0 -0.16rem 0.3rem rgba(0, 0, 0, 0.14);

  @include theme-light {
    border-color: transparent;
    background: var(--c-brand);
    box-shadow: none;
  }
}

.modal-primary-btn:disabled {
  opacity: 0.72;
}

@keyframes invite-qr-loading {
  to {
    transform: rotate(360deg);
  }
}

@media (max-width: 340px) {
  .invite-modal { padding-left: 0.3rem; padding-right: 0.3rem; }
  .invite-modal__head h3 { font-size: 0.36rem; }
  .modal-primary-btn { font-size: 0.35rem; }
}
</style>

<style lang="scss">
@use '@/styles/mixins' as *;

// The dialog also opens from the home header (ChannelClubInviteButton), where the club
// detail page styles are not loaded, so the light theme panel has to live here.
:root[data-theme='light'] .invite-game-dialog {
  @include light-panel-dialog;
}
</style>
