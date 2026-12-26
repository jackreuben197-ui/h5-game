<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { joinCasinoGame, getDeviceType } from '@/api/casino'
import { useGameLaunchStore } from '@/stores/gameLaunch'
import {
  reserveGameWindow,
  launchGameUrl,
  releaseGameWindow,
  beginGameLaunch,
  usesTelegramGameLauncher,
  type ReservedGameWindow,
} from '@/utils/externalGameWindow'
import { t } from '@/i18n'
import { showGameToast } from '@/components/Toast'
import { useCasinoStore } from '@/stores/casino'
import GameClubSelector from '@/components/GameClubSelector.vue'
import ChannelClubInviteButton from '@/components/Club/ChannelClubInviteButton.vue'
import imgPa from '@/assets/images/minigame-newui/pa.svg'
import imgMahjong from '@/assets/images/minigame-newui/ma.svg'
import imgFb from '@/assets/images/minigame-newui/fb.svg'
import imgCowboy from '@/assets/images/minigame-newui/sg.svg'
import imgPaPc from '@/assets/images/minigame-newui/pc_pa.png'
import imgMahjongPc from '@/assets/images/minigame-newui/pc_ma.png'
import imgFbPc from '@/assets/images/minigame-newui/pc_fb.png'

const props = defineProps<{
  pokerTables: number
  pokerPlayers: number
  mttTables: number
  mttPlayers: number
  casinoClubId: number
  showCasino: boolean
}>()

const popularBannerGamesStatic = [
  {
    name: 'PA真人',
    svg: imgPa,
    svgPc: imgPaPc,
    gameApiType: 'pa_live',
    titleKey: 'UICasino_Game_PALive',
    subtitleKeys: ['UICasino_Game_PALiveTip1', 'UICasino_Game_PALiveTip2'],
  },
  {
    name: '麻将胡了',
    svg: imgMahjong,
    svgPc: imgMahjongPc,
    gameApiType: 'mahjong',
    titleKey: 'UICasino_Game_Mahjong',
    subtitleKeys: ['UICasino_Game_MahjongTip1', 'UICasino_Game_MahjongTip2'],
  },
  {
    name: 'FB体育',
    svg: imgFb,
    svgPc: imgFbPc,
    gameApiType: 'fb_sports',
    titleKey: 'UICasino_Game_FBSports',
    subtitleKeys: ['UICasino_Game_FBSportsTip1', 'UICasino_Game_FBSportsTip2'],
  },
  {
    name: '德州牛仔',
    svg: imgCowboy,
    svgPc: '',
    gameApiType: 'cow_boy',
    titleKey: 'UICasino_Game_Cowboy',
    subtitleKeys: [] as string[],
  },
]

const router = useRouter()
const casinoStore = useCasinoStore()
const gameLaunchStore = useGameLaunchStore()
const mahjongPlayersText = 788

// 热门游戏三个入口都是娱乐场（第三方）游戏：俱乐部没开通时游戏列表为空。
// popularBannerGames 带本地缓存，可能是上一次全局数据的残留，故只认实时拉取的 gameRecords。
const hasCasinoAccess = computed(() => casinoStore.gameRecords.length > 0)

const showGameClubSelector = ref(false)
const pendingGameInfo = ref<{ apiType: string; gameType: string; roomId: number } | null>(null)

const activeBannerGames = computed(() => {
  const apiGames = casinoStore.popularBannerGames || []
  // 临时隐藏牛仔（德州牛仔）入口。
  return popularBannerGamesStatic
    .filter((staticGame) => staticGame.gameApiType !== 'cow_boy')
    .map((staticGame) => {
      let matched = apiGames.find((g) => {
        if (staticGame.name === 'PA真人') {
          return (
            g.game_name?.includes('PA') ||
            g.game_api_type === 'pa_live' ||
            g.game_name?.includes('DB视讯') ||
            g.game_name === 'DB真人'
          )
        }
        if (staticGame.name === '麻将胡了') {
          return g.game_name === '麻将胡了' || g.game_api_type === 'slots_gpd'
        }
        if (staticGame.name === 'FB体育') {
          return g.game_api_type === 'fb_sports' || g.game_name === 'FB体育'
        }
        if (staticGame.name === '德州牛仔') {
          return (
            g.game_type === 'cow_boy' || g.game_api_type === 'cow_boy' || g.game_name === '德州牛仔'
          )
        }
        return false
      })

      // If not found in popularBannerGames, try gameRecords as fallback
      if (!matched) {
        const allGames = casinoStore.gameRecords || []
        matched = allGames.find((g) => {
          if (staticGame.name === 'PA真人')
            return (
              g.game_name?.includes('PA') ||
              g.game_api_type === 'pa_live' ||
              g.game_name?.includes('DB视讯') ||
              g.game_name === 'DB真人'
            )
          if (staticGame.name === '麻将胡了')
            return g.game_name === '麻将胡了' || g.game_api_type === 'slots_gpd'
          if (staticGame.name === 'FB体育')
            return g.game_api_type === 'fb_sports' || g.game_name === 'FB体育'
          if (staticGame.name === '德州牛仔')
            return (
              g.game_type === 'cow_boy' ||
              g.game_api_type === 'cow_boy' ||
              g.game_name === '德州牛仔'
            )
          return false
        })
      }

      return {
        ...staticGame,
        gameApiType: matched?.game_api_type || staticGame.gameApiType,
        roomId: matched?.id || matched?.game_room_id || 0,
      }
    })
})

function handleBannerGameClick(game: any) {
  if (game.gameApiType === 'cow_boy') {
    showGameToast(t('UIMineClubCowboyDownloadTip') || '下载牛仔游戏')
    return
  }

  // 后台没给该俱乐部开娱乐场时，游戏列表为空，直接提示，不再发起必然失败的进游戏请求。
  if (!hasCasinoAccess.value) {
    showGameToast(t('UICasino_ClubNotEnabled'))
    return
  }

  pendingGameInfo.value = { apiType: game.gameApiType, gameType: '', roomId: game.roomId }
  showGameClubSelector.value = true
}

function handleWalletConfirm(clubId?: number) {
  const reserved = pendingGameInfo.value
    ? reserveWindowForGame(pendingGameInfo.value.apiType)
    : null
  showGameClubSelector.value = false
  if (!pendingGameInfo.value) {
    releaseGameWindow(reserved)
    return
  }
  const { apiType, gameType, roomId } = pendingGameInfo.value
  joinGame(apiType, gameType, roomId, clubId, reserved)
  pendingGameInfo.value = null
}

function reserveWindowForGame(apiType: string): ReservedGameWindow {
  const isRealNameGame = apiType === 'real_name' || apiType === 'pa_live'
  if (isRealNameGame && getDeviceType() === 1) {
    return reserveGameWindow(
      `width=${screen.width},height=${screen.height},scrollbars=yes,resizable=yes,location=yes`,
    )
  }
  return reserveGameWindow()
}

const joinGame = async (
  apiType: string,
  gameType: string,
  roomId = 0,
  clubId?: number,
  reserved: ReservedGameWindow = null,
) => {
  const finishLaunch = beginGameLaunch()
  try {
    const isRealNameGame = apiType === 'real_name' || apiType === 'pa_live'
    const finalGameType = ''
    const deviceType = getDeviceType()
    const finalDeviceType = isRealNameGame ? 2 : deviceType

    const res = await joinCasinoGame(
      {
        game_api_type: apiType,
        game_room_id: roomId,
        game_type: finalGameType,
        device_type: finalDeviceType,
        currency_type: 1,
      },
      clubId,
    )
    finishLaunch()

    if (res.code === 0 && res.data) {
      const gameUrl = res.data.url || res.data.game_url
      if (gameUrl) {
        if (!launchGameUrl(reserved, gameUrl, isRealNameGame && deviceType === 1)) {
          releaseGameWindow(reserved)
          if (usesTelegramGameLauncher()) {
            showGameToast(t('UICasino_ClubNotEnabled'))
          } else {
            gameLaunchStore.openFallback(gameUrl)
          }
        }
      } else {
        releaseGameWindow(reserved)
        showGameToast(t('UICasino_ClubNotEnabled'))
      }
    } else {
      releaseGameWindow(reserved)
      showGameToast((res.msg as string) || t('UICasino_ClubNotEnabled'))
    }
  } catch (error: any) {
    finishLaunch()
    releaseGameWindow(reserved)
    showGameToast(error?.response?.data?.msg || t('UICasino_ClubNotEnabled'))
  }
}

function goToGameList(): void {
  void router.push('/gameList')
}
function goToMttList(): void {
  void router.push('/mttList')
}
function goToCasino(): void {
  // 渠道包只有一个俱乐部：娱乐场（含小游戏）按俱乐部维度取数，跟随后台的俱乐部开关。
  if (props.casinoClubId > 0) {
    void router.push({ path: '/casino', query: { clubId: String(props.casinoClubId) } })
    return
  }
  void router.push('/casino')
}
</script>

<template>
  <div class="home-default-sections">
    <!-- 4. 游戏模块 -->
    <div class="section-header section-header--game-center">
      <span class="section-title">{{ t('UIHome_Text3') }}</span>
      <ChannelClubInviteButton inline class="home-section-invite" />
    </div>
    <div class="game-center-scroll">
      <div class="game-center-track">
        <div class="game-scroll-card game-card-mtt" @click="goToMttList">
          <img class="zone-lg-bg" src="@/assets/icons/game_zone_mtt_lg.webp" alt="MTT" />
          <div class="zone-info">
            <div class="zone-header">
              <span class="zone-title"> {{ t('UIHomeMttArea') }} </span>
              <img
                class="zone-mini-icon"
                src="@/assets/icons/game_zone_mtt_mini.png"
                alt=""
              />
            </div>
            <div class="zone-desc">
              <span>{{ t('UIHomeMttPokerTip') }}</span>
            </div>
            <p class="zone-sub-desc">{{ t('UIHomeMttAreaTip') }}</p>
          </div>
          <div class="zone-online-bar">
            <span v-fit-text="{ maxLines: 1 }" class="online-text">
              {{ t('UIClub_Mlist_zaixian') }}
            </span>
            <img class="online-icon" src="@/assets/icons/game_zone_table_mini.png" alt="" />
            <span class="online-num"> {{ mttTables }} </span>
            <img class="online-icon" src="@/assets/icons/game_zone_people_mini.png" alt="" />
            <span class="online-num"> {{ mttPlayers }} </span>
          </div>
        </div>

        <div class="game-scroll-card poker-card" @click="goToGameList">
          <img
            class="zone-lg-bg"
            src="@/assets/icons/game_zone_poker_lg.webp"
            :alt="t('UIClub_Text15')"
          />
          <div class="poker-overlay"></div>
          <div class="zone-info poker-info">
            <div class="zone-header">
              <span class="zone-title"> {{ t('UIHomePokerArea') }} </span>
              <img
                class="zone-mini-icon poker-mini"
                src="@/assets/icons/game_zone_poker_mini.png"
                alt=""
              />
            </div>
            <div class="poker-desc-area">
              <p class="zone-sub-desc">{{ t('UITexasRule_texas') }}</p>
              <p class="zone-sub-desc">{{ t('UITexasRule_omaha') }}</p>
              <p class="zone-sub-desc">{{ t('PokerType_2') }}</p>
            </div>
          </div>
          <div class="zone-online-bar">
            <span v-fit-text="{ maxLines: 1 }" class="online-text">
              {{ t('UIClub_Mlist_zaixian') }}
            </span>
            <img class="online-icon" src="@/assets/icons/game_zone_table_mini.png" alt="" />
            <span class="online-num"> {{ pokerTables }} </span>
            <img class="online-icon" src="@/assets/icons/game_zone_people_mini.png" alt="" />
            <span class="online-num"> {{ pokerPlayers }} </span>
          </div>
        </div>

        <div
          v-if="showCasino"
          class="game-scroll-card game-card-mahjong"
          @click="goToCasino"
        >
          <img
            class="zone-lg-bg"
            src="@/assets/icons/game_zone_mahjong_lg.webp"
            :alt="t('Mahjong_Name')"
          />
          <div class="zone-info">
            <div class="zone-header">
              <span class="zone-title"> {{ t('UICasino_Title') }} </span>
              <img
                class="zone-mini-icon"
                src="@/assets/icons/game_zone_mahjong_mini.png"
                alt=""
              />
            </div>
            <div class="zone-desc casino-desc">
              <p>{{ t('UICasino_SubText') }}</p>
              <p>{{ t('UICasino_TopProviders') }}</p>
            </div>
          </div>
          <div class="zone-online-bar">
            <span v-fit-text="{ maxLines: 1 }" class="online-text">
              {{ t('UIClub_Mlist_zaixian') }}
            </span>
            <img class="online-icon" src="@/assets/icons/game_zone_people_mini.png" alt="" />
            <span class="online-num"> {{ mahjongPlayersText }} </span>
          </div>
        </div>
      </div>
    </div>

    <!-- 5. 热门游戏 -->
    <div v-if="showCasino" class="section-header">
      <span class="section-title">{{ t('UIHome_Text4') }}</span>
    </div>
    <div v-if="showCasino" class="coming-soon-scroll">
      <div class="coming-soon-track">
        <div
          v-for="(game, index) in activeBannerGames"
          :key="index"
          class="coming-soon-scroll-card"
          @click="handleBannerGameClick(game)"
        >
          <picture class="coming-soon-scroll-card__picture">
            <source v-if="game.svgPc" media="(min-width: 600px)" :srcset="game.svgPc" />
            <img class="coming-soon-scroll-card__img" :src="game.svg" alt="" />
          </picture>
          <div class="coming-soon-scroll-card__label">
            <span class="coming-soon-scroll-card__title">
              {{ t(game.titleKey) }}
            </span>
            <span
              v-for="(subtitleKey, i) in game.subtitleKeys"
              :key="i"
              class="coming-soon-scroll-card__subtitle"
              :class="{ 'coming-soon-scroll-card__subtitle--first': i === 0 }"
            >
              {{ t(subtitleKey) }}
            </span>
          </div>
        </div>
      </div>
    </div>

    <GameClubSelector
      v-model:show="showGameClubSelector"
      @confirm="handleWalletConfirm"
      @cancel="showGameClubSelector = false"
    />
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

// 保持和 .home-page 的直接子级同样的纵向堆叠 + 间距。
.home-default-sections {
  display: flex;
  flex-direction: column;
  gap: 0.2rem;
  padding: 0 0.4rem;
}

.home-page--fit .game-center-scroll,
.home-page--fit .coming-soon-scroll {
  flex: 1 0 3.9rem;
  min-height: 0;
  // 卡片素材 444×587，宽 2.95rem 时原始高度就是 3.9rem。没有这个上限时，
  // 只剩一行的场景（俱乐部没开娱乐场 → 热门游戏整条隐藏）会把卡片拉满整屏。
  max-height: 3.9rem;
}
.section-header {
  padding: 0.12rem 0 0;
  .section-title {
    font-size: 0.38rem;
    font-weight: 700;
    margin-bottom: 0rem;
    color: #f9f9f9;
    font-family: 'HONOR Sans CN', sans-serif;

    @include theme-light {
      color: #000;
    }
  }
}

.section-header--game-center {
  position: relative;
}

.section-header--game-center :deep(.home-section-invite) {
  position: absolute;
  top: 0.12rem;
  right: 0;
  bottom: 0;
}

.game-center-scroll {
  width: calc(100% + 0.8rem);
  margin-left: -0.4rem;
  margin-right: -0.4rem;
  overflow-x: auto;
  scrollbar-width: none;
  -ms-overflow-style: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.game-center-track {
  display: flex;
  height: 100%;
  gap: 0.15rem;
  width: max-content;
  padding-left: 0.4rem;
  padding-right: 0.4rem;
}

.game-scroll-card {
  flex-shrink: 0;
  width: 2.95rem;
  // 固定高度：小屏不再压缩卡片，改由页面向下滚动（内容延伸到 appbar 下方，用户滚动查看）。
  height: 100%;
  border-radius: 0.37rem;
  overflow: hidden;
  position: relative;
  cursor: pointer;
  background: linear-gradient(135deg, #956eff 0%, #7447ef 100%);
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 0.26rem 0.2rem 0.2rem;
  box-sizing: border-box;

  &:active {
    opacity: 0.85;
  }
}

.poker-card {
  background: linear-gradient(135deg, #65a879 0%, #329147 100%);
}

.game-card-mahjong {
  background: linear-gradient(135deg, #ff9cab 0%, #df2340 100%);

  .zone-info {
    position: relative;
  }

  .casino-desc {
    text-shadow: 0 0.02rem 0.06rem rgba(0, 0, 0, 0.3);

    p {
      margin: 0;
      white-space: nowrap;
      font-size: 0.2rem;
      line-height: 1.5;
    }
  }
}

.zone-lg-bg {
  position: absolute;
  inset: 0;
  object-fit: cover;
  width: 100%;
  height: 100%;
  pointer-events: none;
  z-index: 0;
}

.zone-mini-icon {
  margin-top: 0.08rem;
  width: 0.3rem;
  height: 0.3rem;
}

.zone-info {
  z-index: 1;
  .zone-header {
    display: flex;
    justify-content: space-between;
  }
}

.zone-title {
  font-size: 0.33rem;
  font-weight: 800;
  color: #fff;
  display: block;
  margin-bottom: 0.1rem;
}

.poker-desc-area {
  display: flex;
  flex-direction: column;
}

.zone-desc {
  font-size: 0.22rem;
  font-weight: 400;
  color: #fff;
  margin: 0;
  line-height: 1.5;
}

.zone-sub-desc {
  font-size: 0.22rem;
  font-weight: 400;
  color: #fff;
  margin: 0.06rem 0 0;
}

.zone-online-bar {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.1rem;
  background: rgba(56, 55, 55, 0.61);
  border-radius: 1rem;
  padding: 0.06rem 0.2rem;
  margin-top: 0.18rem;
  height: 0.4rem;
  width: 100%;
  z-index: 2;
}

.online-text {
  min-width: 0;
  white-space: nowrap;
  font-size: 0.22rem;
  color: #fff;
}

.online-icon {
  width: 0.22rem;
  height: 0.22rem;
  margin-left: 0.1rem;
  object-fit: contain;
}

.online-num {
  font-size: 0.22rem;
  color: #fff;
}

.poker-overlay {
  position: absolute;
  inset: 0;
  z-index: 1;
}

.poker-mini {
  z-index: 1;
}

.poker-info {
  position: relative;
  z-index: 1;
  padding-left: 0;
  flex: 1;
}

.coming-soon-card {
  padding: 0;
}

.desktop-only-game-card {
  display: none;
}

.coming-soon-right {
  position: relative;
  border-radius: 0.56rem;
  overflow: hidden;
}

.coming-soon-overlay {
  position: absolute;
  inset: 0;
}

.coming-soon-text {
  position: relative;
  z-index: 1;
  display: block;
  text-align: center;
  font-size: 0.36rem;
  font-weight: 700;
  color: #fff;
  margin: auto;
  padding: 1rem 0;
  width: 100%;
}

.coming-soon-scroll {
  width: calc(100% + 0.8rem);
  margin-left: -0.4rem;
  margin-right: -0.4rem;
  overflow-x: auto;
  scrollbar-width: none;
  -ms-overflow-style: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.coming-soon-track {
  display: flex;
  height: 100%;
  gap: 0.15rem;
  padding-bottom: 0.1rem;
  padding-left: 0.4rem;
  padding-right: 0.4rem;
  width: max-content;
}

.coming-soon-scroll-card {
  flex-shrink: 0;
  width: 2.95rem;
  // 与 .game-scroll-card 一致：固定高度，不再随屏幕压缩，改由页面滚动兜底。
  height: 100%;
  border-radius: 0.51rem;
  overflow: hidden;
  position: relative;
  cursor: pointer;
  border: 0.01rem solid rgba(249, 249, 249, 0.4);

  &:active {
    opacity: 0.85;
  }
}

.coming-soon-scroll-card__picture {
  display: contents;
}

.coming-soon-scroll-card__img {
  width: 100%;
  height: 100%;
  // 图片无内置文字：靠上对齐、超出部分从底部裁掉，底部给代码 label 让位。
  object-fit: cover;
  object-position: top center;
  display: block;
}

// 名称/描述改为代码渲染，缩放时不会像图片内文字那样被裁切/糊。
.coming-soon-scroll-card__label {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0;
  padding: 0.36rem 0.24rem 0.16rem;
  color: #fff;
  text-align: left;
  background: linear-gradient(to top, rgba(0, 0, 0, 0.78) 0%, rgba(0, 0, 0, 0) 100%);
  pointer-events: none;
}

.coming-soon-scroll-card__title {
  font-size: 0.34rem;
  font-weight: 700;
  line-height: 1.15;
}

.coming-soon-scroll-card__subtitle {
  font-size: 0.22rem;
  font-weight: 400;
  line-height: 1.25;
  color: rgba(255, 255, 255, 0.82);
}

// 只在标题与副标题之间留 0.12rem，副标题各行仍靠 line-height 紧凑排列。
.coming-soon-scroll-card__subtitle--first {
  margin-top: 0.12rem;
}

@media (min-width: 600px) {
  .home-page--fit .game-center-scroll,
  .home-page--fit .coming-soon-scroll {
    flex: none;
    max-height: none;
  }
}
</style>

<style lang="scss">
@media (min-width: 600px) {
  html[data-main-layout='primary'] .club-panel + .section-header {
    margin-top: clamp(16px, 1.5278vw, 22px);
  }

  html[data-main-layout='primary'] .game-center-scroll + .section-header {
    margin-top: clamp(16px, 1.5972vw, 23px);
  }

  html[data-main-layout='primary'] .section-header {
    padding: 0;
    line-height: 1;
  }

  html[data-main-layout='primary'] .section-header .section-title {
    font-size: clamp(18px, 1.67vw, 24px);
    line-height: 1.35;
  }

  html[data-main-layout='primary'] .home-default-sections {
    padding-left: 0;
    padding-right: 0;
  }

  html[data-main-layout='primary'] .game-center-scroll,
  html[data-main-layout='primary'] .coming-soon-scroll {
    width: 100%;
    margin-left: 0;
    margin-right: 0;
    margin-top: clamp(8px, 0.8333vw, 12px);
    overflow: visible;
  }

  html[data-main-layout='primary'] .game-center-track,
  html[data-main-layout='primary'] .coming-soon-track {
    display: grid;
    width: 100%;
    padding: 0;
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: clamp(12px, 1.39vw, 20px);
  }

  html[data-main-layout='primary'] .game-scroll-card,
  html[data-main-layout='primary'] .coming-soon-scroll-card {
    width: 100%;
    height: auto;
    min-height: 0;
    aspect-ratio: 325 / 194;
    border-radius: clamp(18px, 1.87vw, 27px);
  }

  html[data-main-layout='primary'] .game-scroll-card {
    padding: clamp(12px, 1.32vw, 19px) clamp(10px, 1.11vw, 16px) clamp(9px, 0.9vw, 13px);
  }

  html[data-main-layout='primary'] .desktop-only-game-card {
    display: flex;
  }

  html[data-main-layout='primary'] .zone-lg-bg {
    inset: 0;
    object-fit: cover;
  }

  html[data-main-layout='primary'] .zone-title {
    margin-bottom: 5px;
    font-size: clamp(14px, 1.53vw, 22px);
  }

  html[data-main-layout='primary'] .zone-desc,
  html[data-main-layout='primary'] .zone-sub-desc,
  html[data-main-layout='primary'] .online-text,
  html[data-main-layout='primary'] .online-num {
    font-size: clamp(10px, 0.9vw, 13px);
  }

  html[data-main-layout='primary'] .zone-mini-icon {
    width: clamp(18px, 1.81vw, 26px);
    height: clamp(18px, 1.81vw, 26px);
  }

  html[data-main-layout='primary'] .zone-online-bar {
    height: clamp(20px, 1.74vw, 25px);
    margin-top: 8px;
    padding: 2px 10px;
    gap: 5px;
  }

  html[data-main-layout='primary'] .online-icon {
    width: 13px;
    height: 13px;
    margin-left: 4px;
  }

  html[data-main-layout='primary'] .coming-soon-text,
  html[data-main-layout='primary'] .coming-soon-scroll-card__text {
    font-size: clamp(15px, 1.53vw, 22px);
  }
}

@media (min-width: 600px) and (max-width: 899px) {
  html[data-main-layout='primary'] .game-center-track,
  html[data-main-layout='primary'] .coming-soon-track {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
</style>
