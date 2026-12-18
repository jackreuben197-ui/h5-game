<script setup lang="ts">
import { handlePartnerFeatureAction } from '@/session/partnerFeatures'
import { computed, ref, watch } from 'vue'
import { GameDialog } from '@/components/Dialog'
import { useAppConfigStore } from '@/stores/appConfig'
import { t } from '@/i18n'

const show = defineModel<boolean>('show', { required: true })
const app = useAppConfigStore()
const loading = ref(false)
const activity = computed(() => app.officialLink)

async function load() {
  if (handlePartnerFeatureAction('activity')) {
    show.value = false
    return
  }
  if (loading.value) return
  loading.value = true
  try {
    void app.restoreOfficialActivityCache()
    await app.ensureGuestGlobalConfig(true, true)
  } finally {
    loading.value = false
  }
}
watch(
  show,
  (value) => {
    if (value) void load()
  },
  { immediate: true },
)
watch(
  () => activity.value.activity_switch,
  (value) => {
    if (value === 2) show.value = false
  },
)
</script>

<template>
  <GameDialog
    v-model:show="show"
    :title="t('UIChannelC_Announcements')"
    :close-on-click-overlay="true"
    @confirm="show = false"
  >
    <div class="official-activity" :aria-busy="loading">
      <h3 v-if="activity.activity_title">{{ activity.activity_title }}</h3>
      <p v-if="activity.activity_content" class="activity-content">
        {{ activity.activity_content }}
      </p>
      <a
        v-for="(link, index) in activity.activity_links"
        :key="index"
        :href="link"
        target="_blank"
        rel="noopener noreferrer"
      >
        {{ link }}
      </a>
      <p
        v-if="
          !activity.activity_title && !activity.activity_content && !activity.activity_links.length
        "
      >
        {{ t('UIChannelC_NoResults') }}
      </p>
    </div>
  </GameDialog>
</template>

<style scoped lang="scss">
.official-activity {
  display: flex;
  flex-direction: column;
  gap: 0.24rem;
  color: #fff;
  font-size: 0.4rem;
  line-height: 1.6;
  overflow-wrap: anywhere;
  h3,
  p {
    margin: 0;
  }
  h3 {
    text-align: center;
  }
  a {
    color: var(--c-brand, #69beff);
    text-decoration: underline;
  }
}
.activity-content {
  white-space: pre-wrap;
}
</style>
