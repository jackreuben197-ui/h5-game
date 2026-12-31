import { getCurrentScope, onScopeDispose, ref, watch, type Ref } from 'vue'
import { postBeforeLoginConfigApi } from '@/api/config'
import { postMiscBannerListApi } from '@/api/misc'
import type { MiscBannerListBannerInfo } from '@/api/models/misc'
import { resolveChannelMenu } from '../features/channelC/menu.ts'
import { isPartnerVersionD } from '../session/partnerParams.ts'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import { FALLBACK_SERVER_LANG, getLocale, toServerLang } from '@/i18n'
import { isTelegramMiniAppEnv } from '@/utils/environment'
import { isPrivateDomainMode } from '@/utils/channelPackage'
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

// 过滤出当前语言、当前场景、启用中的大厅 banner。
// display_scene 由客户端过滤（登录前聚合接口不感知场景）；
// 字段缺省、null 或 0 的旧 CMS 数据视为全场景可见。
// 官方包只展示平台配置；渠道包只匹配当前渠道俱乐部，不回退平台配置。
// Telegram 场景未单独配置时回退该范围的 H5 场景 banner（如 CMS 中只配置了 H5 图）。
function filterLobbyBanners(
  records: MiscBannerListBannerInfo[],
  lang: string,
  displayScene: 1 | 2,
  scope: CmsBannerScope,
  variant: LobbyBannerVariant,
): LobbyBanner[] {
  const isEnabledLobbyBanner = (item: MiscBannerListBannerInfo) =>
    !!item &&
    Number(item.status) === BANNER_STATUS_ENABLED &&
    Number(item.banner_type) === LOBBY_BANNER_TYPE &&
    Boolean(bannerImageUrl(item, variant))
  const isClubOwned = (item: MiscBannerListBannerInfo) => {
    const clubId = Number(item.club_id)
    if (scope.type === 'channel-club') return clubId === scope.clubId
    return scope.type === 'default-club' && clubId > 0
  }
  const byLang = (items: MiscBannerListBannerInfo[]) => {
    const preferred = items.filter((item) => item.lang === lang)
    return preferred.length || lang !== 'zh_CN'
      ? preferred
      : items.filter((item) => item.lang === 'zh_TW')
  }
  const pick = (scene: 1 | 2, owned: boolean) =>
    byLang(
      records.filter(
        (item) =>
          isEnabledLobbyBanner(item) &&
          matchesBannerScene(item, scene) &&
          (owned ? isClubOwned(item) : Number(item.club_id) === 0),
      ),
    )

  const scenes: Array<1 | 2> =
    displayScene === DISPLAY_SCENE_H5 ? [DISPLAY_SCENE_H5] : [displayScene, DISPLAY_SCENE_H5]
  let selected: MiscBannerListBannerInfo[] = []
  if (scope.type !== 'platform') {
    for (const scene of scenes) {
      selected = pick(scene, true)
      if (selected.length) break
    }
  }
  if (!selected.length && scope.type !== 'channel-club') {
    for (const scene of scenes) {
      selected = pick(scene, false)
      if (selected.length) break
    }
  }
  return toLobbyBanners(selected, variant)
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
    if (Number(response.code) === 0 && response.data) {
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
      const banners = toLobbyBanners(visible, variant)
      if (banners.length) return banners
    }

    // Telegram 场景没有俱乐部 banner 时回退该俱乐部的 H5 场景配置。
    if (displayScene !== DISPLAY_SCENE_H5) {
      return fetchSceneBanners(lang, DISPLAY_SCENE_H5, clubId, variant)
    }

    return []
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
    const banners = filterLobbyBanners(records, lang, displayScene, scope, variant)
    if (banners.length || lang === FALLBACK_SERVER_LANG) {
      return banners
    }
    // CMS 还没有该语言的轮播图时用英文兜底，避免整条轮播为空。
    return filterLobbyBanners(records, FALLBACK_SERVER_LANG, displayScene, scope, variant)
  } catch {
    return null
  }
}

/**
 * 首页/游客首页共用的顶部轮播图数据源：
 * 冷启动只接受本次服务端请求结果，不读取持久化旧图；同一 SPA 内复用已确认结果。
 * 渠道链接登录后优先请求 /misc/banner/list（按 h5/telegram 场景 + 渠道俱乐部配置），
 * 平台链接读取平台 banner，私域链接只读取当前俱乐部的 banner。
 * 图片版本默认跟随渠道公开的 h5_menu，调用方可显式指定。
 */
export function useLobbyBannerImages(forcedVariant?: LobbyBannerVariant): {
  banners: Ref<LobbyBanner[]>
  isBannerLoaded: Ref<boolean>
  fetchLobbyBannerImages: () => Promise<void>
  refreshLobbyBanner: RefreshLobbyBanner
} {
  const gameStore = useGameStore()
  const userInfoStore = useUserInfoStore()
  const initialIsChannelPackage = isPrivateDomainMode()
  const initialClub = initialIsChannelPackage
    ? (userInfoStore.channelDefaultClub ?? userInfoStore.currentClub)
    : null
  const isVersionD = () => isPartnerVersionD(gameStore)
  const resolveVariant = (club: typeof initialClub): LobbyBannerVariant =>
    forcedVariant ?? (resolveChannelMenu(club) === 3 ? 'c' : 'ab')
  const getCurrentVersionDKey = () => {
    const clubId = Number(gameStore.partnerClubId)
    if (!isVersionD() || !gameStore.isPartnerUser || !(clubId > 0)) return ''
    return createVersionDBannerKey(gameStore.partnerId, clubId, getLobbyBannerLang())
  }
  const initialRuntimeKey = createRuntimeBannerKey(
    getLobbyBannerLang(),
    getDisplayScene(),
    initialIsChannelPackage,
    Math.floor(Number(initialClub?.club_id)) || 0,
    gameStore.isRealUser,
    resolveVariant(initialClub),
  )
  const initialVersionDKey = getCurrentVersionDKey()
  const isBannerLoaded = ref<boolean>(
    isVersionD() ? versionDBanners.has(initialVersionDKey) : runtimeBanners.has(initialRuntimeKey),
  )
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
      isBannerLoaded.value = true
    }
  }
  if (getCurrentScope()) {
    versionDListeners.add(handleVersionDSync)
    onScopeDispose(() => {
      versionDListeners.delete(handleVersionDSync)
    })
  }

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
        isBannerLoaded.value = Boolean(cached)
        void loadBanners('reload')
      } else if (hasRealUser !== hadRealUser && isPrivateDomainMode()) {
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
        if (cached) {
          applyBannersIfChanged(cached)
          isBannerLoaded.value = true
        }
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
        applyBannersIfChanged(nextBanners)
        isBannerLoaded.value = true
      }
      return nextBanners
    }
    const hasRealUser = gameStore.isRealUser
    const displayScene = getDisplayScene()

    const isChannelPackage = isPrivateDomainMode()
    const channelClub = isChannelPackage ? await userInfoStore.ensureChannelDefaultClub() : null
    const channelClubId = Math.floor(Number(channelClub?.club_id)) || 0
    if (isChannelPackage && !(channelClubId > 0)) {
      if (mode !== 'action' && request === revision) {
        banners.value = []
        isBannerLoaded.value = true
      }
      return []
    }
    // /org/club/default 在游客态可用，图片版本跟随渠道公开的 h5_menu。
    const variant = resolveVariant(channelClub)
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
      isPrivateDomainMode() === isChannelPackage &&
      (!isChannelPackage || gameStore.isRealUser === hasRealUser)
    if (!isCurrent()) return null

    // 页面切换可复用同一来源的缓存，身份切换需要重新取对应来源。
    let pending = pendingBanners.get(runtimeKey)
    const runtimeCached = runtimeBanners.get(runtimeKey)
    if (mode === 'reuse' && !pending && runtimeCached) {
      banners.value = [...runtimeCached]
      isBannerLoaded.value = true
      return runtimeCached
    }
    if (!pending) {
      // 渠道包调用 before-login CMS 时传渠道 club_id；官方包不传，只取平台配置。
      const cmsScope: CmsBannerScope = isChannelPackage
        ? { type: 'channel-club', clubId: channelClubId }
        : !hasRealUser && OFFICIAL_GUEST_BANNER_MODE === 'default-club'
          ? { type: 'default-club' }
          : { type: 'platform' }
      pending = (async () => {
        // 只有渠道链接才请求俱乐部 banner。平台链接即使账号是俱乐部创始人，也只展示平台 banner。
        const sceneBanners =
          hasRealUser && isChannelPackage
            ? await fetchSceneBanners(lang, displayScene, channelClubId, variant)
            : []
        // 渠道未登录或登录接口无俱乐部 banner 时，传渠道 club_id 请求公开聚合接口；
        // 返回后精确匹配该俱乐部，没有则不展示。
        const loaded = sceneBanners.length
          ? sceneBanners
          : await fetchCmsBanners(lang, displayScene, cmsScope, variant)
        if (loaded) runtimeBanners.set(runtimeKey, loaded)
        return loaded
      })().finally(() => pendingBanners.delete(runtimeKey))
      pendingBanners.set(runtimeKey, pending)
    }

    const nextBanners = await pending
    if (!isCurrent()) return null
    if (!nextBanners) {
      // 服务端确认失败也视为已加载，让各版本视图展示内置默认图。
      if (mode !== 'action') isBannerLoaded.value = true
      return null
    }
    // 点击时保持当前轮播，避免读取关联期间正在点击的幻灯片被卸载。
    if (mode !== 'action') {
      banners.value = nextBanners
      isBannerLoaded.value = true
    }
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

  return { banners, isBannerLoaded, fetchLobbyBannerImages, refreshLobbyBanner }
}
