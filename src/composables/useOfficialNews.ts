import { onScopeDispose, ref, watch } from 'vue'
import { postMiscArtiClePushListApi } from '@/api/misc'
import { t, toServerLang } from '@/i18n'
import { useGameStore } from '@/stores/game'
import { mergeNewsGroups, readNewsPage, type NewsGroup } from '@/features/officialNews/articles'
import { USER_STORE_OFFICIAL_NEWS } from '@/utils/indexedDB'
import { toPlain, userCache } from '@/utils/userCache'

const PAGE_SIZE = 20

interface CachedNews {
  groups: NewsGroup[]
  offset: number
  finished: boolean
}

// 内存缓存保证同一会话切页时同步出卡片；IndexedDB 用于同账号重新打开应用。
const runtimeNews = new Map<string, CachedNews>()

export function useOfficialNews() {
  const game = useGameStore()
  const groups = ref<NewsGroup[]>([])
  const loading = ref(false)
  const refreshing = ref(false)
  const revalidating = ref(false)
  const finished = ref(false)
  const error = ref('')
  let offset = 0
  let generation = 0
  let hydrating = false
  let failedPage: { offset: number; limit: number } | undefined

  const scopeKey = () => JSON.stringify([game.sessionToken.trim(), game.loginUserId, toServerLang()])

  function restore(cached: CachedNews): void {
    groups.value = cached.groups
    offset = cached.offset
    finished.value = cached.finished
  }

  async function loadPage(pageOffset: number, limit = PAGE_SIZE, silent = false): Promise<void> {
    if (!game.sessionToken.trim()) return
    const current = generation
    const key = scopeKey()
    const userId = game.loginUserId
    const lang = toServerLang()
    const isCurrent = () => current === generation && key === scopeKey()
    loading.value = !silent
    revalidating.value = silent
    failedPage = undefined
    error.value = ''
    try {
      const response = await postMiscArtiClePushListApi({
        types: [1],
        lang,
        limit,
        offset: pageOffset,
      })
      if (!isCurrent()) return
      if (Number(response.code) !== 0) throw new Error(response.message || t('MSG_LoadFail'))
      const page = readNewsPage(response.data ?? {}, pageOffset, limit)
      groups.value = mergeNewsGroups(pageOffset === 0 ? [] : groups.value, page.groups)
      offset = page.nextOffset
      finished.value = page.finished
      const cached = toPlain({ groups: groups.value, offset, finished: finished.value })
      runtimeNews.delete(key)
      runtimeNews.set(key, cached)
      // 只保留最近的账号/语言，避免切换会话后内存缓存无限增长。
      if (runtimeNews.size > 8) runtimeNews.delete(runtimeNews.keys().next().value!)
      void userCache(userId).put(USER_STORE_OFFICIAL_NEWS, lang, cached)
    } catch (cause) {
      if (isCurrent() && !silent) {
        error.value = cause instanceof Error ? cause.message : t('MSG_LoadFail')
        failedPage = { offset: pageOffset, limit }
      }
    } finally {
      if (isCurrent()) {
        loading.value = false
        refreshing.value = false
        revalidating.value = false
      }
    }
  }

  function loadMore(): Promise<void> {
    if (hydrating || loading.value || revalidating.value || (finished.value && !failedPage))
      return Promise.resolve()
    return loadPage(failedPage?.offset ?? offset, failedPage?.limit ?? PAGE_SIZE)
  }

  async function initialize(): Promise<void> {
    generation += 1
    const current = generation
    const key = scopeKey()
    const userId = game.loginUserId
    const lang = toServerLang()
    offset = 0
    loading.value = false
    refreshing.value = false
    revalidating.value = false
    finished.value = false
    error.value = ''
    failedPage = undefined
    hydrating = false
    const memory = runtimeNews.get(key)
    groups.value = []
    if (!game.sessionToken.trim()) return
    if (memory) restore(memory)
    else if (userId) {
      hydrating = true
      loading.value = true
      const cached = await userCache(userId).get<CachedNews>(USER_STORE_OFFICIAL_NEWS, lang)
      if (current !== generation || key !== scopeKey()) return
      hydrating = false
      if (cached && Array.isArray(cached.groups) && Number.isSafeInteger(cached.offset) &&
        cached.offset >= 0 && typeof cached.finished === 'boolean') restore(cached)
    }
    // 覆盖已缓存的整个分页范围，避免后台更新第一页时截断已加载的卡片。
    await loadPage(0, Math.max(PAGE_SIZE, offset), !!memory || offset > 0 || finished.value)
  }

  function refresh(): Promise<void> {
    generation += 1
    hydrating = false
    refreshing.value = !!game.sessionToken.trim()
    // 成功后才替换列表和分页；刷新失败仍能继续浏览和重试。
    return loadPage(0)
  }

  watch(
    () => [game.sessionToken, game.loginUserId, toServerLang()],
    () => {
      void initialize()
    },
    { immediate: true },
  )
  onScopeDispose(() => {
    generation += 1
  })

  return { groups, loading, refreshing, revalidating, finished, error, loadMore, refresh }
}
