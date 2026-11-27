import type { ClubActivityEntries } from '@/api/models/org'
import type { ChannelCAction } from './rewards'

const activityEntryKeys = {
  game: 'hand_reward',
  recharge: 'recharge_reward',
  invite: 'invite_reward',
} as const satisfies Record<Exclude<ChannelCAction, 'notice' | 'support'>, keyof ClubActivityEntries>

/** 活动入口仅对 C 版生效；服务端未返回开关时默认隐藏。 */
export function isChannelCActionVisible(
  action: ChannelCAction,
  club: { h5_menu?: number; activity_entries?: ClubActivityEntries } | null,
): boolean {
  if (action === 'notice' || action === 'support') return true
  return Number(club?.h5_menu) === 3 && club?.activity_entries?.[activityEntryKeys[action]] === true
}
