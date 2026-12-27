export function normalizeAppDownloadUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  const url = value.trim()
  if (url.length > 2048 || !/^https?:\/\/[^/?#\\]/i.test(url) || /\s/.test(url)) return ''
  try {
    return new URL(url).hostname ? url : ''
  } catch {
    return ''
  }
}
