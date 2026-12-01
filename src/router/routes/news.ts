import type { RouteRecordRaw } from 'vue-router'

export const officialNewsRoute: RouteRecordRaw = {
  path: '/official/news/:id(\\d+)?',
  name: 'official-b-news',
  component: () => import('@/views/home/news/OfficialNewsView.vue'),
  meta: { requiresAuth: true, guestPreview: true, tabKey: 'home', desktopLayout: 'content' },
}
