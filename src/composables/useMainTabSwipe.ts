import { computed, nextTick, onBeforeUnmount, onDeactivated, watch, type Ref } from 'vue'
import type MainBottomTab from '@/components/Tabbar/MainBottomTab.vue'
import { loadRouteLocation, useRoute, useRouter } from 'vue-router'

interface PageTab { path: string; label: string }
interface ScrollOffset { path: number[]; tag: string; top: number; left: number }
interface SavedPage { shell: HTMLElement; scrollTop: number; inner: ScrollOffset[] }

function restoreScroll(root: HTMLElement, page: SavedPage | undefined) {
  root.scrollTop = page?.scrollTop ?? 0
  for (const offset of page?.inner ?? []) {
    let node: Element | undefined = root
    for (const index of offset.path) node = node?.children[index]
    if (node instanceof HTMLElement && node.tagName === offset.tag) {
      node.scrollTop = offset.top
      node.scrollLeft = offset.left
    }
  }
}

// A preview is inert markup. Mounting a second RouterView during a drag would start
// the neighbouring page's watchers and API calls even for a cancelled gesture.
export function useMainTabSwipe(
  content: Ref<HTMLElement | null>,
  preview: Ref<HTMLElement | null>,
  menu: Ref<InstanceType<typeof MainBottomTab> | null>,
) {
  const route = useRoute()
  const router = useRouter()
  const tabs = (): readonly PageTab[] => menu.value?.displayedTabs ?? []
  const currentPath = computed(() => {
    const item = menu.value?.displayedTabs.find(tab => tab.key === menu.value?.activeTabKey)
    return item && router.resolve(item.path).path === route.path ? item.path : ''
  })
  const saved = new Map<string, SavedPage>()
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
    content.value?.parentElement?.classList.remove('main-layout--swiping')
    horizontal = settling = false
    offset = 0
    for (const animation of animations) animation.cancel()
    animations.clear()
    content.value?.style.removeProperty('transform')
    content.value?.style.removeProperty('background')
    if (preview.value) {
      preview.value.hidden = true
      preview.value.replaceChildren()
    }
  }
  function clear() { cancel(); saved.clear() }

  function blocked(element: Element) {
    const edit = 'input,textarea,select,[contenteditable=true]'
    if (element.closest(edit + ',[role=slider],.van-swipe,.swiper,.van-tabs__nav,.invite-inputs,[data-no-tab-swipe]') ||
        document.activeElement?.matches(edit)) return true
    for (const dialog of document.querySelectorAll('[aria-modal=true],[role=dialog],.van-overlay,.van-popup,.kp,.van-number-keyboard,[class*="keyboard-mask"],[class*="dialog-mask"]')) {
      if (!dialog.closest('[inert]') && dialog.getClientRects().length && getComputedStyle(dialog).visibility !== 'hidden') return true
    }
    for (let node = element; node && node !== content.value; node = node.parentElement!) {
      if (node.scrollWidth > node.clientWidth + 2 && /auto|scroll/.test(getComputedStyle(node).overflowX)) return true
    }
    return false
  }
  function start(e: TouchEvent) {
    if (e.touches.length !== 1) { cancel(); return }
    if (settling || !content.value || !currentPath.value ||
        !(e.target instanceof Element) || blocked(e.target)) return
    const t = e.touches[0]!
    if (t.clientX < 24 || t.clientX > document.documentElement.clientWidth - 24) return
    gesture = { x: t.clientX, y: t.clientY, time: performance.now(), id: t.identifier, path: currentPath.value }
  }

  function remember(path: string) {
    const node = content.value
    if (!node?.parentElement || !tabs().some(t => t.path === path)) return
    const shell = node.parentElement.cloneNode(false) as HTMLElement
    shell.classList.remove('main-layout--swiping')
    shell.removeAttribute('id')
    const copy = node.cloneNode(true) as HTMLElement
    copy.style.removeProperty('transform')
    copy.style.removeProperty('background')
    copy.querySelectorAll('iframe,video,audio,script,input,textarea,select,canvas,[role=dialog],.van-overlay,.van-popup').forEach(el => el.remove())
    copy.querySelectorAll('[id]').forEach(el => el.removeAttribute('id'))
    shell.append(copy)
    const inner: ScrollOffset[] = []
    for (const el of node.querySelectorAll<HTMLElement>('*')) {
      if (!el.scrollTop && !el.scrollLeft) continue
      const indices: number[] = []
      for (let child = el; child !== node; child = child.parentElement!) {
        indices.unshift(Array.prototype.indexOf.call(child.parentElement!.children, child))
      }
      inner.push({ path: indices, tag: el.tagName, top: el.scrollTop, left: el.scrollLeft })
    }
    saved.set(path, { shell, scrollTop: node.scrollTop, inner })
  }

  function show(tab: PageTab | undefined) {
    const host = preview.value!
    host.replaceChildren()
    host.hidden = !tab
    if (!tab) return
    const page = saved.get(tab.path)
    if (page) {
      host.append(page.shell)
      const scroller = page.shell.firstElementChild as HTMLElement
      restoreScroll(scroller, page)
    } else {
      const title = document.createElement('div')
      title.className = 'main-swipe-label'
      title.textContent = tab.label
      host.append(title)
      // Resolve the chunk only. Route guards and component setup run on commit.
      void loadRouteLocation(router.resolve(tab.path)).catch(() => {})
    }
  }

  function move(e: TouchEvent) {
    const g = gesture, node = content.value, host = preview.value
    if (!g || !node || !host || settling) return
    const t = e.touches[0]
    if (e.touches.length !== 1 || !t || t.identifier !== g.id || !e.cancelable) { cancel(); return }
    const dx = t.clientX - g.x, dy = t.clientY - g.y
    if (!horizontal) {
      if (Math.max(Math.abs(dx), Math.abs(dy)) < 9) return
      if (Math.abs(dx) < Math.abs(dy) * 1.35) { cancel(); return }
      horizontal = true
      node.parentElement?.classList.add('main-layout--swiping')
      const bg = getComputedStyle(node.parentElement!)
      host.style.backgroundColor = bg.backgroundColor
      host.style.backgroundImage = bg.backgroundImage
      const own = getComputedStyle(node)
      if (own.backgroundColor === 'rgba(0, 0, 0, 0)' && own.backgroundImage === 'none') {
        node.style.background = bg.background
      }
    }
    e.preventDefault()
    const items = tabs(), index = items.findIndex(t => t.path === g.path)
    if (index < 0) { cancel(); return }
    const direction = dx < 0 ? 1 : -1
    const next = items[index + direction]
    if (next?.path !== target?.path) { target = next; show(next) }
    const w = node.clientWidth
    offset = next ? Math.max(-w, Math.min(w, dx)) : Math.sign(dx) * Math.min(42, Math.abs(dx) * .18)
    node.style.transform = translate(offset)
    host.style.transform = translate(offset + direction * w)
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
    const g = gesture, node = content.value, host = preview.value
    if (!g || !node || !host || settling) return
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
      await Promise.all([slide(node, offset, dest), ...(target ? [slide(host, offset + shift, commit ? 0 : shift)] : [])])
      if (generation !== token || !commit || currentPath.value !== g.path) return
      const item = menu.value?.displayedTabs.find(tab => tab.path === target?.path)
      if (!item || !menu.value) return
      arriving = item.path
      await menu.value.navigate(item)
      await nextTick()
      if (generation === token && currentPath.value === arriving) restoreScroll(node, saved.get(arriving))
    } finally { if (generation === token) cancel() }
  }
  function guardClick(e: MouseEvent) {
    if (performance.now() < blockClickUntil && e.detail > 0) { e.preventDefault(); e.stopImmediatePropagation() }
  }
  watch(() => JSON.stringify([menu.value?.channelClubId, tabs().map(t => t.path)]), clear, { flush: 'sync' })
  watch(currentPath, async (path, old) => {
    if (!tabs().length) return
    if (!('ontouchstart' in window) && !navigator.maxTouchPoints) return
    remember(old)
    if (arriving && path === arriving) return
    cancel()
    const token = generation
    await nextTick()
    if (generation === token && content.value && tabs().some(t => t.path === path) && tabs().some(t => t.path === old)) {
      restoreScroll(content.value, saved.get(path))
    }
  }, { flush: 'sync' })
  onDeactivated(clear)
  onBeforeUnmount(clear)
  return { start, move, end, cancel, clear, guardClick }
}

