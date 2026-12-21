import type { DxEvent } from './tableDiagnostics'

// Never record raw paths, route parameters, query strings or identifiers.
const pages = new Map<string, number>([
  ['/home', 1], ['/guest/home', 1], ['/channel/tables', 2], ['/friendsTable', 3],
  ['/official/friends', 3], ['/club', 4], ['/message', 5], ['/mine', 6],
  ['/match', 7], ['/mttList', 7], ['/channel/matches', 7], ['/mtt/detail', 8],
  ['/tableGameEnd', 9], ['/mine/message-board', 10],
])

export function pageCode(path: string): number {
  if (!path || path === '/') return 0
  if (pages.has(path)) return pages.get(path)!
  if (path.startsWith('/club/')) return 11
  return 12
}

export class TableContext {
  // 16 marks mode known, distinguishing a regular table from an older DX.
  private mode = 0
  private layout = 0
  private desk = 0
  private reduced = 0
  private stages = 0
  private panels = 0
  page = 14
  leave = 0
  link = 0

  readonly source: number
  constructor(source: number) {
    this.source = source
  }

  // Each effect has its own decimal digit so overlapping animations don't erase one another.
  // Checkpoint trigger, playing and release. Coalesce ready and terminal events with their neighbour.
  update(event: DxEvent, v: number[]): boolean {
    switch (event) {
      case 'dx.mode':
        this.mode = 16 + v[0]
        return true
      case 'dx.sample': {
        const changed = this.layout !== v[0] || this.desk !== v[1] || this.reduced !== v[2]
        this.layout = v[0]
        this.desk = v[1]
        this.reduced = v[2]
        return changed
      }
      case 'dx.panels':
        this.panels = v[0]
        return true
      case 'dx.special': {
        const place = 10 ** (v[0] - 1)
        const previous = Math.floor(this.stages / place) % 10
        // After release preserve how the run ended (7 normal, 8 cancelled, 9 failed).
        const phase = v[2] === 7 ? (previous === 6 ? 9 : previous === 5 ? 8 : 7) : v[2]
        this.stages += (phase - previous) * place
        return phase !== 2 && phase !== 5 && phase !== 6 && (phase !== 4 || v[0] === 2)
      }
      case 'dx.leave':
        this.leave = v[0]
        return true
      case 'dx.link':
        this.link = v[0]
        return true
      default:
        return false
    }
  }

  snapshot(): number[] {
    return [this.mode, this.layout, this.desk, this.reduced, this.stages,
      this.panels, this.page, this.source, this.leave, this.link]
  }
}
