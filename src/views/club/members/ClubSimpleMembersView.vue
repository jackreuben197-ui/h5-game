<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute } from 'vue-router'
import { showFailToast } from 'vant'
import { postOrgClubMemberSimpleListApi } from '@/api/org'
import type { OrgClubMemberSimpleRecord } from '@/api/models/org'
import HeaderBack from '@/components/HeaderBack/HeaderBack.vue'
import defaultAvatar from '@/assets/images/default_avatar.png'
import mainBgUrl from '@/assets/images/main_bg.webp'
import mainBgLightUrl from '@/assets/images/main_bg_light.webp'
import { useUserInfoStore } from '@/stores/userInfo'
import { t } from '@/i18n'

interface SimpleMemberItem {
  key: string
  randomId: string
  nickName: string
  avatar: string
  shortVpipText: string
  shortVpipEmpty: boolean
  longVpipText: string
  longVpipEmpty: boolean
}

const PAGE_SIZE = 25

const route = useRoute()
const userInfoStore = useUserInfoStore()

const backgroundStyle = computed(() => ({
  '--club-simple-members-bg-dark': `url(${mainBgUrl})`,
  '--club-simple-members-bg-light': `url(${mainBgLightUrl})`,
}))

const clubRandomId = computed(() => {
  const fromQuery = toPositiveInt(route.query.club_random_id)
  if (fromQuery > 0) return fromQuery
  const fromJoined = toPositiveInt(userInfoStore.currentJoinedClub?.random_id)
  if (fromJoined > 0) return fromJoined
  const fromChannel = toPositiveInt(userInfoStore.channelDefaultClub?.random_id)
  if (fromChannel > 0) return fromChannel
  return toPositiveInt(userInfoStore.currentClub?.random_id)
})

const clubDisplayId = computed(() => {
  return clubRandomId.value > 0 ? String(clubRandomId.value) : '--'
})

const searchInput = ref('')
const appliedSearch = ref('')
const members = ref<SimpleMemberItem[]>([])
const loading = ref(false)
const loadingMore = ref(false)
const hasMore = ref(true)
const offset = ref(0)
const matchedTotal = ref(0)
const clubTotalMembers = ref<number | null>(null)
const listScrollRef = ref<HTMLElement | null>(null)

let requestSeq = 0

const headerMemberCountText = computed(() => {
  if (clubTotalMembers.value !== null && clubTotalMembers.value >= 0) {
    return String(clubTotalMembers.value)
  }
  const fallback = toNonNegativeInt(
    userInfoStore.currentJoinedClub?.club_members ??
      userInfoStore.channelDefaultClub?.club_members ??
      userInfoStore.currentClub?.club_members,
  )
  return String(fallback)
})

const isSearchApplied = computed(() => {
  const trimmed = searchInput.value.trim()
  return appliedSearch.value.length > 0 && trimmed === appliedSearch.value
})

const emptyText = computed(() => {
  if (appliedSearch.value) {
    return t('UIClub_NotFoundMember')
  }
  return t('UIClub_FundDetail_xYlV8VBZ')
})

function toPositiveInt(value: unknown): number {
  const raw = Array.isArray(value) ? value[0] : value
  const parsed = Number(raw)
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0
}

function toNonNegativeInt(value: unknown): number {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0
}

function formatVpipRate(value: number | null | undefined): { text: string; empty: boolean } {
  if (value === null || value === undefined || !Number.isFinite(Number(value))) {
    return { text: '--', empty: true }
  }
  const numeric = Number(value)
  const formatted = Number.isInteger(numeric) ? String(numeric) : String(Number(numeric.toFixed(1)))
  return { text: `${formatted}%`, empty: false }
}

function mapSimpleMember(record: OrgClubMemberSimpleRecord, index: number): SimpleMemberItem {
  const randomId = toPositiveInt(record.random_id)
  const shortRate = formatVpipRate(record.short_vpip_rate)
  const longRate = formatVpipRate(record.long_vpip_rate)
  const nickName = String(record.nick_name || '').trim() || '--'
  const avatar = String(record.avatar || '').trim() || defaultAvatar

  return {
    key: randomId > 0 ? `${randomId}-${index}` : `member-${index}`,
    randomId: randomId > 0 ? String(randomId) : '--',
    nickName,
    avatar,
    shortVpipText: shortRate.text,
    shortVpipEmpty: shortRate.empty,
    longVpipText: longRate.text,
    longVpipEmpty: longRate.empty,
  }
}

function handleAvatarError(event: Event): void {
  const img = event.target as HTMLImageElement | null
  if (img && img.src !== defaultAvatar) {
    img.src = defaultAvatar
  }
}

async function fetchMembers(options: { reset: boolean }): Promise<void> {
  const targetClubRandomId = clubRandomId.value
  if (targetClubRandomId <= 0) {
    members.value = []
    hasMore.value = false
    return
  }

  if (options.reset) {
    loading.value = true
    loadingMore.value = false
    offset.value = 0
    hasMore.value = true
  } else {
    if (loading.value || loadingMore.value || !hasMore.value) return
    loadingMore.value = true
  }

  const currentSeq = ++requestSeq
  const nextOffset = options.reset ? 0 : offset.value
  const searchKeyword = appliedSearch.value

  try {
    const response = await postOrgClubMemberSimpleListApi({
      club_random_id: targetClubRandomId,
      ...(searchKeyword ? { search: searchKeyword } : {}),
      limit: PAGE_SIZE,
      offset: nextOffset,
    })

    if (currentSeq !== requestSeq) return

    if (response.code !== 0 || !response.data) {
      showFailToast(response.msg || response.message || t('UIClub_NotFoundMember'))
      if (options.reset) {
        members.value = []
        matchedTotal.value = 0
      }
      hasMore.value = false
      return
    }

    const rawList = Array.isArray(response.data.data) ? response.data.data : []
    const total = toNonNegativeInt(response.data.total)
    const mapped = rawList.map((record, idx) => mapSimpleMember(record, nextOffset + idx))

    if (options.reset) {
      members.value = mapped
      listScrollRef.value?.scrollTo({ top: 0 })
    } else {
      members.value = [...members.value, ...mapped]
    }

    matchedTotal.value = total
    if (!searchKeyword) {
      clubTotalMembers.value = total
    }

    offset.value = nextOffset + mapped.length
    hasMore.value = mapped.length >= PAGE_SIZE && members.value.length < total
  } catch {
    if (currentSeq !== requestSeq) return
    if (options.reset) {
      members.value = []
      matchedTotal.value = 0
    }
    hasMore.value = false
  } finally {
    if (currentSeq === requestSeq) {
      loading.value = false
      loadingMore.value = false
    }
  }
}

function handleSearchAction(): void {
  if (isSearchApplied.value) {
    handleClearSearch()
    return
  }
  const keyword = searchInput.value.trim()
  searchInput.value = keyword
  appliedSearch.value = keyword
  void fetchMembers({ reset: true })
}

function handleClearSearch(): void {
  searchInput.value = ''
  appliedSearch.value = ''
  void fetchMembers({ reset: true })
}

function handleListScroll(event: Event): void {
  const target = event.target as HTMLElement | null
  if (!target || loading.value || loadingMore.value || !hasMore.value) return
  const remain = target.scrollHeight - (target.scrollTop + target.clientHeight)
  if (remain <= 120) {
    void fetchMembers({ reset: false })
  }
}

onMounted(() => {
  void fetchMembers({ reset: true })
})
</script>

<template>
  <div class="club-simple-members-page" :style="backgroundStyle">
    <div class="club-simple-members-stage">
      <HeaderBack extra-padding class="simple-members-header">
        <div class="header-main">
          <div class="header-title-group">
            <h1 class="header-title">{{ t('UIClub_Info_abuZSLsS') }}</h1>
            <p class="header-club-id">ID {{ clubDisplayId }}</p>
          </div>
          <span class="header-total">
            {{ headerMemberCountText }} {{ t('Common_People') }}
          </span>
        </div>
      </HeaderBack>

      <div class="simple-members-content">
        <div class="search-bar">
          <svg
            class="search-bar__icon"
            xmlns="http://www.w3.org/2000/svg"
            viewBox="0 0 20 20"
            fill="none"
            aria-hidden="true"
          >
            <circle cx="9" cy="9" r="6" stroke="currentColor" stroke-width="1.8" />
            <path
              d="M13.6 13.6L17.5 17.5"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
            />
          </svg>

          <input
            v-model="searchInput"
            class="search-bar__input"
            type="text"
            maxlength="50"
            enterkeyhint="search"
            :placeholder="t('UIClub_Mlist_Search')"
            @keyup.enter="handleSearchAction"
          />

          <button
            class="search-bar__btn"
            :class="{ 'search-bar__btn--clear': isSearchApplied }"
            type="button"
            @click="handleSearchAction"
          >
            {{ isSearchApplied ? t('UIMatchFilter_4Rj47D') : t('search') }}
          </button>
        </div>

        <div class="list-column-header">
          <span class="col-member">{{ t('UIClub_Info_Members') }}</span>
          <span class="col-rate">{{ t('UIPlayerInfo_ShortVpipRate') }}</span>
          <span class="col-rate">{{ t('UIPlayerInfo_LongVpipRate') }}</span>
        </div>

        <section
          ref="listScrollRef"
          class="members-scroll-area"
          @scroll.passive="handleListScroll"
        >
          <div v-if="loading" class="state-box">
            <van-loading size="24px" color="var(--c-brand)" />
            <span class="state-text">{{ t('DataLoading') }}</span>
          </div>

          <div v-else-if="!members.length" class="state-box state-box--empty">
            <svg
              class="empty-icon"
              xmlns="http://www.w3.org/2000/svg"
              viewBox="0 0 48 48"
              fill="none"
              aria-hidden="true"
            >
              <circle cx="21" cy="21" r="12" stroke="currentColor" stroke-width="2.6" />
              <path
                d="M30 30L39 39"
                stroke="currentColor"
                stroke-width="2.6"
                stroke-linecap="round"
              />
            </svg>
            <p class="state-text">{{ emptyText }}</p>
          </div>

          <div v-else class="members-card">
            <div v-for="member in members" :key="member.key" class="member-row">
              <div class="member-info">
                <img
                  class="member-avatar"
                  :src="member.avatar"
                  :alt="member.nickName"
                  loading="lazy"
                  @error="handleAvatarError"
                />
                <div class="member-meta">
                  <div class="member-name">{{ member.nickName }}</div>
                  <div class="member-id">ID {{ member.randomId }}</div>
                </div>
              </div>

              <div
                class="member-rate"
                :class="{ 'member-rate--empty': member.shortVpipEmpty }"
              >
                {{ member.shortVpipText }}
              </div>

              <div
                class="member-rate"
                :class="{ 'member-rate--empty': member.longVpipEmpty }"
              >
                {{ member.longVpipText }}
              </div>
            </div>

            <div v-if="loadingMore" class="list-footer">
              <van-loading size="16px" color="var(--c-brand)" />
              <span>{{ t('DataLoading') }}</span>
            </div>
            <div v-else-if="!hasMore" class="list-footer">
              {{ t('UIClub_NoMore') }}
            </div>
          </div>
        </section>
      </div>
    </div>
  </div>
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;

.club-simple-members-page {
  position: relative;
  width: 100%;
  height: var(--app-full-height, 100dvh);
  min-height: 0;
  overflow: hidden;
  background-color: var(--c-page);
  background-image: var(--club-simple-members-bg-dark);
  background-size: cover;
  background-position: center top;
  background-repeat: no-repeat;
  color: var(--c-text);

  @include theme-light {
    background-image: var(--club-simple-members-bg-light);
  }
}

.club-simple-members-stage {
  display: flex;
  flex-direction: column;
  width: 100%;
  height: 100%;
  min-height: 0;
  overflow: hidden;
}

.simple-members-header {
  flex-shrink: 0;
}

.header-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 0.24rem;
}

.header-title-group {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.06rem;
}

.header-title {
  margin: 0;
  font-size: 0.48rem;
  font-weight: 700;
  line-height: 1.2;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  @include theme-light {
    color: #161d2b;
  }
}

.header-club-id {
  margin: 0;
  font-size: 0.29rem;
  font-weight: 500;
  line-height: 1.2;
  color: rgba(255, 255, 255, 0.62);
  font-variant-numeric: tabular-nums;

  @include theme-light {
    color: rgba(22, 29, 43, 0.56);
  }
}

.header-total {
  flex-shrink: 0;
  font-size: 0.36rem;
  font-weight: 600;
  line-height: 1.2;
  color: rgba(255, 255, 255, 0.92);
  font-variant-numeric: tabular-nums;

  @include theme-light {
    color: #2b3648;
  }
}

.simple-members-content {
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  padding: 0.24rem var(--app-side-padding) calc(0.32rem + env(safe-area-inset-bottom));
  overflow: hidden;
}

.search-bar {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  gap: 0.2rem;
  height: 1.12rem;
  padding: 0.12rem 0.14rem 0.12rem 0.34rem;
  border-radius: 999px;
  border: 0.02rem solid rgba(249, 249, 249, 0.2);
  background: rgba(0, 0, 0, 0.2);
  backdrop-filter: blur(0.04rem);

  @include theme-light {
    border-color: transparent;
    background: var(--c-surface);
  }
}

.search-bar__icon {
  flex-shrink: 0;
  width: 0.44rem;
  height: 0.44rem;
  color: rgba(255, 255, 255, 0.56);

  @include theme-light {
    color: rgba(22, 29, 43, 0.45);
  }
}

.search-bar__input {
  flex: 1;
  min-width: 0;
  height: 100%;
  border: 0;
  outline: none;
  background: transparent;
  font-size: 0.36rem;
  color: #fff;

  &::placeholder {
    color: rgba(255, 255, 255, 0.48);
  }

  @include theme-light {
    color: #161d2b;

    &::placeholder {
      color: rgba(22, 29, 43, 0.4);
    }
  }
}

.search-bar__btn {
  flex-shrink: 0;
  min-width: 1.68rem;
  height: 0.86rem;
  padding: 0 0.36rem;
  border: 0;
  border-radius: 999px;
  background: linear-gradient(135deg, #27d69f 0%, #10b887 100%);
  color: #fff;
  font-size: 0.36rem;
  font-weight: 600;
  line-height: 1;
  text-transform: capitalize;
  box-shadow: 0 0.06rem 0.18rem rgba(16, 184, 135, 0.32);
  transition:
    opacity 0.18s ease,
    transform 0.12s ease;

  &:active {
    opacity: 0.88;
    transform: scale(0.97);
  }

  @include theme-light {
    background: linear-gradient(135deg, var(--c-brand) 0%, #4aa9f5 100%);
    box-shadow: 0 0.06rem 0.18rem rgba(var(--c-brand-rgb), 0.32);
  }
}

.search-bar__btn--clear {
  background: linear-gradient(135deg, #21cf9a 0%, #0ea87d 100%);

  @include theme-light {
    background: linear-gradient(135deg, #62b6fa 0%, #449be8 100%);
  }
}

.list-column-header {
  flex-shrink: 0;
  display: grid;
  grid-template-columns: minmax(0, 1fr) 2.05rem 2.05rem;
  align-items: center;
  gap: 0.16rem;
  padding: 0.36rem 0.34rem 0.22rem;
  font-size: 0.3rem;
  font-weight: 500;
  color: rgba(255, 255, 255, 0.64);

  @include theme-light {
    color: rgba(22, 29, 43, 0.56);
  }
}

.col-member {
  text-align: left;
  min-width: 0;
}

.col-rate {
  text-align: right;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.members-scroll-area {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior: contain;
  -webkit-overflow-scrolling: touch;

  &::-webkit-scrollbar {
    display: none;
  }
}

.members-card {
  border-radius: 0.42rem;
  border: 0.02rem solid rgba(249, 249, 249, 0.2);
  background: rgba(0, 0, 0, 0.2);
  backdrop-filter: blur(0.04rem);
  overflow: hidden;

  @include theme-light {
    border-color: transparent;
    background: var(--c-surface);
  }
}

.member-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 2.05rem 2.05rem;
  align-items: center;
  gap: 0.16rem;
  padding: 0.3rem 0.34rem;
  position: relative;
}

.member-row + .member-row::before {
  content: '';
  position: absolute;
  top: 0;
  left: 0.34rem;
  right: 0.34rem;
  height: 1px;
  background: rgba(255, 255, 255, 0.08);

  @include theme-light {
    background: rgba(22, 29, 43, 0.07);
  }
}

.member-info {
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 0.28rem;
}

.member-avatar {
  flex-shrink: 0;
  width: 1.04rem;
  height: 1.04rem;
  border-radius: 50%;
  object-fit: cover;
  border: 0.03rem solid rgba(255, 255, 255, 0.22);
  background: rgba(255, 255, 255, 0.1);

  @include theme-light {
    border-color: rgba(22, 29, 43, 0.08);
    background: rgba(22, 29, 43, 0.06);
  }
}

.member-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 0.08rem;
}

.member-name {
  font-size: 0.38rem;
  font-weight: 600;
  line-height: 1.25;
  color: #fff;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  @include theme-light {
    color: #161d2b;
  }
}

.member-id {
  font-size: 0.3rem;
  font-weight: 400;
  line-height: 1.2;
  color: rgba(255, 255, 255, 0.56);
  font-variant-numeric: tabular-nums;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;

  @include theme-light {
    color: rgba(22, 29, 43, 0.5);
  }
}

.member-rate {
  text-align: right;
  font-size: 0.4rem;
  font-weight: 600;
  line-height: 1.2;
  color: rgba(255, 255, 255, 0.94);
  font-variant-numeric: tabular-nums;

  @include theme-light {
    color: #1f2a3d;
  }
}

.member-rate--empty {
  color: rgba(255, 255, 255, 0.42);
  font-weight: 500;

  @include theme-light {
    color: rgba(22, 29, 43, 0.36);
  }
}

.list-footer {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 0.16rem;
  padding: 0.34rem 0.3rem;
  font-size: 0.3rem;
  color: rgba(255, 255, 255, 0.48);

  @include theme-light {
    color: rgba(22, 29, 43, 0.46);
  }
}

.state-box {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 0.24rem;
  min-height: 5.2rem;
  padding: 0.8rem 0.4rem;
  border-radius: 0.42rem;
  border: 0.02rem solid rgba(249, 249, 249, 0.2);
  background: rgba(0, 0, 0, 0.2);
  backdrop-filter: blur(0.04rem);

  @include theme-light {
    border-color: transparent;
    background: var(--c-surface);
  }
}

.empty-icon {
  width: 1.2rem;
  height: 1.2rem;
  color: rgba(255, 255, 255, 0.36);

  @include theme-light {
    color: rgba(22, 29, 43, 0.28);
  }
}

.state-text {
  margin: 0;
  font-size: 0.36rem;
  color: rgba(255, 255, 255, 0.64);
  text-align: center;

  @include theme-light {
    color: rgba(22, 29, 43, 0.56);
  }
}

.club-simple-members-page {
  @include theme-light-own {
    background-image: var(--club-simple-members-bg-light);

    .header-title {
      color: #000;
    }

    .header-club-id {
      color: rgba(34, 34, 34, 0.58);
    }

    .header-total {
      color: rgba(34, 34, 34, 0.82);
    }

    .search-bar {
      border-color: rgba(0, 0, 0, 0.06);
      background: rgba(0, 0, 0, 0.05);
      backdrop-filter: none;
    }

    .search-bar__icon {
      color: rgba(15, 8, 8, 0.45);
    }

    .search-bar__input {
      color: rgba(15, 8, 8, 0.85);

      &::placeholder {
        color: rgba(15, 8, 8, 0.45);
      }
    }

    .list-column-header {
      color: rgba(34, 34, 34, 0.58);
    }

    .members-card,
    .state-box {
      border-color: transparent;
      background: #fff;
      backdrop-filter: none;
      box-shadow: 0 0.06rem 0.2rem rgba(0, 0, 0, 0.06);
    }

    .member-row + .member-row::before {
      background: rgba(34, 34, 34, 0.08);
    }

    .member-avatar {
      border-color: rgba(0, 0, 0, 0.08);
      background: rgba(0, 0, 0, 0.05);
    }

    .member-name,
    .member-rate {
      color: #222;
    }

    .member-id {
      color: rgba(34, 34, 34, 0.58);
    }

    .member-rate--empty {
      color: rgba(34, 34, 34, 0.36);
    }

    .list-footer {
      color: rgba(34, 34, 34, 0.5);
    }

    .empty-icon {
      color: rgba(34, 34, 34, 0.28);
    }

    .state-text {
      color: rgba(34, 34, 34, 0.58);
    }
  }
}
</style>
