<script setup lang="ts">
import { computed, ref } from 'vue'
import { useRouter } from 'vue-router'
import { getLocale, t } from '@/i18n'
import { requireRealUser } from '@/session/realUserGate'
import { useTheme } from '@/composables/useTheme'
import FriendTableInviteDialog from './FriendTableInviteDialog.vue'
import createArtDark from '@/assets/officialB/friends/entries/create-art-dark.webp'
import joinArtDark from '@/assets/officialB/friends/entries/join-art-dark.webp'
import clubCrownDark from '@/assets/officialB/friends/entries/club-crown-dark.webp'
import clubEmblemDark from '@/assets/officialB/friends/entries/club-emblem-dark.webp'
import createBgDark from '@/assets/officialB/friends/entries/create-bg-dark.svg'
import joinBgDark from '@/assets/officialB/friends/entries/join-bg-dark.svg'
import clubBgDark from '@/assets/officialB/friends/entries/club-bg-dark.svg'
import clubArrowDark from '@/assets/officialB/friends/current/club-arrow.svg'
import createArtLight from '@/assets/officialB/friends/entries/create-art-light.webp'
import joinArtLight from '@/assets/officialB/friends/entries/join-art-light.webp'
import clubCrownLight from '@/assets/officialB/friends/entries/club-crown-light.webp'
import clubStackLight from '@/assets/officialB/friends/entries/club-stack-light.webp'
import createBgLight from '@/assets/officialB/friends/entries/create-bg-light.svg'
import joinBgLight from '@/assets/officialB/friends/entries/join-bg-light.svg'
import clubBgLight from '@/assets/officialB/friends/entries/club-bg-light.svg'
import clubArrowLight from '@/assets/officialB/friends/entries/club-arrow-light.svg'

const router = useRouter()
const { isLight } = useTheme()
const hasLongLabels = computed(() => !['cn', 'zh'].includes(getLocale()))
const artwork = computed(() => isLight.value
  ? { createArt: createArtLight, joinArt: joinArtLight, clubCrown: clubCrownLight, clubBadge: clubStackLight, createBg: createBgLight, joinBg: joinBgLight, clubBg: clubBgLight, clubArrow: clubArrowLight }
  : { createArt: createArtDark, joinArt: joinArtDark, clubCrown: clubCrownDark, clubBadge: clubEmblemDark, createBg: createBgDark, joinBg: joinBgDark, clubBg: clubBgDark, clubArrow: clubArrowDark })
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
  <section class="friend-entry-grid" :class="{ 'friend-entry-grid--light': isLight, 'friend-entry-grid--long-labels': hasLongLabels }" :aria-label="t('UILanding_Table2')">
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
        <span v-if="!isLight" class="friend-club-layer friend-club-layer--back" aria-hidden="true"></span>
        <span v-if="!isLight" class="friend-club-layer friend-club-layer--middle" aria-hidden="true"></span>
        <img class="friend-club-badge" :src="artwork.clubBadge" alt="" />
        <img class="friend-club-crown" :src="artwork.clubCrown" alt="" />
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
  width: u(74.427);
  height: u(116.412);
  object-fit: contain;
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
  }
}

.friend-entry-grid--light {
  .friend-entry-card {
    > strong { font-size: u(17.45); font-weight: 900; line-height: u(25.424); color: #191919; }
    > span { color: #287d55; font-size: u(11.125); line-height: u(18); }
  }
  .friend-entry-card--create {
    top: u(-6.356);
    width: u(180.508);
    height: u(75);
    > strong { left: u(10.8); top: u(13.55); }
    > span { left: u(10.81); top: u(43.8); }
    .friend-entry-art { left: u(108.05); top: u(-0.636); width: u(72.458); height: u(75); }
  }
  .friend-entry-card--join {
    top: u(71.379);
    width: u(172.246);
    height: u(75);
    > strong { left: u(10.8); top: u(13.95); }
    > span { left: u(10.81); top: u(43.05); }
    .friend-entry-art { left: u(101.06); top: u(3.18); width: u(71.186); height: u(71.186); }
  }
  .friend-entry-card--club {
    left: u(176.5);
    top: u(-6.356);
    width: u(169.068);
    height: u(151.271);
  }
  .friend-club-title {
    left: u(20.25);
    top: u(15.1);
    gap: u(7.5);
    strong { color: #231b16; font-size: u(17.45); font-weight: 900; line-height: u(26.695); }
  }
  .friend-club-arrow { width: u(7.627); height: u(12.076); }
  .friend-club-badge {
    left: u(19.07);
    top: u(52.12);
    width: u(70.551);
    height: u(44.492);
    border-radius: 0;
    object-fit: contain;
  }
  .friend-club-crown { left: u(94.07); top: 0; width: u(75.636); height: u(117.585); }
  .friend-club-actions {
    left: u(19.7);
    top: u(110.59);
    gap: u(5.72);
    button {
      width: u(65.466);
      height: u(30.508);
      border: 1.017px solid #ffedd0;
      border-radius: u(15.254);
      background: #fff;
      backdrop-filter: none;
      -webkit-backdrop-filter: none;
      box-shadow: none;
      color: #ed9e4c;
      font-size: u(12.4);
      font-weight: 500;
      line-height: u(20);
      &:last-child { width: u(67.373); background: #ff9233; color: #fff; }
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
  &.friend-entry-grid--light {
    .friend-entry-card--create,
    .friend-entry-card--join {
      > strong { top: u(9); font-size: u(15); line-height: u(18); }
      > span { top: u(49); font-size: u(10.5); line-height: u(15); }
    }
  }
}
</style>
