import { ref, watch } from 'vue'
import { isStandaloneDisplay } from '@/utils/environment'
import { isIosNativeSafari } from '@/utils/iosWebClip'

const attribute = 'data-zone-document-scroll'
const activeSelector = `html[${attribute}]:not([data-cocos-active='1'], [data-tg-mini-app='1'], [data-partner-container='webview'], [data-partner-container='pwa'])`

export function syncZoneDocumentScroll(enabled: boolean): void {
  const isIPhoneSafariTab =
    enabled &&
    /iPhone/.test(navigator.userAgent) &&
    isIosNativeSafari() &&
    !isStandaloneDisplay() &&
    window.top === window.self

  document.documentElement.toggleAttribute(attribute, isIPhoneSafariTab)
}

export function getZoneDocumentScroller(): Element | null {
  return document.documentElement.matches(activeSelector) ? document.scrollingElement : null
}

export function useZoneStickyHeader() {
  const header = ref<HTMLElement | null>(null)

  watch(header, (element, _, onCleanup) => {
    const stage = element?.parentElement
    if (!element || !stage || !getZoneDocumentScroller()) return

    const measure = () => {
      stage.style.setProperty('--zone-header-height', `${element.getBoundingClientRect().height}px`)
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    onCleanup(() => observer.disconnect())
  })

  return header
}
