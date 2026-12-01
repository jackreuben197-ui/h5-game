<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { getLocale, t } from '@/i18n'
import { requireRealUser } from '@/session/realUserGate'
import { useTheme } from '@/composables/useTheme'
import FriendTableInviteDialog from './FriendTableInviteDialog.vue'
import createBack from '@/assets/officialB/friends/current/create-back.svg'
import createFront from '@/assets/officialB/friends/current/create-front.svg'
import joinTableArt from '@/assets/officialB/friends/current/join-art.svg'
import clubArt from '@/assets/officialB/friends/current/club-art.svg'
import createBackground from '@/assets/officialB/friends/current/create-bg.svg'
import joinBackground from '@/assets/officialB/friends/current/join-bg.svg'
import clubBackground from '@/assets/officialB/friends/current/club-bg.svg'
import clubArrow from '@/assets/officialB/friends/current/club-arrow.svg'
import createBackLight from '@/assets/officialB/friends/current/create-back-light.svg'
import createFrontLight from '@/assets/officialB/friends/current/create-front-light.svg'
import createBackgroundLight from '@/assets/officialB/friends/current/create-bg-light.svg'
import joinBackgroundLight from '@/assets/officialB/friends/current/join-bg-light.svg'
import clubBackgroundLight from '@/assets/officialB/friends/current/club-bg-light.svg'

const router = useRouter()
const { isLight } = useTheme()
const hasLongLabels = computed(() => ['en', 'pt'].includes(getLocale()))
const artwork = computed(() => isLight.value
  ? { createBack: createBackLight, createFront: createFrontLight, createBackground: createBackgroundLight, joinBackground: joinBackgroundLight, clubBackground: clubBackgroundLight }
  : { createBack, createFront, createBackground, joinBackground, clubBackground })
const showInvite = ref(false)
function cardBackground(source: string) {
  return { backgroundImage: `url("${source}")` }
}
function createTable(): void {
  if (!requireRealUser(createTable)) return
  void router.push({ path: '/club/table/create', query: { origin_type: 4 } })
}
function joinTable(): void {
  if (requireRealUser(joinTable)) showInvite.value = true
}
function createClub(): void {
  if (requireRealUser(createClub)) void router.push('/club/create')
}
function openClubs(join = false): void {
  void router.push({ path: '/club', query: join ? { join: '1' } : {} })
}
</script>

<template>
  <section class="friend-entry-grid" :class="{ 'friend-entry-grid--long-labels': hasLongLabels }" :aria-label="t('UILanding_Table2')">
    <button type="button" class="friend-entry-card friend-entry-card--create" :style="cardBackground(artwork.createBackground)" @click="createTable">
      <strong>{{ t('UIFriendsTable_Round') }}</strong>
      <span :title="t('UIFriendsTable_Text')">{{ t('UIFriendsTable_Text') }}</span>
      <span class="friend-create-art" aria-hidden="true">
        <img class="friend-create-back" :src="artwork.createBack" alt="" />
        <img class="friend-create-front" :src="artwork.createFront" alt="" />
      </span>
    </button>
    <button type="button" class="friend-entry-card friend-entry-card--join" :style="cardBackground(artwork.joinBackground)" @click="joinTable">
      <strong>{{ t('UIFriendsTable_JoinTableGame') }}</strong>
      <span :title="t('UIDialogInvitationCodeTitle')">{{ t('UIDialogInvitationCodeTitle') }}</span>
      <img :src="joinTableArt" alt="" />
    </button>
    <div class="friend-entry-card friend-entry-card--club" :style="cardBackground(artwork.clubBackground)">
      <button type="button" class="friend-club-link" @click="openClubs()">
        <strong>{{ t('UIClub_Info') }}</strong>
        <img class="friend-club-arrow" :src="clubArrow" alt="" />
        <span :title="t('UIOfficialB_PlayWithFriends')">{{ t('UIOfficialB_PlayWithFriends') }}</span>
        <img :src="clubArt" alt="" />
      </button>
      <div class="friend-club-actions">
        <button type="button" @click="createClub">{{ t('UIGuild_CreateDes') }}</button>
        <button type="button" @click="openClubs(true)">{{ t('UIClub_RoomJoin') }}</button>
      </div>
    </div>
  </section>
  <FriendTableInviteDialog v-model:show="showInvite" />
</template>

<style scoped lang="scss">
@use '@/styles/mixins' as *;
.friend-entry-grid {
  position: relative;
  container-type: inline-size;
  width: calc(100% - 0.1067rem);
  max-width: 14rem;
  aspect-ratio: 343 / 144;
  margin-inline: auto;
}
.friend-entry-card {
  --entry-unit: calc(100cqw / 343);
  position: absolute;
  overflow: hidden;
  margin: 0;
  padding: 0;
  text-align: left;
  color: #fff;
  border: 0;
  background-color: transparent;
  background-repeat: no-repeat;
  background-size: 100% 100%;
  font-family: inherit;
  cursor: pointer;
  strong { position: absolute; top: calc(10 * var(--entry-unit)); left: calc(12 * var(--entry-unit)); font-size: calc(18 * var(--entry-unit)); line-height: calc(24 * var(--entry-unit)); font-weight: 900; }
  span { position: absolute; top: calc(36 * var(--entry-unit)); left: calc(12 * var(--entry-unit)); max-width: calc(100 * var(--entry-unit)); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: calc(13 * var(--entry-unit)); line-height: calc(18 * var(--entry-unit)); font-weight: 700; opacity: 0.88; }
  img { position: absolute; left: calc(114 * var(--entry-unit)); top: calc(5 * var(--entry-unit)); width: calc(58 * var(--entry-unit)); height: calc(58 * var(--entry-unit)); object-fit: contain; }
}
.friend-entry-card--create { left: 0; top: 0; width: 51.5598%; height: 45.5752%; }
.friend-entry-card .friend-create-art {
  left: calc(114 * var(--entry-unit));
  top: calc(5 * var(--entry-unit));
  width: calc(58 * var(--entry-unit));
  height: calc(58 * var(--entry-unit));
  opacity: 1;
  overflow: hidden;
  .friend-create-back { left: calc(22.2035 * var(--entry-unit)); top: calc(5.8965 * var(--entry-unit)); width: calc(27.8671 * var(--entry-unit)); height: calc(42.3671 * var(--entry-unit)); transform: rotate(14deg); }
  .friend-create-front { left: calc(8.5883 * var(--entry-unit)); top: calc(8.9955 * var(--entry-unit)); width: calc(29.5889 * var(--entry-unit)); height: calc(42.2768 * var(--entry-unit)); transform: rotate(-13deg); }
}
.friend-entry-card--join {
  left: 0;
  top: 53.9792%;
  width: 49.2175%;
  height: 46.0177%;
  strong { top: calc(8.27 * var(--entry-unit)); }
  span { top: calc(34.27 * var(--entry-unit)); }
  img { top: calc(3.27 * var(--entry-unit)); }
}
.friend-entry-card--club {
  top: 0;
  left: 51.7329%;
  width: 48.2671%;
  height: 100%;
}
.friend-club-link {
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  strong, span { left: calc(18.56 * var(--entry-unit)); }
  span { max-width: calc(81 * var(--entry-unit)); }
  img { top: calc(37 * var(--entry-unit)); left: calc(99.56 * var(--entry-unit)); width: calc(62 * var(--entry-unit)); height: calc(62 * var(--entry-unit)); }
  .friend-club-arrow { left: calc(85.56 * var(--entry-unit)); top: calc(17 * var(--entry-unit)); width: calc(6.4 * var(--entry-unit)); height: calc(10.2 * var(--entry-unit)); }
}
.friend-club-actions {
  position: absolute;
  top: calc(104 * var(--entry-unit));
  left: calc(18.56 * var(--entry-unit));
  display: flex;
  gap: calc(7 * var(--entry-unit));
  button {
    width: calc(64 * var(--entry-unit));
    height: calc(28 * var(--entry-unit));
    border: 0;
    border-radius: 999px;
    padding: 0;
    background: #ffffff2e;
    color: #fff;
    font-size: calc(14 * var(--entry-unit));
    line-height: calc(20 * var(--entry-unit));
    font-weight: 700;
    cursor: pointer;
    &:last-child { background: #fff1dbf5; color: #694335; }
  }
}
.friend-entry-grid--long-labels {
  .friend-entry-card--create, .friend-entry-card--join {
    strong {
      top: calc(7 * var(--entry-unit));
      max-width: calc(102 * var(--entry-unit));
      max-height: calc(36 * var(--entry-unit));
      overflow: hidden;
      font-size: calc(17 * var(--entry-unit));
      line-height: calc(18 * var(--entry-unit));
    }
    > span:not(.friend-create-art) { top: calc(45 * var(--entry-unit)); font-size: calc(12 * var(--entry-unit)); line-height: calc(16 * var(--entry-unit)); }
  }
}
.friend-entry-grid {
  @include theme-light {
    .friend-entry-card > span { opacity: 1; }
    .friend-entry-card--create {
      strong { color: #112f4a; }
      > span { color: #284963; }
    }
    .friend-entry-card--join {
      strong { color: #12384b; }
      > span { color: #2c5061; }
    }
    .friend-club-link {
      span { color: #e5eff8; opacity: 1; }
    }
    .friend-club-actions button {
      background: #eaf2fa;
      color: #274e73;
      &:last-child { background: #1762af; color: #fff; }
    }
  }
}
</style>
