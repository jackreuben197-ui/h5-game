import { computed } from 'vue'
import { useAppConfigStore } from '@/stores/appConfig'
import { isChannelPackageHost } from '@/utils/channelPackage'

export function useOfficialWebsite() {
  const app = useAppConfigStore()
  const isOfficialVersionB = computed(() => {
    void app.globalConfig
    return !isChannelPackageHost() && app.officialLink?.version === 'B'
  })
  const isOfficialActivityEnabled = computed(() => app.officialLink.activity_switch !== 2)
  const lobbyWallet = computed(() => isOfficialVersionB.value && app.officialLink.lobby_wallet_club_id > 0
    ? app.officialLink : null)
  return { isOfficialVersionB, isOfficialActivityEnabled, lobbyWallet, officialLink: computed(() => app.officialLink) }
}
