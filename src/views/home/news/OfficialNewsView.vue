<script setup lang="ts">
import { computed } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import HeaderBack from '@/components/HeaderBack/HeaderBack.vue'
import OfficialNewsArticle from './OfficialNewsArticle.vue'
import { useOfficialNews } from '@/composables/useOfficialNews'
import { formatNewsDate, type NewsArticle, type NewsGroup } from '@/features/officialNews/articles'
import { t, toServerLang } from '@/i18n'
import mainBgUrl from '@/assets/images/main_bg.webp'
import mainBgLightUrl from '@/assets/images/main_bg_light.webp'

const route = useRoute()
const router = useRouter()
const news = useOfficialNews()
const { groups, loading, refreshing, revalidating, finished, error } = news
const articleId = computed(() => Number(route.params.id) || 0)
const selectedGroup = computed(() => groups.value.find(group =>
  [group.main, ...group.children].some(article => article.id === articleId.value)))
const selectedArticle = computed(() => selectedGroup.value &&
  [selectedGroup.value.main, ...selectedGroup.value.children].find(article => article.id === articleId.value))
const articleMetadata = computed(() => {
  const saved = router.options.history.state.newsArticle as { id?: number; title?: string; publishedAt?: string } | undefined
  if (selectedArticle.value) return { title: selectedArticle.value.title, publishedAt: selectedGroup.value?.publishedAt }
  return saved?.id === articleId.value ? saved : undefined
})
const backgroundStyle = {
  '--news-bg-dark': `url(${mainBgUrl})`,
  '--news-bg-light': `url(${mainBgLightUrl})`,
}

function openArticle(article: NewsArticle): void {
  const group = groups.value.find(item => [item.main, ...item.children].some(item => item.id === article.id))
  void router.push({
    name: 'official-b-news', params: { id: article.id }, query: route.query,
    state: { newsArticle: { id: article.id, title: article.title, publishedAt: group?.publishedAt || '' } },
  })
}

function goBack(): void {
  if (articleId.value) {
    // 直接打开详情的深链也能回到资讯列表；从列表打开时使用历史返回保留列表状态。
    const back = router.options.history.state.back
    if (typeof back === 'string' && back.split('?')[0] === '/official/news') router.back()
    else void router.replace({ name: 'official-b-news', params: {}, query: route.query })
  } else {
    void router.push('/home')
  }
}

function dateLabel(group: NewsGroup): string {
  return formatNewsDate(group.publishedAt, toServerLang().replace('_', '-'))
}
</script>

<template>
  <section
    class="official-news-page"
    :class="{ 'official-news-page--detail': articleId, 'official-news-page--list': !articleId }"
    :style="backgroundStyle"
  >
    <div class="news-stage">
      <HeaderBack :title="t(articleId ? 'UIOfficialB_NewsDetail' : 'UIOfficialB_News')" @back="goBack" />
      <div v-show="!articleId" class="news-list-scroll">
        <van-pull-refresh v-model="refreshing" @refresh="news.refresh">
          <van-list
            :loading="loading"
            :finished="finished"
            :disabled="!!articleId || refreshing || revalidating"
            :error="!!error"
            :error-text="error"
            :loading-text="t('UIChannelC_Loading')"
            :finished-text="groups.length ? t('adaptation10090') : ''"
            @load="news.loadMore"
          >
            <article v-for="group in groups" :key="group.key" class="news-card news-group">
              <time v-if="group.publishedAt" :datetime="group.publishedAt" class="news-date">{{ dateLabel(group) }}</time>
              <button class="news-main" type="button" @click="openArticle(group.main)">
                <van-image class="news-main-cover" :src="group.main.cover" :show-loading="false" fit="cover" radius="0.24rem" />
                <span class="news-main-title">{{ group.main.title }}</span>
              </button>
              <button
                v-for="article in group.children"
                :key="article.id"
                class="news-child"
                type="button"
                @click="openArticle(article)"
              >
                <van-image class="news-child-cover" :src="article.cover" :show-loading="false" fit="cover" radius="0.16rem" />
                <span>{{ article.title }}</span>
              </button>
            </article>
            <van-empty v-if="!groups.length && !loading && !error && finished" :description="t('adaptation10086')" />
          </van-list>
          <div v-if="error" class="news-status" role="alert">
            <button type="button" class="news-retry" @click="news.loadMore">{{ t('UILogin_Load') }}</button>
          </div>
        </van-pull-refresh>
      </div>
      <div v-if="articleId" class="news-detail-scroll">
        <OfficialNewsArticle
          :id="articleId"
          :title="articleMetadata?.title"
          :published-at="articleMetadata?.publishedAt"
        />
      </div>
    </div>
  </section>
</template>

<style lang="scss" scoped>
@use '@/styles/mixins' as *;

.official-news-page {
  --news-card-bg: rgba(27, 28, 51, 0.55);
  --news-card-border: rgba(255, 255, 255, 0.13);
  --news-date-color: rgba(255, 255, 255, 0.72);
  --news-divider: rgba(255, 255, 255, 0.13);
  --van-empty-description-color: #fff;
  height: calc(var(--app-full-height, 100dvh) - var(--app-route-safe-area-top, 0px));
  color: var(--c-text);
  background: var(--news-bg-dark) center / cover no-repeat;

  @include theme-light-own {
    --news-card-bg: #fff;
    --news-card-border: #dce3ec;
    --news-date-color: #4c6c85;
    --news-divider: #e3e6ed;
    --van-empty-description-color: var(--van-text-color-2);
    color: #152a3c;
    background: radial-gradient(ellipse at 0 0, #dceeff 0, transparent 65%), #f3f4f6;

    :deep(.back-trigger),
    :deep(.back-icon) {
      color: #000;
    }

    :deep(.page-back-header .title) {
      text-shadow: none;
    }
  }
}

.news-stage {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 0;
}

:deep(.page-back-header) {
  flex: 0 0 auto;
}

.official-news-page--list :deep(.page-back-header) {
  min-height: 1.6rem;
  padding: calc(var(--app-content-safe-area-top, env(safe-area-inset-top)) + 0.4rem) 0.4rem 0.48rem;
}

.official-news-page--list :deep(.back-trigger) { gap: 0.4rem; padding: 0 0.16rem; }
.official-news-page--list :deep(.page-back-header .title) { font-size: 0.6rem; font-weight: 600; text-shadow: none; }

.official-news-page--detail {
  --news-article-text-color: #fff;
  color: var(--news-article-text-color);

  :deep(.page-back-header) {
    padding-inline: var(--app-side-padding);
  }

  @include theme-light-own {
    --news-article-text-color: #000;
    background-image: var(--news-bg-light);
  }
}

.news-list-scroll, .news-detail-scroll {
  flex: 1;
  min-height: 0;
  overflow-x: hidden;
  overflow-y: auto;
  overscroll-behavior-y: contain;
  padding: 0 0.3077rem calc(env(safe-area-inset-bottom) + 0.4rem);
}

.news-detail-scroll {
  padding-inline: 0.4267rem;
}

:deep(.van-pull-refresh), :deep(.van-pull-refresh__track) { min-height: 100%; }
.news-card { border: 1px solid var(--news-card-border); border-radius: var(--radius-card); background: var(--news-card-bg); }
.news-group { padding: 0.24rem 0.3333rem 0.1467rem; margin-bottom: 0.2667rem; }
.news-date, :deep(.news-date) { display: block; color: var(--news-date-color); font-size: 0.32rem; font-weight: 600; line-height: 0.48rem; }
.news-main, .news-child { display: flex; align-items: center; width: 100%; min-width: 0; padding: 0; border: 0; color: inherit; background: transparent; text-align: left; cursor: pointer; }
.news-main { gap: 0.32rem; min-height: 2.3077rem; padding: 0.2667rem 0; }
.news-main-cover { flex: 0 0 2.359rem; width: 2.359rem; height: 1.7949rem; overflow: hidden; }
.news-main-title { font-size: 0.4rem; font-weight: 600; line-height: 1.5; }
.news-child { min-height: 1.1733rem; gap: 0.24rem; padding: 0.1867rem 0; border-top: 1px solid var(--news-divider); font-size: 0.3467rem; line-height: 1.5; }
.news-child-cover { flex: 0 0 0.96rem; width: 0.96rem; height: 0.8rem; overflow: hidden; }
.news-main-title, .news-child > span { min-width: 0; overflow-wrap: anywhere; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
.news-main:focus-visible, .news-child:focus-visible { outline: 2px solid var(--c-brand); outline-offset: 2px; border-radius: 0.16rem; }
.news-status, :deep(.news-status) { padding: 0.48rem 0.32rem; text-align: center; color: var(--news-date-color); }
.news-retry, :deep(.news-retry) { border: 1px solid var(--c-border); border-radius: var(--radius-input); padding: 0.2rem 0.48rem; background: var(--c-surface); color: var(--c-text); cursor: pointer; }
:deep(.news-article-content) { margin-top: 1em; font-size: 16px; overflow-wrap: anywhere; }
:deep(.news-article-title) { margin: 0 0 0.24rem; font-size: 0.5333rem; line-height: 1.5; overflow-wrap: anywhere; }
:deep(.news-published-at) { margin: 0.16rem 0 0.4rem; text-align: left; font-weight: 400; }
:deep(.news-rich-text) { white-space: pre-wrap; user-select: text; }
:deep(.news-rich-html) { white-space: normal; user-select: text; }
:deep(.news-rich-html img) { display: inline-block; vertical-align: middle; }
:deep(.news-rich-html table) { max-width: 100%; border-collapse: collapse; }
:deep(.news-rich-html th), :deep(.news-rich-html td) { padding: 3px 5px; border: 1px solid var(--c-border); }
:deep(.news-article-content img), :deep(.news-article-content video) { max-width: 100%; height: auto; }
:deep(.news-article-content > .van-image), :deep(.news-article-content > video) { display: block; margin-block: 0.32rem; }
:deep(.news-article-content a) { color: var(--c-brand); text-decoration: underline; }
</style>
