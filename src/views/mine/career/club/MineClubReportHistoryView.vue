<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { showFailToast } from 'vant'
import HeaderBack from '@/components/HeaderBack/HeaderBack.vue'
import { getClubReportHistory, type ClubReportRecord } from '@/api/tribeReport'
import { groupReportRecords, mergeReportRecords } from '@/utils/tribeReport'
import { t, toIntlLocale } from '@/i18n'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import mainBgUrl from '@/assets/images/main_bg.webp'
import mainBgLightUrl from '@/assets/images/main_bg_light.webp'

const gameStore = useGameStore()
const userInfoStore = useUserInfoStore()
const records = ref<ClubReportRecord[]>([])
const loading = ref(false)
const refreshing = ref(false)
const finished = ref(false)
const error = ref(false)
const offset = ref(0)
let generation = 0
const groups = computed(() => groupReportRecords(records.value))
const statusKeys: Record<number, string> = { 1: 'UITribeReport_Verifying', 2: 'UITribeReport_Verifying', 3: 'UITribeReport_NoAbnormality', 4: 'UITribeReport_Compensated' }
const backgroundStyle = { '--report-bg-dark': `url(${mainBgUrl})`, '--report-bg-light': `url(${mainBgLightUrl})` }

function dateLabel(date: string) {
  const locale = toIntlLocale()
  const value = new Date(`${date}T00:00:00`)
  return Number.isNaN(value.getTime()) ? date : new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric' }).format(value)
}
async function load() {
  const version = generation
  try {
    const page = await getClubReportHistory({
      club_id: Number(userInfoStore.currentClubId) || 0,
      limit: 25,
      offset: offset.value,
    })
    if (version !== generation) return
    records.value = mergeReportRecords(records.value, page.items)
    offset.value += page.items.length
    finished.value = !page.items.length || offset.value >= page.total
    error.value = false
  } catch (cause) {
    if (version !== generation) return
    error.value = true
    showFailToast(cause instanceof Error && cause.message ? cause.message : t('MSG_LoadFail'))
  } finally {
    if (version === generation) { loading.value = false; refreshing.value = false }
  }
}
function refresh() {
  generation++
  offset.value = 0
  records.value = []
  finished.value = false
  error.value = false
  loading.value = true
  void load()
}
watch(() => [gameStore.sessionToken, userInfoStore.currentClubId], refresh)
</script>

<template>
  <div class="page-shell club-report-page" :style="backgroundStyle">
    <HeaderBack :title="t('UITribeReport_History')" extra-padding />
    <van-pull-refresh v-model="refreshing" class="report-history-scroll" @refresh="refresh">
      <van-list v-model:loading="loading" v-model:error="error" :finished="finished" :error-text="t('error999')" @load="load">
        <section v-for="group in groups" :key="group.date" class="report-day">
          <h2>{{ dateLabel(group.date) }}</h2>
          <div class="report-day-card">
            <article v-for="record in group.items" :key="record.id" class="report-history-record">
              <div class="report-record-heading">
                <strong>{{ record.room_name || '—' }}</strong>
                <span class="report-status" :class="`report-status--${record.status}`">{{ t(statusKeys[record.status] || 'UITribeReport_Verifying') }}</span>
              </div>
              <p class="report-room-id">{{ t('UIMine_WalletMyPaiId') }} {{ record.room_id }}</p>
              <p class="report-target">
<span>{{ t('UITribeReport_Target') }}</span>
<strong>{{ record.target_name || '—' }}</strong>
<small>ID {{ record.target_random_id || '—' }}</small>
</p>
            </article>
          </div>
        </section>
        <p v-if="!records.length && finished" class="report-history-empty">{{ t('UIDialog_NoRecord') }}</p>
      </van-list>
    </van-pull-refresh>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.club-report-page { display: flex; flex-direction: column; height: var(--app-full-height, 100dvh); color: #fff; background: var(--report-bg-dark) center/cover no-repeat; @include theme-light { color: var(--c-text); background-image: var(--report-bg-light); } }
.report-history-scroll { flex: 1; min-height: 0; overflow-y: auto; padding: .3rem .45rem .8rem; }
.report-day { margin-bottom: .65rem; h2 { font-weight: 500; font-size: .37rem; margin: .3rem .1rem .35rem; } }
.report-day-card { background: rgba(33,29,51,.46); border: 1px solid rgba(255,255,255,.12); border-radius: .37rem; padding: 0 .4rem; @include theme-light { background: var(--c-surface); border-color: rgba(0,0,0,.1); } }
.report-history-record { padding: .24rem 0; min-height: 2.48rem; box-sizing: border-box; border-bottom: 1px solid rgba(255,255,255,.26); &:last-child { border-bottom: 0; } @include theme-light { border-bottom-color: rgba(0,0,0,.1); } p { margin: 0; } }
.report-record-heading { display: flex; align-items: flex-start; gap: .25rem; justify-content: space-between; > strong { font-size: .45rem; font-weight: 500; min-width: 0; overflow-wrap: anywhere; } }
.report-status { padding: .06rem .2rem; border-radius: .4rem; font-size: .32rem; line-height: 1.5; white-space: nowrap; background: #ffeabf; color: #724900; }
.report-status--3 { background: #e5e7ef; color: #4d5363; }
.report-status--4 { background: #d5f4e5; color: #196043; }
.report-room-id { font-size: .32rem; opacity: .9; padding: .12rem 0 .45rem; }
.report-target { display: flex; gap: .16rem; align-items: baseline; flex-wrap: wrap; font-size: .35rem; > span { margin-right: .15rem; opacity: .9; } strong { font-size: .37rem; font-weight: 500; overflow-wrap: anywhere; } small { font-size: .32rem; opacity: .9; } }
.report-history-empty { padding-top: 2rem; text-align: center; font-size: .38rem; opacity: .65; }
</style>

<style lang="scss">
// Светлая тема своя: upstream-блоки theme-light выше выключены флагом (см. docs/merge/standing-rules.md),
// поэтому без этого страница оставалась тёмной при входе из светлого «战绩». Цвета как у MineClubCareerView.
:root[data-theme='light'] .club-report-page {
  color: rgba(15, 8, 8, 0.85);
  background-color: #f3f4f6;
  background-image: var(--report-bg-light);

  .report-day-card {
    background: #ffffff;
    border-color: transparent;
  }

  .report-history-record {
    border-bottom-color: rgba(0, 0, 0, 0.1);
  }
}
</style>
