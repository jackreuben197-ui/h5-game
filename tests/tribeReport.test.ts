import assert from 'node:assert/strict'
import test from 'node:test'
import { registerHooks } from 'node:module'
import { createReportRequestId, groupReportRecords, mergeReportRecords, normalizeReportCandidates } from '../src/utils/tribeReport.ts'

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

test('only API candidates with internal IDs are selectable; server seating flags and departed opponents are preserved', () => {
  assert.deepEqual(normalizeReportCandidates([
    { random_id: 100, user_id: 19, name: 'self', is_seated: true },
    { random_id: 101, user_id: 42, name: 'left', is_seated: false },
    { random_id: 102, user_id: 31, name: 'table', is_seated: true },
    { random_id: 102, user_id: 31, name: 'duplicate', is_seated: false },
    { random_id: 103, name: 'missing internal id' },
    { random_id: 0, user_id: 99 }, null,
  ], 100), [
    { randomId: 101, userId: 42, name: 'left', onTable: false },
    { randomId: 102, userId: 31, name: 'table', onTable: true },
  ])
  assert.deepEqual(normalizeReportCandidates([]), [])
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
test('candidates use the current room without pagination; submission directly uses candidate internal IDs', async () => {
  state.calls = []
  state.envelope = { code: 0, data: { items: [{ user_id: 31, random_id: 102683, name: '山海', is_seated: true }], total: 1 } }
  const page = await api.getTribeReportCandidates({ room_id: 806618 })
  assert.deepEqual(state.calls[0].slice(0, 2), ['/org/tribe/report/candidates', { room_id: 806618 }])
  state.envelope = { code: 0, data: { ids: [701] } }
  const payload = { room_id: 806618, target_user_ids: page.items.map(player => player.user_id), request_id: createReportRequestId(), remark: '' }
  await api.submitTribeReport(payload)
  await api.submitTribeReport(payload)
  assert.deepEqual(state.calls[1].slice(0, 2), ['/org/tribe/report/submit', payload])
  assert.deepEqual(state.calls[2].slice(0, 2), state.calls[1].slice(0, 2))
  assert.equal(state.calls.some(([url]: [string]) => url === '/misc/combine'), false)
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
