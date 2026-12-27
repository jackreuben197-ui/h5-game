import type { OfficialLinkConfig } from '../../api/models/config'
import { normalizeAppDownloadUrl } from '../../utils/appDownloadUrl.ts'

export function readOfficialChannel(href: string): string {
  try {
    const url = new URL(href)
    const hashQuery = url.hash.includes('?') ? url.hash.slice(url.hash.indexOf('?') + 1) : ''
    return (new URLSearchParams(hashQuery).get('channel')?.trim() || url.searchParams.get('channel') || '').trim()
  } catch {
    return ''
  }
}

function imageUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.trim()) return ''
  try {
    const url = new URL(value.trim())
    return ['https:', 'http:'].includes(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}

export function officialActivityCacheKey(href: string): string {
  const url = new URL(href)
  return JSON.stringify([url.origin, readOfficialChannel(href)])
}

function positiveId(value: unknown): number {
  const id = Number(value)
  return Number.isSafeInteger(id) && id > 0 ? id : 0
}

interface ClubVisibilityInfo {
  club_id?: number | string
  random_id?: number | string
  user_level?: number | string
}

export function isOfficialLobbyWalletClub(
  link: OfficialLinkConfig | null | undefined,
  club: ClubVisibilityInfo,
): boolean {
  if (!link?.lobby_wallet_club_id) return false
  return positiveId(club.club_id) === link.lobby_wallet_club_id ||
    (link.lobby_wallet_club_random_id > 0 && positiveId(club.random_id) === link.lobby_wallet_club_random_id)
}

export function isHiddenOfficialLobbyWalletClub(
  link: OfficialLinkConfig | null | undefined,
  club: ClubVisibilityInfo,
): boolean {
  return Number(club.user_level) !== 1 && isOfficialLobbyWalletClub(link, club)
}

export type OfficialActivityConfig = Pick<OfficialLinkConfig,
  'tribe_id' | 'activity_title' | 'activity_content' | 'activity_links' | 'activity_switch'>

export function normalizeOfficialActivity(value: unknown): OfficialActivityConfig {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const tribeId = Number(source.tribe_id)
  const bound = Number.isSafeInteger(tribeId) && tribeId > 0
  return {
    tribe_id: bound ? tribeId : 0,
    activity_switch: Number(source.activity_switch) === 2 ? 2 : 1,
    activity_title: bound && typeof source.activity_title === 'string' ? source.activity_title : '',
    activity_content: bound && typeof source.activity_content === 'string' ? source.activity_content : '',
    activity_links: bound && Array.isArray(source.activity_links)
      ? source.activity_links.filter((link): link is string => typeof link === 'string' && !!imageUrl(link))
      : [],
  }
}

/** This config belongs to the current URL only; never restore it from a shared domain cache. */
export function normalizeOfficialLink(value: unknown): OfficialLinkConfig {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const config = source.version === 'A' || source.version === 'B' ? source : {}
  const activity = normalizeOfficialActivity(source)
  const supportUserId = Number(source.support_user_id)
  const walletClubId = config.version === 'B' ? positiveId(config.lobby_wallet_club_id) : 0
  return {
    version: config.version === 'B' ? 'B' : 'A',
    desktop_name: typeof config.desktop_name === 'string' ? config.desktop_name.trim() : '',
    desktop_icon: imageUrl(config.desktop_icon),
    lobby_icon: config.version === 'B' ? imageUrl(config.lobby_icon) : '',
    app_download_url: normalizeAppDownloadUrl(config.app_download_url),
    ...activity,
    club_id: positiveId(config.club_id),
    lobby_wallet_tribe_id: walletClubId ? positiveId(config.lobby_wallet_tribe_id) : 0,
    lobby_wallet_club_id: walletClubId,
    lobby_wallet_club_random_id: walletClubId ? positiveId(config.lobby_wallet_club_random_id) : 0,
    lobby_wallet_club_name: walletClubId && typeof config.lobby_wallet_club_name === 'string'
      ? config.lobby_wallet_club_name.trim() : '',
    support_im_rid: activity.tribe_id > 0 && typeof source.support_im_rid === 'string'
      ? source.support_im_rid.trim() : '',
    support_user_id: activity.tribe_id > 0 && Number.isSafeInteger(supportUserId) && supportUserId > 0
      ? supportUserId : 0,
  }
}
