import { computed, ref } from 'vue'
import { showFailToast, showLoadingToast, showToast } from 'vant'
import type { MiscH5DisplayDownloadApp } from '@/api/models/misc'
import { ensureH5DownloadApp, getCachedH5DownloadApp } from '@/bridge/dailyH5DisplayPanel'
import { useWebAppBranding } from '@/composables/useWebAppBranding'
import { officialActivityCacheKey, readOfficialChannel } from '@/features/officialLink/config'
import { t } from '@/i18n'
import { isPartnerVersionD } from '@/session/partnerParams'
import { useAppConfigStore } from '@/stores/appConfig'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { isChannelPackageHost, parseInviteParamsFromLocation } from '@/utils/channelPackage'
import { recordDebugEvent } from '@/utils/debugCapture'
import { isAndroid, isDesktopBrowser, isStandaloneDisplay } from '@/utils/environment'
import { getEntryLocation } from '@/utils/entryLocation'
import { installIosWebClip, isIos, isIosNativeSafari } from '@/utils/iosWebClip'

const isDownloading = ref(false)

/**
 * 官网版本、俱乐部版本共用的常态化下载入口能力：
 * - API 版本（第三方对接）、电脑端、主屏幕快捷方式（standalone）及 Android 设备不展示入口。
 * - 点击后优先打开当前入口配置的下载链接。
 */
export function useAppDownload() {
  const gameStore = useGameStore()
  const appConfig = useAppConfigStore()
  const userInfo = useUserInfoStore()
  const { prepareWebClip } = useWebAppBranding()

  const canShowDownloadEntry = computed(
    () =>
      !isAndroid() &&
      !isDesktopBrowser() &&
      !isStandaloneDisplay() &&
      !isPartnerVersionD(gameStore) &&
      !gameStore.isPartnerTableOnlyMode &&
      !gameStore.isPartnerFeatureHidden('download_app'),
  )

  function preloadDownloadAppData(): void {
    if (!canShowDownloadEntry.value || isIos()) return
    void ensureH5DownloadApp()
  }

  async function downloadWithEntryConfig(downloadDefault: () => void | Promise<void>): Promise<void> {
    if (isDownloading.value) return
    isDownloading.value = true
    const entry = getEntryLocation()
    const entryKey = officialActivityCacheKey(entry.href)
    const inviteCode = parseInviteParamsFromLocation(entry).inviteCode
    try {
      let url: string | undefined
      if (await appConfig.ensurePlatformDomainsReady(true)) {
        if (isChannelPackageHost()) {
          url = await userInfo.ensureChannelAppDownloadUrl()
        } else {
          url = readOfficialChannel(entry.href) ? appConfig.officialLink.app_download_url : ''
        }
      }
      const current = getEntryLocation()
      if (
        officialActivityCacheKey(current.href) !== entryKey ||
        parseInviteParamsFromLocation(current).inviteCode !== inviteCode
      ) return
      if (url === undefined) {
        showFailToast(t('UILanding_Not'))
      } else if (url) {
        // 等待接口后仍可在移动浏览器中打开链接。
        window.location.assign(url)
      } else {
        await downloadDefault()
      }
    } finally {
      isDownloading.value = false
    }
  }

  async function triggerAppDownload(overrideData?: MiscH5DisplayDownloadApp | null): Promise<void> {
    await downloadWithEntryConfig(() => downloadDefaultApp(overrideData))
  }

  async function downloadDefaultApp(overrideData?: MiscH5DisplayDownloadApp | null): Promise<void> {
    if (!isIos()) {
      const cachedUrl = overrideData?.download_url || getCachedH5DownloadApp()?.download_url
      if (cachedUrl) {
        window.open(cachedUrl, '_blank', 'noopener,noreferrer')
        return
      }
      const fetched = await ensureH5DownloadApp()
      const url = fetched?.download_url
      if (url) window.open(url, '_blank', 'noopener,noreferrer')
      else showFailToast(t('UILanding_Not'))
      return
    }

    if (!isIosNativeSafari()) {
      showToast({
        message:
          'iOS ' +
          t('UILanding_Text24') +
          ' Safari ' +
          t('UILanding_Again') +
          '“' +
          t('UIGuildDownloadFightData_Tip17') +
          'APP”',
        duration: 4000,
      })
      return
    }

    const loadingToast = showLoadingToast({ message: t('UILanding_Text18') + '…', duration: 0 })
    try {
      recordDebugEvent('[web-clip]', 'resolve-app-config')
      const appConfig = await prepareWebClip()
      recordDebugEvent('[web-clip]', 'app-config-ready', { hasCustomIcon: appConfig.hasCustomIcon })
      await installIosWebClip({
        label: appConfig.label,
        url: appConfig.url,
        iconUrl: appConfig.iconUrl,
      })
      loadingToast.close()
    } catch (err) {
      loadingToast.close()
      console.error('[web-clip] install failed:', err)
      showFailToast(
        t('UILanding_Fail') +
          '，' +
          t(err instanceof Error && err.name === 'TimeoutError' ? 'adaptation10126' : 'UILanding_Text23'),
      )
    }
  }

  return {
    canShowDownloadEntry,
    isDownloading,
    preloadDownloadAppData,
    triggerAppDownload,
    downloadWithEntryConfig,
  }
}
