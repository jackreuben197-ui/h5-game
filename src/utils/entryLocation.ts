// 官网 B 联调入口；清空后恢复读取实际访问地址。
// export const TEMPORARY_ENTRY_URL: string = 'https://dahh.chdas12.com/#/?channel=0HbQqG'
export const TEMPORARY_ENTRY_URL: string = ''

export function getEntryLocation(): URL {
  const location = (globalThis as { location?: { href: string } }).location
  return new URL(TEMPORARY_ENTRY_URL || location?.href || 'http://localhost/')
}
