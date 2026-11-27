import assert from 'node:assert/strict'
import test from 'node:test'
import { isChannelCActionVisible } from '../src/features/channelC/activityEntries.ts'
import type { ClubActivityEntries } from '../src/api/models/org.ts'
import type { ChannelCAction } from '../src/features/channelC/rewards.ts'

const rewardActions: ChannelCAction[] = ['game', 'recharge', 'invite']
const enabled: ClubActivityEntries = {
  hand_reward: true,
  recharge_reward: true,
  invite_reward: true,
}

test('C reward entries default to hidden, including absent or incomplete config', () => {
  for (const club of [null, { h5_menu: 3 }, { h5_menu: 3, activity_entries: {} }]) {
    for (const action of rewardActions) {
      assert.equal(isChannelCActionVisible(action, club as never), false)
    }
  }
})

test('each C reward entry follows its own boolean without affecting notice or support', () => {
  const keys = ['hand_reward', 'recharge_reward', 'invite_reward'] as const
  for (const key of keys) {
    const club = {
      h5_menu: 3,
      activity_entries: { hand_reward: false, recharge_reward: false, invite_reward: false, [key]: true },
    }
    assert.deepEqual(
      rewardActions.map((action) => isChannelCActionVisible(action, club)),
      keys.map((entry) => entry === key),
    )
    assert.equal(isChannelCActionVisible('notice', club), true)
    assert.equal(isChannelCActionVisible('support', club), true)
  }
})

test('non-C clubs never expose C reward entries even with stale enabled config', () => {
  for (const h5_menu of [undefined, 1, 2]) {
    for (const action of rewardActions) {
      assert.equal(isChannelCActionVisible(action, { h5_menu, activity_entries: enabled }), false)
    }
  }
})

test('string and numeric truthy values cannot enable boolean entries', () => {
  for (const hand_reward of ['true', 'false', 1, 0, null]) {
    const club = { h5_menu: 3, activity_entries: { ...enabled, hand_reward } }
    assert.equal(isChannelCActionVisible('game', club as never), false)
  }
})
