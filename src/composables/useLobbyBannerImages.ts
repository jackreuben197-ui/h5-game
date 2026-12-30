import { onScopeDispose, ref, watch } from 'vue'
import { postBeforeLoginConfigApi } from '@/api/config'
import { postMiscBannerListApi } from '@/api/misc'
import type { MiscBannerListBannerInfo } from '@/api/models/misc'
import { resolveChannelMenu } from '../features/channelC/menu.ts'
import { isPartnerVersionD } from '../session/partnerParams.ts'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { getLocale, toServerLang } from '@/i18n'
import { isTelegramMiniAppEnv } from '@/utils/environment'
import { isChannelPackageHost } from '@/utils/channelPackage'
import { parseLobbyBannerAssociation, type LobbyBanner, type RefreshLobbyBanner } from '../utils/lobbyBannerAssociation.ts'

// /config/before/login/config 聚合项：8 = banner 列表。
const NO_AUTH_API_BANNER_LIST = 8
// banner_type=1 大厅 Banner；status=1 启用。
const LOBBY_BANNER_TYPE = 1
const BANNER_STATUS_ENABLED = 1
// 展示场景只区分 H5 和 Telegram，A/B/C 通过图片字段区分。
const DISPLAY_SCENE_H5 = 1
const DISPLAY_SCENE_TELEGRAM = 2
// Banner 按服务端语言码独立读取，简体中文与繁体中文分别使用 zh_CN / zh_TW。
function getLobbyBannerLang(): string {
  return toServerLang(getLocale())
}
// 官方包未登录 banner 一键切换：
// - 'platform'：只显示 CMS club_id=0 的平台 banner
// - 'default-club'：优先显示 CMS club_id>0 的默认俱乐部 banner，没有时回退平台 banner
const OFFICIAL_GUEST_BANNER_MODE: 'platform' | 'default-club' = 'platform'

type CmsBannerScope =
  | { type: 'platform' }
  | { type: 'default-club' }
  | { type: 'channel-club'; clubId: number }

// 只缓存当前 SPA 已由服务端确认过的 Banner。浏览器刷新后 Map 会清空，
// 不读取持久化旧图；无图时的默认图由各版本视图处理。
const runtimeBanners = new Map<string, LobbyBanner[]>()
const pendingBanners = new Map<string, Promise<LobbyBanner[] | null>>()
const versionDBanners = new Map<string, LobbyBanner[]>()
const versionDListeners = new Set<(key: string, nextBanners: LobbyBanner[]) => void>()
type LobbyBannerVariant = 'ab' | 'c' | 'd'

function createVersionDBannerKey(
  partnerId: string | number | null | undefined,
  clubId: number,
  lang: string,
): string {
  return `d_${partnerId ?? ''}_${clubId}_${lang}`
}

function areLobbyBannersEqual(a: LobbyBanner[], b: LobbyBanner[]): boolean {
  if (a.length !== b.length) return false
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i]
    const right = b[i]
    if (
      left.id !== right.id ||
      left.clubId !== right.clubId ||
      left.imageUrl !== right.imageUrl
    ) {
      return false
    }
    const leftAssoc = left.association
    const rightAssoc = right.association
    if (Boolean(leftAssoc) !== Boolean(rightAssoc)) return false
    if (leftAssoc && rightAssoc) {
      if (leftAssoc.type !== rightAssoc.type) return false
      if (leftAssoc.type === 'poster' && rightAssoc.type === 'poster') {
        if (leftAssoc.url !== rightAssoc.url) return false
      } else if (leftAssoc.type === 'mtt' && rightAssoc.type === 'mtt') {
        if (
          leftAssoc.templateId !== rightAssoc.templateId ||
          leftAssoc.templateName !== rightAssoc.templateName
        ) {
          return false
        }
      }
    }
  }
  return true
}

function publishVersionDBanners(key: string, nextBanners: LobbyBanner[]) {
  versionDBanners.set(key, nextBanners)
  for (const listener of versionDListeners) {
    listener(key, nextBanners)
  }
}

function getDisplayScene(): 1 | 2 {
  return isTelegramMiniAppEnv() ? DISPLAY_SCENE_TELEGRAM : DISPLAY_SCENE_H5
}

function bannerImageUrl(item: MiscBannerListBannerInfo, variant: LobbyBannerVariant): string {
  // API 版本仅读取 image_url_api，过滤掉为空的记录，避免与 A/B 或 C 串用。
  if (variant === 'd') {
    return typeof item.image_url_api === 'string' ? item.image_url_api.trim() : ''
  }
  // 俱乐部 A/B/C 共用同一张主图（image_url），仅在主图为空时兼容旧数据 image_url_c。
  const mainUrl = typeof item.image_url === 'string' ? item.image_url.trim() : ''
  if (mainUrl) return mainUrl
  if (variant === 'c' && typeof item.image_url_c === 'string') {
    return item.image_url_c.trim()
  }
  return ''
}

function createRuntimeBannerKey(
  lang: string,
  displayScene: 1 | 2,
  isChannelPackage: boolean,
  channelClubId: number,
  hasRealUser: boolean,
  variant: LobbyBannerVariant,
): string {
  const hostname = typeof window === 'undefined' ? '' : window.location.hostname.toLowerCase()
  const scope = isChannelPackage
    ? `channel_${channelClubId || 'pending'}_${hasRealUser ? 'member' : 'guest'}`
    : 'platform'
  return `${hostname}_${lang}_scene_${displayScene}_${scope}_${variant}`
}

function toLobbyBanners(records: MiscBannerListBannerInfo[], variant: LobbyBannerVariant) {
  return records.flatMap((item): LobbyBanner[] => {
    const imageUrl = bannerImageUrl(item, variant)
    if (!imageUrl) return []
    const id = Number(item.id ?? item.banner_id) || 0
    const clubId = Number(item.club_id) || 0
    const association =
      id > 0 && clubId > 0 && Number(item.resource_type ?? 1) === 1
        ? parseLobbyBannerAssociation(item)
        : undefined
    return [{ id, clubId, imageUrl, association }]
  })
}

// 兼容 banner_list_resp 挂在 data 顶层或 data.data 内层两种返回结构。
function extractBannerRecords(
  data: Record<string, unknown> | null | undefined,
): MiscBannerListBannerInfo[] {
  if (!data) return []
  const inner = data.data as Record<string, unknown> | null | undefined
  const resp = (data.banner_list_resp ?? inner?.banner_list_resp) as { list?: unknown } | null
  return Array.isArray(resp?.list) ? (resp.list as MiscBannerListBannerInfo[]) : []
}

function matchesBannerScene(item: MiscBannerListBannerInfo, displayScene: 1 | 2): boolean {
  return (
    item.display_scene == null ||
    Number(item.display_scene) <= 0 ||
    Number(item.display_scene) === displayScene
  )
}

function filterLobbyBanners(
  records: MiscBannerListBannerInfo[],
  lang: string,
  displayScene: 1 | 2,
  scope: CmsBannerScope,
  variant: LobbyBannerVariant,
): LobbyBanner[] {
  const visible = records.filter((item) => {
    if (
      !item ||
      Number(item.status) !== BANNER_STATUS_ENABLED ||
      Number(item.banner_type) !== LOBBY_BANNER_TYPE ||
      !matchesBannerScene(item, displayScene) ||
      !bannerImageUrl(item, variant)
    ) return false
    const clubId = Number(item.club_id)
    if (scope.type === 'channel-club') return clubId === scope.clubId
    return clubId === 0 || (scope.type === 'default-club' && clubId > 0)
  })
  const preferred = visible.filter((item) => item.lang === lang)
  const selected = preferred.length || lang !== 'zh_CN'
    ? preferred
    : visible.filter((item) => item.lang === 'zh_TW')
  const clubOwned = selected.filter((item) => Number(item.club_id) > 0)
  return toLobbyBanners(clubOwned.length ? clubOwned : selected, variant)
}

// 登录后走 /misc/banner/list（带 display_scene 区分 h5 / telegram + club_id），
// 这里只接受目标俱乐部自己的配置；A/B/C 可回退到该俱乐部的公开配置。
async function fetchSceneBanners(
  lang: string,
  displayScene: 1 | 2,
  clubId: number,
  variant: LobbyBannerVariant,
): Promise<LobbyBanner[]> {
  try {
    const response = await postMiscBannerListApi({
      lang,
      type: LOBBY_BANNER_TYPE,
      display_scene: displayScene,
      ...(clubId > 0 ? { club_id: clubId } : {}),
      limit: 50,
      offset: 0,
    })
    if (Number(response.code) !== 0 || !response.data) {
      return []
    }

    // 兼容 list 挂在 data 顶层或 data.data 内层两种返回结构。
    const data = response.data as Record<string, unknown>
    const inner = data.data as Record<string, unknown> | null | undefined
    const rawList = Array.isArray(data.list) ? data.list : inner?.list
    const records = Array.isArray(rawList) ? (rawList as MiscBannerListBannerInfo[]) : []

    // lang / type / display_scene 已由服务端过滤；客户端再次校验 club_id，
    // 避免服务端用平台 banner 兜底后被误认为俱乐部配置。
    const visible = records.filter(
      (item) =>
        item &&
        (item.status == null || Number(item.status) === BANNER_STATUS_ENABLED) &&
        matchesBannerScene(item, displayScene) &&
        Number(item.club_id) === clubId &&
        (variant !== 'd' ||
          ((!item.lang || item.lang === lang) &&
            Number(item.banner_type ?? item.type ?? LOBBY_BANNER_TYPE) === LOBBY_BANNER_TYPE &&
            Number(item.resource_type ?? 1) === 1)),
    )
    return toLobbyBanners(visible, variant)
  } catch {
    return []
  }
}

// 公开聚合 banner 在官方包、渠道未登录或渠道登录兜底时请求。
async function fetchCmsBanners(
  lang: string,
  displayScene: 1 | 2,
  scope: CmsBannerScope,
  variant: LobbyBannerVariant,
): Promise<LobbyBanner[] | null> {
  try {
    const response = await postBeforeLoginConfigApi({
      no_auth_api_list: [NO_AUTH_API_BANNER_LIST],
      banner_list_req: {
        last_update_time: 0,
        ...(scope.type === 'channel-club' ? { club_id: scope.clubId } : {}),
      },
    })
    if (Number(response.code) !== 0 || !response.data) {
      return null
    }
    const records = extractBannerRecords(response.data)
    return filterLobbyBanners(records, lang, displayScene, scope, variant)
  } catch {
    return null
  }
}

/**
 * 首页/游客首页共用的顶部轮播图数据源：
 * 冷启动只接受本次服务端请求结果，不读取持久化旧图；同一 SPA 内复用已确认结果。
 * 渠道链接登录后优先请求 /misc/banner/list（按 h5/telegram 场景 + 渠道俱乐部配置），
 * 平台链接读取平台 banner，私域链接只读取当前俱乐部的 banner。
 */
export function useLobbyBannerImages() {
  const gameStore = useGameStore()
  const userInfoStore = useUserInfoStore()
  const initialIsChannelPackage = isChannelPackageHost()
  const initialClub = initialIsChannelPackage ? userInfoStore.channelDefaultClub : null
  const isVersionD = () => isPartnerVersionD(gameStore)
  const getCurrentVersionDKey = () => {
    const clubId = Number(gameStore.partnerClubId)
    if (!isVersionD() || !gameStore.isPartnerUser || !(clubId > 0)) return ''
    return createVersionDBannerKey(gameStore.partnerId, clubId, getLobbyBannerLang())
  }
  const initialRuntimeKey = createRuntimeBannerKey(
    getLobbyBannerLang(),
    getDisplayScene(),
    initialIsChannelPackage,
    Number(initialClub?.club_id) || 0,
    gameStore.isRealUser,
    resolveChannelMenu(initialClub) === 3 ? 'c' : 'ab',
  )
  const initialVersionDKey = getCurrentVersionDKey()
  const banners = ref<LobbyBanner[]>(
    isVersionD()
      ? [...(initialVersionDKey ? versionDBanners.get(initialVersionDKey) || [] : [])]
      : [...(runtimeBanners.get(initialRuntimeKey) || [])],
  )
  let revision = 0
  let started = false

  function applyBannersIfChanged(nextBanners: LobbyBanner[]) {
    if (!areLobbyBannersEqual(banners.value, nextBanners)) {
      banners.value = [...nextBanners]
    }
  }

  const handleVersionDSync = (key: string, nextBanners: LobbyBanner[]) => {
    if (key && key === getCurrentVersionDKey()) {
      applyBannersIfChanged(nextBanners)
    }
  }
  versionDListeners.add(handleVersionDSync)
  onScopeDispose(() => {
    versionDListeners.delete(handleVersionDSync)
  })

  watch(
    [
      () => gameStore.isRealUser,
      isVersionD,
      () => gameStore.isPartnerUser,
      () => gameStore.sessionToken,
      () => gameStore.partnerId,
      () => gameStore.partnerClubId,
      getLobbyBannerLang,
    ],
    ([hasRealUser, versionD], [hadRealUser, wasVersionD]) => {
      if (!started) return
      if (versionD || wasVersionD) {
        const key = getCurrentVersionDKey()
        const cached = key ? versionDBanners.get(key) : undefined
        banners.value = cached ? [...cached] : []
        void loadBanners('reload')
      } else if (hasRealUser !== hadRealUser && isChannelPackageHost()) {
        void loadBanners('reload')
      }
    },
  )

  async function loadBanners(mode: 'reuse' | 'reload' | 'action'): Promise<LobbyBanner[] | null> {
    const request = mode === 'action' ? revision : ++revision
    const lang = getLobbyBannerLang()
    if (isVersionD()) {
      const { partnerId, partnerClubId, sessionToken } = gameStore
      const clubId = Number(partnerClubId)
      if (!gameStore.isPartnerUser || !(clubId > 0)) return null
      const versionDKey = createVersionDBannerKey(partnerId, clubId, lang)
      if (mode !== 'action') {
        const cached = versionDBanners.get(versionDKey)
        if (cached) applyBannersIfChanged(cached)
      }
      const nextBanners = await fetchSceneBanners(lang, DISPLAY_SCENE_H5, clubId, 'd')
      if (
        request !== revision ||
        !gameStore.isPartnerUser ||
        gameStore.partnerId !== partnerId ||
        gameStore.partnerClubId !== partnerClubId ||
        gameStore.sessionToken !== sessionToken ||
        lang !== getLobbyBannerLang()
      ) return null
      if (mode !== 'action') {
        publishVersionDBanners(versionDKey, nextBanners)
      }
      return nextBanners
    }
    const hasRealUser = gameStore.isRealUser
    const displayScene = getDisplayScene()

    const isChannelPackage = isChannelPackageHost()
    const channelClub = isChannelPackage ? await userInfoStore.ensureChannelDefaultClub() : null
    const channelClubId = Number(channelClub?.club_id) || 0
    if (isChannelPackage && !(channelClubId > 0)) {
      if (mode !== 'action' && request === revision) banners.value = []
      return []
    }
    // /org/club/default 在游客态可用，图片版本跟随渠道公开的 h5_menu。
    const variant = resolveChannelMenu(channelClub) === 3 ? 'c' : 'ab'
    const runtimeKey = createRuntimeBannerKey(
      lang,
      displayScene,
      isChannelPackage,
      channelClubId,
      hasRealUser,
      variant,
    )

    const isCurrent = () =>
      (mode === 'action' || request === revision) &&
      !isVersionD() &&
      lang === getLobbyBannerLang() &&
      isChannelPackageHost() === isChannelPackage &&
      (!isChannelPackage || gameStore.isRealUser === hasRealUser)
    if (!isCurrent()) return null

    // 页面切换可复用同一来源的缓存，身份切换需要重新取对应来源。
    let pending = pendingBanners.get(runtimeKey)
    const runtimeCached = runtimeBanners.get(runtimeKey)
    if (mode === 'reuse' && !pending && runtimeCached) {
      banners.value = [...runtimeCached]
      return runtimeCached
    }
    if (!pending) {
      const cmsScope: CmsBannerScope = isChannelPackage
        ? { type: 'channel-club', clubId: channelClubId }
        : !hasRealUser && OFFICIAL_GUEST_BANNER_MODE === 'default-club'
          ? { type: 'default-club' }
          : { type: 'platform' }
      pending = (async () => {
        const sceneBanners = hasRealUser && isChannelPackage
          ? await fetchSceneBanners(lang, displayScene, channelClubId, variant)
          : []
        const loaded = sceneBanners.length
          ? sceneBanners
          : await fetchCmsBanners(lang, displayScene, cmsScope, variant)
        if (loaded) runtimeBanners.set(runtimeKey, loaded)
        return loaded
      })().finally(() => pendingBanners.delete(runtimeKey))
      pendingBanners.set(runtimeKey, pending)
    }

    const nextBanners = await pending
    if (!nextBanners || !isCurrent()) return null
    // 点击时保持当前轮播，避免读取关联期间正在点击的幻灯片被卸载。
    if (mode !== 'action') banners.value = nextBanners
    return nextBanners
  }

  async function fetchLobbyBannerImages(): Promise<void> {
    started = true
    await loadBanners('reuse')
  }

  const refreshLobbyBanner: RefreshLobbyBanner = async (banner) => {
    const fresh = await loadBanners('action')
    if (!fresh) return undefined
    return fresh.find((item) => item.id === banner.id && item.clubId === banner.clubId) ?? null
  }

  return { banners, fetchLobbyBannerImages, refreshLobbyBanner }
}
