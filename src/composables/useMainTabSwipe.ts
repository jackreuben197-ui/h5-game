import { nextTick, onBeforeUnmount, onDeactivated, watch, type Ref } from 'vue'
import type MainBottomTab from '@/components/Tabbar/MainBottomTab.vue'

interface PageTab { path: string; label: string }
export function useMainTabSwipe(
  deck: Ref<HTMLElement | null>,
  menu: Ref<InstanceType<typeof MainBottomTab> | null>,
  currentPath: Readonly<Ref<string>>,
) {
  const tabs = (): readonly PageTab[] => menu.value?.displayedTabs ?? []
  function pane(path: string) {
    return Array.from(deck.value?.children ?? []).find(
      (el): el is HTMLElement => el instanceof HTMLElement && el.dataset.tabPane === path,
    )
  }
  let source: HTMLElement | undefined
  let neighbor: HTMLElement | undefined
  let gesture: { x: number; y: number; time: number; id: number; path: string } | undefined
  let offset = 0
  let target: PageTab | undefined
  let horizontal = false
  let settling = false
  let arriving = ''
  let generation = 0
  let blockClickUntil = 0
  const animations = new Set<Animation>()
  const translate = (x: number) => `translate3d(${x}px,0,0)`

  function cancel() {
    generation++
    gesture = undefined
    target = undefined
    arriving = ''

    horizontal = settling = false
    offset = 0
    for (const animation of animations) animation.cancel()
    animations.clear()
    source?.style.removeProperty('transform')
    neighbor?.style.removeProperty('transform')
    neighbor?.classList.remove('swipe-neighbor')
    source = neighbor = undefined
  }
  const clear = cancel

  function blocked(element: Element) {
    const edit = 'input,textarea,select,[contenteditable=true]'
    if (element.closest(edit + ',[role=slider],.van-swipe,.swiper,.van-tabs__nav,.invite-inputs,[data-no-tab-swipe],[data-banner-swipe],[data-swipe-lock]') ||
        document.activeElement?.matches(edit)) return true
    for (const dialog of document.querySelectorAll('[aria-modal=true],[role=dialog],.van-overlay,.van-popup,.kp,.van-number-keyboard,[class*="keyboard-mask"],[class*="dialog-mask"]')) {
      if (!dialog.matches('.van-toast') && !dialog.closest('[inert]') && dialog.getClientRects().length && getComputedStyle(dialog).visibility !== 'hidden') return true
    }
    for (let node = element; node && node !== deck.value; node = node.parentElement!) {
      if (node.scrollWidth > node.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true
    }
    return false
  }
  function start(e: TouchEvent) {
    if (e.touches.length !== 1) { cancel(); return }
    if (settling || !deck.value || !currentPath.value ||
        !(e.target instanceof Element) || !e.target.closest('[data-tab-pane]') || blocked(e.target)) return
    const t = e.touches[0]!
    if (t.clientX < 24 || t.clientX > document.documentElement.clientWidth - 24) return
    source = pane(currentPath.value)
    gesture = { x: t.clientX, y: t.clientY, time: performance.now(), id: t.identifier, path: currentPath.value }
  }

  function move(e: TouchEvent) {
    const g = gesture, node = source
    if (!g || !node || settling) return
    const t = e.touches[0]
    if (e.touches.length !== 1 || !t || t.identifier !== g.id || !e.cancelable) { cancel(); return }
    const dx = t.clientX - g.x, dy = t.clientY - g.y
    if (!horizontal) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 9) return
      if (Math.abs(dx) < Math.abs(dy) * 1.35) { cancel(); return }
      horizontal = true
    }
    e.preventDefault()
    const items = tabs(), index = items.findIndex(t => t.path === g.path)
    if (index < 0) { cancel(); return }
    const direction = dx < 0 ? 1 : -1
    const next = items[index + direction]
    if (next?.path !== target?.path || !neighbor) {
      neighbor?.style.removeProperty('transform')
      neighbor?.classList.remove('swipe-neighbor')
      target = next
      neighbor = next && pane(next.path)
      neighbor?.classList.add('swipe-neighbor')
    }
    const w = node.clientWidth
    offset = next ? Math.max(-w, Math.min(w, dx)) : Math.sign(dx) * Math.min(42, Math.abs(dx) * .18)
    if (neighbor || !next) node.style.transform = translate(offset)
    if (neighbor) neighbor.style.transform = translate(offset + direction * w)
  }

  async function slide(node: HTMLElement, from: number, to: number) {
    node.style.transform = translate(to)
    if (matchMedia('(prefers-reduced-motion: reduce)').matches || !node.animate) return
    const animation = node.animate([{ transform: translate(from) }, { transform: translate(to) }], {
      duration: 190, easing: 'cubic-bezier(.2,.7,.2,1)',
    })
    animations.add(animation)
    try { await animation.finished } catch { /* external navigation or cancellation */ }
    finally { animations.delete(animation) }
  }
  async function end(e: TouchEvent) {
    const g = gesture, node = source
    if (!g || !node || settling) return
    if (!horizontal) { cancel(); return }
    if (e.cancelable) e.preventDefault()
    blockClickUntil = performance.now() + 400
    settling = true
    const token = generation
    const w = node.clientWidth, distance = Math.abs(offset)
    const commit = target && (distance >= w * .25 || (distance >= 30 && distance / Math.max(1, performance.now() - g.time) >= .5))
    const dest = commit ? Math.sign(offset) * w : 0
    const shift = offset < 0 ? w : -w
    try {
      if (neighbor || !target) await Promise.all([
        slide(node, offset, dest),
        ...(neighbor ? [slide(neighbor, offset + shift, commit ? 0 : shift)] : []),
      ])
      if (generation !== token || !commit || currentPath.value !== g.path) return
      const item = menu.value?.displayedTabs.find(tab => tab.path === target?.path)
      if (!item || !menu.value) return
      arriving = item.path
      await menu.value.navigate(item)
      await nextTick()
    } finally { if (generation === token) cancel() }
  }
  function guardClick(e: MouseEvent) {
    if (performance.now() < blockClickUntil && e.detail > 0) { e.preventDefault(); e.stopImmediatePropagation() }
  }
  watch(() => JSON.stringify([menu.value?.channelClubId, tabs().map(t => t.path)]), clear, { flush: 'sync' })
  watch(currentPath, path => { if (!arriving || path !== arriving) cancel() }, { flush: 'sync' })
  onDeactivated(clear)
  onBeforeUnmount(clear)
  return { start, move, end, cancel, clear, guardClick }
}

