// Isolated component fixture: all HTTP calls are local test data; no real reports or reviews are sent.
import { createApp, defineComponent, h, ref } from 'vue'
import { createRouter, createMemoryHistory } from 'vue-router'
import Vant from 'vant'
import 'vant/lib/index.css'
import '@/styles/main.scss'
import { pinia } from '@/stores/pinia'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import http from '@/api/http'
import GameDialog from '@/components/Dialog/GameDialog.vue'
import SafetyGuardPanelContent from '@/components/Dialog/panels/SafetyGuardPanelContent.vue'
import MineClubReportHistoryView from '@/views/mine/career/club/MineClubReportHistoryView.vue'
import { t } from '@/i18n'

document.documentElement.style.fontSize = `${innerWidth / 10}px`
const params = new URLSearchParams(location.search)
const mode = params.get('mode') || 'report'
const count = Number(params.get('count') ?? 3)
const calls: any[] = []
const rows = ['山海','阿北','小满','木木','南风','云舟','白露','远山']
const candidates = Array.from({ length: count }, (_, i) => ({ user_id: 31+i, random_id: 102683+i, name: rows[i % rows.length], club_id: 7, is_seated: i % 3 !== 2 }))
let submissionAttempts = 0
let completeCandidates: (() => void) | null = null
Object.assign(window, { completeReportPlayers: () => completeCandidates?.() })
const allRecords = Array.from({ length: 27 }, (_, i) => ({ id: 701 - i, room_id: 806618, room_name: i < 26 ? '深海桌' : '松林桌', target_user_id: 31+i, target_random_id: 102683+i, target_name: rows[i % 8], status: [1,3,4][i % 3], create_time: 1796558400-i, date: i < 26 ? '2026-12-06' : '2026-12-05' }))
http.defaults.adapter = async config => {
  const body = typeof config.data === 'string' ? JSON.parse(config.data) : config.data
  const xClub = String(config.headers.get('X-Club') || '')
  calls.push({ url: config.url, body, xClub })
  if (config.url?.includes('/report/history') && (body.club_id !== 7 || xClub !== '7')) {
    return { data: { code: 90006, message: 'club login required', data: null }, status: 200, statusText: 'OK', headers: {}, config }
  }
  if (config.url?.includes('/report/submit') && ++submissionAttempts === 1 && params.has('timeout')) throw new Error('timeout')
  let data: any = { data: [], total: 0 }
  if (config.url?.includes('/report/candidates')) {
    if (params.has('loading')) await new Promise<void>(resolve => { completeCandidates = resolve })
    if (params.has('candidate_error')) return { data: { code: 90006, message: 'not eligible', data: null }, status: 200, statusText: 'OK', headers: {}, config }
    data = { items: candidates, total: candidates.length }
  }
  if (config.url?.includes('/report/submit')) data = { ids: [701, 702] }
  if (config.url?.includes('/report/history')) data = { items: allRecords.slice(body.offset, body.offset + body.limit), total: allRecords.length, limit: body.limit, offset: body.offset }
  return { data: { code: 0, message: '', data }, status: 200, statusText: 'OK', headers: {}, config }
}
const app = createApp(defineComponent({ setup() {
  const show = ref(true)
  return () => mode === 'history' ? h(MineClubReportHistoryView) : h(GameDialog, { class: 'game-dialog--table-glass', dialogWidth: '8.107rem', show: show.value, showFooter: false, showConfirmButton: false, bodyMaxHeight: 'none' }, () => h(SafetyGuardPanelContent, { tribeId: 7, roomId: 806618, selfRandomId: 999999, canReport: mode !== 'observer', onReportSubmitted: () => { show.value = false } }))
} }))
app.use(pinia)
useGameStore(pinia).sessionToken = 'isolated-component-test'
useUserInfoStore(pinia).currentClubId = '7'
app.use(Vant)
app.use(createRouter({ history: createMemoryHistory(), routes: [{ path: '/', component: { render: () => null } }] }))
app.mount('#app')
Object.assign(window, { tribeReportFixture: { calls, t } })
