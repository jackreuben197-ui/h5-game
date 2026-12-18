import type { ClubActivityEntries } from '@/api/models/org'
import type { ChannelCAction } from './rewards'

const activityEntryKeys = {
  game: 'hand_reward',
  notice: 'activity_announcement',
  recharge: 'recharge_reward',
  invite: 'invite_reward',
  support: 'online_customer_service',
  share: 'invite_share',
} as const satisfies Record<ChannelCAction | 'share', keyof ClubActivityEntries>

/** 活动入口仅对 C 版生效；新增的公告、客服和分享开关默认开启。 */
export function isChannelCActionVisible(
  action: ChannelCAction | 'share',
  club: { h5_menu?: number; activity_entries?: ClubActivityEntries } | null,
): boolean {
  if (Number(club?.h5_menu) !== 3) return false
  const value = club?.activity_entries?.[activityEntryKeys[action]]
  return action === 'notice' || action === 'support' || action === 'share'
    ? value === undefined || value === true
    : value === true
}
