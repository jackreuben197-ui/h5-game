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
const attachLogs = ref(false)
watch(account, (_, previous) => {
  attachLogs.value = false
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
  const includeLogs = attachLogs.value
  const description = content.value.trim() || (includeLogs ? t('UIMineFeedback_AttachLogs') : '')
  if (!description) {
    showFailToast(t('UIClub_Please3'))
    return
  }

  submitting.value = true
  try {
    let logUrl: string | undefined
    if (includeLogs) {
      try {
        logUrl = await uploadDiagnostics(userId)
      } catch {
        showFailToast(t('UIGlobalCustomerServiceChat_Fail2'))
        return
      }
      if (account.value !== userId) return
    }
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
    attachLogs.value = false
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

      <label v-if="account" class="attach-logs">
        <input v-model="attachLogs" type="checkbox" :disabled="submitting" />
        <span>
          {{ t('UIMineFeedback_AttachLogs') }}
          <small>{{ t('UIMineFeedback_LogDetails') }}</small>
        </span>
      </label>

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

.attach-logs {
  display: flex;
  align-items: flex-start;
  gap: 0.2rem;
  margin-top: 0.3rem;
  font-size: 0.38rem;
  line-height: 1.45;
  cursor: pointer;

  input {
    flex: none;
    width: 0.44rem;
    height: 0.44rem;
    margin: 0.05rem 0 0;
    accent-color: #05c297;
    appearance: auto;
  }

  small {
    display: block;
    font-size: 0.32rem;
    margin-top: 0.07rem;
    opacity: 0.8;
  }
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
