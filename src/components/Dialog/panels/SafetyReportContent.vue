<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { showFailToast, showSuccessToast } from 'vant'
import { ReportBusinessError, resolveReportUserIds, submitTribeReport, type ReportSubmission } from '@/api/tribeReport'
import { createReportRequestId, type ReportPlayer } from '@/utils/tribeReport'
import { t } from '@/i18n'
import { useGameStore } from '@/stores/game'

const props = defineProps<{ roomId: number; players: ReportPlayer[]; playersError?: boolean }>()
const emit = defineEmits<{ submitted: []; stepChange: [confirming: boolean] }>()
const gameStore = useGameStore()
const accountToken = gameStore.sessionToken
const selectedIds = ref<number[]>([])
const confirmedPlayers = ref<ReportPlayer[] | null>(null)
const remark = ref('')
const submitting = ref(false)
// Keep this exact payload after transport failures: the server may already have accepted it.
const pending = ref<ReportSubmission | null>(null)
watch(confirmedPlayers, (value) => emit('stepChange', !!value))
const selected = computed(() => props.players.filter((player) => selectedIds.value.includes(player.randomId)))

function toggle(player: ReportPlayer) {
  selectedIds.value = selectedIds.value.includes(player.randomId)
    ? selectedIds.value.filter((id) => id !== player.randomId)
    : [...selectedIds.value, player.randomId]
}

async function submit() {
  if (submitting.value || !confirmedPlayers.value?.length || gameStore.sessionToken !== accountToken) return
  submitting.value = true
  try {
    if (!pending.value) {
      const missing = confirmedPlayers.value.filter((player) => !player.userId)
      if (missing.length) {
        const identities = await resolveReportUserIds(missing.map((player) => player.randomId))
        if (gameStore.sessionToken !== accountToken) return
        for (const player of missing) player.userId = identities.get(player.randomId) || 0
      }
      if (confirmedPlayers.value.some((player) => !player.userId)) {
        showFailToast(t('UITribeReport_MissingIdentity'))
        return
      }
    }
    pending.value ??= {
      room_id: props.roomId,
      target_user_ids: [...new Set(confirmedPlayers.value.map((player) => player.userId))],
      request_id: createReportRequestId(),
      remark: remark.value,
    }
    await submitTribeReport(pending.value)
    if (gameStore.sessionToken !== accountToken) return
    pending.value = null
    showSuccessToast(t('UIClub_SubmitSuccess'))
    emit('submitted')
  } catch (error) {
    if (error instanceof ReportBusinessError) pending.value = null
    showFailToast(error instanceof ReportBusinessError && error.message ? error.message : t('UIClub_SubmitFail'))
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div class="safety-report" :class="{ 'safety-report--confirm': confirmedPlayers }">
    <template v-if="!confirmedPlayers">
      <div class="report-heading">
        <strong>{{ t('UITribeReport_SelectPlayers') }}</strong>
        <span>{{ t('UITribeReport_TotalPlayers', players.length) }}</span>
      </div>
      <p class="report-hint">{{ t('UITribeReport_IncludeLeft') }}</p>
      <div class="report-scroll">
        <p v-if="playersError" class="report-empty">{{ t('MSG_LoadFail') }}</p>
        <p v-else-if="!players.length" class="report-empty">{{ t('UIDialog_NoRecord') }}</p>
        <div v-else class="report-players">
          <label v-for="player in players" :key="player.randomId" class="report-player" :class="{ 'report-player--selected': selectedIds.includes(player.randomId) }">
            <span class="report-avatar" aria-hidden="true">{{ player.name.slice(0, 1) }}</span>
            <span class="report-identity">
<strong>{{ player.name || '—' }}</strong>
<small>ID {{ player.randomId }}</small>
</span>
            <small class="report-presence">{{ t(player.onTable ? 'UITribeReport_OnTable' : 'UITribeReport_LeftTable') }}</small>
            <input type="checkbox" :checked="selectedIds.includes(player.randomId)" @change="toggle(player)" />
          </label>
        </div>
      </div>
      <p v-if="players.length > 9" class="report-more">{{ t('UITribeReport_ScrollMore') }}</p>
      <footer class="report-footer">
        <span :class="{ selected: selected.length }">{{ t('selected_count').replace('%s', String(selected.length)) }}</span>
        <button type="button" class="report-submit" :disabled="!selected.length" @click="confirmedPlayers = selected.map(player => ({ ...player }))">
          {{ t('adaptation10231') }}<template v-if="selected.length">（{{ selected.length }}）</template>
        </button>
      </footer>
    </template>
    <template v-else>
      <header class="report-confirm-header">
        <button type="button" :disabled="submitting || !!pending" @click="confirmedPlayers = null">‹ {{ t('UIHappyShop_Return') }}</button>
        <strong>{{ t('UIChatReport') }}</strong>
      </header>
      <div class="report-heading">
<strong>{{ t('UIDanmuShiledTaget') }}</strong>
<span>{{ t('UITribeReport_TotalPlayers', confirmedPlayers.length) }}</span>
</div>
      <div class="report-scroll report-scroll--confirmed">
        <div class="report-players">
          <div v-for="player in confirmedPlayers" :key="player.randomId" class="report-player">
            <span class="report-identity">
<strong>{{ player.name || '—' }}</strong>
<small>ID {{ player.randomId }}</small>
</span>
            <small class="report-presence">{{ t(player.onTable ? 'UITribeReport_OnTable' : 'UITribeReport_LeftTable') }}</small>
          </div>
        </div>
      </div>
      <label class="report-remark-label" for="tribe-report-remark">
<strong>{{ t('UITribeReport_Description') }}</strong>
<small>{{ t('UITribeReport_Optional') }}</small>
</label>
      <textarea id="tribe-report-remark" v-model="remark" :disabled="submitting || !!pending" :placeholder="t('UITribeReport_RemarkPlaceholder')"></textarea>
      <p class="report-hint report-optional">{{ t('UITribeReport_OptionalHint') }}</p>
      <button class="report-submit report-submit--full" type="button" :disabled="submitting" @click="submit">
        {{ t(submitting ? 'UIClub_Submitting' : 'UITribeReport_Submit') }}
      </button>
    </template>
  </div>
</template>

<style scoped lang="scss">
.safety-report { display: flex; flex: 1; flex-direction: column; min-height: 0; padding-top: .35rem; font-size: .37rem; text-align: left; }
.report-heading { display: flex; align-items: center; justify-content: space-between; gap: .2rem; strong { font-size: .44rem; } > span { color: #e0e5ee; font-size: .29rem; flex-shrink: 0; } }
.report-hint { margin: .1rem 0 .25rem; color: #d2d8e4; font-size: .29rem; }
.report-scroll { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; }
.report-players { background: rgba(19, 32, 57, .48); border-radius: .32rem; overflow: hidden; }
.report-player { display: flex; align-items: center; gap: .16rem; min-height: .96rem; padding: .1rem .22rem; box-sizing: border-box; border-bottom: 1px solid rgba(255,255,255,.12); &:last-child { border-bottom: 0; } }
.report-player--selected { background: rgba(0, 111, 113, .55); }
.report-avatar { width: .6rem; height: .6rem; display: grid; place-items: center; border-radius: 50%; background: #637c98; flex-shrink: 0; font-size: .32rem; }
.report-identity { min-width: 0; flex: 1; display: flex; align-items: baseline; gap: .1rem; strong { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: .35rem; } small { flex-shrink: 0; color: #edf0f5; font-size: .26rem; } }
.report-presence { flex-shrink: 0; font-size: .26rem; color: #d2d8e4; margin-left: auto; }
input[type=checkbox] { flex-shrink: 0; appearance: none; width: .42rem; height: .42rem; margin: 0 0 0 .2rem; border: 1px solid #a5b0c3; border-radius: .1rem; &:checked { background: #55ffe2; border-color: #55ffe2; &::after { content: '✓'; display: block; color: #145d59; font-weight: bold; line-height: .4rem; text-align: center; } } }
.report-more { font-size: .26rem; text-align: right; color: #d2d8e4; margin: .2rem 0 0; }
.report-footer { display: flex; align-items: center; gap: .2rem; justify-content: space-between; margin-top: .3rem; border-top: 1px solid rgba(255,255,255,.16); padding-top: .16rem; > span { font-size: .32rem; } .selected { color: #55ffe2; } }
.report-submit { min-height: 1.07rem; width: 57%; padding: .2rem .3rem; border: 0; border-radius: .36rem; background: linear-gradient(180deg,#40b8b0,#0a7b88); color: white; font-size: .42rem; font-weight: 700; &:disabled { background: rgba(155,175,205,.28); color: rgba(240,245,255,.5); } }
.report-confirm-header { display: flex; align-items: center; justify-content: center; position: relative; border-bottom: 1px solid rgba(255,255,255,.16); padding: .1rem 0 .7rem; margin-bottom: .6rem; strong { font-size: .42rem; } button { position: absolute; left: 0; top: .1rem; border: 0; padding: 0; background: transparent; color: #d2d8e4; font-size: .32rem; &:disabled { opacity: .5; } } }
.report-scroll--confirmed { flex: 0 1 auto; max-height: 3.3rem; margin-top: .4rem; .report-player { min-height: 1.1rem; padding: .22rem .35rem; } }
.report-remark-label { display: flex; gap: .25rem; align-items: baseline; margin: .6rem 0 .35rem; small { font-size: .28rem; color: #d2d8e4; } }
textarea { box-sizing: border-box; width: 100%; min-height: 1.2rem; flex: 1; resize: none; border: 0; border-radius: .32rem; padding: .35rem; color: white; background: rgba(19,32,57,.52); font-size: .32rem; &::placeholder { color: #d2d8e4; } }
.report-optional { margin: .65rem 0 .5rem; }
.report-submit--full { width: 100%; flex-shrink: 0; }
.report-empty { text-align: center; color: #d2d8e4; padding: 1rem 0; }
</style>
