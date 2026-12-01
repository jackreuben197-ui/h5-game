// Domain-flow fixtures exercise their supplied URL independently of the temporary debug entry.
export const TEMPORARY_ENTRY_URL = ''

export function getEntryLocation(): URL {
  return new URL(typeof window === 'undefined' ? 'http://localhost/' : window.location.href)
}
