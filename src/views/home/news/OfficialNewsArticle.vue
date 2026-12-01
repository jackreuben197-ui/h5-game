<script setup lang="ts">
import { computed, onScopeDispose, ref, watch } from 'vue'
import { postMiscArtiCleIdApi, postMiscArtiClenumSetApi } from '@/api/misc'
import { t, toServerLang } from '@/i18n'
import { useGameStore } from '@/stores/game'
import { formatNewsDate, readNewsArticleContent } from '@/features/officialNews/articles'
import { sanitizeArticleHtml } from '@/utils/safeHtml'

const props = defineProps<{ id: number; title?: string; publishedAt?: string }>()
const game = useGameStore()
const loading = ref(false)
const error = ref('')
const content = ref<ReturnType<typeof readNewsArticleContent>>([])
const responseTitle = ref('')
const responseDate = ref('')
const title = computed(() => responseTitle.value || props.title || '')
const publishedAt = computed(() => responseDate.value || props.publishedAt || '')
const renderedContent = computed(() => {
  let hasTitle = false
  let inlineDate = false
  const blocks = content.value.map(block => {
    if (block.type !== 'html') return block
    let value = sanitizeArticleHtml(block.value)
    if (!hasTitle && typeof DOMParser !== 'undefined') {
      const document = new DOMParser().parseFromString(value, 'text/html')
      // CMS / 秀米正文自身已有标题，不再额外重复展示接口标题。
      const heading = Array.from(document.body.querySelectorAll('h1,h2,h3,h4,h5,h6,p'))
        .find(element => element.textContent?.trim())
      if (heading) {
        hasTitle = true
        if (publishedAt.value) {
          const time = document.createElement('time')
          time.className = 'news-date news-published-at'
          time.setAttribute('datetime', publishedAt.value)
          time.textContent = formatNewsDate(publishedAt.value, toServerLang().replace('_', '-'), true)
          heading.after(time)
          value = document.body.innerHTML
          inlineDate = true
        }
      }
    }
    return { ...block, value }
  })
  return { blocks, hasTitle, inlineDate }
})
let generation = 0
let countedVisit = ''

async function load(): Promise<void> {
  const current = ++generation
  loading.value = false
  error.value = ''
  content.value = []
  responseTitle.value = ''
  responseDate.value = ''
  if (!game.sessionToken.trim()) return
  loading.value = true
  const visit = `${game.sessionToken}:${props.id}`
  try {
    const response = await postMiscArtiCleIdApi({ limit: 0, offset: 0 }, { id: props.id })
    if (current !== generation) return
    if (Number(response.code) !== 0) throw new Error(response.message || t('MSG_LoadFail'))
    const article = response.data?.article
    content.value = readNewsArticleContent(article)
    responseDate.value = typeof article?.publish_time === 'string' ? article.publish_time : ''
    responseTitle.value = typeof article?.title === 'string' ? article.title : ''
    if (countedVisit !== visit) {
      countedVisit = visit
      void postMiscArtiClenumSetApi({ id: props.id, read_num: 1, repost_num: 0, like_num: 0 })
        .catch(cause => console.warn('[officialNews] record article read failed:', cause))
    }
  } catch (cause) {
    if (current === generation) error.value = cause instanceof Error ? cause.message : t('MSG_LoadFail')
  } finally {
    if (current === generation) loading.value = false
  }
}

watch(() => [props.id, game.sessionToken, toServerLang()], () => { void load() }, { immediate: true })
onScopeDispose(() => { generation += 1 })
</script>

<template>
  <article class="news-article" :aria-busy="loading">
    <h1 v-if="!loading && !renderedContent.hasTitle && title" class="news-article-title">{{ title }}</h1>
    <time v-if="!loading && publishedAt && !renderedContent.inlineDate" :datetime="publishedAt" class="news-date news-published-at">
      {{ formatNewsDate(publishedAt, toServerLang().replace('_', '-'), true) }}
    </time>
    <div v-if="loading" class="news-status" role="status">
      <van-loading size="24">{{ t('UIChannelC_Loading') }}</van-loading>
    </div>
    <div v-else-if="error" class="news-status" role="alert">
      <p>{{ error }}</p>
      <button type="button" class="news-retry" @click="load">{{ t('UILogin_Load') }}</button>
    </div>
    <div v-else-if="content.length" class="news-article-content">
      <template v-for="(block, index) in renderedContent.blocks" :key="index">
        <!-- 保留 CMS 富文本的结构和排版，同时清除可执行内容。 -->
        <!-- eslint-disable-next-line vue/no-v-html -->
        <div v-if="block.type === 'html'" class="news-rich-html" v-html="block.value"></div>
        <div v-else-if="block.type === 'text'" class="news-rich-text">{{ block.value }}</div>
        <van-image v-else-if="block.type === 'image'" :src="block.value" fit="contain" />
        <video v-else :src="block.value" controls playsinline preload="none"></video>
      </template>
    </div>
    <van-empty v-else :description="t('adaptation10086')" />
  </article>
</template>
