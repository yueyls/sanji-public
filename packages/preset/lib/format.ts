import type { ConsumerInfo, SanjiEntity, NoteOrigin, DecisionEvent, LookupResult, LookupHit, LookupGroup, UpdateChanges } from '@sanji/core'

type DecisionDisplay = Omit<DecisionEvent, 'eventId'> & { eventId?: string }

/** 文本提示面向的调用面：tool = sanji_* 模型工具（默认，逐字保持原输出）；cli = sanji 命令行。 */
export type OutputSurface = 'tool' | 'cli'

export interface RenderStyle {
  surface?: OutputSurface
  /** CLI 后续命令示例里的 --root 片段（用了显式 --root 时带上，缺省根为空串）。 */
  rootFlag?: string
  named?: boolean
  brief?: boolean
  compact?: boolean
}

function cliRootSuffix(style: RenderStyle): string {
  return style.rootFlag ? ' ' + style.rootFlag.trim() : ''
}

function cliQuoteArg(s: string): string {
  // 只在含空白或 shell 元字符时加引号；中文、盘符、斜杠都可直接写（Windows 下反斜杠路径不应被当成转义）
  if (s.length > 0 && !/[\s"'`$&|;<>()^%!]/.test(s)) return s
  return '"' + s.replace(/(["\\])/g, '\\$1') + '"'
}

/**
 * 入口事实（与 @sanji/core 的 EntryInfo 同形）
 *
 * 只读事实，不做判定：exists === false 是待写入，不是错误；exists == null 是未观察
 * 不存在 ≠ 已具备交接材料，措辞里不许把它说成已验证
 */
export interface EntryFact {
  path: string | null
  absolutePath?: string | null
  exists?: boolean | null
}

export const BRIEF_MAX = 100
export const EVENT_EXCERPT_MAX = 120
export function clipBrief(text: string | undefined, max = BRIEF_MAX): string {
  const flat = String(text ?? '').replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat)
  return chars.length > max ? chars.slice(0, max).join('') + '…' : flat
}

export function describeEntry(entry: EntryFact | null | undefined): string {
  if (!entry || entry.path == null) return '（未指定）'
  if (entry.exists === true) return entry.path + '（存在）'
  if (entry.exists === false) return entry.path + '（待写入：文件尚不存在，不代表已具备交接材料）'
  return entry.path + '（存在性未观察）'
}

export function routingSummary(e: Pick<SanjiEntity, 'project' | 'scope'>, brief = false): string {
  return [
    e.project && '项目：' + (brief ? clipBrief(e.project, 40) : e.project),
    e.scope && '维护范围：' + (brief ? clipBrief(e.scope) : e.scope),
  ].filter(Boolean).join('  ')
}

export function formatInit(
  r: { entity: SanjiEntity; dir: string; entry?: EntryFact | null },
  style: RenderStyle = {},
): string {
  const cli = style.surface === 'cli'
  const rootFlag = style.rootFlag ? ' ' + style.rootFlag.trim() : ''
  const next = cli
    ? `需要时用 sanji update ${r.entity.id} --entry <相对路径> --reason "为什么设这个入口"${rootFlag} 设置 entry，接手的人用 sanji status ${r.entity.id}${rootFlag} 看入口与摘要`
    : '需要时 sanji_update 设置 entry，接手的人用 sanji_status 看入口与摘要'
  return [
    `已建实体 ${r.entity.id}`,
    `  名称：${r.entity.name}`,
    ...(r.entity.project || r.entity.scope ? ['  ' + routingSummary(r.entity)] : []),
    `  目录：${r.dir}`,
    `  入口：${describeEntry(r.entry)}`,
    `  下一步：在里面写产物，把真实入口与当前结论写清楚；${next}`,
  ].join('\n')
}

export function formatList(
  rows: { id: string; name: string; status: string; entry?: EntryFact | null }[],
  counts: { total: number; active: number; closed: number },
): string {
  if (counts.total === 0) return '共 0 个实体'
  const head = `共 ${counts.total} 个实体（active ${counts.active} / closed ${counts.closed}）`
  if (rows.length === 0) return head + '\n（本次条件下没有匹配的实体）'
  const lines = rows.map(
    (r) => `  ${r.id.padEnd(14)} ${r.name}\t${r.status}\t入口：${describeEntry(r.entry)}`,
  )
  return [head, ...lines].join('\n')
}

export interface LookupDisplayOpts {
  hasQuery?: boolean
  scope?: string
  status?: string
  all?: boolean
  limit?: unknown
}

const SCOPE_LABEL: Record<string, string> = {
  entity: '实体',
  file: '文件',
  event: '事件',
  shared: '共享文档',
  legacy: '历史旧档',
}

function scopeLabel(scope: string): string {
  return SCOPE_LABEL[scope] ?? scope
}

function roleLabel(role: string | undefined): string {
  const label: Record<string, string> = { doc: '文档', research: '调研', script: '脚本', other: '其他', shared: '共享文档' }
  if (!role) return ''
  return label[role] ?? role
}

function absPathOf(root: string, absolutePath: string | undefined, relativePath: string | undefined): string | undefined {
  if (absolutePath) return absolutePath
  if (!relativePath) return undefined
  return root.replace(/[\\/]+$/, '') + '/' + relativePath.replace(/^[\\/]+/, '').replace(/\\/g, '/')
}

function rootMissing(r: LookupResult): boolean {
  return r.warnings.some((w) => w.includes('数据根不存在') && w.includes(r.root))
}

function hitEntryLine(hit: LookupHit, style: RenderStyle = {}): string {
  if (!hit.entry) return '（未指定）'
  if (hit.entryExists === true) return hit.entry + '（存在；入口存在不等于正文已更新或结论正确）'
  if (hit.entryExists === false) return hit.entry + '（待写入：文件尚不存在，不代表已具备交接材料）'
  return hit.entry + (style.surface === 'cli'
    ? `（仅声明入口；存在性未观察，接手用 sanji status ${hit.entityId ?? '<id>'}${cliRootSuffix(style)} 观察入口事实）`
    : '（仅声明入口；存在性未观察，接手用 sanji_status 观察入口事实）')
}

function formatBriefLine(d: DecisionEvent): string {
  const kind = d.kind ?? ''
  const label = kind ? `${kind}（${briefKindLabel(kind, d.origin)}）` : 'note'
  const text = String(d.text ?? '')
  const flat = text.replace(/\s+/g, ' ').trim()
  const chars = Array.from(flat).length
  const at = d.at ? ` ${d.at}` : ''
  const id = d.eventId ? `  [${d.eventId}]` : ''
  return `    ${label}${at}${id}：${clipBrief(text, BRIEF_MAX)}` + (chars > BRIEF_MAX ? `（摘要 ${BRIEF_MAX} 字，原文 ${chars} 字）` : '')
}

function cliListLine(r: LookupResult, opts: LookupDisplayOpts, group: LookupGroup, style: RenderStyle, withOffset: boolean): string {
  const parts = ['sanji list']
  if (style.brief) parts.push('--brief')
  if (opts.hasQuery) parts.push(cliQuoteArg(r.query))
  parts.push('--scope ' + group.scope)
  if (opts.status !== undefined) parts.push('--status ' + opts.status)
  else if (opts.all !== undefined) parts.push(opts.all ? '--all' : '--status active')
  if (opts.limit !== undefined && opts.limit !== null && opts.limit !== '') parts.push('--limit ' + String(opts.limit))
  if (withOffset && group.nextOffset !== null) parts.push('--offset ' + group.nextOffset)
  if (style.rootFlag) parts.push(style.rootFlag.trim())
  return parts.join(' ')
}

function nextPageHint(group: LookupGroup, r: LookupResult, opts: LookupDisplayOpts, style: RenderStyle = {}): string {
  if (group.nextOffset === null) return '（本组已到末页）'
  if (style.surface === 'cli') return `下一页：${cliListLine(r, opts, group, style, true)}`
  const call: Record<string, unknown> = {}
  if (opts.hasQuery) call.query = r.query
  if (style.named) call.named = true
  if (style.brief) call.brief = true
  call.scope = group.scope
  // 显式传过 all（包括 all:false）就原样带上；否则不能悄悄丢掉它而改变默认状态筛选。
  if (opts.status !== undefined) call.status = opts.status
  else if (opts.all !== undefined) call.all = opts.all
  if (opts.limit !== undefined && opts.limit !== null && opts.limit !== '') call.limit = opts.limit
  call.offset = group.nextOffset
  return `下一页：sanji_list ${JSON.stringify(call)}`
}

function compactLookup(r: LookupResult, style: RenderStyle, status: string, missingRoot: boolean): string {
  const out = [`status=${status}${r.partial ? ' · 部分结果（partial）' : ''}`]
  if (missingRoot) out.push('数据根不存在：' + r.root)
  if (!r.groups.length) out.push('未返回分组')
  for (const g of r.groups) {
    const count = g.matched ? `${g.hits.length}/${g.matched}` : missingRoot ? '未查询' : '已查范围内没有匹配'
    out.push(`[${g.scope}] ${count}`)
    if (!g.hits.length && g.matched) out.push(`offset=${g.offset} 已越过命中总数 ${g.matched}`)
    for (const h of g.hits) {
      const tags = [h.entityId, h.status, h.archived && '已归档', h.superseded && '已取代']
      if (g.scope === 'entity') {
        tags.push(h.label !== h.entityId && h.label, routingSummary(h, true))
      } else if (g.scope === 'event') {
        tags.push(h.kind, h.origin, h.eventId, clipBrief(h.excerpt ?? h.label, EVENT_EXCERPT_MAX))
      } else {
        tags.push(g.scope === 'legacy' && '历史只读', h.role, h.path ?? h.label)
      }
      out.push(tags.filter(Boolean).join('  '))
    }
    const next = g.nextOffset ?? (g.hits.length && g.offset + g.hits.length < g.matched ? g.offset + g.hits.length : null)
    if (next !== null) out.push('下一页保留原条件，设置 ' + (style.surface === 'cli'
      ? `--scope ${g.scope} --offset ${next}` : `scope="${g.scope}", offset=${next}`))
  }
  return out.join('\n')
}

/**
 * sanji_list 的定位结果 → 文本。
 *
 * 三种情形必须分开说：空（检查范围内零匹配）、分页越界（有匹配但本次窗口没有）、部分（扫描缺失）。
 * 摘要最多 100 字，不是原文；旧档是历史线索，不是现行正本；命中只用于定位，不代表可以越权读正文。
 */
export function formatLookup(
  r: LookupResult,
  opts: LookupDisplayOpts = {},
  style: RenderStyle = {},
): string {
  const cli = style.surface === 'cli'
  const hasQuery = opts.hasQuery ?? String(r.query ?? '').trim().length > 0
  const requestedScope = opts.scope ?? (hasQuery ? 'all' : 'entity')
  // 与核心约定一致：显式 status 优先；显式 all（true=true / false=active）次之；都没有时有词默认含已了结的现行实体（all），无词默认 active。
  const effectiveStatus = opts.status ?? (opts.all !== undefined ? (opts.all ? 'all' : 'active') : hasQuery ? 'all' : 'active')
  const missingRoot = rootMissing(r)
  const warnings = missingRoot
    ? r.warnings.filter((w) => !(w.includes('数据根不存在') && w.includes(r.root)))
    : r.warnings
  if (style.compact) return compactLookup(r, style, effectiveStatus, missingRoot) + formatWarnings(warnings)
  const lines: string[] = [`数据根：${r.root}`]
  if (style.brief) {
    lines.push(`实体清单（status=${effectiveStatus}）${hasQuery ? ' 查询「' + r.query + '」' : ''} · 接手用 ${cli ? 'sanji handoff <id>' + cliRootSuffix(style) : style.named ? 'sanji_handoff { id, named: true }' : 'sanji_handoff { id }'}`)
  } else if (hasQuery) {
    lines.push(`查询「${r.query}」｜范围：scope=${requestedScope}`)
    if (requestedScope === 'all' && !r.groups.some(g => g.scope === 'legacy' || g.scope === 'shared')) {
      lines.push(`  entity / file / event 每组最多 3 条，status=${effectiveStatus}`)
    } else if (requestedScope === 'all') {
      lines.push('  范围说明：有词时固定查看 entity / file / event / shared / legacy 五组，每组最多 3 条，不接受分页')
      lines.push(`  状态说明：status=${effectiveStatus} 只筛选现行 entity / file / event；不筛选 shared / legacy。`)
    } else if (requestedScope === 'entity') {
      lines.push(`  范围说明：只查现行实体，单组分页默认 10 条，limit 最大 20；status=${effectiveStatus}（约束现行实体）`)
    } else {
      lines.push('  范围说明：单组分页默认 10 条，limit 最大 20；status 只筛选现行 entity / file / event')
      if (g_appliesStatus(requestedScope)) {
        lines.push(`  状态说明：本组受 status=${effectiveStatus} 筛选（详见各命中状态）；未在此状态的现行成果不出现。`)
      } else {
        lines.push('  状态说明：本组是 shared / legacy，不受 status 筛选；status 只筛选现行 entity / file / event。')
      }
    }
    lines.push('  说明：命中只用于定位，不是原文；是否可读/可改以实际权限与入口为准。')
  } else {
    lines.push(
      '工作清单（未带关键词）：只列现行实体；status=' +
        effectiveStatus +
        (cli
          ? `（默认 active；全部用 sanji list --all${cliRootSuffix(style)}；--status 只约束现行实体）`
          : '（默认 active，全部用 status: "all" 或旧的 all: true；status 只约束现行实体）'),
    )
    lines.push('  说明：单组工作清单最多 20 条；每类摘要只列最新一条未显式取代的 note，最多 100 字，不是全文。')
  }
  if (r.partial) {
    lines.push('结果完整性：部分可用（partial）—— 有位置未能扫描/读取，本次结果不完整；命中数只代表已查范围，不能把空结果当作全域不存在。')
  }
  if (missingRoot && style.named) {
    lines.push('数据根不存在，请核对目录。')
  } else if (missingRoot) {
    lines.push('数据根状态：尚不存在（' + r.root + '）。按空库处理，不是扫描失败；第一次 ' + (cli ? 'sanji init <name>' + cliRootSuffix(style) : 'sanji_init') + ' 会创建它。')
  }
  if (r.groups.length === 0) {
    lines.push('（本次没有返回任何分组' + (r.partial ? '；扫描不完整）' : '）'))
    return lines.join('\n') + formatWarnings(warnings)
  }
  if (style.named && r.groups.every(g => g.matched === 0) && !missingRoot) lines.push('已查范围内没有匹配的旧命名实体或资料。')
  if (!style.named && hasQuery && r.groups.every((g) => g.matched === 0) && !missingRoot) {
    lines.push(
      r.partial
        ? '本次在已读范围内没有匹配（但扫描不完整，不等于全域没有）；可换个关键词或范围再查。'
        : '本次范围内没有匹配；可换个关键词或范围再查。若这是另一个独立成果，可直接 ' +
            (cli ? 'sanji init <name>' + cliRootSuffix(style) : 'sanji_init { name }') +
            ' 新建，不必先搜索或确认。',
    )
  }
  if (!style.named && !hasQuery && r.groups.every((g) => g.matched === 0) && !missingRoot) {
    lines.push(
      r.partial
        ? '当前范围内没有可列出的实体（但扫描不完整，不等于一个也没有）。'
        : '当前范围内没有实体。若是新的独立成果，可直接 ' +
            (cli ? 'sanji init <name>' + cliRootSuffix(style) : 'sanji_init { name }') +
            ' 新建，不必先搜索或确认。',
    )
  }
  for (const g of r.groups) {
    lines.push('', `【${scopeLabel(g.scope)} ${g.scope}】命中 ${g.matched} 条`)
    if (g.hits.length > 0) {
      // scope:all 不是可分页窗口：核心把该组 nextOffset 恒置 null，但 matched 仍是该组总命中数。
      // 是否还有未显示命中要看 matched 与本窗口条数，不能只看 nextOffset，否则会漏掉「还有更多」的单组引导。
      const remaining = Math.max(0, g.matched - g.offset - g.hits.length)
      const more = requestedScope === 'all' ? remaining > 0 : g.nextOffset !== null
      lines.push(`  本次显示第 ${g.offset + 1}–${g.offset + g.hits.length} 条${more ? (requestedScope === 'all' ? `，还有未显示命中（共 ${g.matched} 条）` : `，后面还有（下一个 offset=${g.nextOffset}）`) : '，本组已到末页'}`)
    } else if (g.matched > 0) {
      lines.push(`  本次窗口没有条目：offset=${g.offset} 已越过命中总数 ${g.matched}（不是没有匹配，把 offset 调小回到第 1 条起）`)
      continue
    } else {
      lines.push(r.partial ? '  本组没有匹配（扫描不完整，不能断定该范围没有）。' : missingRoot ? '  尚无数据根可查：这里不是「查过且没有」，而是尚未建过实体。' : '  本组没有匹配。')
      continue
    }
    for (const hit of g.hits) lines.push(...formatLookupHit(r, g, hit, style))
    if (requestedScope === 'all' && g.matched > g.hits.length) {
      // 分组模式不可分页；给可直接复制的单组调用，把同一关键词与显式状态带过去，不能让人再对 scope:all 传 offset。
      const call: Record<string, unknown> = { query: r.query, scope: g.scope }
      if (style.named) call.named = true
      if (opts.status !== undefined) call.status = opts.status
      else if (opts.all !== undefined) call.all = opts.all
      if (cli) {
        lines.push(
          `  本组还有 ${Math.max(0, g.matched - g.hits.length)} 条未显示；要看更多请改用单组：${cliListLine(r, opts, g, style, false)}（可选 --limit / --offset）`,
        )
      } else {
        lines.push(`  本组还有 ${Math.max(0, g.matched - g.hits.length)} 条未显示；要看更多请改用单组：sanji_list ${JSON.stringify(call)}（可选 limit / offset）`)
      }
    } else if (requestedScope !== 'all') lines.push('  ' + nextPageHint(g, r, opts, style))
  }
  return lines.join('\n') + formatWarnings(warnings)
}

/** status 筛选只作用于现行实体及其 file/event 线索；共享资料与旧档是历史/共享范围，不受它约束。 */
function g_appliesStatus(scope: string): boolean {
  return scope === 'entity' || scope === 'file' || scope === 'event'
}

function formatLookupHit(r: LookupResult, g: LookupGroup, hit: LookupHit, style: RenderStyle = {}): string[] {
  const cli = style.surface === 'cli'
  const out: string[] = []
  if (g.scope === 'entity') {
    const id = hit.entityId ?? ''
    const title = hit.label && hit.label !== id ? `${id}  ${hit.label}` : id || hit.label
    const status = hit.status ? `  [${hit.status}]` : ''
    const old = hit.archived ? '  【历史旧档，不是现行正本】' : ''
    out.push(`  - ${title}${status}${old}${hit.lastActiveAt ? `  最后活动：${hit.lastActiveAt}` : ''}`)
    const routing = routingSummary(hit, style.brief)
    if (routing) out[0] += '  ' + routing
    if (style.brief) return out
    const dir = absPathOf(r.root, hit.absolutePath, hit.path)
    if (dir) out.push(`    目录：${dir}`)
    out.push(`    入口：${hitEntryLine(hit, style)}`)
    if (hit.fallbackEntry) {
      const fb = absPathOf(r.root, hit.fallbackEntry.absolutePath ?? undefined, hit.fallbackEntry.path ?? undefined)
      if (fb) out.push(`    候选入口（真实存在，但尚未设为 entry；只是候选，不是已登记的入口）：${fb}`)
    }
    const briefs = hit.briefs ?? []
    if (briefs.length > 0) {
      out.push('    摘要（每类最新未显式取代的 1 条，最多 100 字；不是全文）：')
      const seen = new Set<string>()
      for (const d of briefs) {
        const group = d.kind === 'progress' && d.origin ? d.origin : d.kind
        if (!group || seen.has(group)) continue
        seen.add(group)
        out.push(formatBriefLine(d))
      }
    } else {
      out.push('    摘要：（没有未显式取代的 note；不代表没有其他历史，也不代表已验证有效）')
    }
    return out
  }
  if (g.scope === 'file') {
    const abs = absPathOf(r.root, hit.absolutePath, hit.path)
    const role = roleLabel(hit.role)
    out.push(`  - ${role ? `[${role}] ` : ''}${abs ?? hit.label}`)
    if (hit.entityId) out.push(`    所属实体：${hit.entityId}${hit.status ? `（${hit.status}）` : ''}；打开前按该实体的入口/当前结论与读取权限确认，仅命中路径不代表正文是最新结论`)
    return out
  }
  if (g.scope === 'event') {
    const kind = hit.kind ? noteKindLabel(hit.kind, hit.origin) : ''
    const tags: string[] = []
    if (hit.superseded) tags.push('已被显式取代：这是历史陈述，不代表现行结论')
    if (hit.archived) tags.push('历史旧档')
    out.push(
      `  - 事件 ${hit.eventId ?? hit.label}${hit.at ? `  @ ${hit.at}` : ''}` +
        `${hit.entityId ? `  属于实体 ${hit.entityId}` : ''}${kind ? `  ${kind}` : ''}${tags.length ? `  【${tags.join('；')}】` : ''}`,
    )
    // 事件命中给 120 字摘录（与 status 默认交接摘要的 100 字上限分开，不混为一个数）。
    const excerpt = clipBrief(hit.excerpt ?? hit.label, EVENT_EXCERPT_MAX)
    if (excerpt) {
      const where = cli
        ? `sanji status ${hit.entityId ?? '<实体 id>'} --event-id ${hit.eventId ?? '<事件 id>'}${cliRootSuffix(style)}`
        : `sanji_status { id: '${hit.entityId ?? '实体 id'}', eventId: '${hit.eventId ?? '事件 id'}'${style.named ? ', named: true' : ''} }`
      out.push(`    ${excerpt}（事件摘录最多 ${EVENT_EXCERPT_MAX} 字，不是原文全文；原文用 ${where}）`)
    }
    return out
  }
  if (g.scope === 'shared') {
    const abs = absPathOf(r.root, hit.absolutePath, hit.path)
    out.push(`  - ${abs ?? hit.label}${hit.archived ? '  【历史旧档】' : ''}`)
    if (hit.superseded) out.push('    （该处标记为已被显式取代；只作历史线索）')
    return out
  }
  // legacy 或将来未知范围：一律按历史线索呈现，不冒充现行正本
  out.push(`  - 【历史旧档，不是现行正本】${hit.label}${hit.archived ? '（已归档）' : ''}${hit.status ? `  [${hit.status}]` : ''}`)
  const ledger = absPathOf(r.root, hit.absolutePath, hit.path)
  if (ledger) out.push(`    旧账本：${ledger}`)
  const files = hit.files ?? []
  for (const f of files.slice(0, 3)) {
    const abs = absPathOf(r.root, f.absolutePath, f.path)
    if (abs) out.push(`    产物：${abs}`)
  }
  if (files.length > 3) out.push(`    另有 ${files.length - 3} 个产物未列出（共 ${files.length} 个，这里只列前 3 条；可按需再用文件工具查看旧目录）`)
  if (hit.unavailable && hit.unavailable > 0) out.push(`    有 ${hit.unavailable} 个线索不可用或越界，未打开；历史记录不代表当前仍可读。`)
  return out
}

export function formatEventExact(r: {
  entity: SanjiEntity
  dir?: string
  entry?: EntryFact | null
  fallbackEntry?: EntryFact | null
  event: DecisionDisplay & { superseded?: boolean }
}): string {
  const e = r.entity
  const d = r.event
  const lines = [
    `实体 ${e.name}（${e.id}）`,
    `status：${e.status}`,
    `入口：${describeEntry(r.entry)}`,
  ]
  if (r.fallbackEntry) lines.push(`候选入口（真实存在，但尚未设为 entry；只是候选）：${r.fallbackEntry.absolutePath ?? r.fallbackEntry.path}`)
  if (r.dir) lines.push(`目录：${r.dir}`)
  lines.push(
    '',
    `事件 ${d.eventId ?? '（无 id）'}（${d.type === 'mark' ? '状态/元数据更新' : '陈述 note'}${d.kind ? ' · ' + d.kind + '（' + noteKindLabel(d.kind, d.origin) + '）' : ''}）`,
    `  时间：${d.at}`,
  )
  if (d.type === 'mark' && d.status !== undefined) lines.push(`  状态：→ ${d.status === 'closed' ? '已了结' : d.status === 'active' ? '重开为 active' : String(d.status)}`)
  lines.push(
    '  原文：',
    ...String(d.text ?? '').split('\n').map((l) => '    ' + l),
    d.superseded
      ? '  取代状态：已被显式取代（这是历史陈述，不代表现行有效或当前结论）'
      : '  取代状态：未被显式取代（只表示没有显式取代记录，不代表已验证有效）',
  )
  if (d.supersedes && d.supersedes.length > 0) {
    lines.push(`  本事件显式取代：${d.supersedes.join(', ')}（取代是事实，不代表其余陈述已被验证）`)
  }
  return lines.join('\n')
}

export function formatStatus(r: {
  entity: SanjiEntity
  dir?: string
  entry?: EntryFact | null
  ledgerWatermark?: string
  /**
   * 旧账本遗留的 sources（核心仍返回 ConsumerInfo[]；新实体通常为空）。
   * 只在非空时作为「旧账本登记（历史）」显示；不显示消费方，也不是现行义务或授权。
   */
  sources?: ConsumerInfo[]
  eventCounts: Record<string, number>
  lastActiveAt: string
  lastActiveHuman: string
  /**
   * 最近的决策类事件（mark / note 的内容）
   * 省略时不打印这一块（而不是打印无），多一行无决策是纯噪音，而这份文本每次接手都要读
   */
  recentDecisions?: DecisionDisplay[]
  decisionTotal?: number
  decisionsSuperseded?: number
  decisionsOmitted?: number
  decisionsFiltered?: number
  /**
   * 本次用的筛选条件（`limit` / `since` / `kind`）人话描述；有值时补一句
   * 「这是筛选后的结果」，免得模型把几条当成全账本 —— 零结果时也要说。
   */
  decisionFilterNote?: string
  briefByKind?: DecisionEvent[]
  fallbackEntry?: EntryFact | null
}, style: RenderStyle = {}): string {
  const cli = style.surface === 'cli'
  const e = r.entity
  const srcLine =
    r.sources && r.sources.length > 0
      ? r.sources.map((s) => `${s.consumer}[${s.files.join(', ')}]`).join('、')
      : ''
  const counts = Object.entries(r.eventCounts)
    .map(([k, v]) => `${k} ${v}`)
    .join(' / ')
  const total = Object.values(r.eventCounts).reduce((a, b) => a + b, 0)
  const lines = [
    `实体 ${e.name}（${e.id}）`,
    ...(e.project || e.scope ? [routingSummary(e)] : []),
    `status：${e.status}`,
    `入口：${describeEntry(r.entry)}`,
  ]
  if (r.fallbackEntry) {
    const fb = r.fallbackEntry.absolutePath ?? r.fallbackEntry.path
    if (fb) lines.push(`候选入口（真实存在，但尚未设为 entry；只是候选，不是已登记的入口）：${fb}`)
  }
  // 目录是接手时最需要的一行：会话拿它直接列目录，不用自己拼 <数据根>/<年-月>/<日>/<name>--<id>（yaml 的 name 被手改时会拼错）
  // r.dir 为空（脏数据/手造对象）时不印，别编一个不存在的路径
  if (r.dir) lines.push(`目录：${r.dir}`)
  lines.push(
    `最后活动：${r.lastActiveAt || '（无记录）'}${r.lastActiveHuman ? '（距今 ' + r.lastActiveHuman + '）' : ''}`,
    `event_log：${total} 条（${counts}）`,
  )
  // 旧账本里还留着 sources 时只陈述为历史，不列空的「（无）」，也不再显示消费方；不授予访问权限。
  if (srcLine) lines.push(`旧账本登记（历史留痕，非现行义务或访问授权）：${srcLine}`)
  if (r.ledgerWatermark) lines.push(`账本水位：${r.ledgerWatermark}`)

  // 默认交接摘要（每类 1 条、压平换行、最多 100 字）。显式 limit/since/kind 不传 briefByKind，继续走下面的原历史格式。
  if (r.briefByKind !== undefined) {
    const rootFlag = style.rootFlag ? ' ' + style.rootFlag.trim() : ''
    if (r.briefByKind.length > 0) {
      lines.push('', '交接摘要（每类最新一条未显式取代的 note，只印摘要最多 100 字，不是全文）：')
      for (const d of r.briefByKind) lines.push(formatBriefLine(d))
      lines.push(
        cli
          ? `  （要看某类全文：sanji status ${e.id} --kind <kind>${rootFlag}；看单条原文与取代状态：sanji status ${e.id} --event-id <事件 id>${rootFlag}）`
          : style.named ? "  （核对旧实体原文：sanji_status { id, named: true, eventId: '事件 id' }）"
          : "  （要看某类全文：sanji_status { id, kind }；看单条原文与取代状态：sanji_status { id, eventId: '事件 id' }）",
      )
    } else {
      lines.push('', '交接摘要：（没有未被显式取代的 note；不代表已验证有效）')
    }
  }

  const decisions = r.recentDecisions ?? []
  const omitted = r.decisionsOmitted ?? 0
  const filtered = r.decisionsFiltered ?? 0
  const superseded = r.decisionsSuperseded ?? 0
  const note = r.decisionFilterNote ?? ''
  const decTotal = r.decisionTotal
  if (decTotal !== undefined) {
    lines.push(
      `决策事件：共 ${decTotal} 条（未显式取代 ${Math.max(0, decTotal - superseded)} / 已显式取代 ${superseded}；` +
        `未取代只表示没有显式取代记录，不代表已验证有效）`,
    )
  }
  // 默认摘要模式不重复打印旧的「最近 N 条全文」；只有显式过滤（或旧调用方不传 briefByKind）才走原历史段。
  const legacyHistory = r.briefByKind === undefined
  if (legacyHistory && decisions.length > 0) {
    lines.push('', '决策历史（最近的在后）：')
    for (const d of decisions) {
      lines.push('  ' + formatOneDecision(d))
    }
    if (omitted > 0) {
      lines.push(cli ? `  （还有更早的 ${omitted} 条未显示；要更多请加 --limit <条数>）` : `  （还有更早的 ${omitted} 条，面板里能看到全部）`)
    }
    if (filtered > 0) {
      lines.push(cli ? `  （另有 ${filtered} 条不匹配本次条件；去掉 --kind / --since 可看全部）` : `  （另有 ${filtered} 条不匹配本次条件，面板里能看到全部）`)
    }
    if (superseded > 0) {
      lines.push(`  （另有 ${superseded} 条已被显式取代，默认不显示；不代表剩下的已验证有效）`)
    }
    if (note) {
      lines.push(cli ? `  （本次按 ${note} 筛选；可去掉 --limit / --kind / --since 看全量）` : `  （本次按 ${note} 筛选；面板里能看到全量）`)
    }
  } else if (legacyHistory && (note || omitted > 0 || filtered > 0 || superseded > 0)) {
    lines.push('', '决策历史：本次没有可显示的条目')
    if (note) {
      lines.push(cli ? `  （本次按 ${note} 筛选；可去掉 --limit / --kind / --since 看全量）` : `  （本次按 ${note} 筛选；面板里能看到全量）`)
    }
    if (filtered > 0) {
      lines.push(cli ? `  （有 ${filtered} 条决策被条件挡掉；去掉 --kind / --since 可看全部）` : `  （有 ${filtered} 条决策被条件挡掉，面板里能看到全部）`)
    }
    if (superseded > 0) {
      lines.push(`  （另有 ${superseded} 条已被显式取代，默认不显示；不代表剩下的已验证有效）`)
    }
    if (omitted > 0) {
      lines.push(cli ? `  （还有更早的 ${omitted} 条未显示；要更多请加 --limit <条数>）` : `  （还有更早的 ${omitted} 条，面板里能看到全部）`)
    }
  }

  return lines.join('\n')
}

/**
 * note 的 kind → 人话（单一正本）
 * 认不出时照原样返回（账本可能被手改），不静默丢
 * 不要在多处各写一份三目链：formatOneDecision 与 formatNote 都要用，两处各写一份的话加第四种 kind 时必然会漏一处（漏的那处会显示裸枚举）
 */
const NOTE_KIND_LABEL: Record<string, string> = {
  goal: '目标变了',
  decision: '决定',
  wait: '在等',
  progress: '验证边界',
}

const originLabels: Record<NoteOrigin, string> = {
  user: '用户确认', project: '项目约束', ai: 'AI 自主选择', assumption: '暂定假设', feedback: '用户意见',
}

export function noteKindLabel(kind: string | undefined, origin?: NoteOrigin): string {
  if (origin) return originLabels[origin]
  const s = String(kind ?? '')
  return NOTE_KIND_LABEL[s] ?? s
}

function briefKindLabel(kind: string | undefined, origin?: NoteOrigin): string {
  if (kind === 'wait') return '等待记录'
  return noteKindLabel(kind, origin)
}

/**
 * 一条决策事件 → 一行
 * 两类的形状不同，必须分开显示（同一行里混着状态变更和一句陈述会读不出重点）：mark 是状态变更、reason 是附言；note 按 kind 给人话
 * kind 认不出时照原样显示（账本可能被手改），不静默丢
 * eventId / supersedes 是可选的增量事实：给了就印出来，没给就不印，不编造
 */
export function formatOneDecision(
  d: DecisionDisplay,
): string {
  const idTag = d.eventId ? ` [${d.eventId}]` : ''
  const supersedes =
    d.supersedes && d.supersedes.length > 0 ? `（显式取代：${d.supersedes.join(', ')}）` : ''
  if (d.type === 'mark') {
    if (d.status === undefined) return `${d.at}${idTag}  元数据更新${d.text ? '：' + d.text : ''}`
    const st = d.status === 'closed' ? '已了结' : d.status === 'active' ? '重开' : String(d.status ?? '')
    return `${d.at}${idTag}  状态 → ${st}${d.text ? '：' + d.text : ''}${supersedes}`
  }
  return `${d.at}${idTag}  ${noteKindLabel(d.kind, d.origin) || '记'}：${d.text}${supersedes}`
}

/**
 * 把扫描告警送到模型眼前（不是送进宿主日志）
 * scanEntities(warn = console.warn) 的回调生产路径全部不传，告警只进宿主日志，会话看不到
 * ⇒ 磁盘上有、工具里一个都没有这种状态会一直是静默的
 *
 * 措辞不许把它们写成错误：它们不影响本次调用的正确性（那些目录确实不该被算进来）
 *
 * @param warnings - 本次扫描期间收集到的告警文本（空数组 ⇒ 返回空串）
 * @returns 追加到工具返回文本末尾的一段；没有告警时是空串
 */
export function formatWarnings(warnings: readonly string[]): string {
  if (warnings.length === 0) return ''
  return [
    '',
    `扫描告警（${warnings.length} 条 —— 这些目录在工具里看不到，但它们在磁盘上）：`,
    ...warnings.map((w) => '  ' + w),
  ].join('\n')
}

export function formatNote(r: {
  id: string
  name: string
  kind: string
  origin?: NoteOrigin
  text: string
  at: string
  dir: string
  eventId?: string
  supersedes?: string[]
}): string {
  const lines = [
    `已记：${r.id}（${r.name}）← ${noteKindLabel(r.kind, r.origin)}`,
    `  ${r.text}`,
    `  记在 ${r.at}${r.eventId ? `（事件 ${r.eventId}）` : ''}；账本其余字段未动（status / 目录 / 关系都照旧）`,
  ]
  if (r.supersedes && r.supersedes.length > 0) {
    lines.push(`  已显式取代：${r.supersedes.join(', ')}（取代是事实，不代表其余陈述已被验证）`)
  }
  return lines.join('\n')
}

export function formatMark(r: {
  entity: SanjiEntity
  previousStatus: string
  /**
   * 本次写进账本的理由（由引擎交出）
   * 不要回读 event_log 末条 —— 并发下那是别人的理由，或干脆没有（末条若是 consume，它的 detail 没有 reason），见 MarkResult.reason
   */
  reason?: string
  dir: string
}): string {
  const e = r.entity
  const verb = e.status === 'closed' ? '已了结' : '已重开'
  const lines = [
    `${verb}：${e.id}（${e.name}）`,
    `  status：${r.previousStatus} → ${e.status}`,
  ]
  if (r.reason) lines.push(`  理由：${r.reason}`)
  lines.push(`  目录未动：${r.dir}`)
  lines.push(
    e.status === 'closed'
      ? `  想接着做：sanji_mark { id: '${e.id}', status: 'active', reason: '...' }`
      : `  了结它：sanji_mark { id: '${e.id}', status: 'closed', reason: '...' }`,
  )
  return lines.join('\n')
}

export function formatUpdate(r: {
  entity: SanjiEntity
  dir: string
  previousName?: string
  previousEntry?: string | null
  previousStatus?: string
  reason?: string
  changes?: UpdateChanges
  entry?: EntryFact | null
  eventId?: string
  at?: string
}): string {
  const e = r.entity
  const lines = [`已更新：${e.id}（${e.name}）`]
  const ch = r.changes ?? {}
  if (ch.name) lines.push(`  名称：${ch.name.from} → ${ch.name.to}`)
  for (const [key, label] of [['project', '项目'], ['scope', '维护范围']] as const) {
    const change = ch[key]
    if (change) lines.push(`  ${label}：${change.from ?? '（未指定）'} → ${change.to ?? '（未指定）'}`)
  }
  if (ch.status) lines.push(`  status：${ch.status.from} → ${ch.status.to}`)
  if (ch.entry) {
    // 前后值只描述账本变更；只有实时入口事实带观察结论。
    const from = ch.entry.from ?? '（未指定）'
    const to =
      r.entry && r.entry.path === ch.entry.to ? describeEntry(r.entry) : ch.entry.to ?? '（未指定）'
    lines.push(`  入口：${from} → ${to}`)
  } else {
    lines.push(`  入口：${describeEntry(r.entry)}`)
  }
  if (r.reason) lines.push(`  理由：${r.reason}`)
  lines.push(`  目录未动：${r.dir}`)
  if (r.at) lines.push(`  记在 ${r.at}${r.eventId ? `（事件 ${r.eventId}）` : ''}`)
  return lines.join('\n')
}

// 别再写 formatFallback(value) 这种兜底渲染（P5-5，全仓零消费者）
// 工具返回的是已渲染的字符串（每个 RUNNERS 都调了对应的 format*），数据结构没配渲染函数这个前提在本仓库不成立
// fsp.remove 是零消费者但刻意保留：它是中文路径安全删除的唯一封装，删了会让人回去用会崩进程的 fs.rmSync
// 兜底的 JSON 渲染没有这种不可替代性
