<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { showFailToast, showSuccessToast } from 'vant'
import { postMiscReportFeedbackQuestIonApi } from '@/api/misc'
import { postOssUploadLogApi } from '@/api/oss'
import { diagnosticFile } from '@/utils/tableDiagnostics'
import { useGameStore } from '@/stores/game'
import mainBgUrl from '@/assets/images/main_bg.webp'
import HeaderBack from '@/components/HeaderBack/HeaderBack.vue'
import { t } from '@/i18n'

const title = computed(() => t('PageMineMessageBoard'))

// 主容器背景图：全页面共用一张底图。
const backgroundStyle = computed(() => ({
  backgroundImage: `url(${mainBgUrl})`,
}))
const content = ref('')
const submitting = ref(false)
const game = useGameStore()
const account = computed(() => game.isRealUser ? game.loginUserId : '')
watch(account, (_, previous) => {
  if (previous) content.value = ''
}, { flush: 'sync' })

async function uploadDiagnostics(userId: string): Promise<string> {
  const file = await diagnosticFile(userId)
  if (!userId || account.value !== userId) throw new Error('Account changed')
  const form = new FormData()
  form.append('file', file)
  const response = await postOssUploadLogApi(form)
  if (response.code !== 0 || typeof response.data !== 'string' || !response.data.trim()) {
    throw new Error('No log URL')
  }
  return response.data.trim()
}

async function submitMessage(): Promise<void> {
  if (submitting.value) return
  const userId = account.value
  const description = content.value.trim()
  if (!description) {
    showFailToast(t('UIClub_Please3'))
    return
  }

  submitting.value = true
  try {
    // 日志只是留言的附件。存储不可用或上传失败时仍提交文字。
    const logUrl = userId ? await uploadDiagnostics(userId).catch(() => undefined) : undefined
    if (account.value !== userId) return
    const response = await postMiscReportFeedbackQuestIonApi({
      title: 'H5' + t('UIClub_Text60'),
      description,
      ...(logUrl ? { log_url: logUrl } : {}),
    })
    if (account.value !== userId) return
    if (response.code !== 0) {
      throw new Error(typeof response.msg === 'string' ? response.msg : t('Uiwithdrawfailed'))
    }
    showSuccessToast(t('Uiwithdrawsuccessfully'))
    content.value = ''
  } catch (error) {
    const message = error instanceof Error ? error.message : t('Uiwithdrawfailed')
    showFailToast(message)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="page-shell mine-glass-page board-page" :style="backgroundStyle">
    <HeaderBack :title="title" />

    <div class="content-wrap">
      <p class="tip">{{ t('UIClub_Of3') }}</p>

      <textarea
        v-model="content"
        :disabled="submitting"
        class="board-input"
        maxlength="1000"
        :placeholder="t('UIClub_Of2')"
      ></textarea>

      <button class="submit-btn" type="button" :disabled="submitting" @click="submitMessage">
        {{ submitting ? t('UIClub_Submitting') + '...' : t('sr_r9ccGtey') }}
      </button>
    </div>
  </div>
</template>

<style scoped lang="scss">
.mine-glass-page {
  height: 100dvh;
  html[data-channel-package='1'] & {
    height: var(--app-full-height, var(--app-viewport-height, 100dvh));
    min-height: var(--app-full-height, var(--app-viewport-height, 100dvh));
  }
  color: #f3f3f3;
  background-size: cover;
  background-position: center;
  background-repeat: no-repeat;
}

.board-page {
  display: flex;
  flex-direction: column;
  // padding-top: calc(env(safe-area-inset-top) + 0.46rem);
  padding-bottom: calc(env(safe-area-inset-bottom) + 0.7rem);
}

.content-wrap {
  padding: 0 0.45rem 1.7rem;
  min-height: 0;
  overflow-y: auto;
}

.tip {
  margin: 0.24rem 0 0;
  font-size: 0.31rem;
}

.board-input {
  margin-top: 0.18rem;
  width: 100%;
  height: min(6.3rem, 36dvh);
  border-radius: 0.8rem;
  border: 0.02rem solid rgba(249, 249, 249, 0.14);
  background: rgba(255, 255, 255, 0.03);
  backdrop-filter: blur(8.5px);
  -webkit-backdrop-filter: blur(8.5px);
  color: #fff;
  font-size: 0.42rem;
  padding: 0.34rem;
  resize: none;

  &::placeholder {
    color: rgba(255, 255, 255, 0.6);
  }
}

.submit-btn {
  position: fixed;
  bottom: calc(env(safe-area-inset-bottom) + 1rem);
  left: 0.45rem;
  right: 0.45rem;
  border: 0.02rem solid rgba(249, 249, 249, 0.1);
  border-radius: 0.8rem;
  height: 1.12rem;
  color: #fff;
  font-size: 0.5rem;
  background: rgba(255, 255, 255, 0.10);
  backdrop-filter: blur(8.5px);
  -webkit-backdrop-filter: blur(8.5px);
  width: auto;
}
</style>

<style lang="scss">
:root[data-theme='light'] .board-page {
  color: rgba(15, 8, 8, 0.85);
  background-image: url('@/assets/images/main_bg_light.webp') !important;

  .back-trigger,
  .back-icon {
    color: rgba(15, 8, 8, 0.85);
  }

  .title {
    text-shadow: none;
  }

  .board-input {
    background: rgba(0, 0, 0, 0.12);
    border-color: transparent;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    color: rgba(15, 8, 8, 0.85);

    &::placeholder {
      color: rgba(15, 8, 8, 0.4);
    }
  }

  .submit-btn {
    background: #05c297;
    border-color: transparent;
    backdrop-filter: none;
    -webkit-backdrop-filter: none;
    color: #fbfbfb;
  }
}
</style>
