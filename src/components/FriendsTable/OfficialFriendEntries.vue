<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { getLocale, t } from '@/i18n'
import { requireRealUser } from '@/session/realUserGate'
import FriendTableInviteDialog from './FriendTableInviteDialog.vue'
import createArtDark from '@/assets/officialB/friends/entries/create-art-dark.webp'
import joinArtDark from '@/assets/officialB/friends/entries/join-art-dark.webp'
import clubCrownDark from '@/assets/officialB/friends/entries/club-crown-dark.webp'
import clubEmblemDark from '@/assets/officialB/friends/entries/club-emblem-dark.webp'
import createBgDark from '@/assets/officialB/friends/entries/create-bg-dark.svg'
import joinBgDark from '@/assets/officialB/friends/entries/join-bg-dark.svg'
import clubBgDark from '@/assets/officialB/friends/entries/club-bg-dark.svg'
import clubArrowDark from '@/assets/officialB/friends/current/club-arrow.svg'

const router = useRouter()
const hasLongLabels = computed(() => !['cn', 'zh'].includes(getLocale()))
const artwork = { createArt: createArtDark, joinArt: joinArtDark, clubCrown: clubCrownDark, clubBadge: clubEmblemDark, createBg: createBgDark, joinBg: joinBgDark, clubBg: clubBgDark, clubArrow: clubArrowDark }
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
    <button type="button" class="friend-entry-card friend-entry-card--create" :style="cardBackground(artwork.createBg)" @click="createTable">
      <strong :title="t('UIFriendsTable_Round')">{{ t('UIFriendsTable_Round') }}</strong>
      <span :title="t('UIFriendsTable_Text')">{{ t('UIFriendsTable_Text') }}</span>
      <img class="friend-entry-art" :src="artwork.createArt" alt="" />
    </button>
    <button type="button" class="friend-entry-card friend-entry-card--join" :style="cardBackground(artwork.joinBg)" @click="joinTable">
      <strong :title="t('UIFriendsTable_JoinTableGame')">{{ t('UIFriendsTable_JoinTableGame') }}</strong>
      <span :title="t('UIDialogInvitationCodeTitle')">{{ t('UIDialogInvitationCodeTitle') }}</span>
      <img class="friend-entry-art" :src="artwork.joinArt" alt="" />
    </button>
    <div class="friend-entry-card friend-entry-card--club" :style="cardBackground(artwork.clubBg)">
      <button type="button" class="friend-club-link" @click="openClubs()">
        <span class="friend-club-title">
          <strong>{{ t('UIClub_Info') }}</strong>
          <img class="friend-club-arrow" :src="artwork.clubArrow" alt="" />
        </span>
        <span class="friend-club-layer friend-club-layer--back" aria-hidden="true"></span>
        <span class="friend-club-layer friend-club-layer--middle" aria-hidden="true"></span>
        <img class="friend-club-badge" :src="artwork.clubBadge" alt="" />
        <img class="friend-club-crown" :src="artwork.clubCrown" alt="" />
      </button>
      <div class="friend-club-actions">
        <button type="button" :title="t('UIGuild_CreateDes')" @click="createClub"><span v-fit-text="{ maxLines: 1, minScale: 0.6 }">{{ t('UIGuild_CreateDes') }}</span></button>
        <button type="button" :title="t('UIClub_RoomJoin')" @click="openClubs(true)"><span v-fit-text="{ maxLines: 1, minScale: 0.6 }">{{ t('UIClub_RoomJoin') }}</span></button>
      </div>
    </div>
  </section>
  <FriendTableInviteDialog v-model:show="showInvite" />
</template>

<style scoped lang="scss">
@function u($value) {
  @return calc(#{$value} * var(--entry-unit));
}

.friend-entry-grid {
  --entry-unit: calc(100cqw / 343);
  position: relative;
  container-type: inline-size;
  width: calc(100% - 0.1067rem);
  max-width: 14rem;
  aspect-ratio: 343 / 144;
  margin-inline: auto;
}
.friend-entry-card {
  position: absolute;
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
  > strong,
  > span {
    position: absolute;
    max-width: u(96);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  > strong { font-size: u(17.2); font-weight: 700; line-height: u(25); }
  > span { color: rgba(255, 255, 255, 0.85); font-size: u(11); font-weight: 400; line-height: u(16); }
}
.friend-entry-art {
  position: absolute;
  object-fit: contain;
  pointer-events: none;
}
.friend-entry-card--create {
  left: 0;
  top: 0;
  width: u(176.85);
  height: u(65.628);
  > strong { left: u(10.84); top: u(10.73); }
  > span { left: u(10.85); top: u(39.25); }
  .friend-entry-art { left: u(109.41); top: u(-5.73); width: u(70.929); height: u(72.837); }
}
.friend-entry-card--join {
  left: 0;
  top: u(77.74);
  width: u(168.816);
  height: u(66.265);
  > strong { left: u(11.11); top: u(10.02); }
  > span { left: u(10.67); top: u(38.77); }
  .friend-entry-art { left: u(102.42); top: u(-2.54); width: u(69.975); height: u(69.975); }
}
.friend-entry-card--club {
  left: u(177.44);
  top: 0;
  width: u(165.556);
  height: u(144);
  cursor: default;
}
.friend-club-link {
  position: absolute;
  inset: 0;
  padding: 0;
  border: 0;
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
}
.friend-club-title {
  position: absolute;
  left: u(19.87);
  top: u(11.66);
  display: flex;
  align-items: center;
  gap: u(7.6);
  max-width: u(74);
  strong {
    overflow: hidden;
    font-size: u(17.091);
    font-weight: 700;
    line-height: u(25);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
}
.friend-club-arrow { flex: none; width: u(6.4); height: u(10.2); }
.friend-club-layer {
  position: absolute;
  top: u(46.76);
  width: u(42.303);
  height: u(41.985);
  border-radius: u(7.952);
}
.friend-club-layer--back { left: u(46.44); background: rgba(181, 232, 194, 0.16); }
.friend-club-layer--middle { left: u(34.03); background: rgba(181, 232, 194, 0.28); }
.friend-club-badge {
  position: absolute;
  left: u(19.08);
  top: u(46.76);
  width: u(42.303);
  height: u(41.985);
  border-radius: u(7.952);
  pointer-events: none;
}
.friend-club-crown {
  position: absolute;
  left: u(94.47);
  top: u(-5.41);
  width: u(71.086);
  height: u(116.412);
  object-fit: cover;
  object-position: left top;
  pointer-events: none;
}
.friend-club-actions {
  position: absolute;
  left: u(19.08);
  top: u(104.33);
  display: flex;
  gap: u(6.68);
  button {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: u(65.52);
    height: u(29.898);
    padding: 0;
    overflow: hidden;
    border: 0.602px solid rgba(255, 255, 255, 0.47);
    border-radius: u(14.949);
    background: rgba(255, 255, 255, 0.13);
    backdrop-filter: blur(7.128px);
    -webkit-backdrop-filter: blur(7.128px);
    box-shadow:
      inset 0 0 4.452px 1.558px rgba(242, 242, 242, 0.9),
      0.89px 1.113px 1.781px rgba(0, 0, 0, 0.25);
    color: #fff;
    font-family: inherit;
    font-size: u(12.3);
    font-weight: 700;
    line-height: u(18);
    white-space: nowrap;
    cursor: pointer;
    &:last-child { width: u(67.112); }
    > span {
      display: block;
      min-width: 0;
      max-width: 100%;
      padding-inline: u(5);
      line-height: 1.46;
      text-align: center;
    }
  }
}

.friend-entry-grid--long-labels {
  .friend-entry-card--create,
  .friend-entry-card--join {
    > strong {
      top: u(7);
      display: -webkit-box;
      max-width: u(98);
      white-space: normal;
      -webkit-box-orient: vertical;
      -webkit-line-clamp: 2;
      font-size: u(15);
      line-height: u(17);
    }
    > span { top: u(44); font-size: u(10); line-height: u(14); }
  }
}
</style>
