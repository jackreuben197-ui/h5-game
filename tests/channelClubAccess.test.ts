import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'

const mockUrl = `data:text/javascript,${encodeURIComponent(`
  import { reactive } from ${JSON.stringify(import.meta.resolve('vue'))};
  export const app = reactive({ globalConfig: null });
  export const game = reactive({ isRealUser: true });
  export const user = reactive({ currentJoinedClub: null, channelDefaultClub: null });
  export const environment = reactive({ channel: true });
  export const useAppConfigStore = () => app;
  export const useGameStore = () => game;
  export const useUserInfoStore = () => user;
  export const isChannelPackageHost = () => environment.channel;
`)}`
const mockedImports = new Set([
  '@/stores/appConfig', '@/stores/game', '@/stores/userInfo', '@/utils/channelPackage',
])
const hooks = registerHooks({
  resolve(specifier, context, nextResolve) {
    return mockedImports.has(specifier)
      ? { url: mockUrl, shortCircuit: true }
      : nextResolve(specifier, context)
  },
})
const { useChannelClubAccess } = await import('../src/composables/useChannelClubAccess.ts')
const { user, game, environment } = await import(mockUrl)
hooks.deregister()

test('ordinary members keep their balance while management follows the current member role', () => {
  user.channelDefaultClub = { club_id: 97, user_gold: 999999 }
  user.currentJoinedClub = { club_id: 97, user_level: 0, user_gold: 310753 }
  const access = useChannelClubAccess()
  assert.equal(access.clubBalance.value, 3107.53)
  assert.equal(access.canManageChannelClub.value, false)
  for (const role of [1, 2, 3, 4]) {
    user.currentJoinedClub.user_level = role
    assert.equal(access.canManageChannelClub.value, true)
  }
  for (const role of [0, undefined, -1, 5]) {
    user.currentJoinedClub.user_level = role
    assert.equal(access.canManageChannelClub.value, false)
  }
  user.currentJoinedClub.user_gold = 72345
  assert.equal(access.clubBalance.value, 723.45)
})

test('guests and other-club memberships cannot reuse stale channel balance or management', () => {
  user.channelDefaultClub = { club_id: 97, user_gold: 999999, user_level: 1 }
  user.currentJoinedClub = { club_id: 98, user_level: 1, user_gold: 12345 }
  const access = useChannelClubAccess()
  assert.equal(access.canManageChannelClub.value, false)
  assert.equal(access.clubBalance.value, 0)
  user.currentJoinedClub.club_id = 97
  assert.equal(access.canManageChannelClub.value, true)
  game.isRealUser = false
  assert.equal(access.canManageChannelClub.value, false)
  assert.equal(access.clubBalance.value, 0)
  game.isRealUser = true
  environment.channel = false
  assert.equal(access.canManageChannelClub.value, false)
  environment.channel = true
  user.currentJoinedClub = null
  assert.equal(access.clubBalance.value, 0)
  user.currentJoinedClub = { club_id: 97, user_gold: 'invalid' }
  assert.equal(access.clubBalance.value, 0)
})
