import { nextTick, watchEffect } from 'vue'
import type { Router } from 'vue-router'
import type { useAppConfigStore } from '@/stores/appConfig'
import { officialActivityCacheKey } from '@/features/officialLink/config'
import { getEntryLocation } from '@/utils/entryLocation'
import { isChannelPackageHost } from '@/utils/channelPackage'
import { useWebAppBranding } from '@/composables/useWebAppBranding'
import { t } from '@/i18n'

// index.html 在 Vue 下载前读取同一份缓存。仅供启动页展示，不恢复官网版本。
const BRAND_CACHE_KEY = 'dzpk_h5_OFFICIAL_STARTUP_BRAND'

/** 接管 HTML 首帧启动页，直到配置、路由及导航完成首次绘制后才揭开页面。 */
export function setupStartupScreen(
  router: Router,
  config: ReturnType<typeof useAppConfigStore>,
): () => void {
  const screen = document.getElementById('h5-startup-screen')
  if (!screen) return () => {}
  const { source, branding } = useWebAppBranding()

  const logo = screen.querySelector<HTMLImageElement>('.h5-startup-screen__logo')!
  const name = screen.querySelector<HTMLElement>('.h5-startup-screen__name')!
  const label = screen.querySelector<HTMLElement>('.h5-startup-screen__label')!
  const spinner = screen.querySelector<HTMLElement>('.h5-startup-screen__spinner')!
  const retry = screen.querySelector<HTMLButtonElement>('.h5-startup-screen__retry')!
  let active = true
  let frame = 0
  let paintFallback = 0

  screen.hidden = false
  screen.setAttribute('aria-busy', 'true')
  retry.hidden = true
  spinner.hidden = false

  const onLogoError = (): void => {
    // 配置图片不可用时仍可进入官网，不让坏图阻塞启动。
    if (logo.getAttribute('src') === '/icon.png') logo.hidden = true
    else logo.setAttribute('src', '/icon.png')
  }
  const onRetry = (): void => window.location.reload()
  logo.addEventListener('error', onLogoError)
  retry.addEventListener('click', onRetry)

  const stopLabel = watchEffect(() => {
    label.textContent = t('UIChannelC_Loading')
    retry.textContent = t('UILogin_Load')
  })
  const stopBrand = watchEffect(() => {
    if (!config.platformDomainsReady || !config.officialLinkReady) return
    if (isChannelPackageHost() && !source.value) {
      logo.hidden = true
      name.hidden = true
      return
    }
    const brand = branding.value
    logo.setAttribute('src', brand.iconUrl)
    logo.hidden = false
    name.textContent = brand.label
    name.hidden = false
    // 俱乐部临时主域名承载多个邀请入口，不写入仅按官网渠道隔离的首帧缓存。
    if (isChannelPackageHost()) return
    try {
      window.localStorage.setItem(BRAND_CACHE_KEY, JSON.stringify({
        key: officialActivityCacheKey(getEntryLocation().href),
        label: brand.label,
        iconUrl: brand.iconUrl,
      }))
    } catch {
      // 隐私模式或存储配额不足不影响启动。
    }
  })

  const stop = (): void => {
    active = false
    window.cancelAnimationFrame(frame)
    window.clearTimeout(paintFallback)
    stopLabel()
    stopBrand()
    logo.removeEventListener('error', onLogoError)
    retry.removeEventListener('click', onRetry)
    screen.hidden = true
    screen.setAttribute('aria-busy', 'false')
  }

  // isReady 等待本次版本判断、路由重定向、异步页面和样式；nextTick + 双 RAF
  // 再等底部导航挂载与 SVG 尺寸校正。超时仅处理后台页 RAF 暂停，不跳过路由。
  void router.isReady().then(async () => {
    await nextTick()
    if (!active) return
    paintFallback = window.setTimeout(stop, 1000)
    frame = window.requestAnimationFrame(() => {
      frame = window.requestAnimationFrame(stop)
    })
  }).catch(() => {
    if (!active) return
    stopLabel()
    label.textContent = t('error999')
    spinner.hidden = true
    screen.setAttribute('aria-busy', 'false')
    retry.hidden = false
  })

  return stop
}
