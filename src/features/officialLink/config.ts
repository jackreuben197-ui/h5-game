import type { OfficialLinkConfig } from '../../api/models/config'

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

/** This config belongs to the current URL only; never restore it from a shared domain cache. */
export function normalizeOfficialLink(value: unknown): OfficialLinkConfig {
  const source = value && typeof value === 'object' ? value as Record<string, unknown> : {}
  const config = source.version === 'A' || source.version === 'B' ? source : {}
  return {
    version: config.version === 'B' ? 'B' : 'A',
    desktop_name: typeof config.desktop_name === 'string' ? config.desktop_name.trim() : '',
    desktop_icon: imageUrl(config.desktop_icon),
    lobby_icon: config.version === 'B' ? imageUrl(config.lobby_icon) : '',
  }
}
