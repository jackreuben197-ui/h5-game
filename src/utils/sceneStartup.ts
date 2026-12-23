import { logSceneScript, logTableEvent } from './tableDiagnostics'

// Page lifetime only. Stage 1 stylesheet group, 2 JS import, 3 configuration,
// 4 mount, 5 mounted. Handshake can finish synchronously inside mount.
let stage = 0, since = 0, started = 0, failure = 0
let buildHigh = 0, buildLow = 0
let scripts: string[] = []

// A 200 entry can still fail to import a chunk. Export only names from this
// release's manifest, never error text, stack frames, URLs or response bodies.
function traceScripts(resource: string, error: unknown) {
  if (!resource || !scripts.length) return
  try {
    const base = new URL('.', resource).href
    const message = error instanceof Error ? error.message.slice(0, 2048) : ''
    const stack = error instanceof Error ? error.stack?.slice(0, 4096) : ''
    const entries = new Map<string, PerformanceResourceTiming>()
    for (const item of performance.getEntriesByType('resource')) {
      if (item.name.startsWith(base)) entries.set(item.name.split(/[?#]/, 1)[0], item as PerformanceResourceTiming)
    }
    const results = []
    for (const file of scripts) {
      const url = base + file
      const timing = entries.get(url)
      const status = timing?.responseStatus ?? -1
      const source = resource === url ? 1 : message.includes(file) ? 2 :
        status >= 400 || status === 0 ? 3 : stack?.includes(file) ? 4 : timing ? 5 : 0
      if (source) results.push({ file, source, status, timing })
    }
    for (const { file, source, status, timing } of results.sort((a, b) => a.source - b.source).slice(0, 4)) {
      logSceneScript(file, source, status, Math.round(timing?.duration ?? -1),
        timing?.transferSize ?? -1, timing?.decodedBodySize ?? -1, failure)
    }
  } catch { /* Resource timing and error fields are optional. */ }
}
const now = () => Math.round(performance.now())
const environment = () => Number(!navigator.onLine) | (Number(document.hidden) << 1)
const flags = () => environment() | (Number(window.__CC_READY__ === true) << 2)
  | (Number(!!window.CocosBridge) << 3) | (Number(!!window.H5Bridge) << 4)

export const sceneStartup = {
  begin(build: string, sheets: number, manifest: string[] = []) {
    try {
      started = since = now()
      stage = 1
      failure = 0
      scripts = manifest
      // Keep the full 64-bit release ID without rounding it to a JS Number.
      buildHigh = parseInt(build.slice(0, 8), 16) || 0
      buildLow = parseInt(build.slice(8), 16) || 0
      logTableEvent('scene.start', buildHigh, buildLow, sheets, started, environment())
    } catch { /* Never hold up loading. */ }
  },
  step(next: 2 | 3 | 4 | 5) {
    try {
      const at = now()
      const duration = at - since
      stage = next
      since = at
      logTableEvent('scene.step', next, duration, at - started, flags())
    } catch { /* Optional diagnostics. */ }
  },
  fail(error: unknown, resource = '', sheet = -1) {
    if (!stage || stage === 5 || failure) return
    try {
      const at = now()
      const names = ['TypeError', 'SyntaxError', 'NetworkError', 'SecurityError', 'AbortError', 'ReferenceError']
      failure = stage === 1 ? 1 : error instanceof Error ? names.indexOf(error.name) + 3 : 2
      let status = 0
      try {
        const entries = resource ? performance.getEntriesByName(resource, 'resource') : []
        const entry = entries[entries.length - 1] as PerformanceResourceTiming | undefined
        status = entry?.responseStatus || 0
      } catch { /* Resource timing can be unavailable on iOS. */ }
      if (stage === 2) traceScripts(resource, error)
      logTableEvent('scene.failed', stage, failure, at - since, at - started, sheet, status, flags(), buildHigh, buildLow)
    } catch { /* Keep the original startup error. */ }
  },
  bridge(point: 0 | 1 | 2, readyAt: number) {
    try {
      logTableEvent('scene.bridge', point, readyAt ? Math.max(0, Date.now() - readyAt) : -1,
        stage, stage ? now() - started : -1, flags())
    } catch { /* Never block acknowledgements. */ }
  },
  blocked(kind: 1 | 2, elapsed: number, dialog: boolean) {
    try {
      logTableEvent('scene.blocked', kind, Number(dialog), elapsed, stage, stage ? now() - since : -1,
        failure, flags(), buildHigh, buildLow)
    } catch { /* Keep the original prompt and refresh behavior. */ }
  },
}
