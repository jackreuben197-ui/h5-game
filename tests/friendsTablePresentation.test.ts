import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import type { RoomRecord } from '../src/api/models/roomcenter.ts'

const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === '@/utils/roomVisibility') return { url: new URL('../src/utils/roomVisibility.ts', import.meta.url).href, shortCircuit: true }
  return nextResolve(specifier, context)
} })
const { friendTableCreatorName, friendTableDisplayName, friendTableScope, isExternalClubTable } = await import('../src/features/friendsTable/presentation.ts')
hooks.deregister()

function room(origin_type: number, extra = {}): RoomRecord {
  return { rid: 1, origin_type, game_type: 0, poker_type: 0, sb: 500, ...extra }
}
const formatName = (creator: string) => `${creator}的牌局`

test('friend and club tables use the creator nickname for the title, independently of the scope or custom room name', () => {
  for (const origin of [3, 4]) {
    const record = room(origin, { creator_nickname: 'monkiallin', creator_name: 'account', club_name: '竞技场', name: '旧名称' })
    assert.equal(friendTableCreatorName(record), 'monkiallin')
    assert.equal(friendTableDisplayName(record, formatName), 'monkiallin的牌局')
  }
  assert.equal(friendTableDisplayName(room(3, { creator_name: 'creator' }), formatName), 'creator的牌局')
  assert.equal(friendTableDisplayName(room(4, { name: '服务端名称' }), formatName), '服务端名称')
})

test('legacy default names recover the creator and use the game suffix without duplication', () => {
  for (const origin of [3, 4]) {
    for (const name of ['156666的牌桌', '156666的牌局', '156666的牌桌-2', '156666-2', '156666-1']) {
      const record = room(origin, { name })
      assert.equal(friendTableCreatorName(record), '156666')
      assert.equal(friendTableDisplayName(record, formatName), '156666的牌局')
    }
  }
  assert.equal(friendTableCreatorName(room(4, { creator_nickname: '  ', creator_name: 'Alice', name: '156666-2' })), 'Alice')
  assert.equal(friendTableCreatorName(room(4, { creator_nickname: 'Alice-2', name: '156666-2' })), 'Alice-2')
  assert.equal(friendTableCreatorName(room(4, { name: '自定义名称' })), '')
})

test('default names created in another supported language still resolve to the creator', () => {
  for (const name of ["Alice's table", 'Alice - Mesa', 'Game of Alice', 'Jogo de Alice']) {
    assert.equal(friendTableDisplayName(room(4, { name }), formatName), 'Alice的牌局')
  }
  assert.equal(friendTableDisplayName(room(4, { name: 'Alice的牌桌' }), creator => `Game of ${creator}`), 'Game of Alice')
})

test('union coin is shown only for external club tables, independent of currency and password flags', () => {
  assert.equal(isExternalClubTable(room(3, { share_table: 2 })), true)
  assert.equal(isExternalClubTable(room(3, { share_table: 1, gold_type: 1 })), false)
  assert.equal(isExternalClubTable(room(4, { share_table: 2, gold_type: 1, private_room: 1 })), false)
  assert.equal(isExternalClubTable(room(2, { share_table: 2 })), false)
})

test('scope shows the creator for friend tables and the owning club for internal and shared external tables', () => {
  const clubs = [{ club_id: 10, club_name: '竞技场', logo: '/club10.png' }]
  assert.deepEqual(friendTableScope(room(4, { creator_nickname: 'Alice', creator_avatar: '/alice.png' }), clubs), { name: 'Alice', avatar: '/alice.png' })
  assert.deepEqual(friendTableScope(room(4, { name: '156666-2' }), clubs), { name: '156666', avatar: '' })
  assert.deepEqual(friendTableScope(room(4, { name: '156666的牌桌' }), clubs), { name: '156666', avatar: '' })
  assert.deepEqual(friendTableScope(room(3, { club_id: 10, creator_name: 'Bob' }), clubs), { name: '竞技场', avatar: '/club10.png' })
  assert.deepEqual(friendTableScope(room(3, { club_id: 20, club_name: '天然碱水', club_logo: '/club20.png', relate_club_ids: [10] }), clubs), { name: '天然碱水', avatar: '/club20.png' })
  assert.deepEqual(friendTableScope(room(3, { club_id: 20, relate_club_ids: [10] }), clubs), { name: '', avatar: '' })
})
