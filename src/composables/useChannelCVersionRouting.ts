import { watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { useUserInfoStore } from '@/stores/userInfo'

/** 首屏先渲染；渠道配置异步到达后再校正历史链接，避免路由守卫阻塞挂载。 */
export function useChannelCVersionRouting() {
  const route = useRoute()
  const router = useRouter()
  const user = useUserInfoStore()
  const { isVersionCOrD, isVersionD } = useChannelBottomMenu()
  const legacyToC: Record<string, string> = {
    'game-list': 'channel-c-poker',
    'match-index': 'channel-c-mtt',
  }
  const cToLegacy: Record<string, string> = {
    'channel-c-poker': 'game-list',
    'channel-c-mtt': 'match-index',
  }
  const dRouting: Record<string, string> = {
    'game-list': 'channel-c-poker',
    'match-index': 'lobby',
    'channel-c-mtt': 'lobby',
  }
  watch(
    [isVersionCOrD, isVersionD, () => user.channelDefaultClub, () => route.name],
    ([versionCOrD, versionD, club, name]) => {
      if (versionD) {
        const target = dRouting[String(name)]
        if (target) void router.replace({ name: target, query: route.query })
        return
      }
      if (!club) return
      const target = (versionCOrD ? legacyToC : cToLegacy)[String(name)]
      if (target) void router.replace({ name: target, query: route.query })
    },
    { immediate: true },
  )
}
