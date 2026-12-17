import { useGameStore } from '@/stores/game'
import { pinia } from '@/stores/pinia'
import { showGameToast } from '@/components/Toast'
import { t } from '@/i18n'
import { resolvePartnerFeature, safePartnerUrl } from './partnerPolicy'

/** Native hosts claim this cancelable event with preventDefault() before opening its URL. */
export function openPartnerFeatureUrl(key: string, rawUrl: string, mode = 'self'): boolean {
  const url = safePartnerUrl(rawUrl)
  if (!url) return false
  if (mode === 'native') {
    const handled = !window.dispatchEvent(
      new CustomEvent('partner:open-url', {
        cancelable: true,
        detail: { key, url, openMode: 'native' },
      }),
    )
    if (!handled) showGameToast(t('UIClub_Fail'))
    return handled
  }
  if (mode === 'blank') {
    window.open(url, '_blank', 'noopener,noreferrer')
  } else window.location.assign(url)
  return true
}

export function handlePartnerFeatureAction(key: string, fallback?: () => void): boolean {
  const rule = resolvePartnerFeature(useGameStore(pinia), key)
  if (rule?.action === 'hide') return true
  if (rule?.action === 'redirect') {
    openPartnerFeatureUrl(key, rule.url || '', rule.open_mode)
    return true
  }
  fallback?.()
  return false
}
