export interface PartnerFeatureRule {
  key: string
  action: 'show' | 'hide' | 'redirect'
  url?: string
  open_mode?: 'self' | 'blank' | 'native'
  label?: string
}

export type PartnerBottomNavCount = 0 | 3 | 4 | null

export function normalizePartnerBottomNavCount(value: unknown): PartnerBottomNavCount {
  return value === 0 || value === 3 || value === 4 ? value : null
}

export interface PartnerPolicyState {
  partnerId: number
  partnerSessionToken?: string
  sessionToken?: string
  partnerInitializing?: boolean
  syncedIdentityToken?: string
  partnerEntryMode: number
  partnerFeatureMap: Record<string, PartnerFeatureRule>
  partnerUiFlags: Partial<
    Record<
      'hide_recharge' | 'hide_withdraw' | 'hide_account_modify' | 'hide_club_switch' | 'hide_lobby',
      boolean
    >
  >
}

export function safePartnerUrl(raw: unknown): string {
  if (typeof raw !== 'string' || !raw.trim() || /[\s\\]/.test(raw.trim())) return ''
  try {
    const url = new URL(raw.trim())
    return /^https?:$/.test(url.protocol) && !url.username && !url.password ? url.href : ''
  } catch {
    return ''
  }
}

/** Server ticket data is authoritative. An unverified launch URL may only return to its referrer. */
export function resolvePartnerReturnUrl(
  serverUrl?: string,
  launchUrl?: string,
  referrer?: string,
): string {
  if (serverUrl) return safePartnerUrl(serverUrl)
  const fallback = safePartnerUrl(launchUrl)
  const source = safePartnerUrl(referrer)
  return fallback && source && new URL(fallback).origin === new URL(source).origin ? fallback : ''
}

export function normalizePartnerFeatures(source: unknown): Record<string, PartnerFeatureRule> {
  const entries = Array.isArray(source)
    ? source.map((rule) => [rule?.key, rule])
    : source && typeof source === 'object'
      ? Object.entries(source)
      : []
  const result: Record<string, PartnerFeatureRule> = Object.create(null)
  for (const [rawKey, value] of entries) {
    if (!value || typeof value !== 'object') continue
    const key = String(value.key || rawKey || '')
      .trim()
      .toLowerCase()
    if (
      !/^[a-z0-9][a-z0-9._-]{0,63}$/.test(key) ||
      !['show', 'hide', 'redirect'].includes(value.action)
    )
      continue
    const url = safePartnerUrl(value.url)
    result[key] = {
      ...value,
      key,
      ...(value.action === 'redirect' ? { url, action: url ? 'redirect' : 'hide' } : {}),
    }
  }
  return result
}

export function resolvePartnerFeature(
  state: PartnerPolicyState,
  rawKey: string,
): PartnerFeatureRule | null {
  if (
    state.partnerId <= 0 ||
    (state.partnerSessionToken !== undefined && state.partnerSessionToken !== state.sessionToken)
  )
    return null
  const key = rawKey.trim().toLowerCase()
  if (!key) return null
  if (Object.hasOwn(state.partnerFeatureMap, key)) return state.partnerFeatureMap[key]!
  const flags: Record<string, keyof PartnerPolicyState['partnerUiFlags']> = {
    recharge: 'hide_recharge',
    withdraw: 'hide_withdraw',
    account_modify: 'hide_account_modify',
    club_switch: 'hide_club_switch',
    lobby: 'hide_lobby',
  }
  const flag = Object.hasOwn(flags, key) ? flags[key] : undefined
  const hidden =
    key === 'diamond' ||
    (flag
      ? (state.partnerUiFlags[flag] ?? (key === 'lobby' ? state.partnerEntryMode === 2 : true))
      : false)
  return { key, action: hidden ? 'hide' : 'show' }
}

/** A wallet history page is not a recharge entry; shop and withdraw have independent rules. */
export function partnerFeatureForRoute(path: string, walletTab?: unknown): string | null {
  const route = path.split(/[?#]/)[0]!.replace(/\/$/, '')
  if (route === '/wallet') return walletTab === 'withdraw' ? 'withdraw' : 'recharge'
  if (/^\/wallet\/(?:withdraw|withdrawal)(?:\/|$)/.test(route)) return 'withdraw'
  if (/^\/mine\/(?:profile\/edit|settings\/(?:account|cancel-account))(?:\/|$)/.test(route))
    return 'account_modify'
  if (/^\/mine\/shop(?:\/|$)/.test(route)) return 'shop'
  if (/^\/club\/(?:create|search|join)(?:\/|$)/.test(route) || route === '/club')
    return 'club_switch'
  if (route === '/home' || route === '/') return 'lobby'
  if (route === '/download') return 'download_app'
  return null
}

export function buildPartnerModePayload(
  state: PartnerPolicyState & { sessionToken: string; partnerClubId: number },
) {
  const active =
    !!state.sessionToken &&
    state.partnerId > 0 &&
    (state.partnerSessionToken === undefined || state.partnerSessionToken === state.sessionToken)
  const featureMap: Record<string, PartnerFeatureRule> = {}
  if (active)
    for (const key of new Set([
      ...Object.keys(state.partnerFeatureMap),
      'recharge',
      'withdraw',
      'account_modify',
      'club_switch',
      'diamond',
      'shop',
      'customer_service',
      'invite',
      'activity',
      'lobby',
      'download_app',
    ]))
      featureMap[key] = resolvePartnerFeature(state, key)!
  return {
    partnerId: active ? state.partnerId : 0,
    entryMode: active ? state.partnerEntryMode : 0,
    clubId: active ? state.partnerClubId : 0,
    token: state.sessionToken,
    initializing:
      active &&
      (state.partnerInitializing === true ||
        (state.syncedIdentityToken !== undefined &&
          state.syncedIdentityToken !== state.sessionToken)),
    hideRecharge: active && featureMap.recharge?.action !== 'show',
    hideDiamond: active && featureMap.diamond?.action === 'hide',
    features: featureMap,
  }
}
