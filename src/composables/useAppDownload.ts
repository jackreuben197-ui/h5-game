import { computed, ref } from 'vue'
import { showFailToast, showLoadingToast, showToast } from 'vant'
import type { MiscH5DisplayDownloadApp } from '@/api/models/misc'
import { ensureH5DownloadApp, getCachedH5DownloadApp } from '@/bridge/dailyH5DisplayPanel'
import { useWebAppBranding } from '@/composables/useWebAppBranding'
import { t } from '@/i18n'
import { isPartnerVersionD } from '@/session/partnerParams'
import { useGameStore } from '@/stores/game'
import { recordDebugEvent } from '@/utils/debugCapture'
import { isAndroid, isDesktopBrowser, isStandaloneDisplay } from '@/utils/environment'
import { installIosWebClip, isIos, isIosNativeSafari } from '@/utils/iosWebClip'

const isDownloading = ref(false)

/**
 * 官网版本、俱乐部版本共用的常态化下载入口能力：
 * - API 版本（第三方对接）、电脑端、主屏幕快捷方式（standalone）及 Android 设备不展示入口。
 * - 点击后沿用现有 H5 下载弹窗的下载流程。
 */
export function useAppDownload() {
  const gameStore = useGameStore()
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

  async function triggerAppDownload(overrideData?: MiscH5DisplayDownloadApp | null): Promise<void> {
    if (isDownloading.value) return

    if (!isIos()) {
      const cachedUrl = overrideData?.download_url || getCachedH5DownloadApp()?.download_url
      if (cachedUrl) {
        window.open(cachedUrl, '_blank', 'noopener,noreferrer')
        return
      }
      isDownloading.value = true
      try {
        const fetched = await ensureH5DownloadApp()
        const url = fetched?.download_url
        if (url) window.open(url, '_blank', 'noopener,noreferrer')
        else showFailToast(t('UILanding_Not'))
      } finally {
        isDownloading.value = false
      }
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

    isDownloading.value = true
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
    } finally {
      isDownloading.value = false
    }
  }

  return {
    canShowDownloadEntry,
    isDownloading,
    preloadDownloadAppData,
    triggerAppDownload,
  }
}
