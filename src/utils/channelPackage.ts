import {
  appendInvitationRandomId,
  buildPlayerInvitationUrl,
  normalizeInviterRandomId,
} from '@/utils/playerInvitation'
import StorageKey from '@/constants/storageKey'
import type { PrivateUcChargeConfigItem, PrivateUcFeeType } from '@bridge-protocol'
import type {
  DiamondConfigMap,
  DiamondSetting,
  MttRecordFeeConfig,
  PrivateUcConfigData,
  PrivateUcConfigRow,
} from '@/api/models/config'
import { localStore } from '@/utils/localStore'
import { getEntryLocation } from '@/utils/entryLocation'
import { readOfficialChannel } from '../features/officialLink/config.ts'
import {
  findConfiguredBaseDomain,
  isChannelPackageHostname,
  isPlatformDomainListAvailable,
  parseActivePlatformDomains,
} from '@/utils/channelHost'

interface PlatformDomainGlobalConfig {
  plat_domain_qrcode_info?: unknown
  plat_domain_main_info?: unknown
  plat_domain_official_info?: unknown
  [key: string]: unknown
}

interface ClubInviteSource {
  club_id?: number | string
  invitation_code?: string
  safari_base_url?: string
}

// 测试服的固定官方入口始终可用，避免在平台域名配置加载前触发俱乐部 CNAME 查询。
const BUILT_IN_OFFICIAL_DOMAINS = ['test2-game.awanptest.com', 'invite.awanptest.com']
// 临时新版入口：仅这个主机使用参数区分官方包与渠道包，其他域名沿用平台配置。
const TEMPORARY_INVITE_HOST = 'invite.awanptest.com'

let platformMainDomains: string[] = [...BUILT_IN_OFFICIAL_DOMAINS]
let platformQrCodeDomains: string[] = []
let officialShareDomains: string[] = []

// 渠道包联调时可临时启用：
const TEST_CHANNEL_INVITE_CODE = ''
// const TEST_CHANNEL_INVITE_CODE = 'ksGuBmMk'
// const TEST_CHANNEL_INVITE_CODE = 'rhswehjy'
// const TEST_CHANNEL_INVITE_CODE = 'DtuDnwXY'

interface ParsedQueryParams {
  inviteCode: string
  traceHash: string
  agentInviteCode: string
  inviterRandomId?: number
  mode: string
}

function readString(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

function normalizeDomainOrigin(value: unknown, fallbackProtocol: string): string {
  const rawDomain = readString(value)
  if (!rawDomain) return ''

  try {
    const url = new URL(rawDomain.includes('://') ? rawDomain : `${fallbackProtocol}//${rawDomain}`)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return ''
    return url.origin
  } catch {
    return ''
  }
}

export function configurePlatformDomains(
  config: PlatformDomainGlobalConfig | null | undefined,
): boolean {
  const typeOneDomains = parseActivePlatformDomains(config?.plat_domain_qrcode_info, 1)
  const typeTwoDomains = parseActivePlatformDomains(config?.plat_domain_main_info, 2)
  // The category is authoritative. Accept type-3 records in the legacy domain
  // lists as well as a separate platform domain field during server rollout.
  const typeThreeDomains = Array.from(
    new Set(
      Object.entries(config ?? {})
        .filter(([key]) => key.startsWith('plat_domain_'))
        .flatMap(([, value]) => parseActivePlatformDomains(value, 3)),
    ),
  )
  const ready =
    isPlatformDomainListAvailable(config?.plat_domain_qrcode_info) &&
    isPlatformDomainListAvailable(config?.plat_domain_main_info)
  // 缺字段或解析失败的响应不能覆盖已经取得的官方域名列表。
  if (config && !ready) return false

  // 三种平台域名本身都属于官方包；只有其下的邀请码子域名按渠道包处理。
  platformMainDomains = Array.from(
    new Set([
      ...BUILT_IN_OFFICIAL_DOMAINS,
      ...typeOneDomains,
      ...typeTwoDomains,
      ...typeThreeDomains,
    ]),
  )
  // domain_type=1 专门用于生成俱乐部邀请二维码链接。
  platformQrCodeDomains = typeOneDomains
  officialShareDomains = typeThreeDomains

  return ready
}

export function getPlatformMainDomains(): readonly string[] {
  return platformMainDomains
}

export function getPlatformQrCodeDomains(): readonly string[] {
  return platformQrCodeDomains
}

function getPrimaryPlatformMainDomain(): string {
  return platformMainDomains[0] || ''
}

function pickPlatformQrCodeDomain(): string {
  if (!platformQrCodeDomains.length) return ''
  const index = Math.floor(Math.random() * platformQrCodeDomains.length)
  return platformQrCodeDomains[index] || platformQrCodeDomains[0] || ''
}

function appendHashQuery(baseUrl: string, params: URLSearchParams): string {
  const query = params.toString()
  if (!query) return baseUrl
  return baseUrl.includes('/#/?') ? `${baseUrl}&${query}` : `${baseUrl}/#/?${query}`
}

function getHashQueryParams(hashValue: string): URLSearchParams {
  const queryIndex = hashValue.indexOf('?')
  if (queryIndex < 0) {
    return new URLSearchParams()
  }
  return new URLSearchParams(hashValue.slice(queryIndex + 1))
}

function readParam(
  searchParams: URLSearchParams,
  hashParams: URLSearchParams,
  key: string,
): string {
  const fromSearch = readString(searchParams.get(key))
  if (fromSearch) {
    return fromSearch
  }
  return readString(hashParams.get(key))
}

export function isTemporaryInviteHost(hostname: string = getEntryLocation().hostname): boolean {
  return readString(hostname).toLowerCase().replace(/\.$/, '') === TEMPORARY_INVITE_HOST
}

export function isChannelPackageHost(hostname: string = getEntryLocation().hostname): boolean {
  if (isTemporaryInviteHost(hostname)) {
    return (
      isTemporaryInviteHost() &&
      !readOfficialChannel(getEntryLocation().href) &&
      Boolean(parseInviteParamsFromLocation().inviteCode)
    )
  }
  // 本地带邀请码联调时仍走真实渠道接口，不注入演示俱乐部或牌桌。
  const localHost = hostname === 'localhost' || /^127(?:\.\d{1,3}){3}$/.test(hostname)
  if (
    import.meta.env?.DEV &&
    localHost &&
    !readOfficialChannel(getEntryLocation().href) &&
    parseInviteParamsFromLocation().inviteCode
  )
    return true
  // 渠道包联调：取消下面两行注释可强制按渠道域名处理。
  // void hostname
  if (TEST_CHANNEL_INVITE_CODE) return true
  return isChannelPackageHostname(readString(hostname), platformMainDomains)
}

/** Branded official links retain their channel even when they also invite a club. */
export function isOfficialLinkEntry(): boolean {
  return !!readOfficialChannel(getEntryLocation().href) && !isChannelPackageHost()
}

/**
 * 渠道包不再使用钻石体系。
 *
 * 开启后仅渠道包隐藏钻石钱包、账单，以及尚未配置私域 UC 收费的功能；
 * 已纳入私域 UC 收费的业务入口自行切换为 UC 展示。
 */
export const CHANNEL_PACKAGE_DIAMOND_FREE_MODE = true

// 私域 UC 收费总开关：关闭后下发价格统一归零，H5 / Cocos 一起隐藏 1～9 的收费与图标。
export const CHANNEL_PACKAGE_UC_CHARGE_ENABLED = true

export const PRIVATE_UC_FEE_TYPE = {
  CLUB_NAME: 1,
  REPLAY_COLLECT: 2,
  MTT_RECORD: 3,
  NICKNAME: 4,
  ADD_TIME: 5,
  VIEW_PUBLIC_CARDS: 6,
  NORMAL_TABLE_RECORD: 7,
  VIEW_ONE_PLAYER: 8,
  VIEW_ALL_PLAYERS: 9,
} as const satisfies Record<string, PrivateUcFeeType>

// 私域 UC 收费定义共 1～9；不在这 9 类中的原钻石收费仍由各端保持隐藏。
const DEFINED_PRIVATE_UC_FEE_TYPES: PrivateUcFeeType[] = [
  PRIVATE_UC_FEE_TYPE.CLUB_NAME,
  PRIVATE_UC_FEE_TYPE.REPLAY_COLLECT,
  PRIVATE_UC_FEE_TYPE.MTT_RECORD,
  PRIVATE_UC_FEE_TYPE.NICKNAME,
  PRIVATE_UC_FEE_TYPE.ADD_TIME,
  PRIVATE_UC_FEE_TYPE.VIEW_PUBLIC_CARDS,
  PRIVATE_UC_FEE_TYPE.NORMAL_TABLE_RECORD,
  PRIVATE_UC_FEE_TYPE.VIEW_ONE_PLAYER,
  PRIVATE_UC_FEE_TYPE.VIEW_ALL_PLAYERS,
]

// 接口失败或某收费项未配置时价格为 0，两端都隐藏收费与 UC 图标。
const PRIVATE_UC_PRICE_BY_FEE_TYPE: Record<PrivateUcFeeType, number> = {
  [PRIVATE_UC_FEE_TYPE.CLUB_NAME]: 0,
  [PRIVATE_UC_FEE_TYPE.REPLAY_COLLECT]: 0,
  [PRIVATE_UC_FEE_TYPE.MTT_RECORD]: 0,
  [PRIVATE_UC_FEE_TYPE.NICKNAME]: 0,
  [PRIVATE_UC_FEE_TYPE.ADD_TIME]: 0,
  [PRIVATE_UC_FEE_TYPE.VIEW_PUBLIC_CARDS]: 0,
  [PRIVATE_UC_FEE_TYPE.NORMAL_TABLE_RECORD]: 0,
  [PRIVATE_UC_FEE_TYPE.VIEW_ONE_PLAYER]: 0,
  [PRIVATE_UC_FEE_TYPE.VIEW_ALL_PLAYERS]: 0,
}

// bridge 的基础协议只要求 feeType/price；私域 UC 接口中的非收费规则作为兼容扩展字段
// 随同一条消息透传，不要求 h5-cc-bridge 发版。
export interface PrivateUcChargeConfigItemExt extends PrivateUcChargeConfigItem {
  interval?: number
  first_free?: 1 | 2
  tiered_fee_type?: 1 | 2
  multiple?: number
  capped?: number
  user_rake?: number
  decimal_type?: number
}

export function getPrivateUcChargeConfigs(): PrivateUcChargeConfigItemExt[] {
  return DEFINED_PRIVATE_UC_FEE_TYPES.map((feeType) => ({
    feeType,
    price: CHANNEL_PACKAGE_UC_CHARGE_ENABLED ? PRIVATE_UC_PRICE_BY_FEE_TYPE[feeType] : 0,
  }))
}

function readRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null
}

function parseJsonRecord(value: string): Record<string, unknown> | null {
  if (!value.trim()) return null
  try {
    return readRecord(JSON.parse(value))
  } catch {
    return null
  }
}

function readFiniteNumber(value: unknown): number | null {
  const number = Number(value)
  return Number.isFinite(number) && number >= 0 ? number : null
}

function toUcAmount(value: unknown, unitScale: number): number {
  const amount = readFiniteNumber(value)
  return amount === null ? 0 : amount / unitScale
}

function isInTimeWindow(startTime: unknown, endTime: unknown): boolean {
  const start = Number(startTime)
  const end = Number(endTime)
  const now = Math.floor(Date.now() / 1000)
  return (
    Number.isFinite(start) &&
    Number.isFinite(end) &&
    start > 0 &&
    end >= start &&
    start <= now &&
    now <= end
  )
}

function parsePrivateUcSetting(setting: string, unitScale: number): DiamondSetting[] {
  if (!setting.trim()) return []
  try {
    const parsed = JSON.parse(setting)
    if (!Array.isArray(parsed)) return []
    return parsed.flatMap((item) => {
      const row = readRecord(item)
      if (!row) return []
      const sb = readFiniteNumber(row.sb)
      if (sb === null) return []
      const normalized: DiamondSetting = {
        sb,
        blind_type: Math.floor(readFiniteNumber(row.blind_type) ?? 0),
        price: toUcAmount(row.price, unitScale),
        discount_price: toUcAmount(row.discount_price, unitScale),
        discount: readFiniteNumber(row.discount) ?? 1,
      }
      if (row.record_floor !== undefined) {
        normalized.record_floor = toUcAmount(row.record_floor, unitScale)
      }
      if (row.record_ratio !== undefined) {
        normalized.record_ratio = readFiniteNumber(row.record_ratio) ?? 0
      }
      if (row.decimal_type !== undefined) {
        normalized.decimal_type = Math.floor(readFiniteNumber(row.decimal_type) ?? 0)
      }
      return [normalized]
    })
  } catch {
    return []
  }
}

export interface NormalizedPrivateUcConfig {
  chargeItems: PrivateUcChargeConfigItemExt[]
  diamondConfig: DiamondConfigMap
  mttRecordFeeConfig: MttRecordFeeConfig | null
}

function readMttRecordFeeConfig(
  row: PrivateUcConfigRow,
  unitScale: number,
): MttRecordFeeConfig | null {
  const config = parseJsonRecord(row.str_value)
  if (!config || Number(config.status) !== 1) return null
  return {
    status: 1,
    floor_price: toUcAmount(config.floor_price, unitScale),
    ratio: readFiniteNumber(config.ratio) ?? 0,
    decimal_type: Math.floor(readFiniteNumber(config.decimal_type) ?? 1),
    discount: readFiniteNumber(config.discount) ?? 1,
    start_time: Math.floor(readFiniteNumber(config.start_time) ?? 0),
    end_time: Math.floor(readFiniteNumber(config.end_time) ?? 0),
  }
}

export function normalizePrivateUcConfig(raw: PrivateUcConfigData): NormalizedPrivateUcConfig {
  const unitScale = Number(raw?.unit_scale)
  const rows = Array.isArray(raw?.data) ? raw.data : []
  const chargeItems = getPrivateUcChargeConfigs()
  const chargeItemMap = new Map(chargeItems.map((item) => [item.feeType, item]))
  const diamondConfig: DiamondConfigMap = {}
  let mttRecordFeeConfig: MttRecordFeeConfig | null = null

  if (!CHANNEL_PACKAGE_UC_CHARGE_ENABLED || !Number.isFinite(unitScale) || unitScale <= 0) {
    return { chargeItems, diamondConfig, mttRecordFeeConfig }
  }

  for (const row of rows) {
    const feeType = Number(row.fee_type) as PrivateUcFeeType
    if (!DEFINED_PRIVATE_UC_FEE_TYPES.includes(feeType)) continue

    // 5 的加时次数/每日免费次数和 6 的查看模式/每日免费次数已经迁回
    // /config/global/config 的 private_* key；1～4、8～9 的非阶梯规则仍来自私域 UC 接口。
    if (row.config_kind === 1) {
      const config = parseJsonRecord(row.str_value)
      const item = chargeItemMap.get(feeType)
      if (!item) continue
      switch (feeType) {
        case PRIVATE_UC_FEE_TYPE.CLUB_NAME: {
          item.price = toUcAmount(config?.price, unitScale)
          const interval = readFiniteNumber(config?.interval)
          const firstFree = readFiniteNumber(config?.first_free)
          if (interval !== null) item.interval = Math.floor(interval)
          if (firstFree === 1 || firstFree === 2) item.first_free = firstFree
          break
        }
        case PRIVATE_UC_FEE_TYPE.REPLAY_COLLECT:
          item.price = toUcAmount(row.value, unitScale)
          break
        case PRIVATE_UC_FEE_TYPE.MTT_RECORD:
          mttRecordFeeConfig = readMttRecordFeeConfig(row, unitScale)
          item.price = mttRecordFeeConfig?.floor_price ?? 0
          break
        case PRIVATE_UC_FEE_TYPE.NICKNAME: {
          if (!config || Number(config.status) !== 1) break
          const price = isInTimeWindow(config.start_time, config.end_time)
            ? config.pay_price
            : config.raw_price
          item.price = toUcAmount(price, unitScale)
          break
        }
        case PRIVATE_UC_FEE_TYPE.VIEW_ONE_PLAYER: {
          if (!config) break
          item.tiered_fee_type = Number(config.tiered_fee_type) === 1 ? 1 : 2
          item.multiple = Math.floor(readFiniteNumber(config.multiple) ?? 1)
          item.capped = toUcAmount(config.capped, unitScale)
          item.user_rake = readFiniteNumber(config.user_rake) ?? 0
          item.decimal_type = Math.floor(readFiniteNumber(config.decimal_type) ?? 1)
          break
        }
        case PRIVATE_UC_FEE_TYPE.VIEW_ALL_PLAYERS: {
          if (!config) break
          item.user_rake = readFiniteNumber(config.user_rake) ?? 0
          item.decimal_type = Math.floor(readFiniteNumber(config.decimal_type) ?? 1)
          break
        }
      }
      continue
    }

    if (row.config_kind !== 2 || row.status !== 1 || row.config_type <= 0 || row.type_ext < 0) {
      continue
    }
    const setting = parsePrivateUcSetting(row.setting, unitScale)
    if (!setting.length) continue
    if (!diamondConfig[row.config_type]) diamondConfig[row.config_type] = {}
    diamondConfig[row.config_type][row.type_ext] = {
      id: row.id,
      config_type: row.config_type,
      status: row.status,
      type_ext: row.type_ext,
      start_date: row.start_date,
      end_date: row.end_date,
      start_time: row.start_time,
      end_time: row.end_time,
      setting,
    }
  }

  return { chargeItems, diamondConfig, mttRecordFeeConfig }
}

export function isPrivateUcChargeVisible(
  price: number,
  hostname: string = getEntryLocation().hostname,
): boolean {
  return isChannelPackageHost(hostname) && Number.isFinite(price) && price > 0
}

export function isChannelDiamondFreeMode(hostname: string = getEntryLocation().hostname): boolean {
  return CHANNEL_PACKAGE_DIAMOND_FREE_MODE && isChannelPackageHost(hostname)
}

/**
 * 将 localStorage 中的数据拷贝到主域名。
 * 通过主域名的 URL 参数传递数据，主域名页面读取后写入自己的 storage。
 */
export function copyStorageToMainDomain(): void {
  // 临时入口的官方包与渠道包同源，不迁移登录数据或跳回旧主域名。
  if (isTemporaryInviteHost()) return
  const mainDomain = getPrimaryPlatformMainDomain()
  if (!mainDomain) {
    console.warn('[channelPackage] platform main domain is unavailable; skip redirect')
    return
  }

  const items: Record<string, string> = {}

  // 读取 localStorage
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key && key.endsWith(StorageKey.LOGIN_DATA)) {
        items[key] = localStorage.getItem(key) || ''
      }
    }
  } catch (error) {
    console.warn('[channelPackage] failed to read localStorage:', error)
  }
  // 只清理由本次跳转迁移的登录数据，不能清空同源下 Cocos、Telegram
  // 或其他业务写入的 localStorage。
  Object.keys(items).forEach((key) => localStorage.removeItem(key))
  const currentUrl = new URL(window.location.href)
  const targetUrl = `${currentUrl.protocol}//${mainDomain}/#/`
  // 将数据编码到 URL 参数中
  if (Object.keys(items).length > 0) {
    try {
      const encodedData = btoa(encodeURIComponent(JSON.stringify(items)))
      const separator = targetUrl.includes('?') ? '&' : '?'
      const url = `${targetUrl}${separator}storage_data=${encodeURIComponent(encodedData)}`
      window.location.href = url
    } catch (error) {
      console.warn('[channelPackage] failed to encode storage data:', error)
      window.location.href = targetUrl
    }
  } else {
    window.location.href = targetUrl
  }
}

/**
 * 从 URL 参数中读取并写入 storage 数据。
 * 应在主域名页面加载时调用。
 */
export function restoreStorageFromUrl(): void {
  try {
    const url = new URL(window.location.href)
    const urlParams = url.searchParams
    const hashParams = getHashQueryParams(url.hash || '')
    const encodedData = readParam(urlParams, hashParams, 'storage_data')
    if (!encodedData) {
      return
    }

    const jsonStr = decodeURIComponent(atob(encodedData))
    const items: Record<string, string> = JSON.parse(jsonStr)

    // 写入 localStorage
    for (const [key, value] of Object.entries(items)) {
      try {
        localStorage.setItem(key, value)
      } catch (error) {
        console.warn('[channelPackage] failed to set localStorage key:', key, error)
      }
    }

    // 清除 URL 参数
    url.searchParams.delete('storage_data')
    url.hash = url.hash.replace(/([&?])storage_data=[^&]*(&?)/, (match, p1, p2) => {
      if (p1 === '?' && p2) {
        return '?'
      }
      if (p1 === '?' || p1 === '&') {
        return ''
      }
      return match
    })
    window.history.replaceState({}, '', url.toString())
  } catch (error) {
    console.warn('[channelPackage] failed to restore storage from URL:', error)
  }
}

export function extractInviteCodeFromSubdomain(
  hostname: string = getEntryLocation().hostname,
): string {
  // 渠道邀请码联调：先启用文件顶部的 TEST_CHANNEL_INVITE_CODE，再取消下面两行注释。
  // void hostname
  if (TEST_CHANNEL_INVITE_CODE) return TEST_CHANNEL_INVITE_CODE
  const normalizedHost = readString(hostname).toLowerCase().replace(/\.$/, '')
  // 平台域名统一取最长匹配，域名本身不会被更上层的域名解析成邀请码。
  const baseDomain = findConfiguredBaseDomain(normalizedHost, platformMainDomains)
  if (!baseDomain || normalizedHost === baseDomain) {
    return ''
  }

  return normalizedHost.slice(0, -(baseDomain.length + 1))
}

export function parseInviteParamsFromLocation(url: URL = getEntryLocation()): ParsedQueryParams {
  const searchParams = url.searchParams
  const hashParams = getHashQueryParams(url.hash || '')
  const agentInviteCode = readParam(searchParams, hashParams, 'i')

  return {
    inviteCode: readParam(searchParams, hashParams, 'invite_code'),
    traceHash: readParam(searchParams, hashParams, 'trace_hash') || agentInviteCode,
    agentInviteCode,
    inviterRandomId: normalizeInviterRandomId(
      readParam(searchParams, hashParams, 'random_id') ||
        readParam(searchParams, hashParams, 'inviter_random_id'),
    ),
    mode: readParam(searchParams, hashParams, 'mode'),
  }
}

/** 明确邀请的参数留在 hash 路由之外，切页和刷新后仍保留俱乐部及注册来源。 */
export function preserveTemporaryInviteParams(): void {
  const url = new URL(window.location.href)
  if (!isTemporaryInviteHost(url.hostname) && !readOfficialChannel(url.href)) return
  if (!parseInviteParamsFromLocation(url).inviteCode) return
  const hashParams = getHashQueryParams(url.hash)
  for (const key of ['invite_code', 'i', 'trace_hash', 'random_id', 'inviter_random_id', 'mode']) {
    const value = readParam(url.searchParams, hashParams, key)
    if (value) url.searchParams.set(key, value)
    hashParams.delete(key)
  }
  const path = url.hash.split('?')[0] || '#/'
  const query = hashParams.toString()
  url.hash = query ? `${path}?${query}` : path
  if (url.href !== window.location.href) {
    window.history.replaceState(window.history.state, '', url.href)
  }
}

export function resolveInviteCode(hostname: string = getEntryLocation().hostname): string {
  return extractInviteCodeFromSubdomain(hostname) || parseInviteParamsFromLocation().inviteCode
}

export function resolveTraceHash(): string {
  return parseInviteParamsFromLocation().traceHash
}

export function resolveAgentInviteCode(): string {
  const parsed = parseInviteParamsFromLocation()
  // 明确邀请的参数已经跨路由保留；不能带入同源下另一俱乐部的代理缓存。
  if (isTemporaryInviteHost() || isOfficialLinkEntry()) return parsed.agentInviteCode
  if (parsed.agentInviteCode) {
    return parsed.agentInviteCode
  }

  // URL 中没有参数 i 时，尝试从本地缓存读取
  try {
    const cached = localStore.getItem<string>(StorageKey.AGENT_INVITE_CODE)
    if (cached) {
      return cached
    }
  } catch {
    // localStorage 不可用时忽略
  }

  return ''
}

/**
 * 缓存本次邀请码及邀请人 ID；代理邀请码和邀新归因同时保留。
 * 在应用启动时调用，确保进入其他页面后注册仍保留来源。
 */
export function cacheAgentInviteCodeIfPresent(): void {
  const parsed = parseInviteParamsFromLocation()
  if (parsed.inviterRandomId) {
    try {
      localStore.setItem(StorageKey.PLAYER_INVITATION, {
        id: parsed.inviterRandomId,
        inviteCode: parsed.agentInviteCode || resolveInviteCode(),
      })
      if (!parsed.agentInviteCode) localStore.removeItem(StorageKey.AGENT_INVITE_CODE)
    } catch {
      // 存储不可用时仍可从当前邀请链接读取。
    }
  }
  if (parsed.agentInviteCode) {
    try {
      localStore.setItem(StorageKey.AGENT_INVITE_CODE, parsed.agentInviteCode)
      // 新邀请没有 ID 时不能沿用上一位邀请人；带 ID 时与代理码一起缓存。
      if (!parsed.inviterRandomId) localStore.removeItem(StorageKey.PLAYER_INVITATION)
    } catch (error) {
      console.warn('[channelPackage] failed to cache agentInviteCode:', error)
    }
  }
}

/**
 * 清除本地缓存的代理和普通邀请参数。
 * 在登录/注册成功后调用。
 */
export function clearAgentInviteCodeCache(): void {
  try {
    localStore.removeItem(StorageKey.AGENT_INVITE_CODE)
    localStore.removeItem(StorageKey.PLAYER_INVITATION)
  } catch {
    // localStorage 不可用时忽略
  }
  // 登录后保留俱乐部和品牌上下文，避免重复沿用已消费的代理和邀新归因。
  if (typeof window !== 'undefined' && (isTemporaryInviteHost() || isOfficialLinkEntry())) {
    const url = new URL(window.location.href)
    const hashParams = getHashQueryParams(url.hash)
    for (const key of ['i', 'trace_hash', 'random_id', 'inviter_random_id']) {
      url.searchParams.delete(key)
      hashParams.delete(key)
    }
    if (url.searchParams.get('mode') === 'register') url.searchParams.delete('mode')
    if (hashParams.get('mode') === 'register') hashParams.delete('mode')
    const path = url.hash.split('?')[0] || '#/'
    const query = hashParams.toString()
    url.hash = query ? `${path}?${query}` : path
    if (url.href !== window.location.href) {
      window.history.replaceState(window.history.state, '', url.href)
    }
  }
}

export function resolveInviterRandomId(inviteCode: string): number | undefined {
  if (!inviteCode.trim()) return undefined
  const parsed = parseInviteParamsFromLocation()
  const sourceInviteCode = parsed.agentInviteCode || resolveInviteCode()
  if (parsed.inviterRandomId && (!sourceInviteCode || sourceInviteCode === inviteCode)) {
    return parsed.inviterRandomId
  }
  if (isTemporaryInviteHost() || isOfficialLinkEntry()) return undefined
  try {
    const cached = localStore.getItem<{ id?: number; inviteCode?: string } | null>(
      StorageKey.PLAYER_INVITATION,
      null,
    )
    return cached?.inviteCode === inviteCode ? normalizeInviterRandomId(cached.id) : undefined
  } catch {
    return undefined
  }
}

export function buildChannelPlayerInviteUrl(
  inviter: unknown,
  clubInviteCode?: string,
  safariBaseUrl?: string,
): string {
  return buildPlayerInvitationUrl(
    buildChannelClubInviteUrl(clubInviteCode, safariBaseUrl),
    readString(clubInviteCode),
    inviter,
  )
}

export function shouldOpenRegisterMode(): boolean {
  return parseInviteParamsFromLocation().mode === 'register'
}

export function buildChannelClubInviteUrl(clubInviteCode?: string, safariBaseUrl?: string): string {
  const currentUrl = new URL(window.location.href)
  if (isOfficialLinkEntry()) {
    // The original channel selects A/B and the partner, independently of the
    // destination club's private domain or menu settings.
    const domain = officialShareDomains[Math.floor(Math.random() * officialShareDomains.length)]
    const origin = normalizeDomainOrigin(domain, currentUrl.protocol) || getEntryLocation().origin
    const params = new URLSearchParams({ channel: readOfficialChannel(getEntryLocation().href) })
    const code = readString(clubInviteCode)
    if (code) params.set('invite_code', code)
    return appendHashQuery(origin, params)
  }
  if (isTemporaryInviteHost(currentUrl.hostname)) {
    const code = readString(clubInviteCode) || resolveInviteCode()
    return code
      ? appendHashQuery(currentUrl.origin, new URLSearchParams({ invite_code: code }))
      : currentUrl.origin
  }
  const customDomainOrigin = normalizeDomainOrigin(safariBaseUrl, currentUrl.protocol)
  if (customDomainOrigin) {
    return customDomainOrigin
  }

  const normalizedClubCode = readString(clubInviteCode)
  if (!normalizedClubCode) {
    return currentUrl.origin
  }

  const qrCodeDomain = pickPlatformQrCodeDomain()
  if (!qrCodeDomain) {
    const params = new URLSearchParams({ invite_code: normalizedClubCode })
    return `${currentUrl.origin}/#/?${params.toString()}`
  }

  return `${currentUrl.protocol}//${normalizedClubCode}.${qrCodeDomain}`
}

export function resolveChannelClubInviteFields(
  club: ClubInviteSource | null | undefined,
  channelDefaultClub: ClubInviteSource | null | undefined,
): { clubInviteCode: string; safariBaseUrl: string } {
  const clubId = readString(String(club?.club_id ?? ''))
  const channelClubId = readString(String(channelDefaultClub?.club_id ?? ''))
  const matchingChannelClub =
    clubId && channelClubId && clubId === channelClubId ? channelDefaultClub : undefined

  return {
    clubInviteCode:
      readString(club?.invitation_code) || readString(matchingChannelClub?.invitation_code),
    safariBaseUrl:
      readString(club?.safari_base_url) || readString(matchingChannelClub?.safari_base_url),
  }
}

export function buildChannelAgentInviteUrl(
  agentInviteCode: string,
  clubInviteCode?: string,
  safariBaseUrl?: string,
  inviter?: unknown,
): string {
  const normalizedCode = readString(agentInviteCode)
  const clubInviteUrl = buildChannelClubInviteUrl(clubInviteCode, safariBaseUrl)
  if (!normalizedCode) {
    return clubInviteUrl
  }

  const params = new URLSearchParams({
    mode: 'register',
    i: normalizedCode,
  })
  return appendInvitationRandomId(appendHashQuery(clubInviteUrl, params), inviter)
}

export function buildChannelRegisterUrl(options?: {
  inviteCode?: string
  traceHash?: string
}): string {
  const currentUrl = new URL(window.location.href)
  const nextParams = new URLSearchParams()
  nextParams.set('mode', 'register')
  const inviteCode = readString(options?.inviteCode)
  const traceHash = readString(options?.traceHash)
  if (inviteCode && !traceHash) {
    nextParams.set('i', inviteCode)
  }
  if (traceHash) {
    nextParams.set('trace_hash', traceHash)
  }

  const baseUrl = inviteCode ? buildChannelClubInviteUrl(inviteCode) : currentUrl.origin
  return appendHashQuery(baseUrl, nextParams)
}
