import assert from 'node:assert/strict'
import test from 'node:test'
import { summarizeRoomResults } from '../src/utils/roomRecordResults.ts'
import { formatUC } from '../src/utils/roomVisibility.ts'

test('room detail uses the Unity final balance for both player results and rankings', () => {
  // Seven example balances in hundredths. The unused bring_out field is zero.
  const users = [
    [800000, 790030],
    [500000, 1039832],
    [100500, 0],
    [1400000, 0],
    [1050000, 2287098],
    [5600000, 2775176],
    [200000, 2163866],
  ].map(([bring_in, finally_game_results]) => ({ bring_in, finally_game_results, bring_out: 0 }))
  const { rows, leaders } = summarizeRoomResults(users)
  assert.deepEqual(rows.map(({ net }) => net === null ? null : formatUC(net)), [
    '-99.7', '5398.32', '-1005', '-14000', '12370.98', '-28248.24', '19638.66',
  ])
  assert.deepEqual(leaders.mvp, { user: users[6], value: 1963866 })
  assert.deepEqual(leaders.fish, { user: users[5], value: -2824824 })
  assert.deepEqual(leaders.tuhao, { user: users[5], value: 5600000 })
})

test('missing amounts do not fabricate losses or override a real zero', () => {
  const users = [
    { bring_in: 900, bring_out: 2500 },
    { bring_in: 800, finally_game_results: null },
    { bring_in: 700, finally_game_results: ' ' },
    { bring_in: 600, finally_game_results: 'invalid' },
    { finally_game_results: 1200 },
    { bring_in: '500', finally_game_results: '0', bring_out: 1500 },
    { bring_in: 200, finally_game_results: 200 },
  ]
  const { rows, leaders } = summarizeRoomResults(users)
  assert.deepEqual(rows.map(({ net }) => net), [null, null, null, null, null, -500, 0])
  assert.equal(leaders.tuhao?.user, users[0])
  assert.equal(leaders.fish?.user, users[5])
  assert.equal(leaders.mvp?.user, users[6])
})

test('empty room has no podium and ties retain the first player', () => {
  assert.deepEqual(summarizeRoomResults([]), { rows: [], leaders: {} })
  const player = { bring_in: 100, finally_game_results: 150 }
  const { leaders } = summarizeRoomResults([player, { ...player }])
  for (const leader of Object.values(leaders)) assert.equal(leader.user, player)
})
