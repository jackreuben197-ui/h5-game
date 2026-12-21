export type PartnerLocaleCode = 'cn' | 'zh' | 'en' | 'pt'
export type PartnerContainerType = 'browser' | 'webview' | 'pwa'

export function redactPartnerTicket(raw: string): string {
  const index = raw.indexOf('?')
  if (index < 0) return raw
  const query = new URLSearchParams(raw.slice(index + 1))
  if (!query.has('ticket')) return raw
  query.set('ticket', '[redacted]')
  return `${raw.slice(0, index)}?${query}`
}

let partnerBootstrapInProgress = false

export function setPartnerBootstrapInProgress(active: boolean): void {
  partnerBootstrapInProgress = active
}

export function isPartnerBootstrapInProgress(): boolean {
  return partnerBootstrapInProgress
}

/** 第三方对接会话统一使用版本 D，不依赖后台 h5_menu 配置。 */
export function isPartnerVersionD(state?: {
  isPartnerUser?: boolean
  partnerInitializing?: boolean
}): boolean {
  return Boolean(
    state?.isPartnerUser ||
      state?.partnerInitializing ||
      isPartnerBootstrapInProgress() ||
      peekPartnerLaunchParams(),
  )
}

export interface PartnerLaunchParams {
  ticket: string
  mode: 'full' | 'table'
  lang: string
  roomId: number
  matchId: number
  returnUrl: string
  container: PartnerContainerType
}

export function normalizePartnerContainer(raw: string): PartnerContainerType {
  const lower = String(raw || '')
    .trim()
    .toLowerCase()
  if (lower === 'webview' || lower === 'pwa' || lower === 'browser') {
    return lower
  }
  if (typeof window !== 'undefined') {
    const nav = window.navigator as (Navigator & { standalone?: boolean }) | undefined
    if (nav?.standalone === true || window.matchMedia?.('(display-mode: standalone)').matches) {
      return 'pwa'
    }
  }
  return 'browser'
}

/** 将第三方传入的标准化语言码（如 pt-BR / en-US / zh-CN / zh-TW）映射为 H5 内部 LocaleCode */
export function normalizePartnerLocale(rawLang: string): PartnerLocaleCode | null {
  const lower = String(rawLang || '')
    .trim()
    .toLowerCase()
    .replace(/_/g, '-')
  if (!lower) return null
  if (lower === 'pt' || lower.startsWith('pt-')) return 'pt'
  if (lower === 'en' || lower.startsWith('en-')) return 'en'
  if (lower === 'zh-tw' || lower === 'zh-hk' || lower === 'zh-hant' || lower === 'zh') return 'zh'
  if (lower === 'zh-cn' || lower === 'zh-hans' || lower === 'cn') return 'cn'
  return null
}

/** 只读探测当前 URL 是否携带第三方免密启动参数，不修改地址栏（供首帧遮罩等提前判断使用） */
export function peekPartnerLaunchParams(): PartnerLaunchParams | null {
  if (typeof window === 'undefined') return null

  const searchParams = new URLSearchParams(window.location.search)
  let ticket = searchParams.get('ticket')?.trim() || ''
  let lang = searchParams.get('lang')?.trim() || ''
  let modeRaw = searchParams.get('mode')?.trim() || ''
  let roomIdRaw = searchParams.get('room_id')?.trim() || ''
  let matchIdRaw = searchParams.get('match_id')?.trim() || ''
  let returnUrl = searchParams.get('return_url')?.trim() || ''
  let containerRaw = searchParams.get('container')?.trim() || ''

  if (!ticket && window.location.hash.includes('?')) {
    const hashQuery = window.location.hash.slice(window.location.hash.indexOf('?') + 1)
    const hashParams = new URLSearchParams(hashQuery)
    ticket = hashParams.get('ticket')?.trim() || ''
    lang = lang || hashParams.get('lang')?.trim() || ''
    modeRaw = modeRaw || hashParams.get('mode')?.trim() || ''
    roomIdRaw = roomIdRaw || hashParams.get('room_id')?.trim() || ''
    matchIdRaw = matchIdRaw || hashParams.get('match_id')?.trim() || ''
    returnUrl = returnUrl || hashParams.get('return_url')?.trim() || ''
    containerRaw = containerRaw || hashParams.get('container')?.trim() || ''
  }

  if (!ticket) return null

  return {
    ticket,
    mode: modeRaw === 'table' ? 'table' : 'full',
    lang,
    roomId: Number(roomIdRaw) || 0,
    matchId: Number(matchIdRaw) || 0,
    returnUrl,
    container: normalizePartnerContainer(containerRaw),
  }
}

/** 从当前 URL search 或 hash query 中提取第三方免密启动参数，并立即抹除地址栏中的 ticket */
export function extractPartnerLaunchParams(): PartnerLaunchParams | null {
  const parsed = peekPartnerLaunchParams()
  if (!parsed) return null

  try {
    const cleanUrl = new URL(window.location.href)
    cleanUrl.searchParams.delete('ticket')
    if (cleanUrl.hash.includes('ticket=')) {
      const idx = cleanUrl.hash.indexOf('?')
      if (idx >= 0) {
        const hashPath = cleanUrl.hash.slice(0, idx)
        const hp = new URLSearchParams(cleanUrl.hash.slice(idx + 1))
        hp.delete('ticket')
        const rest = hp.toString()
        cleanUrl.hash = rest ? `${hashPath}?${rest}` : hashPath
      }
    }
    window.history.replaceState(window.history.state, '', cleanUrl.toString())
  } catch {
    // 忽略受限环境下的 replaceState 异常
  }

  return parsed
}
