import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

import { isMatchOrderPayloadInScope, selectMatchOrderChannel } from '../src/components/GlobalCustomerServiceChat/matchOrderChannel.ts'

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

test('WalletIndexView and GlobalCustomerServiceChat keep the order club and tribe pair', () => {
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

  assert.match(walletSource, /resolveMatchOrderChatTarget\(/)
  assert.doesNotMatch(walletSource, /channelRes\.data\?\.list\?\.\[0\]/)
  assert.match(chatSource, /activeChannel\.value = pickMatchOrderChannel\(sortedList\)/)
  assert.doesNotMatch(chatSource, /if \(isMatchOrderChannel\(channel\)\) return t\('UIClub_Creat_2LvGNmS7'\)/)
  assert.doesNotMatch(chatSource, /watch\(\s*\[\s*targetClubId/)
  assert.match(chatSource, /while \(latestChannelFetchPromise\)/)
})

test('order chat payload matches only the channel with the same club and alliance', () => {
  const payload = { clubId: 383, tribeId: 20, imServiceType: 4 }
  const channel = (club_id: number, tribe_id: number) => ({ im_service_type: 4, club_id, tribe_id })
  assert.equal(isMatchOrderPayloadInScope(payload, channel(383, 20)), true)
  assert.equal(isMatchOrderPayloadInScope(payload, channel(383, 0)), false)
  assert.equal(isMatchOrderPayloadInScope(payload, channel(0, 20)), false)
  assert.equal(isMatchOrderPayloadInScope(payload, channel(136, 20)), false)
  assert.equal(isMatchOrderPayloadInScope(payload, channel(383, 53)), false)
  assert.equal(isMatchOrderPayloadInScope({ ...payload, tribeId: 0 }, channel(383, 20)), true)
})

test('club support payloads are not filtered by alliance', () => {
  const payload = { clubId: 383, tribeId: 20, imServiceType: 1 }
  assert.equal(
    isMatchOrderPayloadInScope(payload, { im_service_type: 1, club_id: 383, tribe_id: 0 }),
    true,
  )
})
