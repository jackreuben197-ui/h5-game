import {
  buildChannelAgentInviteUrl,
  isTemporaryInviteHost,
  isOfficialLinkEntry,
  parseInviteParamsFromLocation,
} from '@/utils/channelPackage'
const INVITATION_KEYS = [
  'invitation_link',
] as const

const INVITATION_CODE_KEYS = ['invitation_code'] as const
const TRACE_HASH_KEYS = ['trace_hash'] as const

function readString(value: unknown): string {
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

export function extractInvitationLink(payload: unknown, clubInviteCode?: unknown): string {
  const code = readString(clubInviteCode)
  let inviteCode = extractTraceHash(payload) || extractInvitationCode(payload)
  let originalTraceHash = ''
  const originalLink = extractInvitationValue(payload, INVITATION_KEYS)
  if ((isTemporaryInviteHost() || isOfficialLinkEntry()) && !inviteCode && originalLink) {
    try {
      const parsed = parseInviteParamsFromLocation(new URL(originalLink))
      inviteCode = parsed.agentInviteCode || parsed.traceHash
      originalTraceHash = parsed.traceHash
    } catch {
      return ''
    }
  }
  if (inviteCode) {
    const link = buildChannelAgentInviteUrl(inviteCode, code || undefined)
    if (originalTraceHash && originalTraceHash !== inviteCode) {
      const url = new URL(link)
      const [path, query = ''] = url.hash.split('?')
      const params = new URLSearchParams(query)
      params.set('trace_hash', originalTraceHash)
      url.hash = `${path}?${params}`
      return url.toString()
    }
    return link
  }
  return originalLink
}

export function extractInvitationCode(payload: unknown): string {
  return extractInvitationValue(payload, INVITATION_CODE_KEYS)
}

// @TODO 这个有啥用？暂时没用上，先保留
export function extractTraceHash(payload: unknown): string {
  return extractInvitationValue(payload, TRACE_HASH_KEYS)
}

function extractInvitationValue(payload: unknown, keys: readonly string[]): string {
  if (!payload || typeof payload !== 'object') {
    return ''
  }

  const visited = new WeakSet<object>()

  const walk = (node: unknown): string => {
    if (!node || typeof node !== 'object') {
      return ''
    }

    const obj = node as Record<string, unknown>
    if (visited.has(obj)) {
      return ''
    }
    visited.add(obj)

    for (const key of keys) {
      const value = readString(obj[key])
      if (value) {
        return value
      }
    }

    for (const value of Object.values(obj)) {
      if (Array.isArray(value)) {
        for (const item of value) {
          const fromArray = walk(item)
          if (fromArray) {
            return fromArray
          }
        }
        continue
      }

      const fromObject = walk(value)
      if (fromObject) {
        return fromObject
      }
    }

    return ''
  }

  return walk(payload)
}
