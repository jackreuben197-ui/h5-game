import { getUserClubApi, getUserInfoApi } from '@/api/user'
import { peekPartnerLaunchParams } from '@/session/partnerParams'
import { useGameStore } from '@/stores/game'
import { pinia } from '@/stores/pinia'

const REFRESH_INTERVAL_MS = 3000
const requestOptions = { timeout: 10000, suppressBusinessToast: true, suppressErrorToast: true }

interface BalanceRefresh {
  token: string
  promise: Promise<void>
  afterCurrent?: Promise<void>
}

let current: BalanceRefresh | undefined
let lastSuccess: { token: string; at: number } | undefined

export function refreshAccountBalances(afterCurrent = false): Promise<void> {
  const game = useGameStore(pinia)
  const token = game.sessionToken.trim()
  const userId = game.loginUserId
  if (!game.isRealUser || game.partnerInitializing || peekPartnerLaunchParams()) return Promise.resolve()

  if (current?.token === token) {
    const active = current
    if (!afterCurrent) return active.promise
    // 到账后要读新的快照，不能复用到账前开始的请求。
    active.afterCurrent ??= active.promise.then(() => {
      if (game.sessionToken.trim() === token) return refreshAccountBalances(true)
    })
    return active.afterCurrent
  }
  if (!afterCurrent && lastSuccess?.token === token &&
    Date.now() - lastSuccess.at < REFRESH_INTERVAL_MS) return Promise.resolve()

  const promise = Promise.allSettled([
    getUserInfoApi(requestOptions),
    getUserClubApi(token, requestOptions),
  ]).then((results) => {
    if (current?.promise !== promise) return
    current = undefined
    if (game.sessionToken.trim() !== token) {
      // 同一玩家续期时，旧 token 的响应会被 API 丢弃，用新 token 补一次。
      if (userId && game.loginUserId === userId) return refreshAccountBalances()
      return
    }
    if (results.every((result) => result.status === 'fulfilled')) {
      lastSuccess = { token, at: Date.now() }
    }
  })
  current = { token, promise }
  return promise
}
