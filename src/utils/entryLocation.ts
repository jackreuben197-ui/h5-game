/// <reference types="vite/client" />

// 官网 B 本地联调入口，清空后使用实际访问地址。
export const TEMPORARY_ENTRY_URL: string = 'https://dajd.2jdah.com/#/?channel=O5Lq1C'

export function getEntryLocation(): URL {
  const location = (globalThis as { location?: { href: string } }).location
  const localOverride = typeof import.meta.env !== 'undefined' && import.meta.env.DEV
    ? TEMPORARY_ENTRY_URL : ''
  return new URL(localOverride || location?.href || 'http://localhost/')
}
