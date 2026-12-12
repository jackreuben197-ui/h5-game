import type { OrgClubSearchInfoData } from '@/api/models/org'
import { isIos } from '@/utils/iosWebClip'
import { isClubLinkContext } from '@/utils/channelPackage'
import {
  clearHomeShortcutCache,
  readHomeShortcutCode,
  resolveHomeShortcutConfig,
  setHomeShortcutRecords,
  writeHomeShortcutCache,
  type HomeShortcutGlobalConfig,
} from '@/utils/homeShortcut'
import nexGameIcon from '@/assets/icons/NEX-GAME.png'
import officialLogoIcon from '@/assets/icons/Official_web_logo.jpeg'

export const DEFAULT_CLUB_NAME = 'NEW-GAME'
export const DEFAULT_CLUB_ICON = nexGameIcon || '/icons/NEX-GAME.png'
export const OFFICIAL_WEB_NAME = '派对德州'
export const OFFICIAL_WEB_ICON = officialLogoIcon || '/icons/Official_web_logo.jpeg'

function normalizedText(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizedHttpUrl(value: unknown): string {
  const raw = normalizedText(value)
  if (!raw) return ''

  try {
    const base = typeof window === 'undefined' ? 'https://platform.invalid/' : window.location.href
    const url = new URL(raw, base)
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : ''
  } catch {
    return ''
  }
}

function iconMimeType(iconUrl: string): string {
  return iconUrl.endsWith('.jpeg') || iconUrl.endsWith('.jpg') ? 'image/jpeg' : 'image/png'
}

function ensureMeta(name: string): HTMLMetaElement | null {
  if (typeof document === 'undefined') return null
  const existing = document.querySelector<HTMLMetaElement>(`meta[name="${name}"]`)
  if (existing) return existing
  const meta = document.createElement('meta')
  meta.name = name
  document.head.appendChild(meta)
  return meta
}

function ensureLink(rel: string): HTMLLinkElement | null {
  if (typeof document === 'undefined') return null
  const existing = document.querySelector<HTMLLinkElement>(`link[rel="${rel}"]`)
  if (existing) return existing
  const link = document.createElement('link')
  link.rel = rel
  document.head.appendChild(link)
  return link
}

export interface SafariAppConfigSource {
  safari_icon_url?: string
  safari_label?: string
}

/** 从桌面重新进入时保留品牌渠道及俱乐部身份，不保存当前业务路由和临时登录参数。 */
export function resolveWebAppStartUrl(baseUrl: string, entryHref: string): string {
  const url = new URL(baseUrl, entryHref)
  const entry = new URL(entryHref)
  const hashQuery = entry.hash.includes('?') ? entry.hash.slice(entry.hash.indexOf('?') + 1) : ''
  const hashParams = new URLSearchParams(hashQuery)
  const channel = normalizedText(hashParams.get('channel')) || normalizedText(entry.searchParams.get('channel'))
  const inviteCode = normalizedText(entry.searchParams.get('invite_code')) || normalizedText(hashParams.get('invite_code'))
  if (channel) url.searchParams.set('channel', channel)
  if (inviteCode) url.searchParams.set('invite_code', inviteCode)
  return url.href
}

export function resolveSafariWebAppConfig(
  club: SafariAppConfigSource | null | undefined,
  platformIconUrl: string = DEFAULT_CLUB_ICON,
  platformLabel: string = DEFAULT_CLUB_NAME,
): { label: string; iconUrl: string; hasCustomIcon: boolean } {
  const label = normalizedText(club?.safari_label) || normalizedText(platformLabel) || DEFAULT_CLUB_NAME
  const customIconUrl = normalizedHttpUrl(club?.safari_icon_url)
  return {
    label,
    iconUrl: customIconUrl || normalizedHttpUrl(platformIconUrl) || platformIconUrl,
    hasCustomIcon: Boolean(customIconUrl),
  }
}

let officialBranding = { label: '', iconUrl: '' }

export function applyOfficialBranding(
  link: { desktop_name?: string; desktop_icon?: string } | null | undefined,
): void {
  officialBranding = {
    label: normalizedText(link?.desktop_name),
    iconUrl: normalizedHttpUrl(link?.desktop_icon),
  }
  if (typeof document === 'undefined' || isClubLinkContext()) return
  applySafariWebAppConfig(null)
}

export function applySafariWebAppConfig(club?: OrgClubSearchInfoData | null): void {
  if (typeof document === 'undefined') {
    return
  }

  const isClub = isClubLinkContext()

  if (isClub) {
    const raw = (club || {}) as Record<string, unknown>
    const customLabel =
      normalizedText(club?.safari_label) ||
      normalizedText(raw.safari_name) ||
      normalizedText(raw.safari_title) ||
      normalizedText(raw.desktop_name) ||
      normalizedText(raw.app_name) ||
      normalizedText(raw.app_title)

    const label = customLabel || DEFAULT_CLUB_NAME

    const customIcon =
      normalizedHttpUrl(club?.safari_icon_url) ||
      normalizedHttpUrl(raw.safari_icon) ||
      normalizedHttpUrl(raw.desktop_icon) ||
      normalizedHttpUrl(raw.app_icon) ||
      normalizedHttpUrl(club?.logo)

    const iconUrl = customIcon || DEFAULT_CLUB_ICON

    document.title = label
    ensureMeta('apple-mobile-web-app-title')?.setAttribute('content', label)
    ensureMeta('application-name')?.setAttribute('content', label)

    const touchIcon = ensureLink('apple-touch-icon')
    touchIcon?.setAttribute('href', iconUrl)

    const favicon = ensureLink('icon')
    favicon?.setAttribute('href', iconUrl)
    favicon?.setAttribute(
      'type',
      iconUrl.endsWith('.jpeg') || iconUrl.endsWith('.jpg') ? 'image/jpeg' : 'image/png',
    )

    try {
      window.localStorage.setItem('dzpk_h5_safari_label', label)
      window.localStorage.setItem('dzpk_h5_safari_icon', iconUrl)
    } catch {}

    updateWebManifest(label, iconUrl, true)
  } else {
    const homeShortcut = resolveHomeShortcutConfig()
    const label = homeShortcut?.label || officialBranding.label || OFFICIAL_WEB_NAME
    const iconUrl = homeShortcut?.iconUrl || officialBranding.iconUrl || OFFICIAL_WEB_ICON
    const isCustom = Boolean(homeShortcut || officialBranding.label || officialBranding.iconUrl)

    document.title = label
    ensureMeta('apple-mobile-web-app-title')?.setAttribute('content', label)
    ensureMeta('application-name')?.setAttribute('content', label)

    const touchIcon = ensureLink('apple-touch-icon')
    touchIcon?.setAttribute('href', iconUrl)

    const favicon = ensureLink('icon')
    favicon?.setAttribute('href', iconUrl)
    favicon?.setAttribute('type', iconMimeType(iconUrl))

    try {
      window.localStorage.removeItem('dzpk_h5_safari_label')
      window.localStorage.removeItem('dzpk_h5_safari_icon')
    } catch {}

    if (homeShortcut) {
      writeHomeShortcutCache(homeShortcut)
    } else if (readHomeShortcutCode()) {
      clearHomeShortcutCache()
    }

    updateWebManifest(label, iconUrl, isCustom)
  }
}

export function applyHomeShortcutFromGlobalConfig(
  config: HomeShortcutGlobalConfig | null | undefined,
): void {
  setHomeShortcutRecords(config?.plat_domain_home_config_info)
  if (typeof document === 'undefined' || !readHomeShortcutCode()) return
  if (isClubLinkContext()) return
  applySafariWebAppConfig(null)
}

export { hasUnresolvedHomeShortcutCode } from '@/utils/homeShortcut'

function updateWebManifest(label: string, iconUrl: string, isCustom: boolean): void {
  if (typeof document === 'undefined') return

  let manifestLink = document.querySelector<HTMLLinkElement>('link[rel="manifest"]')

  if (manifestLink && !manifestLink.dataset.defaultHref) {
    const currentHref = manifestLink.getAttribute('href') || ''
    if (currentHref && !currentHref.startsWith('data:')) {
      manifestLink.dataset.defaultHref = currentHref
    }
  }

  if (!isCustom) {
    const defaultHref = manifestLink?.dataset.defaultHref
    if (manifestLink && defaultHref) {
      manifestLink.setAttribute('href', defaultHref)
    }
    return
  }

  if (isIos()) {
    if (manifestLink) {
      manifestLink.remove()
    }
    return
  }

  const iconType = iconMimeType(iconUrl)

  const manifestData = {
    name: label,
    short_name: label,
    start_url: window.location.href,
    display: 'standalone',
    background_color: '#222627',
    theme_color: '#222627',
    icons: [
      {
        src: iconUrl,
        sizes: '192x192 512x512',
        type: iconType,
        purpose: 'any maskable',
      },
    ],
  }

  const dataUrl =
    'data:application/manifest+json;charset=utf-8,' +
    encodeURIComponent(JSON.stringify(manifestData))

  if (manifestLink) {
    manifestLink.setAttribute('href', dataUrl)
  } else {
    const link = document.createElement('link')
    link.rel = 'manifest'
    link.href = dataUrl
    document.head.appendChild(link)
  }
}
