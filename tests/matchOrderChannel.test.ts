import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { selectMatchOrderChannel } from '../src/components/GlobalCustomerServiceChat/matchOrderChannel.ts'

test('selectMatchOrderChannel picks club A channel even when club B channel is first in list', () => {
  const channels = [
    { im_service_type: 4, club_id: 2002, tribe_id: 9002, support_user_id: 5002 },
    { im_service_type: 4, club_id: 1001, tribe_id: 9001, support_user_id: 5001 },
  ]

  const matched = selectMatchOrderChannel(channels, {
    clubId: 1001,
    tribeId: 9001,
  })

  assert.deepEqual(matched, channels[1])
})

test('selectMatchOrderChannel returns null instead of falling back to another club/tribe', () => {
  const channels = [
    { im_service_type: 4, club_id: 2002, tribe_id: 9002, support_user_id: 5002 },
  ]

  const matched = selectMatchOrderChannel(channels, {
    clubId: 1001,
    tribeId: 9001,
  })

  assert.equal(matched, null)
})

test('selectMatchOrderChannel matches club A channel when tribeId is unknown (0)', () => {
  const channels = [
    { im_service_type: 4, club_id: 2002, tribe_id: 9002, support_user_id: 5002 },
    { im_service_type: 4, club_id: 1001, tribe_id: 9001, support_user_id: 5001 },
  ]

  const matched = selectMatchOrderChannel(channels, {
    clubId: 1001,
    tribeId: 0,
  })

  assert.deepEqual(matched, channels[1])
})

test('WalletIndexView and GlobalCustomerServiceChat strictly filter match-order channels by club', () => {
  const walletSource = readFileSync(
    new URL('../src/views/wallet/WalletIndexView.vue', import.meta.url),
    'utf8',
  )
  const chatSource = readFileSync(
    new URL(
      '../src/components/GlobalCustomerServiceChat/GlobalCustomerServiceChat.vue',
      import.meta.url,
    ),
    'utf8',
  )

  assert.match(walletSource, /selectMatchOrderChannel\(channelList,/)
  assert.doesNotMatch(walletSource, /channelRes\.data\?\.list\?\.\[0\]/)
  assert.match(chatSource, /contextType === MATCH_ORDER_IM_SERVICE_TYPE && clubId > 0/)
  assert.match(
    chatSource,
    /contextType === CLUB_IM_SERVICE_TYPE \|\| contextType === MATCH_ORDER_IM_SERVICE_TYPE/,
  )
  assert.doesNotMatch(chatSource, /if \(isMatchOrderChannel\(channel\)\) return t\('UIClub_Creat_2LvGNmS7'\)/)
  assert.doesNotMatch(chatSource, /watch\(\s*\[\s*targetClubId/)
  assert.match(chatSource, /while \(latestChannelFetchPromise\)/)
})
