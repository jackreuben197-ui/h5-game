import { ref, watch } from 'vue'
import type { Router } from 'vue-router'

let firstPaintPromise: Promise<void> | null = null
const homeMounted = ref(false)

/**
 * 等待 Vue 首屏至少完成一次绘制。
 *
 * cocos-h5-entry 会在双 RAF 后派发 h5:first-paint；超时兜底用于隐藏 WebView，
 * 这类环境的 requestAnimationFrame 可能会被系统暂停。
 */
export function waitForH5FirstPaint(): Promise<void> {
  if (typeof window === 'undefined' || window.__H5_FIRST_PAINT_DONE__) {
    return Promise.resolve()
  }
  if (firstPaintPromise) {
    return firstPaintPromise
  }

  firstPaintPromise = new Promise<void>((resolve) => {
    let settled = false
    const done = (): void => {
      if (settled) return
      settled = true
      window.clearTimeout(fallbackTimer)
      window.removeEventListener('h5:first-paint', done)
      resolve()
    }
    const fallbackTimer = window.setTimeout(done, 1200)
    window.addEventListener('h5:first-paint', done, { once: true })
  })

  return firstPaintPromise
}

export function markH5HomeMounted(): void {
  homeMounted.value = true
}

/** 等待首个路由实际绘制。首页的渠道版本可能在路由就绪后才挂载。 */
export async function waitForH5RoutePaint(router: Router): Promise<void> {
  await router.isReady()
  const screenMounted = () => router.currentRoute.value.name !== 'lobby' || homeMounted.value
  if (!screenMounted()) {
    await new Promise<void>((resolve) => {
      const stop = watch(screenMounted, (mounted) => {
        if (!mounted) return
        stop()
        resolve()
      }, { flush: 'post' })
    })
  }

  await new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => window.requestAnimationFrame(() => resolve()))
  })
}
