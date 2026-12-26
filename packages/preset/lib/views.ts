import * as core from '@sanji/core'
import { formatStatus, formatEventExact, formatLookup, formatWarnings } from './format.ts'
import type { LookupDisplayOpts, RenderStyle } from './format.ts'

export interface StatusViewArgs {
  id: string
  limit?: number
  since?: string
  kind?: string
  eventId?: unknown
}

export async function statusView(args: StatusViewArgs, style: RenderStyle = {}): Promise<string> {
  const w: string[] = []
  const scan = await core.scanEntities((msg) => {
    w.push(msg)
  })
  // eventId 出现（含 null/空串/非字符串）就始终原样交给 core 校验；不在这里把 null 吞成未传。
  const exact = args.eventId !== undefined
  const r = await core.statusCmd(args.id, scan, {
    limit: args.limit,
    since: args.since,
    kind: args.kind,
    eventId: args.eventId as string,
  })
  if (exact) {
    if (!r.event) throw new Error('statusCmd 未返回精确事件')
    return (
      formatEventExact({
        entity: r.entity,
        dir: r.dir,
        entry: r.entry,
        fallbackEntry: r.fallbackEntry,
        event: r.event,
      }) + formatWarnings(w)
    )
  }
  const filters: string[] = []
  if (args.limit !== undefined && args.limit !== null && (args.limit as unknown) !== '') filters.push('limit=' + String(args.limit))
  if (typeof args.since === 'string' && args.since !== '') filters.push('since=' + args.since)
  if (typeof args.kind === 'string' && args.kind !== '') filters.push('kind=' + args.kind)
  const superseded = r.decisionsSuperseded
  const decisionsOmitted = Math.max(0, r.decisionMatched - r.recentDecisions.length)
  const decisionsFiltered = Math.max(0, r.decisionTotal - r.decisionMatched - superseded)
  const explicitFilters = filters.length > 0
  return (
    formatStatus(
      {
        ...r,
        briefByKind: explicitFilters ? undefined : r.briefByKind,
        fallbackEntry: explicitFilters ? undefined : r.fallbackEntry,
        lastActiveHuman: core.humanizeSince(r.lastActiveAt),
        decisionsSuperseded: superseded,
        decisionsOmitted,
        decisionsFiltered,
        decisionFilterNote: filters.length ? filters.join(' / ') : '',
      },
      style,
    ) + formatWarnings(w)
  )
}

export interface LookupViewArgs {
  all?: boolean
  query?: string
  scope?: 'all' | 'entity' | 'file' | 'event' | 'shared' | 'legacy'
  status?: 'active' | 'closed' | 'all'
  limit?: number
  offset?: number
}

export async function lookupView(args: LookupViewArgs, style: RenderStyle = {}): Promise<string> {
  const opts: LookupViewArgs = {
    all: args.all,
    query: args.query,
    scope: args.scope,
    status: args.status,
    limit: args.limit,
    offset: args.offset,
  }
  const r = await core.lookupCmd(opts)
  const hasQuery = typeof opts.query === 'string' && opts.query.trim().length > 0
  const display: LookupDisplayOpts = {
    hasQuery,
    scope: opts.scope,
    status: opts.status,
    all: opts.all,
    limit: opts.limit,
  }
  return formatLookup(r, display, style)
}
