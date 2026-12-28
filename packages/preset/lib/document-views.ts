import * as core from '@sanji/core'
import { describeEntry, noteKindLabel, type RenderStyle } from './format.ts'

function report(lines: string[], warnings: string[]) {
  if (warnings.length) {
    lines.push('扫描告警（结果可能不完整）：', ...warnings.slice(0, 5))
    if (warnings.length > 5) lines.push('其余告警 ' + (warnings.length - 5) + ' 条')
  }
  return lines.join('\n')
}

function requiredText(value: unknown, name: string): string {
  if (typeof value !== 'string' || !value.trim()) throw new core.SanjiError('USAGE', name + ' 必须是非空字符串')
  return value
}

export function flag(value: unknown, name: string): boolean {
  if (value === undefined) return false
  if (typeof value !== 'boolean') throw new core.SanjiError('USAGE', name + ' 必须是布尔值')
  return value
}

type Input = Record<string, unknown>

function clip(text: string): string {
  const chars = Array.from(text.replace(/\s+/g, ' ').trim())
  return chars.length > 100 ? chars.slice(0, 100).join('') + '…' : chars.join('')
}

export async function handoffView(args: Input, style: RenderStyle = {}) {
  const id = requiredText(args.id, 'id')
  const statusHint = (exact: boolean) => style.surface === 'cli'
    ? 'sanji status ' + id + (exact ? ' --event-id <事件 id>' : '') + (style.rootFlag ? ' ' + style.rootFlag : '')
    : 'sanji_status ' + JSON.stringify({ id, named: style.named || undefined, eventId: exact ? '<事件 id>' : undefined })
  const { scan, warnings } = await core.documentInventory(id)
  const r = await core.statusCmd(id, scan)
  const lines = [
    `${id}  ${r.entity.name} [${r.entity.status}]  最后活动：${r.lastActiveAt}`,
    ...(r.entity.project ? ['项目：' + r.entity.project] : []),
    ...(r.entity.scope ? ['维护范围：' + r.entity.scope] : []),
    '目录：' + r.dir,
    '入口：' + describeEntry(r.entry),
  ]
  if (r.pendingCount) {
    const hint = style.surface === 'cli'
      ? 'sanji context --pending --id ' + id + (style.rootFlag ? ' ' + style.rootFlag : '')
      : 'sanji_context ' + JSON.stringify({ id, named: style.named || undefined, pending: true })
    lines.push('待核实记录 ' + r.pendingCount + ' 条（等待或暂定假设），请核对 ' + hint)
  }
  if (r.fallbackEntry) lines.push('候选入口（未登记）：' + r.fallbackEntry.path)
  const catalog = await core.readCatalog(r.dir)
  warnings.push(...catalog.issues)
  const state = r.entry.path && catalog.states.get(r.entry.path)
  if (state) lines.push('入口标记：' + state + (state === 'superseded' ? '（已被取代，先核对索引）' : ''))
  try {
    const summary = await core.handoffSummary(r.dir, catalog, r.briefByKind)
    if (summary.length) {
      lines.push(...summary, '账本摘要：' + statusHint(false))
      return report(lines, warnings)
    }
  } catch (err) {
    warnings.push('HANDOFF.md 读取失败：' + String(err))
  }
  const labels: Record<string, string> = { goal: '目标', decision: '决定', progress: '进度', wait: '等待（需核实）' }
  let next = ''
  for (const note of r.briefByKind ?? []) {
    const { kind, origin } = note
    if (!kind) continue
    const label = origin ? noteKindLabel(kind, origin) : labels[kind]
    let text = note.text
    if (kind === 'progress' && !origin) {
      const match = /^[ \t]*下一步[ \t]*[：:][ \t]*(\S[^\r\n]*)/m.exec(text)
      if (match) {
        next = clip(match[1])
        text = text.replace(match[0], '')
      }
    }
    lines.push(`${label}（${note.at.slice(0, 10)}）：${clip(text) || '见下一步'} [${note.eventId}]`)
  }
  lines.push('下一步：' + (next || '未明确记录'))
  if (r.decisionsSuperseded) lines.push('已略去显式取代的记录：' + r.decisionsSuperseded)
  lines.push('每类最新摘要，核对原文用 ' + statusHint(true))
  return report(lines, warnings)
}

export async function scaffoldView(args: Input) {
  const id = requiredText(args.id, 'id')
  const { scan, warnings } = await core.documentInventory(id)
  return report([await core.scaffold(scan.get(id)!.dir!)], warnings)
}

export async function docView(args: Input) {
  const id = requiredText(args.id, 'id')
  const title = requiredText(args.title, 'title')
  const research = flag(args.research, 'research')
  const state = args.state === undefined ? (research ? 'reference' : 'unknown') : requiredText(args.state, 'state')
  const { scan, warnings } = await core.documentInventory(id)
  return report([await core.createDocument(scan.get(id)!.dir!, title, research, state)], warnings)
}

export async function doctorView(args: Input) {
  const id = args.id === undefined ? undefined : requiredText(args.id, 'id')
  const { root, scan, warnings, ids } = await core.documentInventory(id)
  const lines = ['数据根：' + root]
  let affected = 0
  for (const key of ids) {
    const issues: string[] = []
    const entity = scan.get(key)!
    try {
      const r = await core.statusCmd(key, scan)
      if (!r.entry.path) issues.push('未登记入口')
      else if (!r.entry.exists) issues.push('入口文件缺失：' + r.entry.path)
      if (r.fallbackEntry) issues.push('候选入口：' + r.fallbackEntry.path)
    } catch (err) {
      issues.push('检查失败：' + String(err))
    }
    const catalog = await core.readCatalog(entity.dir!, true)
    if (entity.entry && catalog.states.get(entity.entry) === 'superseded') issues.push('登记入口已被取代')
    issues.push(...await core.checkRelations(scan, key, catalog))
    issues.push(...catalog.issues)
    if (issues.length) {
      affected++
      lines.push(`${key} [${entity.status}] ${entity.name}  ${issues.slice(0, 8).join('；') + (issues.length > 8 ? '；另有 ' + (issues.length - 8) + ' 项' : '')}`)
    }
  }
  lines.push(`检查 ${ids.length} 个实体，需关注 ${affected} 个。只读检查，未验证正文。`)
  return report(lines, warnings)
}

export async function searchView(args: Input, style: RenderStyle = {}) {
  const query = requiredText(args.query, 'query')
  const id = args.id === undefined ? undefined : requiredText(args.id, 'id')
  if ((id !== undefined) === flag(args.all, 'all')) throw new core.SanjiError('USAGE', '请指定一个实体 id 或 all=true，二选一')
  const compact = flag(args.compact, 'compact')
  const includeWork = flag(args.includeWork, 'includeWork')
  const { limit = 10, offset = 0 } = args
  if (typeof limit !== 'number' || typeof offset !== 'number' || !Number.isInteger(limit) ||
      limit < 1 || limit > 50 || offset < 0 || !Number.isSafeInteger(offset + limit)) {
    throw new core.SanjiError('USAGE', 'limit 需要 1..50 的整数，offset 需要安全非负整数')
  }
  const { root, scan, warnings, ids } = await core.documentInventory(id)
  const lines = compact ? [] : ['数据根：' + root, `Markdown「${query}」 · ${id ?? '全部实体（含已了结）'} · 命中仅供定位`]
  const buckets: string[][] = Array.from({ length: 6 }, () => [])
  let hits = 0
  for (const key of ids) {
    for await (const hit of core.searchMarkdown(scan.get(key)!, query, warnings, includeWork)) {
      hits++
      const bucket = buckets[hit.rank]
      if (bucket.length < offset + limit) bucket.push(hit.text)
    }
  }
  lines.push(...buckets.flat().slice(offset, offset + limit))
  if (hits > offset + limit) lines.push('还有命中，保留原查询条件并设置 ' + (style.surface === 'cli' ? '--offset ' : 'offset: ') + (offset + limit))
  else if (!compact || !hits || hits <= offset) lines.push(hits === 0 ? '已查范围内没有命中。' : hits <= offset ? '已越过命中总数 ' + hits : '已到末页，共命中 ' + hits + ' 行。')
  return report(lines, warnings)
}
