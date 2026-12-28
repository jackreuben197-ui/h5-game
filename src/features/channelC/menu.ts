import type { PartnerBottomNavCount } from '@/session/partnerPolicy'

/** 服务端 H5 菜单枚举：1=B，2=A，3=C；未配置时使用版本 A。 */
export function resolveChannelMenu(club: { h5_menu?: unknown } | null): 1 | 2 | 3 {
  const menu = Number(club?.h5_menu)
  return menu === 1 || menu === 3 ? menu : 2
}
export function resolvePartnerChannelRoute(name: unknown, count: PartnerBottomNavCount | undefined) {
  if (count === 0) {
    if (
      name === 'game-list' ||
      name === 'match-index' ||
      name === 'channel-c-poker' ||
      name === 'channel-c-mtt'
    ) {
      return 'lobby'
    }
    return
  }
  if (name === 'game-list') return 'channel-c-poker'
  // 商户配置尚未返回时保留赛事深链，避免提前跳回首页。
  if (count === undefined) return
  if (name === 'match-index') return count === 4 ? 'channel-c-mtt' : 'lobby'
  if (name === 'channel-c-mtt' && count !== 4) return 'lobby'
}
