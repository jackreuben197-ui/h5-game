import { defineStore } from 'pinia'
import { shallowRef } from 'vue'
import { getDeviceType, getPopularGamesClub, type ExtendGameRecord } from '@/api/casino'
import type { OfficialLinkConfig } from '@/api/models/config'
import { useGameStore } from '@/stores/game'
import { createLogger } from '@/utils/logger'

const log = createLogger('[officialLobbyGames]')

export interface OfficialLobbyGames {
  records: ExtendGameRecord[]
  byType: Record<string, ExtendGameRecord[]>
}

function isPopular(game: ExtendGameRecord): boolean {
  return Number(game.is_popular) === 1 || Number(game.is_popular_p || 0) > 0
}

function normalizePopularGames(list: unknown): OfficialLobbyGames {
  const byType: Record<string, ExtendGameRecord[]> = {}
  if (Array.isArray(list)) {
    for (const game of list as ExtendGameRecord[]) {
      const type = game.game_api_type
      if (type) (byType[type] ??= []).push(game)
    }
    return { records: list as ExtendGameRecord[], byType }
  }
  const records: ExtendGameRecord[] = []
  if (list && typeof list === 'object') {
    for (const [type, games] of Object.entries(list as Record<string, unknown>)) {
      if (!Array.isArray(games)) continue
      byType[type] = games as ExtendGameRecord[]
      records.push(...(games as ExtendGameRecord[]).filter(isPopular))
    }
  }
  return { records, byType }
}

export const useOfficialLobbyGameStore = defineStore('official-lobby-games', () => {
  const result = shallowRef<OfficialLobbyGames & { key: string }>()
  const loadingKey = shallowRef('')
  const game = useGameStore()
  let pending: { key: string; task: Promise<void> } | undefined

  function scopeKey(link: OfficialLinkConfig | null): string {
    if (link?.version !== 'B' || !link.lobby_wallet_club_id) return ''
    const token = game.sessionToken.trim()
    if (!token || game.shouldSyncIdentity(token)) return ''
    return JSON.stringify([link.lobby_wallet_club_id, token])
  }

  async function refresh(link: OfficialLinkConfig | null): Promise<void> {
    const key = scopeKey(link)
    if (!key || !link) return
    if (pending?.key === key) return pending.task
    loadingKey.value = key
    const clubId = link.lobby_wallet_club_id
    const task = (async () => {
      try {
        const response = await getPopularGamesClub({ device_type: getDeviceType(), search: '' }, clubId)
        if (Number(response.code) !== 0 || !response.data || scopeKey(link) !== key) return
        result.value = { key, ...normalizePopularGames(response.data.list ?? response.data.records ?? []) }
      } catch (error) {
        log.warn('fetch official lobby games failed:', error)
      }
    })()
    pending = { key, task }
    try {
      await task
    } finally {
      if (pending?.task === task) {
        pending = undefined
        loadingKey.value = ''
      }
    }
  }

  return { result, loadingKey, scopeKey, refresh }
})
