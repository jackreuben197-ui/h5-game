import assert from 'node:assert/strict'
import { registerHooks } from 'node:module'
import test from 'node:test'
import type { RoomRecord } from '../src/api/models/roomcenter.ts'

const hooks = registerHooks({ resolve(specifier, context, nextResolve) {
  if (specifier === '@/utils/roomVisibility') return { url: new URL('../src/utils/roomVisibility.ts', import.meta.url).href, shortCircuit: true }
  return nextResolve(specifier, context)
} })
const { friendTableCreatorName, friendTableDisplayName, friendTableScope, isExternalTable } = await import('../src/features/friendsTable/presentation.ts')
hooks.deregister()

function room(origin_type: number, extra = {}): RoomRecord {
  return { rid: 1, origin_type, game_type: 0, poker_type: 0, sb: 500, ...extra }
}
const formatName = (creator: string) => `${creator}的牌局`

test('friend tables use the server creator name independently of legacy nickname and room name', () => {
  const record = room(4, { creator_nickname: 'outdated', creator_name: '小林', name: '周末朋友桌' })
  assert.equal(friendTableCreatorName(record), '小林')
  assert.equal(friendTableDisplayName(record, formatName), '小林的牌局')
  assert.equal(friendTableDisplayName(room(4, { name: '服务端名称' }), formatName), '服务端名称')
})

test('club tables retain their existing creator nickname and name fallbacks', () => {
  const record = room(3, { creator_nickname: 'monkiallin', creator_name: 'account', club_name: '竞技场', name: '旧名称' })
  assert.equal(friendTableCreatorName(record), 'monkiallin')
  assert.equal(friendTableDisplayName(record, formatName), 'monkiallin的牌局')
  assert.equal(friendTableDisplayName(room(3, { creator_name: 'creator' }), formatName), 'creator的牌局')
})

test('legacy club default names recover the creator and use the game suffix without duplication', () => {
  for (const name of ['156666的牌桌', '156666的牌局', '156666的牌桌-2', '156666-2', '156666-1']) {
    const record = room(3, { name })
    assert.equal(friendTableCreatorName(record), '156666')
    assert.equal(friendTableDisplayName(record, formatName), '156666的牌局')
  }
  assert.equal(friendTableCreatorName(room(4, { creator_nickname: '  ', creator_name: 'Alice', name: '156666-2' })), 'Alice')
  assert.equal(friendTableCreatorName(room(3, { creator_nickname: 'Alice-2', name: '156666-2' })), 'Alice-2')
  assert.equal(friendTableCreatorName(room(4, { name: '自定义名称' })), '')
})

test('legacy club default names created in another supported language still resolve to the creator', () => {
  for (const name of ["Alice's table", 'Alice - Mesa', 'Game of Alice', 'Jogo de Alice']) {
    assert.equal(friendTableDisplayName(room(3, { name }), formatName), 'Alice的牌局')
  }
  assert.equal(friendTableDisplayName(room(3, { name: 'Alice的牌桌' }), creator => `Game of ${creator}`), 'Game of Alice')
})

test('the coin icon distinguishes external club and alliance tables', () => {
  assert.equal(isExternalTable(room(3, { share_table: 2 })), true)
  assert.equal(isExternalTable(room(3, { share_table: 1, gold_type: 1 })), false)
  assert.equal(isExternalTable(room(4, { share_table: 2, gold_type: 1, private_room: 1 })), false)
  assert.equal(isExternalTable(room(2, { share_table: 2 })), true)
  assert.equal(isExternalTable(room(2, { share_table: 1 })), false)
})

test('alliance tables show their owning alliance when visible through a different club', () => {
  const clubs = [{ club_id: 10, club_name: '竞技场', tribe_id: 100, tribe_name: '星海联盟', tribe_logo: '/tribe100.png' }]
  assert.deepEqual(friendTableScope(room(2, { tribe_id: 100 }), clubs), { name: '星海联盟', avatar: '/tribe100.png' })
  const sharedRoom = room(2, { tribe_id: 200, tribe_name: '云海联盟', tribe_logo: '/tribe200.png', relate_tribe_club_list: [{ tribe_id: 100, club_ids: [10] }] })
  assert.deepEqual(friendTableScope(sharedRoom, clubs), { name: '云海联盟', avatar: '/tribe200.png' })
})

test('scope shows the creator for friend tables and the owning club for internal and shared external tables', () => {
  const clubs = [{ club_id: 10, club_name: '竞技场', logo: '/club10.png' }]
  assert.deepEqual(friendTableScope(room(4, { creator_name: 'Alice', creator_avatar: '/alice.png' }), clubs), { name: 'Alice', avatar: '/alice.png' })
  assert.deepEqual(friendTableScope(room(4, { name: '156666-2' }), clubs), { name: '', avatar: '' })
  assert.deepEqual(friendTableScope(room(4, { name: '156666的牌桌' }), clubs), { name: '', avatar: '' })
  assert.deepEqual(friendTableScope(room(3, { club_id: 10, creator_name: 'Bob' }), clubs), { name: '竞技场', avatar: '/club10.png' })
  assert.deepEqual(friendTableScope(room(3, { club_id: 20, club_name: '天然碱水', club_logo: '/club20.png', relate_club_ids: [10] }), clubs), { name: '天然碱水', avatar: '/club20.png' })
  assert.deepEqual(friendTableScope(room(3, { club_id: 20, relate_club_ids: [10] }), clubs), { name: '', avatar: '' })
})

test('empty server creator fields cannot revive a legacy avatar, nickname or inferred owner', () => {
  for (const fields of [{}, { creator_name: '', creator_avatar: '' }]) {
    const record = room(4, { name: '旧昵称的牌桌', creator_nickname: '旧昵称', avatar: '/unrelated.png', ...fields })
    assert.deepEqual(friendTableScope(record, []), { name: '', avatar: '' })
    assert.equal(friendTableDisplayName(record, formatName), '旧昵称的牌桌')
  }
})
