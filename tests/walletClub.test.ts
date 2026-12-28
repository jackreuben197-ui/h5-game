import assert from 'node:assert/strict'
import test from 'node:test'
import {
  formatWalletDetailTime,
  resolveWalletClub,
  resolveWalletClubGold,
  resolveWalletClubId,
} from '../src/utils/walletClub.ts'

const clubs = [
  { club_id: 38, club_name: 'First', user_gold: 6_943_390 },
  { club_id: 72, club_name: 'Second', user_gold: 12_345 },
]

test('wallet balance follows the selected /user_club record', () => {
  const club = resolveWalletClub(clubs, 72, null)

  assert.equal(club, clubs[1])
  assert.equal(resolveWalletClubId(club), 72)
  assert.equal(resolveWalletClubGold(club), 12_345)
})

test('directed wallet club takes precedence over the globally selected club', () => {
  assert.equal(resolveWalletClub(clubs, 72, null, '38'), clubs[0])
  assert.equal(resolveWalletClub(clubs, 38, null, ['72']), clubs[1])
})

test('an unknown explicit club never falls back to another club balance', () => {
  assert.equal(resolveWalletClub(clubs, 38, null, 999), null)
  assert.equal(resolveWalletClubGold(null), 0)
})

test('wallet club helpers reject invalid ids and balances', () => {
  assert.equal(resolveWalletClubId({ club_id: 0 }), undefined)
  assert.equal(resolveWalletClubGold({ club_id: 38, user_gold: 'invalid' }), 0)
})

test('wallet detail time formats standard datetime strings as MM-DD HH:mm', () => {
  assert.equal(formatWalletDetailTime('2026-12-27T19:30:45+08:00'), '12-27 19:30')
  assert.equal(formatWalletDetailTime('2026-12-26 19:30:00'), '12-26 19:30')
  assert.equal(formatWalletDetailTime('2026-03-05T08:05:12Z'), '03-05 08:05')
  assert.equal(formatWalletDetailTime('2026-3-5 8:5:00'), '03-05 08:05')
  assert.equal(formatWalletDetailTime('2026/3/5 08:05:59'), '03-05 08:05')
})

test('wallet detail time distinguishes cross-day and cross-year records', () => {
  assert.equal(formatWalletDetailTime('2026-12-31T23:59:59+08:00'), '12-31 23:59')
  assert.equal(formatWalletDetailTime('2027-01-01T00:00:00+08:00'), '01-01 00:00')
})

test('wallet detail time handles empty and invalid values safely', () => {
  assert.equal(formatWalletDetailTime(undefined), '-')
  assert.equal(formatWalletDetailTime(''), '-')
  assert.equal(formatWalletDetailTime('   '), '-')
  assert.equal(formatWalletDetailTime('invalid-date'), '-')
})
