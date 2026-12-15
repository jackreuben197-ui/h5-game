<script setup lang="ts">
import {
  computed,
  defineAsyncComponent,
  nextTick,
  onActivated,
  onBeforeUnmount,
  onMounted,
  ref,
  useId,
  watch,
} from 'vue'
import { useRoute, useRouter } from 'vue-router'
import refractionMapUrl from '@/assets/icons/tabbar-refraction-map.svg?inline'
import { useMainTabsStore, type MainTabKey } from '@/stores/mainTabs'
import { useCasinoStore } from '@/stores/casino'
import { useUserInfoStore } from '@/stores/userInfo'
import { t } from '@/i18n'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import { ensureExperienceSession } from '@/session/experienceSession'
import { useMttListStore } from '@/stores/mttList'
import { useRoomListStore } from '@/stores/roomList'
import { useGameStore } from '@/stores/game'
import { useAppConfigStore } from '@/stores/appConfig'
import { waitForH5FirstPaint } from '@/utils/firstPaint'
import { useOfficialWebsite } from '@/composables/useOfficialWebsite'
import { isIos } from '@/utils/iosWebClip'

defineProps<{ compact?: boolean; refractionSource?: HTMLElement | null }>()
const emit = defineEmits<{ expand: [] }>()
const glassId = useId()
const refractionFilter = `url(#${glassId}-refraction)`
const userAgent = typeof navigator === 'undefined' ? '' : navigator.userAgent
const usesIosBrowserBrand = /\b(?:CriOS|FxiOS|EdgiOS|OPiOS)\//.test(userAgent)
// DevTools 设备模拟会替换 UA，Chromium 仍然可以渲染折射。
// WebKit 能解析 URL 写法，但可能不渲染背景位移。
const canRefractBackdrop = typeof window !== 'undefined'
  && ('chrome' in window || /\b(?:Chrome|Chromium)\/\d+/.test(userAgent))
  && !usesIosBrowserBrand
  && window.CSS?.supports('backdrop-filter', refractionFilter)
const isMacSafari = /\bMacintosh\b/.test(userAgent) && /\bVersion\/[\d.]+.*\bSafari\//.test(userAgent)
const isIosDevice = isIos()
const canUseCanvasRefraction = !canRefractBackdrop && (isIosDevice || isMacSafari)
const SafariTabbarRefraction = defineAsyncComponent(() => import('./SafariTabbarRefraction.vue'))

type TabIconKey =
  | 'home'
  | 'mtt'
  | 'miniGame'
  | 'casino'
  | 'club'
  | 'wallet'
  | 'friendsTable'
  | 'message'
  | 'mine'
  | 'pokerC'

interface TabItem {
  key: MainTabKey
  label: string
  path: string
  icon: TabIconKey
}

function toSafeInt(value: unknown): number {
  const num = Number(value)
  return Number.isFinite(num) ? Math.floor(num) : 0
}

const { isChannelPackage, channelClub, isVersionB, isVersionC, hasPoker, hasMtt } =
  useChannelBottomMenu()
const appConfigStore = useAppConfigStore()
const { isOfficialVersionB } = useOfficialWebsite()

// 官方 H5 A 版本：首页、俱乐部、朋友桌、消息、我的。
// 官方 H5 B 版本：俱乐部、朋友桌、主页、消息、我的。
// 渠道包继续沿用版本 A/B 的动态玩法菜单，不读取官方 h5_home_version。
const candidateTabs = computed<TabItem[]>(() => {
  if (isOfficialVersionB.value) {
    return [
      { key: 'home', label: t('UILobby_Menu_menu_btn_lobby'), path: '/home', icon: 'home' },
      {
        key: 'friendsTable',
        label: t('UILanding_Table2'),
        path: '/official/friends',
        icon: 'friendsTable',
      },
      { key: 'message', label: t('UIMine_MsgSystemContent'), path: '/message', icon: 'message' },
      { key: 'mine', label: t('UIMine_title'), path: '/mine', icon: 'mine' },
    ]
  }
  const middleTab: TabItem = isChannelPackage.value
    ? {
        key: 'wallet',
        label: t('UIGuildFund_RechargeText'),
        path: '/wallet',
        icon: 'wallet',
      }
    : {
        key: 'friendsTable',
        label: t('UITabbarGames'),
        path: '/friendsTable',
        icon: 'friendsTable',
      }

  const homeTab: TabItem = {
    key: 'home',
    label: t('UITabbarHome'),
    path: '/home',
    icon: 'home',
  }
  const clubTab: TabItem = {
    key: 'club',
    label: t('UIClub_Info'),
    path: '/club',
    icon: 'club',
  }

  if (isVersionC.value) {
    return [
      { ...homeTab, label: t('UIChannelC_Home') },
      {
        key: 'poker',
        label: t('UITexasReport_Label_AllBarPZ'),
        path: '/channel/tables',
        icon: 'pokerC',
      },
      {
        key: 'mtt',
        label: t('UITabbarMatch'),
        path: '/channel/matches',
        icon: 'mtt',
      },
      {
        key: 'wallet',
        label: t('UIGuildFund_RechargeText'),
        path: '/wallet',
        icon: 'wallet',
      },
      {
        key: 'mine',
        label: t('UIMine_title'),
        path: '/mine',
        icon: 'mine',
      },
    ]
  }
  const isOfficialNewHome = !isChannelPackage.value && appConfigStore.h5HomeVersion === 1
  if (isChannelPackage.value && isVersionB.value) {
    return [
      ...(hasMtt.value || !hasPoker.value
        ? [
            {
              key: 'mtt' as const,
              label: t('UITabbarMatch'),
              path: '/home?section=mtt',
              icon: 'mtt' as const,
            },
          ]
        : []),
      ...(hasPoker.value
        ? [
            {
              key: 'poker' as const,
              label: t('UITexasReport_Label_AllBarPZ'),
              path: '/home?section=poker',
              icon: 'home' as const,
            },
          ]
        : []),
      ...(hasCasinoData.value
        ? [
            {
              key: 'casino' as const,
              label: t('UICasino_Title'),
              path:
                channelClubId.value > 0 ? `/casino?clubId=${channelClubId.value}` : '/casino',
              icon: 'casino' as const,
            },
          ]
        : []),
      middleTab,
      {
        key: 'mine',
        label: t('UIMine_title'),
        path: '/mine',
        icon: 'mine',
      },
    ]
  }

  const officialTabs = isOfficialNewHome
    ? [clubTab, middleTab, homeTab]
    : [homeTab, clubTab, middleTab]

  return [
    ...(!isChannelPackage.value ? officialTabs : [homeTab, middleTab]),
    {
      key: 'message',
      label: t('UIMine_MsgSystemContent'),
      path: '/message',
      icon: 'message',
    },
    {
      key: 'mine',
      label: t('UIMine_title'),
      path: '/mine',
      icon: 'mine',
    },
  ]
})

const router = useRouter()
const route = useRoute()
const tabsStore = useMainTabsStore()
const casinoStore = useCasinoStore()
const userInfoStore = useUserInfoStore()
const roomListStore = useRoomListStore()
const mttListStore = useMttListStore()
const gameStore = useGameStore()
// 动态菜单必须等俱乐部配置、牌桌和赛事三份数据全部稳定后一次性出现。
// 官网链接（带 channel）的 A/B 由登录前配置的 official_link 决定，返回前同样只保留底栏占位，
// 否则会先画版本 A 再切到版本 B。
const tabsReady = ref(
  isChannelPackage.value
    ? tabsStore.committedChannelTabs.length > 0
    : appConfigStore.officialLinkReady,
)
const displayedTabs = ref<TabItem[]>([])
const isStabilizingTabs = ref(isChannelPackage.value || !appConfigStore.officialLinkReady)

const channelClubId = computed(() =>
  toSafeInt(
    channelClub.value?.club_id ||
      userInfoStore.channelDefaultClub?.club_id ||
      userInfoStore.currentClub?.club_id ||
      userInfoStore.currentClubId,
  ),
)

// 娱乐场入口只在该俱乐部真的有游戏时出现；房间 / 赛事列表由会话层预热，这里只补娱乐场。
const hasCasinoData = computed(() => channelClubId.value > 0 && casinoStore.gameRecords.length > 0)

// 当前激活项索引：用于驱动顶部凸起在当前 tab 数量间平滑移动。
const activeTabKey = computed<MainTabKey>(() => {
  if (isOfficialVersionB.value && route.meta.tabKey === 'club') return 'friendsTable'
  if (isVersionC.value && route.name === 'lobby') {
    return 'home'
  }
  if (isVersionB.value && route.name === 'lobby') {
    const requestedSection = Array.isArray(route.query.section)
      ? route.query.section[0]
      : route.query.section
    if (requestedSection === 'poker' && hasPoker.value) {
      return 'poker'
    }
    if (requestedSection === 'mtt' && (hasMtt.value || !hasPoker.value)) {
      return 'mtt'
    }
    return hasMtt.value || !hasPoker.value ? 'mtt' : 'poker'
  }
  const routeTabKey = route.meta.tabKey
  return typeof routeTabKey === 'string' ? (routeTabKey as MainTabKey) : tabsStore.activeTab
})

const softPokerGlass = computed(() => {
  if (isOfficialVersionB.value) return route.name === 'lobby' && route.query.section === 'poker'
  return isVersionB.value && (route.name === 'game-list' || (route.name === 'lobby' && activeTabKey.value === 'poker'))
})

const activeIndex = computed(() => {
  const index = displayedTabs.value.findIndex((item) => item.key === activeTabKey.value)
  return index >= 0 ? index : 0
})

const svgRef = ref<SVGSVGElement | null>(null)
const fillPath = ref('')
const filterSize = ref({ width: 329, height: 63 })

const BASE_HEIGHT_REM = 1.75
const BUMP_HEIGHT_REM = 0.25
const TOTAL_HEIGHT_REM = BASE_HEIGHT_REM + BUMP_HEIGHT_REM
// Figma 375px 画布中的导航外框为 329 × 63px，距底部 18px。
const TABBAR_WIDTH_REM = 329 / 37.5
const TABBAR_SIDE_PADDING_REM = 0.72
const BUMP_WIDTH_IN_TAB = 0.9
const TABBAR_Y_OFFSET_REM = 0.08
const STRAIGHT_TOP_RATIO = (BUMP_HEIGHT_REM + TABBAR_Y_OFFSET_REM) / TOTAL_HEIGHT_REM
const BUMP_SIDE_CTRL_RATIO = 0.24
const BUMP_APEX_CTRL_X_RATIO = 0.22
const ANIM_DURATION = 220

let currentCenter: number | null = null
let animFrom = 0
let animTo = 0
let animStart: number | null = null
let rafId: number | null = null
let componentMounted = false
let stabilizationRevision = 0
let resizeObserver: ResizeObserver | undefined

const stableDynamicItems: Record<'mtt' | 'poker', TabItem> = {
  mtt: {
    key: 'mtt',
    label: t('UITabbarMatch'),
    path: '/home?section=mtt',
    icon: 'mtt',
  },
  poker: {
    key: 'poker',
    label: t('UITexasReport_Label_AllBarPZ'),
    path: '/home?section=poker',
    icon: 'home',
  },
}

function resolveCommittedTabs(): TabItem[] {
  if (isVersionC.value) return candidateTabs.value.map(tab => ({ ...tab }))
  if (!isChannelPackage.value) {
    if (!appConfigStore.officialLinkReady) return []
    return candidateTabs.value.map((tab) => ({ ...tab }))
  }
  // 渠道 A/B 与动态玩法均未确认时保持底栏占位，不能先画版本 A 再切版本 B。
  if (!tabsStore.committedChannelTabs.length) {
    return []
  }
  const itemMap = new Map(candidateTabs.value.map((tab) => [tab.key, tab]))
  // 登录切换的中间态可能暂时没有牌桌/赛事，必须仍能还原已提交项。
  return tabsStore.committedChannelTabs
    .map((key) =>
      itemMap.get(key) || (key === 'mtt' || key === 'poker' ? stableDynamicItems[key] : null),
    )
    .filter((tab): tab is TabItem => tab !== null)
}

displayedTabs.value = resolveCommittedTabs()

function commitDisplayedTabs(nextTabs: TabItem[]): void {
  displayedTabs.value = nextTabs.map((tab) => ({ ...tab }))
  if (isChannelPackage.value) {
    tabsStore.commitChannelTabs(nextTabs.map((tab) => tab.key))
  }
}

function easeInOutQuart(t: number): number {
  if (t < 0.5) {
    return 8 * t * t * t * t
  }
  return 1 - Math.pow(-2 * t + 2, 4) / 2
}

function getSvgSize(): { width: number; height: number } {
  // 路径使用布局尺寸，避免缩小后切换 tab 或 resize 时把 transform 的缩放重复算进去。
  return {
    width: svgRef.value?.clientWidth || 329,
    height: svgRef.value?.clientHeight || 63,
  }
}

function indexToCenter(index: number): number {
  const { width } = getSvgSize()
  const inset = width * (TABBAR_SIDE_PADDING_REM / TABBAR_WIDTH_REM)
  const availableWidth = Math.max(width - inset * 2, 1)
  const tabWidth = availableWidth / Math.max(displayedTabs.value.length, 1)
  return inset + tabWidth * index + tabWidth / 2
}

// 参考 tabbar-bump.html：构建“底板 + 顶部弧形凸起”的路径。
function buildTabbarPath(bumpCenterX: number, { width, height }: ReturnType<typeof getSvgSize>): string {
  const yOffset = height * (TABBAR_Y_OFFSET_REM / TOTAL_HEIGHT_REM)
  const apexY = yOffset
  const topY = height * STRAIGHT_TOP_RATIO
  const bodyHeight = height - topY
  const cornerRadius = bodyHeight / 2
  const inset = width * (TABBAR_SIDE_PADDING_REM / TABBAR_WIDTH_REM)
  const availableWidth = Math.max(width - inset * 2, 1)
  const bumpWidth =
    (availableWidth / Math.max(displayedTabs.value.length, 1)) * BUMP_WIDTH_IN_TAB
  // 凸起中心约束按“tab 有效宽度”计算，避免首尾被圆角挤压导致偏移。
  const minCenter = inset + bumpWidth / 2
  const maxCenter = width - inset - bumpWidth / 2
  const clampedCenter = Math.min(Math.max(bumpCenterX, minCenter), maxCenter)
  const bumpLeft = clampedCenter - bumpWidth / 2
  const bumpRight = clampedCenter + bumpWidth / 2
  const sideControlOffset = bumpWidth * BUMP_SIDE_CTRL_RATIO
  const apexControlOffsetX = bumpWidth * BUMP_APEX_CTRL_X_RATIO

  const safeLeft = Math.max(cornerRadius, bumpLeft)
  const safeRight = Math.min(width - cornerRadius, bumpRight)

  // Ensure control points are strictly monotonic to prevent self-intersecting Bezier loops that spill over the screen
  const c1x = Math.max(safeLeft, Math.min(clampedCenter, bumpLeft + sideControlOffset))
  const c2x = Math.max(c1x, Math.min(clampedCenter, clampedCenter - apexControlOffsetX))
  const c3x = Math.max(clampedCenter, Math.min(safeRight, clampedCenter + apexControlOffsetX))
  const c4x = Math.max(c3x, Math.min(safeRight, bumpRight - sideControlOffset))

  let d = `M ${cornerRadius} ${topY}`
  d += ` L ${safeLeft} ${topY}`
  d += ` C ${c1x} ${topY}, ${c2x} ${apexY}, ${clampedCenter} ${apexY}`
  d += ` C ${c3x} ${apexY}, ${c4x} ${topY}, ${safeRight} ${topY}`
  d += ` L ${width - cornerRadius} ${topY}`
  d += ` A ${cornerRadius} ${cornerRadius} 0 0 1 ${width} ${topY + cornerRadius}`
  d += ` L ${width} ${height - cornerRadius}`
  d += ` A ${cornerRadius} ${cornerRadius} 0 0 1 ${width - cornerRadius} ${height}`
  d += ` L ${cornerRadius} ${height}`
  // 左侧同样使用精确圆弧，保证两端圆度一致。
  d += ` A ${cornerRadius} ${cornerRadius} 0 0 1 0 ${height - cornerRadius}`
  d += ` L 0 ${topY + cornerRadius}`
  d += ` A ${cornerRadius} ${cornerRadius} 0 0 1 ${cornerRadius} ${topY}`
  d += ' Z'
  return d
}

function renderPath(bumpCenterX: number): void {
  const size = getSvgSize()
  fillPath.value = buildTabbarPath(bumpCenterX, size)
  if (canRefractBackdrop && (size.width !== filterSize.value.width || size.height !== filterSize.value.height)) {
    filterSize.value = size
  }
  currentCenter = bumpCenterX
}

function stopAnimation(): void {
  if (rafId !== null) {
    cancelAnimationFrame(rafId)
    rafId = null
  }
  animStart = null
}

function animatePathFrame(now: number): void {
  if (animStart === null) return
  const progress = Math.min((now - animStart) / ANIM_DURATION, 1)
  const easedProgress = easeInOutQuart(progress)
  const center = animFrom + (animTo - animFrom) * easedProgress

  renderPath(center)

  if (progress < 1) {
    rafId = requestAnimationFrame(animatePathFrame)
    return
  }

  stopAnimation()
}

function startPathAnimation(targetIndex: number): void {
  const targetCenter = indexToCenter(targetIndex)
  const fromCenter = currentCenter ?? targetCenter

  if (Math.abs(targetCenter - fromCenter) < 0.5) {
    renderPath(targetCenter)
    return
  }

  animFrom = fromCenter
  animTo = targetCenter
  animStart = performance.now()
  stopAnimation()
  animStart = performance.now()
  rafId = requestAnimationFrame(animatePathFrame)
}

function refreshPathByCurrentTab(): void {
  renderPath(indexToCenter(activeIndex.value))
}

// 首次 render 前先用设计尺寸生成一份路径，避免路由重建底栏时 SVG 的 d 为空。
// 挂载后会再按真实 DOM 尺寸校正，因此背景不需要等待任何会话或列表接口。
refreshPathByCurrentTab()

function onTabClick(tab: TabItem) {
  // 重复点击当前项时路由不会变化，也必须恢复完整尺寸。
  emit('expand')
  tabsStore.setActiveTab(tab.key)
  if (tab.key === 'casino' && isChannelPackage.value && channelClubId.value > 0) {
    return router.push({ path: '/casino', query: { clubId: String(channelClubId.value) } })
  }
  return router.push(tab.path)
}

defineExpose({ displayedTabs, activeTabKey, channelClubId, navigate: onTabClick })

function handleWindowResize(): void {
  stopAnimation()
  refreshPathByCurrentTab()
}

watch([activeIndex, () => displayedTabs.value.length], ([newIndex, tabCount], [, previousCount]) => {
  if (!svgRef.value) return
  // 占位底栏首次填入菜单时直接定位，不从占位中心滑向当前页签。
  if (!previousCount && tabCount) {
    stopAnimation()
    renderPath(indexToCenter(newIndex))
    return
  }
  startPathAnimation(newIndex)
})

async function stabilizeDynamicTabs(): Promise<void> {
  const revision = ++stabilizationRevision
  isStabilizingTabs.value = true
  if (isChannelPackage.value) {
    await userInfoStore.ensureChannelDefaultClub()
    if (Number(userInfoStore.channelDefaultClub?.h5_menu) === 1) {
      await waitForH5FirstPaint()
      const sessionReady = await ensureExperienceSession().catch((error) => {
        console.warn('[main-bottom-tab] resolve session identity failed:', error)
        return false
      })
      // 真实登录事务尚未完成时保留上一份完整快照。身份同步完成后
      // syncedIdentityToken watcher 会使用最终 user scope 重新执行本流程。
      if (!sessionReady) return
      await Promise.allSettled([
        roomListStore.bootstrapRoomList(),
        mttListStore.bootstrapMttList(),
        // 娱乐场入口也要等数据到位，否则它会在菜单定稿之后单独补进来。
        channelClubId.value > 0
          ? casinoStore.preloadCasinoData(channelClubId.value, false)
          : Promise.resolve(),
      ])
    }
  } else if (!appConfigStore.officialLinkReady) {
    // 与启动流程共用同一个登录前配置请求；失败时按服务端默认的版本 A 展示。
    await appConfigStore.ensurePlatformDomainsReady().catch((error) => {
      console.warn('[main-bottom-tab] resolve official link failed:', error)
      return false
    })
  }

  if (!componentMounted || revision !== stabilizationRevision) return
  commitDisplayedTabs(candidateTabs.value)
  isStabilizingTabs.value = false
  tabsReady.value = true
  await nextTick()
  refreshPathByCurrentTab()
}

// 登录、退出或体验账号切换时先冻结当前菜单；新身份的两份列表就绪后原子替换。
watch(
  [() => gameStore.sessionToken, () => gameStore.syncedIdentityToken],
  () => {
    if (!componentMounted || !isChannelPackage.value) return
    isStabilizingTabs.value = true
    void stabilizeDynamicTabs()
  },
  { flush: 'sync' },
)

watch(candidateTabs, (nextTabs) => {
  if (!tabsReady.value || isStabilizingTabs.value) return
  commitDisplayedTabs(nextTabs)
})

onMounted(() => {
  componentMounted = true
  if (typeof ResizeObserver !== 'undefined' && svgRef.value) {
    // rem 与桌面样式会在 window.resize 之后更新，按实际布局尺寸重新裁切玻璃层。
    resizeObserver = new ResizeObserver(handleWindowResize)
    resizeObserver.observe(svgRef.value)
  } else {
    window.addEventListener('resize', handleWindowResize)
  }
  void nextTick().then(() => {
    if (componentMounted) refreshPathByCurrentTab()
  })
  void stabilizeDynamicTabs()
})

onActivated(() => {
  stopAnimation()
  refreshPathByCurrentTab()
})

onBeforeUnmount(() => {
  componentMounted = false
  stopAnimation()
  resizeObserver?.disconnect()
  window.removeEventListener('resize', handleWindowResize)
})
</script>

<template>
  <nav
    class="bottom-tab"
    :class="{ 'bottom-tab--compact': compact, 'bottom-tab--soft-poker': softPokerGlass }"
    data-app-overlay
    :aria-label="t('UITabbar_Text')"
  >
    <div
      class="tabbar-material"
      :class="{ 'tabbar-material--refracted': canRefractBackdrop }"
      :style="{ clipPath: `path('${fillPath}')`, '--tabbar-refraction': refractionFilter }"
      aria-hidden="true"
    >
      <SafariTabbarRefraction
        v-if="canUseCanvasRefraction && refractionSource"
        :content-root="refractionSource"
        :scene-key="String(route.name)"
        :compact="compact"
        :soft-poker-glass="softPokerGlass"
        :poker-upper-rim="isIosDevice ? STRAIGHT_TOP_RATIO : undefined"
      />
    </div>
    <svg
      ref="svgRef"
      class="tabbar-svg"
      xmlns="http://www.w3.org/2000/svg"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient :id="`${glassId}-rim`" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="var(--tabbar-rim-top)" />
          <stop offset="27%" stop-color="var(--tabbar-rim-middle)" />
          <stop offset="60%" stop-color="white" stop-opacity="0" />
          <stop offset="100%" stop-color="var(--tabbar-rim-bottom)" />
        </linearGradient>
        <linearGradient :id="`${glassId}-body`" x1="0%" y1="0%" x2="0%" y2="100%">
          <stop offset="0%" stop-color="var(--tabbar-body-edge)" />
          <stop offset="48%" stop-color="var(--tabbar-body-center)" />
          <stop offset="100%" stop-color="var(--tabbar-body-edge)" />
        </linearGradient>
        <filter
          v-if="canRefractBackdrop"
          :id="`${glassId}-refraction`"
          filterUnits="userSpaceOnUse"
          x="0"
          y="0"
          :width="filterSize.width"
          :height="filterSize.height"
          color-interpolation-filters="sRGB"
        >
          <feImage
            :href="refractionMapUrl"
            :width="filterSize.width"
            :height="filterSize.height"
            preserveAspectRatio="none"
            result="displacement"
          />
          <feDisplacementMap
            in="SourceGraphic"
            in2="displacement"
            :scale="softPokerGlass ? 18 : 28"
            xChannelSelector="R"
            yChannelSelector="G"
          />
        </filter>
        <filter :id="`${glassId}-shadow`" x="-10%" y="-50%" width="120%" height="200%">
          <feGaussianBlur in="SourceAlpha" stdDeviation="6" />
          <feOffset dy="4" />
          <feComposite in2="SourceAlpha" operator="out" />
        </filter>
      </defs>
      <path :d="fillPath" class="tabbar-shadow" :filter="`url(#${glassId}-shadow)`" />
      <path :d="fillPath" class="tabbar-fill" :fill="`url(#${glassId}-body)`" />
      <path :d="fillPath" class="tabbar-stroke" :stroke="`url(#${glassId}-rim)`" />
    </svg>

    <div class="tabs-row">
      <button
        v-for="tab in displayedTabs"
        :key="tab.key"
        type="button"
        class="tab-button"
        :class="{ 'is-active': activeTabKey === tab.key }"
        :aria-current="activeTabKey === tab.key ? 'page' : undefined"
        @click="onTabClick(tab)"
      >
        <span class="tab-icon" aria-hidden="true">
          <svg
            v-if="tab.icon === 'home'"
            class="tab-icon-svg"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 29 31"
            fill="none"
          >
            <path
              d="M28.5761 11.3549L26.0533 26.6236C25.883 27.6857 25.3482 28.6533 24.5427 29.3567C23.6849 30.0494 22.6193 30.4264 21.5213 30.4255H7.00376C5.94224 30.4161 4.91768 30.0303 4.10876 29.3355C3.29985 28.6407 2.75792 27.6809 2.57749 26.6236L0.0546733 11.3549C-0.0819515 10.4739 0.0388046 9.5718 0.402128 8.7592C0.765329 7.95078 1.35315 7.26648 2.09408 6.78953L11.8832 0.682044C12.5984 0.236141 13.4222 0 14.2625 0C15.1029 0 15.9266 0.236141 16.6418 0.682044L26.4159 6.78953C27.1818 7.24759 27.7921 7.9301 28.1683 8.74393C28.5551 9.55482 28.697 10.463 28.5761 11.3549Z"
              fill="currentColor"
            />
          </svg>
          <span
            v-else-if="tab.icon === 'pokerC'"
            class="tab-icon-svg tab-icon-mask tab-icon-mask--poker-c"
          ></span>
          <span
            v-else-if="tab.icon === 'mtt'"
            class="tab-icon-svg tab-icon-mask tab-icon-mask--mtt"
          ></span>
          <span
            v-else-if="tab.icon === 'miniGame'"
            class="tab-icon-svg tab-icon-mask tab-icon-mask--mini-game"
          ></span>
          <svg
            v-else-if="tab.icon === 'club'"
            class="tab-icon-svg"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 19 17"
            fill="none"
          >
            <path
              fill-rule="evenodd"
              clip-rule="evenodd"
              d="M9.33852 1.04961e-08C9.49223 -2.30732e-05 9.64357 0.0380296 9.77911 0.110782C9.91465 0.183534 10.0302 0.288736 10.1155 0.417054L13.357 5.29705L17.2625 2.94468C17.4146 2.85303 17.5896 2.80676 17.767 2.8113C17.9444 2.81584 18.1168 2.871 18.264 2.97032C18.4113 3.06963 18.5273 3.209 18.5985 3.3721C18.6698 3.53519 18.6932 3.71527 18.6661 3.89125L16.7983 16.0748C16.7644 16.2961 16.6528 16.4978 16.4835 16.6436C16.3143 16.7893 16.0987 16.8695 15.8757 16.8696H2.80137C2.57835 16.8695 2.36273 16.7893 2.1935 16.6436C2.02426 16.4978 1.9126 16.2961 1.8787 16.0748L0.0109439 3.89125C-0.0161397 3.71527 0.00729256 3.53519 0.0784973 3.3721C0.149702 3.209 0.265732 3.06963 0.413004 2.97032C0.560275 2.871 0.732692 2.81584 0.910068 2.8113C1.08744 2.80676 1.26244 2.85303 1.41456 2.94468L5.32004 5.29705L8.56153 0.417054C8.64684 0.288736 8.76239 0.183534 8.89793 0.110782C9.03347 0.0380296 9.18481 -2.30732e-05 9.33852 1.04961e-08ZM8.40464 10.3092C8.40464 10.0606 8.50303 9.82225 8.67817 9.64649C8.85331 9.47073 9.09084 9.37199 9.33852 9.37199C9.5862 9.37199 9.82374 9.47073 9.99887 9.64649C10.174 9.82225 10.2724 10.0606 10.2724 10.3092C10.2724 10.5578 10.174 10.7961 9.99887 10.9719C9.82374 11.1477 9.5862 11.2464 9.33852 11.2464C9.09084 11.2464 8.85331 11.1477 8.67817 10.9719C8.50303 10.7961 8.40464 10.5578 8.40464 10.3092ZM9.33852 7.49759C8.9706 7.49759 8.60629 7.57032 8.26638 7.71161C7.92647 7.85291 7.61762 8.06001 7.35747 8.32109C7.09731 8.58217 6.89094 8.89212 6.75015 9.23324C6.60935 9.57436 6.53689 9.93997 6.53689 10.3092C6.53689 10.6784 6.60935 11.044 6.75015 11.3851C6.89094 11.7263 7.09731 12.0362 7.35747 12.2973C7.61762 12.5584 7.92647 12.7655 8.26638 12.9068C8.60629 13.0481 8.9706 13.1208 9.33852 13.1208C10.0816 13.1208 10.7942 12.8246 11.3196 12.2973C11.845 11.77 12.1402 11.0549 12.1402 10.3092C12.1402 9.56351 11.845 8.84837 11.3196 8.32109C10.7942 7.79382 10.0816 7.49759 9.33852 7.49759Z"
              fill="currentColor"
            />
          </svg>
          <svg
            v-else-if="tab.icon === 'wallet'"
            class="tab-icon-svg"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 18 18"
            fill="none"
          >
            <path
              fill-rule="evenodd"
              clip-rule="evenodd"
              d="M10.0866 0.0767382C11.1077 -0.176452 12.2127 0.199438 12.7751 1.16663C12.9195 1.41514 13.0778 1.70495 13.2454 2.03838C12.0695 1.96008 10.325 1.88608 7.93459 1.88608C6.5861 1.88608 5.44352 1.90945 4.49214 1.9445C6.2811 1.19272 8.22759 0.537155 10.0866 0.0767382ZM2.53791 17.1122C3.69017 17.1924 5.45939 17.2723 7.93459 17.2723C10.4098 17.2723 12.179 17.1924 13.3313 17.1122C14.6 17.0237 15.601 16.0538 15.7051 14.7665C15.7252 14.5205 15.7446 14.2464 15.7631 13.9442C15.4036 13.9547 14.9886 13.9613 14.5145 13.9613C13.8666 13.9613 13.3286 13.9488 12.8927 13.9313C11.4843 13.8744 10.3471 12.7888 10.2828 11.3344C10.2674 10.9787 10.2569 10.5576 10.2569 10.0661C10.2569 9.57449 10.2674 9.15342 10.2828 8.79778C10.3471 7.3433 11.4843 6.25809 12.8927 6.20083C13.4331 6.17997 13.9738 6.16997 14.5145 6.17083C14.9886 6.17083 15.4036 6.17746 15.7631 6.18797C15.7446 5.88544 15.7252 5.61148 15.7051 5.36608C15.601 4.07831 14.6 3.1084 13.3313 3.01998C12.179 2.93974 10.4098 2.85988 7.93459 2.85988C5.45939 2.85988 3.69017 2.93974 2.53791 3.01998C1.26915 3.1084 0.268228 4.07831 0.164111 5.36569C0.079733 6.40883 0 7.9529 0 10.0661C0 12.1792 0.079733 13.7237 0.164111 14.7665C0.268228 16.0538 1.26915 17.0237 2.53791 17.1122ZM11.4428 11.2826C11.4796 12.1122 12.1152 12.7304 12.9392 12.7635C13.3591 12.7807 13.8813 12.7927 14.5145 12.7927C15.1477 12.7927 15.6699 12.7807 16.0898 12.7635C16.9142 12.7304 17.5494 12.1122 17.5862 11.2826C17.6009 10.9448 17.6109 10.5409 17.6109 10.0661C17.6109 9.59124 17.6009 9.1873 17.5862 8.84959C17.5494 8.0199 16.9138 7.40173 16.0898 7.36862C15.5649 7.34834 15.0397 7.3386 14.5145 7.3394C13.8813 7.3394 13.3591 7.35148 12.9392 7.36862C12.1148 7.40173 11.4796 8.0199 11.4428 8.84959C11.4281 9.1873 11.4181 9.59085 11.4181 10.0661C11.4181 10.5413 11.4281 10.9448 11.4428 11.2826ZM14.1274 9.09226C14.2814 9.09226 14.4291 9.15382 14.538 9.26339C14.6469 9.37297 14.708 9.52158 14.708 9.67655V10.4556C14.708 10.6106 14.6469 10.7592 14.538 10.8687C14.4291 10.9783 14.2814 11.0399 14.1274 11.0399C13.9735 11.0399 13.8258 10.9783 13.7169 10.8687C13.608 10.7592 13.5469 10.6106 13.5469 10.4556V9.67655C13.5469 9.52158 13.608 9.37297 13.7169 9.26339C13.8258 9.15382 13.9735 9.09226 14.1274 9.09226Z"
              fill="currentColor"
            />
          </svg>
          <svg
            v-else-if="tab.icon === 'friendsTable'"
            class="tab-icon-svg"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 38 35"
            fill="none"
          >
            <path
              d="M19.6307 9.5C20.8904 9.5 22.0986 8.99955 22.9894 8.10876C23.8802 7.21796 24.3807 6.00978 24.3807 4.75C24.3807 3.49022 23.8802 2.28204 22.9894 1.39124C22.0986 0.500445 20.8904 0 19.6307 0C18.3709 0 17.1627 0.500445 16.2719 1.39124C15.3811 2.28204 14.8807 3.49022 14.8807 4.75C14.8807 6.00978 15.3811 7.21796 16.2719 8.10876C17.1627 8.99955 18.3709 9.5 19.6307 9.5ZM10.4873 17.9206C10.4501 17.0729 10.5072 16.2208 10.8262 15.4344C10.9915 15.0268 11.1843 14.6332 11.4023 14.2556C11.6446 13.8357 11.4181 13.2845 10.9335 13.2994C10.2431 13.3206 9.56123 13.4924 8.93724 13.8077C8.00057 14.281 6.71996 16.15 6.71996 16.15C6.71996 16.15 5.09681 18.3845 4.27078 19.7884C3.8467 20.5091 4.27789 20.7835 5.08196 20.5537L9.4889 19.2946C10.1146 19.1158 10.5159 18.5708 10.4873 17.9206ZM28.3273 15.3632C28.6878 16.2053 28.8336 17.1569 28.8313 18.073C28.8298 18.6607 29.2018 19.1078 29.7651 19.2755L34.1045 20.5678C34.8442 20.7881 35.2668 20.54 34.9004 19.8606C34.1247 18.4222 32.4671 15.9999 32.4671 15.9999C32.4671 15.9999 31.2624 14.284 30.3269 13.8104C29.5823 13.4335 28.7551 13.2611 27.9292 13.305C27.6331 13.3207 27.4905 13.6635 27.6353 13.9222C27.8815 14.3623 28.1246 14.8898 28.3273 15.3632ZM31.0307 8.55C31.0307 8.92427 30.957 9.29487 30.8137 9.64065C30.6705 9.98643 30.4606 10.3006 30.1959 10.5653C29.9313 10.8299 29.6171 11.0398 29.2713 11.1831C28.9255 11.3263 28.5549 11.4 28.1807 11.4C27.8064 11.4 27.4358 11.3263 27.09 11.1831C26.7442 11.0398 26.4301 10.8299 26.1654 10.5653C25.9008 10.3006 25.6908 9.98643 25.5476 9.64065C25.4044 9.29487 25.3307 8.92427 25.3307 8.55C25.3307 7.79413 25.6309 7.06922 26.1654 6.53475C26.6999 6.00027 27.4248 5.7 28.1807 5.7C28.9365 5.7 29.6614 6.00027 30.1959 6.53475C30.7304 7.06922 31.0307 7.79413 31.0307 8.55ZM11.0807 11.4C11.8365 11.4 12.5614 11.0997 13.0959 10.5653C13.6304 10.0308 13.9307 9.30587 13.9307 8.55C13.9307 7.79413 13.6304 7.06922 13.0959 6.53475C12.5614 6.00027 11.8365 5.7 11.0807 5.7C10.3248 5.7 9.5999 6.00027 9.06542 6.53475C8.53094 7.06922 8.23067 7.79413 8.23067 8.55C8.23067 9.30587 8.53094 10.0308 9.06542 10.5653C9.5999 11.0997 10.3248 11.4 11.0807 11.4ZM13.9307 19C12.8819 19 12.006 18.1355 12.2663 17.119C12.6856 15.4841 13.637 14.0353 14.9705 13.0006C16.304 11.966 17.9438 11.4045 19.6316 11.4045C21.3194 11.4045 22.9592 11.966 24.2927 13.0006C25.6262 14.0353 26.5776 15.4841 26.997 17.119C27.2554 18.1355 26.3814 19 25.3307 19H13.9307Z"
              fill="currentColor"
            />
            <path
              d="M19 20.9004C29.488 20.9004 38 23.8834 38 27.5504C38 30.9894 30.495 33.8394 20.9 34.1624H17.1C7.505 33.8394 0 30.9894 0 27.5504C0 23.8834 8.512 20.9004 19 20.9004Z"
              fill="currentColor"
            />
            <path
              d="M19 23.0498C23.7061 23.0498 27.9583 23.5797 31.0254 24.4316C32.5606 24.8581 33.7845 25.362 34.6191 25.9102C35.464 26.465 35.8506 27.0242 35.8506 27.5498C35.8506 28.0754 35.464 28.6346 34.6191 29.1895C33.7845 29.7376 32.5606 30.2415 31.0254 30.668C27.9583 31.5199 23.7061 32.0498 19 32.0498C14.2941 32.0498 10.0426 31.5199 6.97559 30.668C5.44041 30.2415 4.21651 29.7376 3.38184 29.1895C2.53696 28.6346 2.15039 28.0754 2.15039 27.5498C2.15039 27.0242 2.53696 26.465 3.38184 25.9102C4.21651 25.362 5.44041 24.8581 6.97559 24.4316C10.0426 23.5797 14.2941 23.0498 19 23.0498Z"
              stroke="currentColor"
              stroke-width="0.5"
            />
          </svg>
          <svg
            v-else-if="tab.icon === 'message'"
            class="tab-icon-svg"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 27 21"
            fill="none"
          >
            <path
              d="M1.02423 9.97185C0.458401 6.71064 2.64272 3.60997 5.90335 3.04424L10.5111 2.24479C13.7724 1.67896 16.873 3.86328 17.4387 7.12391C18.0043 10.3834 15.8201 13.4852 12.5595 14.0509L9.08315 14.6541L9.57758 17.5038C9.57758 17.5038 2.29563 17.2998 1.02423 9.97185Z"
              fill="currentColor"
            />
            <path
              d="M14.2285 14.8052C15.2538 15.4983 16.5082 15.7665 17.7273 15.5533L19.4532 15.2538L19.8487 17.5337C19.8487 17.5337 26.0996 15.2752 25.0824 9.41287C24.8651 8.16043 24.1592 7.04561 23.12 6.31358C22.0808 5.58159 20.7934 5.29231 19.5409 5.50947L18.2454 5.73426C18.4135 6.10123 18.5375 6.4958 18.6098 6.91259C19.1992 10.3092 17.2998 13.5627 14.2285 14.8052Z"
              fill="currentColor"
            />
          </svg>
          <svg
            v-else-if="tab.icon === 'casino'"
            class="tab-icon-svg"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="none"
          >
            <path d="M10 20C8.61667 20 7.31667 19.7373 6.1 19.212C4.88334 18.6867 3.825 17.9743 2.925 17.075C2.025 16.1757 1.31267 15.1173 0.788001 13.9C0.263335 12.6827 0.000667933 11.3827 1.26582e-06 10C-0.000665401 8.61733 0.262001 7.31733 0.788001 6.1C1.314 4.88267 2.02633 3.82433 2.925 2.925C3.82367 2.02567 4.882 1.31333 6.1 0.788C7.318 0.262667 8.618 0 10 0C11.382 0 12.682 0.262667 13.9 0.788C15.118 1.31333 16.1763 2.02567 17.075 2.925C17.9737 3.82433 18.6863 4.88267 19.213 6.1C19.7397 7.31733 20.002 8.61733 20 10C19.998 11.3827 19.7353 12.6827 19.212 13.9C18.6887 15.1173 17.9763 16.1757 17.075 17.075C16.1737 17.9743 15.1153 18.687 13.9 19.213C12.6847 19.739 11.3847 20.0013 10 20ZM9 17.925V16.925C8.41667 16.8417 7.85433 16.6833 7.313 16.45C6.77167 16.2167 6.26733 15.9333 5.8 15.6L5.1 16.325C5.65 16.7583 6.25433 17.1127 6.913 17.388C7.57167 17.6633 8.26733 17.8423 9 17.925ZM11 17.925C11.7333 17.8417 12.4293 17.6627 13.088 17.388C13.7467 17.1133 14.3507 16.759 14.9 16.325L14.2 15.6C13.7333 15.9333 13.2293 16.2167 12.688 16.45C12.1467 16.6833 11.584 16.8417 11 16.925V17.925ZM10 15C11.3833 15 12.5627 14.5123 13.538 13.537C14.5133 12.5617 15.0007 11.3827 15 10C14.9993 8.61733 14.5117 7.43833 13.537 6.463C12.5623 5.48767 11.3833 5 10 5C8.61667 5 7.43767 5.48767 6.463 6.463C5.48834 7.43833 5.00067 8.61733 5 10C4.99933 11.3827 5.487 12.562 6.463 13.538C7.439 14.514 8.618 15.0013 10 15ZM16.325 14.9C16.7583 14.35 17.1127 13.746 17.388 13.088C17.6633 12.43 17.8423 11.734 17.925 11H16.925C16.8417 11.5833 16.6833 12.146 16.45 12.688C16.2167 13.23 15.9333 13.734 15.6 14.2L16.325 14.9ZM3.675 14.9L4.4 14.175C4.06667 13.7083 3.78333 13.2083 3.55 12.675C3.31667 12.1417 3.15833 11.5833 3.075 11H2.075C2.15833 11.7333 2.33733 12.429 2.612 13.087C2.88667 13.745 3.241 14.3493 3.675 14.9ZM10 14L7 10L10 6L13 10L10 14ZM2.075 9H3.075C3.15833 8.41667 3.31667 7.85833 3.55 7.325C3.78333 6.79167 4.06667 6.29167 4.4 5.825L3.675 5.1C3.24167 5.65 2.88767 6.25433 2.613 6.913C2.33833 7.57167 2.159 8.26733 2.075 9ZM16.925 9H17.925C17.8417 8.26667 17.6583 7.571 17.375 6.913C17.0917 6.255 16.7333 5.65067 16.3 5.1L15.6 5.8C15.9333 6.26667 16.2167 6.771 16.45 7.313C16.6833 7.855 16.8417 8.41733 16.925 9ZM5.825 4.4C6.29167 4.06667 6.79167 3.78333 7.325 3.55C7.85833 3.31667 8.41667 3.15833 9 3.075V2.075C8.26667 2.15833 7.571 2.33767 6.913 2.613C6.255 2.88833 5.65067 3.24233 5.1 3.675L5.825 4.4ZM14.2 4.4L14.9 3.7C14.35 3.26667 13.746 2.90833 13.088 2.625C12.43 2.34167 11.734 2.15833 11 2.075V3.075C11.5833 3.15833 12.146 3.31667 12.688 3.55C13.23 3.78333 13.734 4.06667 14.2 4.4Z" fill="currentColor" />
          </svg>
          <svg
            v-else
            class="tab-icon-svg"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 19 19"
            fill="none"
          >
            <path
              d="M9.49157 10.2832C11.3867 10.2832 13.1102 10.8321 14.3781 11.6049C15.0109 11.9925 15.5519 12.4473 15.9427 12.9416C16.3271 13.4289 16.6102 14.011 16.6102 14.6335C16.6102 15.3019 16.2852 15.8287 15.8169 16.2044C15.374 16.5603 14.7894 16.796 14.1685 16.9605C12.9204 17.2904 11.2546 17.4019 9.49157 17.4019C7.72851 17.4019 6.06274 17.2911 4.8146 16.9605C4.19369 16.796 3.60917 16.5603 3.16623 16.2044C2.69719 15.8279 2.37289 15.3019 2.37289 14.6335C2.37289 14.011 2.65606 13.4289 3.04047 12.9416C3.4312 12.4473 3.97143 11.9925 4.605 11.6049C5.87291 10.8321 7.59721 10.2832 9.49157 10.2832Z"
              fill="currentColor"
            />
            <path
              d="M9.49156 1.58203C12.536 1.58203 14.439 4.87798 12.9164 7.51426C12.5693 8.11546 12.0701 8.61469 11.4689 8.9618C10.8677 9.30891 10.1858 9.49165 9.49156 9.49167C6.44714 9.49167 4.54408 6.19572 6.06669 3.55944C6.41379 2.95825 6.91302 2.45901 7.51421 2.1119C8.1154 1.76479 8.79736 1.58205 9.49156 1.58203Z"
              fill="currentColor"
            />
          </svg>
        </span>
        <span class="tab-label">
          {{ tab.label }}
        </span>
      </button>
    </div>
  </nav>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.bottom-tab {
  --tabbar-unit: 1rem;
  --tabbar-tint: rgba(14, 19, 27, 0.12);
  --tabbar-fallback-tint: rgba(14, 19, 27, 0.86);
  --tabbar-backdrop: blur(4px) saturate(1.15);
  --tabbar-refracted-backdrop: blur(0.7px) saturate(1.12);
  --tabbar-rim-top: rgba(255, 255, 255, 0.44);
  --tabbar-rim-middle: rgba(255, 255, 255, 0.16);
  --tabbar-rim-bottom: rgba(255, 255, 255, 0.16);
  --tabbar-body-edge: rgba(19, 24, 33, 0.18);
  --tabbar-body-center: rgba(19, 24, 33, 0.38);

  position: fixed;
  left: calc(50% + (env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px)) / 2);
  bottom: calc(var(--app-bottom-menu-safe-area, env(safe-area-inset-bottom, 0px)) + 0.48 * var(--tabbar-unit));
  transform: translateX(-50%);
  transform-origin: center bottom;
  transition: transform 320ms cubic-bezier(0.22, 1, 0.36, 1);
  z-index: 24;
  width: calc(329 / 37.5 * var(--tabbar-unit));
  max-width: calc(100% - env(safe-area-inset-left, 0px) - env(safe-area-inset-right, 0px));
  height: calc(63 / 37.5 * var(--tabbar-unit));
  overflow: visible;

  @include theme-light-own {
    --tabbar-tint: rgba(250, 253, 255, 0.17);
    --tabbar-fallback-tint: rgba(250, 253, 255, 0.9);
    --tabbar-backdrop: blur(4px) saturate(1.14);
    --tabbar-rim-top: rgba(255, 255, 255, 0.72);
    --tabbar-rim-middle: rgba(255, 255, 255, 0.26);
    --tabbar-rim-bottom: rgba(255, 255, 255, 0.28);
    --tabbar-body-edge: rgba(244, 249, 255, 0.22);
    --tabbar-body-center: rgba(244, 249, 255, 0.47);
  }
}

.bottom-tab--compact {
  transform: translateX(-50%) scale(0.84);
}

.bottom-tab--soft-poker {
  --tabbar-backdrop: blur(1.15px);
  --tabbar-refracted-backdrop: blur(1.35px);
  --tabbar-tint: rgba(0, 0, 0, 0.04);
  --tabbar-rim-top: rgba(255, 255, 255, 0.22);
  --tabbar-rim-middle: rgba(255, 255, 255, 0.08);
  --tabbar-rim-bottom: rgba(255, 255, 255, 0.07);
  --tabbar-body-edge: rgba(0, 0, 0, 0.045);
  --tabbar-body-center: rgba(0, 0, 0, 0.12);

  @include theme-light-own {
    --tabbar-tint: rgba(0, 0, 0, 0.035);
    --tabbar-backdrop: blur(1.15px);
    --tabbar-rim-top: rgba(255, 255, 255, 0.25);
    --tabbar-rim-middle: rgba(255, 255, 255, 0.08);
    --tabbar-rim-bottom: rgba(255, 255, 255, 0.07);
    --tabbar-body-edge: rgba(0, 0, 0, 0.045);
    --tabbar-body-center: rgba(0, 0, 0, 0.12);
  }
}

.tabbar-material {
  position: absolute;
  inset: 0;
  pointer-events: none;
  background-color: var(--tabbar-fallback-tint);

  // 浏览器在合成阶段取样，文字和图案经过底栏时随背景一起移动。
  @supports ((-webkit-backdrop-filter: blur(1px)) or (backdrop-filter: blur(1px))) {
    background-color: var(--tabbar-tint);
    -webkit-backdrop-filter: var(--tabbar-backdrop);
    backdrop-filter: var(--tabbar-backdrop);
  }
}

.tabbar-material--refracted {
  backdrop-filter: var(--tabbar-refraction) var(--tabbar-refracted-backdrop);
}

.tabbar-svg {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  overflow: visible;
  pointer-events: none;
  z-index: 0;
}

.tabbar-shadow {
  display: none;
  fill: #000;
  opacity: 0.2;

  @include theme-light-own {
    display: block;
    opacity: 0.12;
  }
}

.tabbar-stroke {
  fill: none;
  stroke-width: 1px;
}

.tabs-row {
  position: absolute;
  left: 0;
  right: 0;
  bottom: calc(6.196 / 37.5 * var(--tabbar-unit));
  height: calc(50.608 / 37.5 * var(--tabbar-unit));
  padding: 0 calc(0.72 * var(--tabbar-unit));
  box-sizing: border-box;
  display: flex;
  align-items: flex-end;
  z-index: 1;
}

.tab-button {
  position: relative;
  flex: 1;
  height: 100%;
  min-width: 0;
  border: 0;
  background: transparent;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: flex-start;
  gap: 0;
  color: var(--tabbar-item);
  padding: 0 calc(0.06 * var(--tabbar-unit));
  border-radius: calc(0.44 * var(--tabbar-unit));
  transition: color 0.22s ease;
  -webkit-tap-highlight-color: transparent;
}

.tab-button.is-active {
  color: var(--tabbar-item-active);
}

.tab-icon {
  width: var(--tabbar-unit);
  height: calc(34.162 / 37.5 * var(--tabbar-unit));
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;

  // 未选中图标下移约 12.35px，与设计稿中各项共用的文字基线对齐。
  transform-origin: center 90.4%;
  transform: scale(0.6); /* 0.5 / 0.8 = 0.625 */
  transition: transform 0.22s ease;
}

.tab-button.is-active .tab-icon {
  transform: scale(1);
}

.tab-icon-svg {
  width: 100%;
  height: 100%;
  display: block;
  color: inherit;
}

.tab-icon-mask {
  background-color: currentColor;
}

.tab-icon-mask--mtt {
  -webkit-mask: url('@/assets/icons/game_zone_mtt_mini.svg') center / contain no-repeat;
  mask: url('@/assets/icons/game_zone_mtt_mini.svg') center / contain no-repeat;
}

.tab-icon-mask--poker-c {
  -webkit-mask: url('@/assets/channelC/poker-tab.svg') center / contain no-repeat;
  mask: url('@/assets/channelC/poker-tab.svg') center / contain no-repeat;
}

.tab-icon-mask--mini-game {
  -webkit-mask: url('@/assets/icons/game_zone_minigame_mini.svg') center / contain no-repeat;
  mask: url('@/assets/icons/game_zone_minigame_mini.svg') center / contain no-repeat;
}
.tab-label {
  width: 100%;
  height: calc(0.32 * var(--tabbar-unit));
  flex-shrink: 0;
  margin-top: calc(4.446 / 37.5 * var(--tabbar-unit));
  display: grid;
  place-items: center;
  text-align: center;
  font-size: calc(0.27 * var(--tabbar-unit));
  line-height: 1.15;
  font-weight: 400;
  white-space: normal;
  word-break: break-word;
  overflow: hidden;
  text-wrap: balance;
  text-shadow: 0 0 2px rgba(0, 0, 0, 0.75);

  @include theme-light-own {
    text-shadow: 0 0 2px rgba(255, 255, 255, 0.9);
  }
}

@media (prefers-reduced-motion: reduce) {
  .bottom-tab,
  .tab-icon {
    transition-duration: 0.01ms;
  }
}
</style>
