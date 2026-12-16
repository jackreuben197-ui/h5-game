import { computed } from 'vue'
import { useAppConfigStore } from '@/stores/appConfig'
import { useUserInfoStore } from '@/stores/userInfo'
import { isChannelPackageHost } from '@/utils/channelPackage'
import { resolveSafariWebAppConfig, resolveWebAppStartUrl } from '@/utils/safariWebApp'

/** 页面展示、浏览器主屏幕元数据及描述文件共用当前入口的后台品牌配置。 */
export function useWebAppBranding() {
  const app = useAppConfigStore()
  const user = useUserInfoStore()
  const source = computed(() => {
    // 域名列表就绪后重新判断入口，避免配置加载前误用另一版本的品牌。
    void app.globalConfig
    void app.platformDomainsReady
    if (isChannelPackageHost()) {
      const club = user.channelDefaultClub
      return club ? { safari_label: club.safari_label, safari_icon_url: club.safari_icon_url } : null
    }
    return {
      safari_label: app.officialLink.desktop_name,
      safari_icon_url: app.officialLink.desktop_icon,
    }
  })
  const branding = computed(() => resolveSafariWebAppConfig(source.value))

  async function prepareWebClip() {
    if (!(await app.ensurePlatformDomainsReady())) {
      throw new Error('Web app branding configuration is unavailable')
    }
    if (isChannelPackageHost() && !(await user.ensureChannelDefaultClub())) {
      throw new Error('Club web app branding configuration is unavailable')
    }
    const baseUrl = new URL(import.meta.env?.BASE_URL || '/', window.location.href).href
    const config = resolveSafariWebAppConfig(source.value, new URL('icon-192.png', baseUrl).href)
    return {
      label: config.label,
      iconUrl: config.iconUrl,
      url: resolveWebAppStartUrl(baseUrl, window.location.href),
      hasCustomIcon: config.hasCustomIcon,
    }
  }

  return { source, branding, prepareWebClip }
}
