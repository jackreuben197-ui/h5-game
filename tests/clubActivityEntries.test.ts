import assert from 'node:assert/strict'
import test from 'node:test'
import { isChannelCActionVisible } from '../src/features/channelC/activityEntries.ts'
import type { ClubActivityEntries } from '../src/api/models/org.ts'
import type { ChannelCAction } from '../src/features/channelC/rewards.ts'

const actions: Array<ChannelCAction | 'share'> = ['game', 'notice', 'recharge', 'invite', 'support', 'share']
const keys = ['hand_reward', 'activity_announcement', 'recharge_reward', 'invite_reward', 'online_customer_service', 'invite_share'] as const
const enabled = Object.fromEntries(keys.map((key) => [key, true])) as unknown as ClubActivityEntries

test('missing C config keeps rewards hidden and defaults announcement, support and share to enabled', () => {
  for (const club of [{ h5_menu: 3 }, { h5_menu: 3, activity_entries: {} }]) {
    assert.deepEqual(actions.map((action) => isChannelCActionVisible(action, club as never)),
      [false, true, false, false, true, true])
  }
})

test('every combination respects six independent switches and preserves entry order', () => {
  for (let mask = 0; mask < 64; mask++) {
    const flags = keys.map((_, index) => Boolean(mask & (1 << index)))
    const activity_entries = Object.fromEntries(keys.map((key, index) => [key, flags[index]])) as unknown as ClubActivityEntries
    const club = { h5_menu: 3, activity_entries }
    assert.deepEqual(actions.map((action) => isChannelCActionVisible(action, club)), flags)
    assert.deepEqual(actions.filter((action) => isChannelCActionVisible(action, club)),
      actions.filter((_, index) => flags[index]))
  }
})

test('non-C clubs never expose C entries even with stale enabled config', () => {
  for (const club of [null, ...[undefined, 1, 2].map((h5_menu) => ({ h5_menu, activity_entries: enabled }))]) {
    for (const action of actions) assert.equal(isChannelCActionVisible(action, club), false)
  }
})

test('only true booleans enable explicitly configured entries', () => {
  for (const value of ['true', 'false', 1, 0, null, false]) {
    for (const [index, key] of keys.entries()) {
      const club = { h5_menu: 3, activity_entries: { ...enabled, [key]: value } }
      assert.equal(isChannelCActionVisible(actions[index]!, club as never), false)
    }
  }
})

test('API v3 ignores h5_menu restriction while preserving six independent switches', () => {
  assert.equal(isChannelCActionVisible('notice', null, { ignoreMenuCheck: true }), false)
  for (const h5_menu of [undefined, 1, 2, 3]) {
    const club = {
      h5_menu,
      activity_entries: {
        hand_reward: true,
        activity_announcement: false,
        recharge_reward: true,
        invite_reward: false,
        online_customer_service: true,
        invite_share: false,
      },
    }
    assert.deepEqual(
      actions.map((action) => isChannelCActionVisible(action, club as never, { ignoreMenuCheck: true })),
      [true, false, true, false, true, false],
    )
  }
})
