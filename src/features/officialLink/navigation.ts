import type { NavigationGuard } from 'vue-router'
import { readOfficialChannel } from './config.ts'

export function createOfficialChannelGuard(readEntryHref: () => string): NavigationGuard {
  return (to, from) => {
    // hash 查询在切页时继续携带，确保深链刷新仍使用同一份品牌配置。
    const channel = readOfficialChannel(readEntryHref()) || (
      typeof from.query.channel === 'string' ? from.query.channel : ''
    )
    if (channel && !to.query.channel) {
      return { path: to.path, query: { ...to.query, channel }, hash: to.hash }
    }
  }
}
