import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { createReportRequestId, groupReportRecords, mergeReportRecords, normalizeReportPlayers } from '../src/utils/tribeReport.ts'

const stubUrl = `data:text/javascript,${encodeURIComponent(`
export const state = { calls: [], envelope: { code: 0, data: null } };
export default { async post(...args) { state.calls.push(args); return { data: state.envelope }; } };
`)}`
const hooks = registerHooks({ resolve(specifier, context, next) {
  return specifier === '@/api/http' ? { url: stubUrl, shortCircuit: true } : next(specifier, context)
} })
const api = await import('../src/api/tribeReport.ts')
const { state } = await import(stubUrl)
hooks.deregister()

test('report candidates deduplicate both groups, exclude self, and never promote display IDs to internal IDs', () => {
  assert.deepEqual(normalizeReportPlayers([
    { randomId: 100, name: 'self', onTable: true },
    { randomId: 101, name: 'left', onTable: false },
    { randomId: 102, userId: 31, name: 'table', onTable: true },
    { randomId: 102, name: 'duplicate', onTable: false },
    { randomId: 0 }, null,
  ], 100), [
    { randomId: 101, userId: 0, name: 'left', onTable: false },
    { randomId: 102, userId: 31, name: 'duplicate', onTable: true },
  ])
})
test('pagination merges the same day across pages and updates duplicate records independently', () => {
  const records = mergeReportRecords([
    { id: 5, date: '2026-12-06', create_time: 200, status: 1 },
  ], [
    { id: 5, date: '2026-12-06', create_time: 200, status: 3 },
    { id: 4, date: '2026-12-06', create_time: 200, status: 1 },
    { id: 3, date: '2026-12-05', create_time: 100, status: 4 },
  ])
  assert.deepEqual(groupReportRecords(records).map(day => [day.date, day.items.map(row => [row.id, row.status])]), [
    ['2026-12-06', [[5, 3], [4, 1]]], ['2026-12-05', [[3, 4]]],
  ])
  assert.deepEqual(groupReportRecords([]), [])
})
test('new report IDs are UUIDs and each submission can retain its original payload', () => {
  const ids = Array.from({ length: 30 }, createReportRequestId)
  assert.equal(new Set(ids).size, ids.length)
  ids.forEach(id => assert.match(id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/))
})
test('identity resolution uses public profiles; submission retains its exact UUID, room, targets and optional remark', async () => {
  state.calls = []
  state.envelope = { code: 0, data: { user_info_by_rid_resp: [{ random_num: 102683, user_id: 31 }, { random_num: 108527, user_id: 0 }] } }
  assert.deepEqual([...await api.resolveReportUserIds([102683, 108527])], [[102683, 31]])
  assert.deepEqual(state.calls[0].slice(0, 2), ['/misc/combine', { api_list: [24], user_info_by_rid_req: { user_random_id: [102683, 108527] } }])
  state.envelope = { code: 0, data: { ids: [701] } }
  const payload = { room_id: 806618, target_user_ids: [31], request_id: createReportRequestId(), remark: '' }
  await api.submitTribeReport(payload)
  await api.submitTribeReport(payload)
  assert.deepEqual(state.calls[1].slice(0, 2), ['/org/tribe/report/submit', payload])
  assert.deepEqual(state.calls[2].slice(0, 2), state.calls[1].slice(0, 2))
})
test('HTTP 200 business failures use message; empty history is successful', async () => {
  state.envelope = { code: 90006, message: 'not eligible', data: null }
  await assert.rejects(api.submitTribeReport({ room_id: 1, target_user_ids: [31], request_id: createReportRequestId() }), { code: 90006, message: 'not eligible' })
  state.envelope = { code: 0, data: { items: [], total: 0, limit: 25, offset: 0 } }
  state.calls = []
  assert.deepEqual((await api.getClubReportHistory({ club_id: 7, limit: 25, offset: 0 })).items, [])
  assert.deepEqual(state.calls[0].slice(0, 2), [
    '/org/club/report/history', { club_id: 7, limit: 25, offset: 0 },
  ])
  assert.equal(state.calls[0][2].xClub, 7)
})
