import { computed } from 'vue'
import { useAppConfigStore } from '@/stores/appConfig'
import { isChannelPackageHost } from '@/utils/channelPackage'

export function useOfficialWebsite() {
  const app = useAppConfigStore()
  const isOfficialVersionB = computed(() => {
    void app.globalConfig
    return !isChannelPackageHost() && app.officialLink?.version === 'B'
  })
  return { isOfficialVersionB, officialLink: computed(() => app.officialLink) }
}
