import { onScopeDispose, ref, watch } from 'vue'
import { postMiscArtiClePushListApi } from '@/api/misc'
import { t, toServerLang } from '@/i18n'
import { useGameStore } from '@/stores/game'
import { mergeNewsGroups, readNewsPage, type NewsGroup } from '@/features/officialNews/articles'

const PAGE_SIZE = 20

export function useOfficialNews() {
  const game = useGameStore()
  const groups = ref<NewsGroup[]>([])
  const loading = ref(false)
  const refreshing = ref(false)
  const finished = ref(false)
  const error = ref('')
  let offset = 0
  let generation = 0

  async function loadMore(): Promise<void> {
    if (loading.value || finished.value || !game.sessionToken.trim()) return
    const current = generation
    const pageOffset = offset
    loading.value = true
    error.value = ''
    try {
      const response = await postMiscArtiClePushListApi({
        types: [1],
        lang: toServerLang(),
        limit: PAGE_SIZE,
        offset: pageOffset,
      })
      if (current !== generation) return
      if (Number(response.code) !== 0) throw new Error(response.message || t('MSG_LoadFail'))
      const page = readNewsPage(response.data ?? {}, pageOffset, PAGE_SIZE)
      groups.value = mergeNewsGroups(pageOffset === 0 ? [] : groups.value, page.groups)
      offset = page.nextOffset
      finished.value = page.finished
    } catch (cause) {
      if (current === generation)
        error.value = cause instanceof Error ? cause.message : t('MSG_LoadFail')
    } finally {
      if (current === generation) {
        loading.value = false
        refreshing.value = false
      }
    }
  }

  function reset(clear: boolean): Promise<void> {
    generation += 1
    offset = 0
    loading.value = false
    refreshing.value = !clear && !!game.sessionToken.trim()
    finished.value = false
    error.value = ''
    if (clear) groups.value = []
    return loadMore()
  }

  watch(
    () => [game.sessionToken, toServerLang()],
    () => {
      void reset(true)
    },
    { immediate: true },
  )
  onScopeDispose(() => {
    generation += 1
  })

  return { groups, loading, refreshing, finished, error, loadMore, refresh: () => reset(false) }
}
