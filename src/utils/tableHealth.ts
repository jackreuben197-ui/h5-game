import { logTableEvent } from './tableDiagnostics'

function age(now: number, at: number) {
  return at ? Math.min(172800000, Math.max(0, Math.round(now - at))) : 0
}

// The WebSocket proxy handles packets synchronously, except for Blob conversion.
// Keep aggregate timing and actual in-flight counts only, never payloads or codes.
export const traffic = {
  last: 0, waiting: 0, received: 0, pending: 0, peak: 0, waitMs: 0, workMs: 0,
  reset() {
    this.last = this.waiting = this.received = this.waitMs = this.workMs = 0
    this.peak = this.pending
  },
  arrive(stamp: number) {
    this.last = performance.now()
    this.received++
    if (stamp > 0 && stamp <= this.last) this.waitMs = Math.max(this.waitMs, age(this.last, stamp))
  },
  dispatch(start: number) {
    const ms = age(performance.now(), start)
    this.workMs = Math.max(this.workMs, ms)
    if (ms >= 250) logTableEvent('ws.slow', ms, this.pending)
  },
  sample(now: number) {
    logTableEvent('ws.sample', this.received, age(now, this.last), this.pending, this.peak, this.waitMs, this.workMs, age(now, this.waiting))
    this.received = this.waitMs = this.workMs = 0
    this.peak = this.pending
  },
}

function hidden(el: Element) {
  for (let node: Element | null = el; node; node = node.parentElement) {
    const css = getComputedStyle(node)
    if (css.display === 'none' || css.visibility === 'hidden' || css.opacity === '0') return true
  }
  return false
}

// Probe callback liveness and DOM geometry. Neither proves that pixels reached the screen.
export class TableHealth {
  phase = 0
  motion = 0
  status = 0
  renderAt = 0
  frameAt = 0
  private observed = false
  private since = 0
  private loadingSince = 0
  private request = 0
  private suspect = 0
  private fault = 0
  private confirmedSince = new Map<number, number>()
  private escalated = 0

  rendered() {
    this.confirmedSince.delete(32)
    this.escalated &= ~32
    this.suspect &= ~32
    this.observed = true
    this.renderAt = performance.now()
    traffic.waiting = 0
  }

  pause() {
    this.confirmedSince.clear()
    this.escalated = 0
    cancelAnimationFrame(this.request)
    this.request = this.since = this.loadingSince = this.frameAt = this.suspect = this.fault = 0
    traffic.waiting = 0
  }

  counters(elapsed: number, hands: number) {
    const now = performance.now()
    return [elapsed, hands, Number(document.hidden), this.phase, this.motion, this.status,
      age(now, this.renderAt), age(now, this.frameAt), age(now, traffic.last), this.fault]
  }

  probe() {
    const now = performance.now()
    if (!this.since) this.since = now
    if (!this.request) {
      this.request = requestAnimationFrame(() => {
        this.frameAt = performance.now()
        this.confirmedSince.delete(16)
        this.escalated &= ~16
        this.suspect &= ~16
        this.request = 0
      })
    }
    const root = document.querySelector('.mx-table')
    const loading = document.querySelector('.mx-preloading:not([hidden])')
    if (root || loading) this.observed = true
    if (!this.observed) return
    let bits = 0
    const isLoading = loading && !hidden(loading)
    if (!isLoading) this.loadingSince = 0
    if (isLoading) {
      this.loadingSince ||= now
      if (now - this.loadingSince >= 30000) bits |= 8
    } else if (!root) bits |= 1
    else {
      const frame = root.querySelector('.mx-table-frame') || root
      if (hidden(frame)) bits |= 4
      else {
        const rect = frame.getBoundingClientRect()
        if (rect.width < 1 || rect.height < 1) bits |= 2
      }
    }
    if (now - (this.frameAt || this.since) >= 9000) bits |= 16
    if (this.renderAt && age(now, traffic.waiting) >= 8000) bits |= 32
    const confirmed = bits & this.suspect
    this.suspect = bits
    // Keep transient warnings for analysis. Escalate only the same continuous symptom.
    this.escalated &= bits
    for (const bit of [1, 2, 4, 8, 16, 32]) {
      if (!(bits & bit)) { this.confirmedSince.delete(bit); continue }
      if (!(confirmed & bit) || (this.escalated & bit)) continue
      const since = this.confirmedSince.get(bit) ?? now
      this.confirmedSince.set(bit, since)
      // Loading already has a 30 second foreground threshold.
      const duration = now - (bit === 8 ? this.loadingSince : since)
      if (duration >= 30000) {
        this.escalated |= bit
        logTableEvent('screen.persistent', bit, this.phase, Math.round(duration))
      }
    }
    if (confirmed && (confirmed & ~this.fault)) {
      logTableEvent('screen.fault', confirmed, this.phase, age(now, this.frameAt), age(now, this.renderAt), age(now, traffic.last), age(now, traffic.waiting))
      this.fault |= confirmed
    } else if (!bits && this.fault) {
      logTableEvent('screen.recovered', this.fault)
      this.fault = 0
    }
  }

  sample() {
    const now = performance.now()
    traffic.sample(now)
    logTableEvent('screen.sample', this.phase, age(now, this.renderAt), age(now, this.frameAt), this.suspect, this.fault)
    const root = document.querySelector('.mx-table')
    let tracks = 0
    const media = document.querySelectorAll<HTMLMediaElement>('video,audio')
    for (const element of media) {
      const stream = element.srcObject
      if (typeof MediaStream !== 'undefined' && stream instanceof MediaStream)
        tracks += stream.getTracks().filter(t => t.readyState === 'live').length
    }
    logTableEvent('dom.sample', document.getElementsByTagName('*').length, root?.getElementsByTagName('*').length ?? 0,
      root?.querySelectorAll('.mx-round-flight').length ?? 0, media.length, tracks, document.querySelectorAll('.mx-table').length)
  }
}

// Only a bundle fingerprint and source coordinates survive. Never hash exception
// messages, arbitrary URLs, function arguments, query strings or source text.
export function faultFrames(error: unknown, origin: number) {
  try {
    if (!(error instanceof Error) || typeof error.stack !== 'string') return
    const result = [origin]
    for (const line of error.stack.slice(0, 4096).split('\n').slice(0, 12)) {
      const frame = line.match(/^(?:\s*at\s+(?:.*?\()?|[^\s@]*@)(https?:\/\/[^\s)]+):(\d{1,8}):(\d{1,8})\)?$/)
      if (!frame) continue
      const url = new URL(frame[1])
      const leaf = url.pathname.split('/').pop() || ''
      if (url.origin !== location.origin || !/^[\w.-]{1,100}\.(?:js|mjs|ts|vue)$/.test(leaf)) continue
      let hash = 0
      for (const c of leaf) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0
      result.push(hash, Number(frame[2]), Number(frame[3]))
      if (result.length === 10) break
    }
    if (result.length > 1) logTableEvent('stack', ...result)
  } catch { /* Stack formats vary by browser. */ }
}
