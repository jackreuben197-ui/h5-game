<script setup lang="ts">
import { computed, onMounted } from 'vue'
import { useRouter } from 'vue-router'
import { useGameStore } from '@/stores/game'
import { useUserInfoStore } from '@/stores/userInfo'
import iconDiamond from '@/assets/icons/icon_diamond.png'
import iconAddDark from '@/assets/icons/icon_add.svg'
import iconAddLight from '@/assets/icons/icon_add_light.svg'
import { theme } from '@/utils/theme'
import { getLocale, t } from '@/i18n'
import iconBoxClubT from '@/assets/icons/icon_club_data.png'
import iconBoxFriendT from '@/assets/icons/icon_box_friend_t.png'
import iconBoxDiamond from '@/assets/icons/icon_box_diamond.png'
import iconBoxSave from '@/assets/icons/icon_box_save.png'
import iconBoxBag from '@/assets/icons/icon_box_bag.png'
import iconBoxComment from '@/assets/icons/icon_box_comment.png'
import iconBoxSetting from '@/assets/icons/icon_box_setting.png'
import iconBoxDownload from '@/assets/icons/icon_box_download_app.png'
import iconChip from '@/assets/icons/icon_chip_red.png'
import iconShop from '@/assets/icons/icon_shop.png'
import defaultAvatar from '@/assets/images/default_avatar.png'
import HeaderBack from '@/components/HeaderBack/HeaderBack.vue'
import { useChannelBottomMenu } from '@/composables/useChannelBottomMenu'
import ProfileCard from '@/components/ProfileCard/ProfileCard.vue'
import { useAppDownload } from '@/composables/useAppDownload'
import { isChannelDiamondFreeMode, isPrivateDomainMode } from '@/utils/channelPackage'
import { formatUC } from '@/utils/roomVisibility'
import { requireRealUser } from '@/session/realUserGate'
import { handlePartnerFeatureAction } from '@/session/partnerFeatures'

const router = useRouter()
const gameStore = useGameStore()
const userInfoStore = useUserInfoStore()
const isChannelPackage = isPrivateDomainMode()
const { isVersionDNoBottomNav } = useChannelBottomMenu()
const { canShowDownloadEntry, preloadDownloadAppData, triggerAppDownload } = useAppDownload()
const hideDiamondElements = computed(
  () => isChannelDiamondFreeMode() || gameStore.isPartnerFeatureHidden('diamond'),
)

interface BoxItem {
  key: string
  icon: string
  text: string
  suffix?: string
  route?: string
}

const boxList = computed<BoxItem[]>(() => [
  {
    key: 'club-career',
    icon: iconBoxClubT,
    text: isChannelPackage ? 'UIData_KrVdD5WqB' : 'PageMineClubCareer',
    route: '/mine/career/club',
  },
  ...(!isChannelPackage
    ? [
        {
          key: 'friends-career',
          icon: iconBoxFriendT,
          text: 'PageMineFriendTableCareer',
          route: '/mine/career/friends',
        },
      ]
    : []),
  {
    key: 'my-bill',
    icon: iconBoxDiamond,
    text: 'UIMine_Bill',
    route: '/mine/bill',
  },
  {
    key: 'hand-history',
    icon: iconBoxSave,
    text: 'UIMine_btn_paipu',
    route: '/mine/hand-collection',
  },
  {
    key: 'bag',
    icon: iconBoxBag,
    text: 'UIMine_btn_backpack',
    route: '/mine/backpack',
  },
  {
    key: 'message-board',
    icon: iconBoxComment,
    text: 'PageMineMessageBoard',
    route: '/mine/message-board',
  },
  ...(canShowDownloadEntry.value
    ? [
        {
          key: 'download-app',
          icon: iconBoxDownload,
          text: 'UIGuildDownloadFightData_Tip17',
          suffix: ['cn', 'zh', 'ja'].includes(getLocale()) ? 'APP' : ' APP',
        },
      ]
    : []),
  {
    key: 'settings',
    icon: iconBoxSetting,
    text: 'UIMine_btn_setting',
    route: '/mine/settings',
  },
])

function handleBoxClick(box: BoxItem): void {
  if (box.key === 'download-app') {
    void triggerAppDownload()
    return
  }
  if (!box.route) return
  goToNextPage(box.route)
}

onMounted(() => {
  preloadDownloadAppData()
})

const iconAdd = computed(() => (theme.value === 'light' ? iconAddLight : iconAddDark))

function goToNextPage(path: string): void {
  if (path === '/mine/settings') {
    void router.push(path)
    return
  }
  if (!requireRealUser(() => goToNextPage(path))) return
  void router.push(path)
}

function goToProfileEdit(): void {
  if (handlePartnerFeatureAction('account_modify')) return
  if (!requireRealUser(goToProfileEdit)) return
  void router.push('/mine/profile/edit')
}

function goToMineShop(): void {
  if (!requireRealUser(goToMineShop)) return
  void router.push('/mine/shop')
}

onMounted(() => {
  if (!hideDiamondElements.value) {
    void import('@/views/mine/shop/MineShopView.vue')
  }
})

function goBackHome(): void {
  void router.push('/home')
}

const displayUser = computed(() => {
  if (!gameStore.isRealUser) {
    return {
      nickname: t('UIGuest_Text8'),
      userID: '-',
      avatar: defaultAvatar,
      gold: 0,
      diamond: 0,
    }
  }
  return {
    nickname: userInfoStore.userInfo?.user.nickname || gameStore.loginNickname || '-',
    userID: userInfoStore.userInfo?.user.un_id || gameStore.loginUserId || '-',
    avatar: userInfoStore.userInfo?.user.avatar || defaultAvatar,
    gold: userInfoStore.clubList.reduce((sum, club) => sum + (Number(club.user_gold) || 0), 0),
    diamond: userInfoStore.userInfo?.user.diamonds ?? 0,
  }
})
</script>

<template>
  <div
    class="page-shell mine-page"
    :class="{ 'mine-page--channel': isChannelPackage && !isVersionDNoBottomNav }"
  >
    <HeaderBack
      v-if="isVersionDNoBottomNav"
      :title="t('UIMine_title')"
      extra-padding
      @back="goBackHome"
    >
      <template v-if="!hideDiamondElements" #right>
        <div
          v-partner-feature="'shop'"
          class="currency-info main-primary-currency"
          @click="goToMineShop"
        >
          <div class="icon-diamond">
            <img :src="iconDiamond" :alt="t('UIMine_VIP_diamond')" />
          </div>
          <div class="num">{{ displayUser.diamond }}</div>
          <div class="icon-recharge">
            <img :src="iconAdd" :alt="t('UIMine_WalletAdd_EjPOTlsz')" />
          </div>
        </div>
      </template>
    </HeaderBack>
    <div v-else-if="!isChannelPackage" class="title-bar main-primary-header">
      <div class="title">{{ t('UIMine_title') }}</div>
      <div
        v-partner-feature="'shop'"
        v-if="!hideDiamondElements"
        class="currency-info main-primary-currency"
        @click="goToMineShop"
      >
        <div class="icon-diamond">
          <img :src="iconDiamond" :alt="t('UIMine_VIP_diamond')" />
        </div>
        <div class="num">{{ displayUser.diamond }}</div>
        <div class="icon-recharge">
          <img :src="iconAdd" :alt="t('UIMine_WalletAdd_EjPOTlsz')" />
        </div>
      </div>
    </div>
    <ProfileCard
      class="mine-profile-card"
      :class="{ 'mine-profile-card--with-shop': !hideDiamondElements }"
      :avatar="String(displayUser.avatar)"
      :nickname="displayUser.nickname"
      :user-id="String(displayUser.userID)"
      @avatar-click="goToProfileEdit"
    >
      <template v-if="!hideDiamondElements || isVersionDNoBottomNav" #bottom>
        <div class="left-board">
          <div v-if="isVersionDNoBottomNav" class="currency">
            <img class="icon-currency" :src="iconChip" alt="gold" />
            <div class="num">{{ formatUC(displayUser.gold) }}</div>
          </div>
          <div v-if="!hideDiamondElements" class="currency">
            <img class="icon-currency" :src="iconDiamond" alt="diamond" />
            <div class="num">{{ displayUser.diamond.toLocaleString() }}</div>
          </div>
        </div>
        <button
          v-if="!hideDiamondElements"
          v-partner-feature="'shop'"
          class="button"
          type="button"
          @click="goToMineShop"
        >
          <div v-fit-text="{ maxLines: 1 }" class="text">{{ t('UIHappyShop_ActivityShop') }}</div>
          <div class="round-icon">
            <img :src="iconShop" alt="我的商城" />
          </div>
        </button>
      </template>
    </ProfileCard>
    <div class="box-gallery">
      <div v-for="box in boxList" :key="box.key" class="box-item" @click="handleBoxClick(box)">
        <div class="img">
          <img :src="box.icon" :alt="box.text" />
        </div>
        <div v-fit-text class="text">{{ t(box.text) }}{{ box.suffix }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/messages_mine.scss' as *;
@use '@/styles/static-glass' as glass;
@use '@/styles/mixins' as *;

.mine-page {
  &.mine-page--channel {
    padding-top: calc(env(safe-area-inset-top, 0px) + 0.35rem);
  }

  :deep(.card-line2) {
    padding: 0 0.25rem 0 0.45rem;
  }

  .left-board {
    display: flex;
    align-items: flex-start;
    flex-direction: column;
    gap: 0.1rem;

    .currency {
      display: flex;
      align-items: center;
      gap: 0.2rem;

      .icon-currency {
        width: 0.32rem;
      }

      .num {
        font-size: 0.34rem;
        line-height: 120%;
        font-weight: 500;
        font-family: var(--font-family-SF);

        @include version-d-light {
          color: #fff;
        }
      }
    }
  }

  .button {
    position: relative;
    display: flex;
    justify-content: space-between;
    align-items: center;
    @include theme-dark {
      @include glass.pill;
    }
    border-radius: 0.6rem;
    border: 0.5px solid rgba(255, 255, 255, 0.25);
    padding: 0.1rem 0.1rem 0.1rem 0.36rem;
    overflow: hidden;
    cursor: pointer;

    .text {
      font-size: 0.33rem;
      line-height: 100%;
    }

    .round-icon {
      width: 0.75rem;
      height: 0.75rem;
      border-radius: 50%;
      background-color: rgba(20, 20, 20, 0.48);
      display: flex;
      justify-content: center;
      align-items: center;
      margin-left: 0.2rem;

      img {
        width: 0.474rem;
      }
    }
  }

  // 商城可见时保持原有卡片比例及用户信息位置。
  @include theme-dark {
    @media (max-width: 599px) {
      :deep(.mine-profile-card.mine-profile-card--with-shop) {
        position: relative;
        aspect-ratio: 1121 / 683;
        padding: 0;
        border-radius: 1.4rem;
        background: transparent;
        overflow: hidden;
      }

      :deep(.mine-profile-card.mine-profile-card--with-shop .profile-card__outer) {
        position: relative;
        width: 100%;
        height: 100%;
        padding: 0;
        border-radius: 1.42rem;
      }

      :deep(.mine-profile-card.mine-profile-card--with-shop .profile-card__inner) {
        position: absolute;
        inset: 0;
        z-index: 1;
        width: 100%;
        height: 100%;
        padding: 0;
        display: block;
      }

      :deep(.mine-profile-card.mine-profile-card--with-shop .card-line1) {
        position: absolute;
        top: 16%;
        left: 4%;
        right: 4%;
        padding: 0;
        gap: 0.5rem;
      }

      :deep(.mine-profile-card.mine-profile-card--with-shop .card-line2) {
        position: absolute;
        left: 4%;
        right: 6%;
        bottom: 12%;
        min-height: 16%;
        padding: 0;
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      :deep(.mine-profile-card.mine-profile-card--with-shop .card-line2 .button) {
        min-width: 33%;
        min-height: 0.88rem;
        padding: 0.04rem 0.05rem 0.04rem 0.36rem;
        border: 0;
      }
    }
  }
}

.mine-page .box-gallery {
  @include version-d {
    margin-top: 0.3521rem;
    padding: 0.4695rem 0.2347rem;
    box-sizing: border-box;
    gap: 0.4695rem 0.2347rem;
    border-radius: 0.872rem;
    background: rgba(255, 255, 255, 0.09);
    box-shadow:
      0 0.1408rem 0.3521rem rgba(0, 0, 0, 0.3),
      inset 0 0 0 0.5px rgba(255, 255, 255, 0.22),
      inset 0 1px 0 rgba(255, 255, 255, 0.2);
    -webkit-backdrop-filter: blur(0.3286rem) saturate(150%);
    backdrop-filter: blur(0.3286rem) saturate(150%);
  }

  @include version-d-light {
    border-radius: 0.872rem;
    background: rgba(72, 75, 84, 0.66);
    box-shadow:
      0 0 0 0.5px rgba(0, 0, 0, 0.07),
      inset 0 0 0 0.0176rem rgba(255, 255, 255, 0.9);
    -webkit-backdrop-filter: blur(0.2582rem) saturate(170%);
    backdrop-filter: blur(0.2582rem) saturate(170%);
  }
}

.mine-page .box-gallery .box-item {
  @include version-d {
    width: calc((100% - 0.7041rem) / 4);
  }
}

.mine-page .box-gallery .box-item .text {
  @include version-d {
    color: #fcfcff;
    font-size: 0.333rem;
    font-weight: 700;
    line-height: 1.385;
  }

  @include version-d-light {
    color: #fcfcff;
  }
}

.logout-btn {
  position: absolute;
  bottom: 3rem;
  right: 0;
}
</style>
