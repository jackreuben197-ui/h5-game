<script setup lang="ts">
import { useRouter } from 'vue-router'
import { showGameToast } from '@/components/Toast'
import { t } from '@/i18n'
import { requireRealUser } from '@/session/realUserGate'

defineProps<{
  pokerTables: number
  pokerPlayers: number
  mttTables: number
  mttPlayers: number
}>()
const router = useRouter()
const miniGamePlayersText = 0
const mahjongTablesText = 0
const mahjongPlayersText = 0

function goToGameList(): void {
  void router.push('/gameList')
}
function goToMttList(): void {
  void router.push('/mttList')
}

function openMiniGamePanel(): void {
  if (!requireRealUser(openMiniGamePanel)) return
  showGameToast(t('UIClub_InDeve'))
}
</script>

<template>
  <div class="home-default-sections">
    <!-- 4. 游戏模块 -->
    <div class="section-header">
      <span class="section-title">{{ t('UIHome_Text3') }}</span>
    </div>
    <div class="game-center-scroll">
      <div class="game-center-track">
        <!-- MTT赛事专区 -->
        <div class="game-scroll-card game-card-mtt" @click="goToMttList">
          <img class="zone-lg-bg" src="@/assets/icons/game_zone_mtt_lg.png" alt="MTT" />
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
            <span class="online-text"> {{ t('UIClub_Mlist_zaixian') }} </span>
            <img class="online-icon" src="@/assets/icons/game_zone_table_mini.png" alt="" />
            <span class="online-num"> {{ mttTables }} </span>
            <img class="online-icon" src="@/assets/icons/game_zone_people_mini.png" alt="" />
            <span class="online-num"> {{ mttPlayers }} </span>
          </div>
        </div>

        <!-- 扑克专区 -->
        <div class="game-scroll-card poker-card" @click="goToGameList">
          <img
            class="zone-lg-bg"
            src="@/assets/icons/game_zone_poker_lg.png"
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
            <span class="online-text"> {{ t('UIClub_Mlist_zaixian') }} </span>
            <img class="online-icon" src="@/assets/icons/game_zone_table_mini.png" alt="" />
            <span class="online-num"> {{ pokerTables }} </span>
            <img class="online-icon" src="@/assets/icons/game_zone_people_mini.png" alt="" />
            <span class="online-num"> {{ pokerPlayers }} </span>
          </div>
        </div>

        <!-- 小游戏专区 -->
        <div
          v-if="false"
          class="game-scroll-card game-card-minigame"
          @click="openMiniGamePanel"
        >
          <img
            class="zone-lg-bg"
            src="@/assets/icons/game_zone_minigame_lg.png"
            :alt="t('UIClub_Text24')"
          />
          <div class="zone-info">
            <div class="zone-header">
              <span class="zone-title"> {{ t('UIHomeMinigameArea') }} </span>
              <img
                class="zone-mini-icon"
                src="@/assets/icons/game_zone_minigame_mini.png"
                alt=""
              />
            </div>
            <p class="zone-desc">{{ t('UIData_YGvXd5iXr_011') }}</p>
          </div>
          <div class="zone-online-bar">
            <span class="online-text"> {{ t('UIClub_Mlist_zaixian') }} </span>
            <img class="online-icon" src="@/assets/icons/game_zone_people_mini.png" alt="" />
            <span class="online-num"> {{ miniGamePlayersText }} </span>
          </div>
        </div>

        <!-- 麻将专区 -->
        <div
          v-if="false"
          class="game-scroll-card game-card-mahjong"
          @click="showGameToast(t('UIClub_InDeve'))"
        >
          <img
            class="zone-lg-bg"
            src="@/assets/icons/game_zone_mahjong_lg.png"
            :alt="t('Mahjong_Name')"
          />
          <div class="zone-info">
            <div class="zone-header">
              <span class="zone-title"> {{ t('UIHomeMahjongArea') }} </span>
              <img
                class="zone-mini-icon"
                src="@/assets/icons/game_zone_mahjong_mini.png"
                alt=""
              />
            </div>
            <div class="zone-desc">
              <div class="mr-4">{{ t('Mahjong_BloodFight') }}</div>
              <div class="mr-4">{{ t('Mahjong_BloodRiver') }}</div>
              <div class="mr-4">{{ t('Mahjong_Standard') }}</div>
            </div>
          </div>
          <div class="zone-online-bar">
            <span class="online-text"> {{ t('UIClub_Mlist_zaixian') }} </span>
            <img class="online-icon" src="@/assets/icons/game_zone_table_mini.png" alt="" />
            <span class="online-num"> {{ mahjongTablesText }} </span>
            <img class="online-icon" src="@/assets/icons/game_zone_people_mini.png" alt="" />
            <span class="online-num"> {{ mahjongPlayersText }} </span>
          </div>
        </div>

        <!-- 即将开放 -->
        <div class="game-scroll-card coming-soon-card coming-soon-right">
          <img
            class="zone-lg-bg"
            src="@/assets/icons/game_zone_comming_lg.png"
            :alt="t('UIHomeComingSoon')"
          />
          <div class="coming-soon-overlay"></div>
          <span class="coming-soon-text"> {{ t('UIHomeComingSoon') }}</span>
        </div>

        <!-- 桌面端补齐第四张卡片，移动端维持原来的三张。 -->
        <div
          class="game-scroll-card coming-soon-card coming-soon-right desktop-only-game-card"
        >
          <img
            class="zone-lg-bg"
            src="@/assets/icons/game_zone_comming_lg.png"
            :alt="t('UIHomeComingSoon')"
          />
          <div class="coming-soon-overlay"></div>
          <span class="coming-soon-text"> {{ t('UIHomeComingSoon') }}</span>
        </div>
      </div>
    </div>

    <!-- 5. 即将开放横向滚动 -->
    <div class="section-header">
      <span class="section-title">{{ t('UIHome_Text4') }}</span>
    </div>
    <div class="coming-soon-scroll">
      <div class="coming-soon-track">
        <div v-for="i in 4" :key="i" class="coming-soon-scroll-card">
          <div class="coming-soon-scroll-card__overlay"></div>
          <span class="coming-soon-scroll-card__text">{{ t('UIHomeComingSoon') }}</span>
        </div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

// 保持和 .home-page 的直接子级同样的纵向堆叠 + 间距。
.home-default-sections {
  display: flex;
  flex-direction: column;
  gap: 0.24rem;
  padding: 0 0.4rem;
}

.section-header {
  padding: 0.12rem 0 0;
  .section-title {
    font-size: 0.38rem;
    font-weight: 700;
    margin-bottom: 0rem;
    color: #fff;
    font-family: 'HONOR Sans CN', sans-serif;

    @include theme-light {
      color: #000;
    }
  }
}

.game-center-scroll {
  width: 100%;
  overflow-x: auto;
  scrollbar-width: none;
  -ms-overflow-style: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.game-center-track {
  display: flex;
  gap: 0.15rem;
  width: max-content;
}

.game-scroll-card {
  flex-shrink: 0;
  width: 2.95rem;
  // 同时兜底窄高(14PM 932)与窄矮(SE 667):用 vh 做陡峭斜率,clamp 在两端各自落到 min/max。
  height: clamp(2.8rem, calc(25vh - 65px), 3.91rem);
  border-radius: 0.37rem;
  overflow: hidden;
  position: relative;
  cursor: pointer;
  background: #54b78d;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 0.26rem 0.2rem 0.2rem;
  box-sizing: border-box;

  &:active {
    opacity: 0.85;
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
  width: 100%;
  overflow-x: auto;
  scrollbar-width: none;
  -ms-overflow-style: none;

  &::-webkit-scrollbar {
    display: none;
  }
}

.coming-soon-track {
  display: flex;
  gap: 0.15rem;
  padding-bottom: 0.1rem;
  width: max-content;
}

.coming-soon-scroll-card {
  flex-shrink: 0;
  width: 2.95rem;
  height: clamp(2rem, calc(35vh - 158px), 3.91rem);
  border-radius: 0.51rem;
  overflow: hidden;
  position: relative;
  cursor: pointer;
  border: 0.01rem solid rgba(249, 249, 249, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;

  &:active {
    opacity: 0.85;
  }
}

.coming-soon-scroll-card__overlay {
  position: absolute;
  inset: 0;
  background: url('@/assets/images/home_comming_soon_2.png') center / cover no-repeat;
  border-radius: inherit;
}

.coming-soon-scroll-card__text {
  position: relative;
  z-index: 1;
  font-size: 0.29rem;
  font-weight: 500;
  color: #fff;
  font-family: 'HONOR Sans CN', sans-serif;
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

  html[data-main-layout='primary'] .game-center-scroll,
  html[data-main-layout='primary'] .coming-soon-scroll {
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
    width: auto;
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
