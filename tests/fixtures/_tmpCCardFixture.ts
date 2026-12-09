// Temporary screenshot fixture (not committed): channel C table cards, mocked rooms.
import { createApp, h } from 'vue'
import { setActivePinia } from 'pinia'
import 'vant/lib/index.css'
import '@/styles/main.scss'
import { pinia } from '@/stores/pinia'
import { setLocale } from '@/i18n'

document.documentElement.dataset.theme = new URLSearchParams(location.search).get('theme') || 'light'
document.documentElement.style.fontSize = `${innerWidth / 10}px`
setActivePinia(pinia)
setLocale('cn')
const { default: Card } = await import('@/components/ChannelC/ChannelCPokerCard.vue')
const now = Date.now()
const rooms = [
  { room_id: 1, room_name: '测试GPS和IP-11', sb: 1000, bb: 2000, seat_count: 8, game_type: 0, poker_type: 0, min_rate: 0, room_time: 7200, start_time: 0 },
  { room_id: 2, room_name: '测试GPS和IP-12', sb: 500, bb: 1000, seat_count: 8, game_type: 0, poker_type: 0, min_rate: 100, room_time: 7200, start_time: 0 },
] as any[]
const app = createApp({ render: () => h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:.2rem;padding:.2rem;background:var(--c-bg, #eef7f5);min-height:100vh;align-items:start' }, rooms.map(room => h(Card, { room, now }))) })
app.use(pinia)
app.directive('fit-text', {})
app.mount('#app')
