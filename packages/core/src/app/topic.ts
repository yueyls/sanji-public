import path from 'node:path'
import type { SanjiEntity } from '../domain/entity.ts'
import { ctxFS, ctxSandbox, entityLayout, runInContext } from '../infra/context.ts'
import { SanjiError } from '../infra/errors.ts'
import { lstatPath, readDirEntries, readLines, readText } from '../infra/fsp.ts'
import { assertManagedPath } from '../infra/managed-path.ts'
import { dataRoot } from '../infra/paths.ts'
import { documentInventory, emptyCatalog, parseIndex } from './documents.ts'
import { documentDestination } from './relations.ts'
import { isBlacklistedName, LOOKUP_DIR_BUDGET } from './lookup.ts'
import { DECISION_LIMIT_MAX, decisionOf, isPending, supersededNoteIds } from './status.ts'

type Hit = { entity: SanjiEntity; source: string; text: string; rank: number; named: boolean }
const folders = new Set(['docs', 'research', 'scripts'])
const legacyFolders = new Set(['notes', 'reviews', 'artifacts'])
const fileLimit = 1024
const sizeLimitMiB = 16

class ScanBudget {
  entries = LOOKUP_DIR_BUDGET
  files = fileLimit
  bytes = sizeLimitMiB * 1024 * 1024
  skipped = new Set<string>()
  firstSkipped = ''

  async list(dir: string) {
    const entries = this.entries ? await readDirEntries(dir) : undefined
    if (!entries || entries.length > this.entries) {
      this.skipped.add(LOOKUP_DIR_BUDGET + ' 个目录项')
      if (!entries) return
      entries.length = this.entries
    }
    this.entries -= entries.length
    return entries.sort((a, b) => a.name.localeCompare(b.name))
  }

  async reserve(file: string) {
    if (!this.files) {
      this.skipped.add(fileLimit + ' 份正文及索引')
      return false
    }
    this.files--
    const info = await lstatPath(file)
    if (info?.type !== 'file' || info.size === undefined || !Number.isSafeInteger(info.size) || info.size < 0) {
      throw new Error('无法确认普通文件及大小')
    }
    if (info.size > this.bytes) {
      this.skipped.add(sizeLimitMiB + ' MiB')
      return false
    }
    this.bytes -= info.size
    return true
  }
}

function results(limit: number) {
  const shown: Hit[] = []
  let total = 0
  let legacy = 0
  return {
    shown,
    add(hit: Hit) {
      total++
      if (hit.named) legacy++
      const position = shown.findIndex(h => h.named === hit.named && h.rank > hit.rank)
      if (position !== -1) shown.splice(position, 0, hit)
      else shown.push(hit)
      if (shown.length > limit) shown.pop()
    },
    remaining() {
      return { count: total - shown.length, named: legacy - shown.filter(h => h.named).length }
    },
  }
}

function clip(value: string, length: number) {
  const text = value.replace(/\s+/g, ' ').trim()
  return text.length > length ? text.slice(0, length) + '…' : text
}

function excerpt(line: string, terms: string[]) {
  const lower = line.toLowerCase()
  let at = Infinity
  for (const term of terms) {
    const offset = lower.indexOf(term)
    if (offset >= 0 && offset < at) at = offset
  }
  const start = Number.isFinite(at) ? Math.max(0, at - 40) : 0
  return (start ? '…' : '') + clip(line.slice(start, start + 160), 142)
}

async function* files(dir: string, named: boolean, warnings: string[], budget: ScanBudget) {
  const queue = ['']
  for (const folder of queue) {
    const base = path.join(dir, folder)
    try {
      if (folder && budget.entries) await assertManagedPath(dir, base, '资料目录')
      const entries = await budget.list(base)
      if (!entries) return
      for (const e of entries) {
        const rel = path.posix.join(folder, e.name)
        if (isBlacklistedName(e.name, e.isDir) || /(?:^work$|(?:^|[-_.])(?:backups?|bak)(?:[-_.]|$)|备份)/i.test(e.name)) continue
        if (e.isDir && (folder || folders.has(e.name) || named && legacyFolders.has(e.name))) {
          queue.push(rel)
        } else if (e.isFile && (rel.startsWith('scripts/') || /\.(md|markdown)$/i.test(e.name))) {
          yield rel
        }
      }
    } catch (err) {
      warnings.push(base + '：' + String(err))
    }
  }
}

async function collect(entity: SanjiEntity, named: boolean, terms: string[], hits: ReturnType<typeof results>, warnings: string[], budget: ScanBudget, pending: boolean) {
  const dir = entity.dir!
  const metadata = [entity.name, entity.project, entity.id].filter(Boolean).join(' ').toLowerCase()
  const required = terms.filter(term => !metadata.includes(term))
  const scope = entity.scope?.toLowerCase() ?? ''
  const extra = required.filter(term => !scope.includes(term))
  const matches = (text: string) => {
    const lower = text.toLowerCase()
    if (pending || extra.length) return extra.every(t => lower.includes(t))
    return (required.length ? required : terms).some(t => lower.includes(t))
  }
  function add(rank: number, source: string, text: string) {
    hits.add({ entity, named, rank, source, text: excerpt(text, required.length ? required : terms) })
  }
  if (!pending && !extra.length) add(2, 'entity.yaml', [entity.project, entity.scope].filter(Boolean).join(' · '))
  const replaced = supersededNoteIds(entity.event_log)
  for (let i = entity.event_log.length - 1; i >= 0; i--) {
    const note = decisionOf(entity.event_log[i], i)
    if (!note || replaced.has(note.eventId)) continue
    const relevant = pending ? isPending(note) : note.kind === 'decision' || note.origin === 'feedback'
    if (!relevant || !matches(note.text)) continue
    const label = note.kind + (note.origin ? ' [' + note.origin + ']' : '')
    add(note.origin === 'feedback' ? 2 : 1, label + ' ' + note.at.slice(0, 10) + ' ' + note.eventId, note.text)
  }
  if (pending) return
  const catalog = emptyCatalog()
  const indexes = new Map<string, string>()
  const docs: string[] = []
  const scripts = new Set<string>()
  const tools: { target?: string; n: number; line: string }[] = []
  for await (const file of files(dir, named, warnings, budget)) {
    if (file.startsWith('scripts/') && file !== 'scripts/INDEX.md') {
      scripts.add(file)
      continue
    }
    if (/^(docs|research)\/INDEX\.md$/i.test(file)) {
      try {
        const full = path.join(dir, file)
        if (!await budget.reserve(full)) continue
        await assertManagedPath(dir, full, '文档索引')
        const text = await readText(full)
        parseIndex(path.posix.dirname(file), text, catalog)
        indexes.set(file, text)
      } catch (err) {
        warnings.push(entity.id + '/' + file + '：' + String(err))
        continue
      }
    }
    docs.push(file)
  }
  for (const issue of catalog.issues) warnings.push(entity.id + ' ' + issue)
  const priority = (file: string) => file === 'HANDOFF.md' || file === 'scripts/INDEX.md' || catalog.states.get(file) === 'current' ? 0 : 1
  docs.sort((a, b) => priority(a) - priority(b))
  for (const file of docs) {
    const state = catalog.states.get(file) ?? 'unknown'
    const index = indexes.has(file)
    const tool = file === 'scripts/INDEX.md'
    const rank = state === 'superseded' ? 8 : state === 'current' ? 0 : tool ? 3 :
      state === 'reference' || file.startsWith('research/') ? 5 : index ? 7 : 6
    let best: { n: number; text: string; score: number } | undefined
    let n = 0
    let heading = ''
    try {
      const full = path.join(dir, file)
      if (!index && !await budget.reserve(full)) continue
      const lines = index ? indexes.get(file)!.split(/\r\n|\n|\r/) : readLines(full)
      for await (const line of lines) {
        n++
        if (!line.trim()) continue
        const title = /^ {0,3}#{1,6}\s/.test(line)
        if (title) heading = line
        if (!matches(file + ' ' + heading + ' ' + line)) continue
        if (index && /^\s*[-*]\s+\[superseded\]/.test(line)) continue
        if (tool) {
          if (matches(line)) {
            const ref = /\]\(([^)]+)\)/.exec(line)?.[1] ??
              /^\s*\|\s*`?([^|`]+?)`?\s*\|/.exec(line)?.[1]
            let target: string | undefined
            if (ref) {
              try {
                target = path.posix.join('scripts', decodeURIComponent(ref).replace(/^scripts\//, ''))
              } catch {
                warnings.push(entity.id + '/scripts/INDEX.md:' + n + ' 链接编码异常')
              }
            }
            tools.push({ n, line, target })
          }
          continue
        }
        const direct = matches(line)
        const score = title ? Number(direct) : direct ? 3 : matches(heading) || matches(file) ? 2 : 1
        if (!best || score > best.score) best = { n, text: line, score }
        if (score === 3) break
      }
      if (best) {
        const link = documentDestination(catalog.rows.get(file)?.text)
        const source = '[' + state + '] ' + file + ':' + best.n
        add(rank, link ? source + ' ' + clip(link, 180) : source, best.text)
      }
    } catch (err) {
      warnings.push(entity.id + '/' + file + '：' + String(err))
    }
  }
  for (const { target, n, line } of tools) {
    const location = 'scripts/INDEX.md:' + n
    const script = target && scripts.delete(target) ? ' → ' + target : ''
    add(3, '[工具索引] ' + location + script, line)
  }
  for (const file of scripts) if (matches(file)) add(4, '[脚本] ' + file, '')
}

export async function topicContext(query?: string, id?: string, limit = 8, pending = false,
  historyHint?: (max: number) => string): Promise<string[]> {
  if (typeof pending !== 'boolean') throw new SanjiError('USAGE', 'pending 必须是布尔值')
  if (query === undefined && !pending) throw new SanjiError('USAGE', '请指定主题 query，或用 pending 单查待核实记录')
  if ((query !== undefined && (typeof query !== 'string' || !query.trim())) || (id !== undefined && !id.trim())) {
    throw new SanjiError('USAGE', '主题和指定的实体 ID 不能为空')
  }
  if (!Number.isInteger(limit) || limit < 1 || limit > 20) throw new SanjiError('USAGE', 'limit 需要 1..20 的整数')
  const root = dataRoot()
  const terms = query ? [...new Set(query.trim().toLowerCase().split(/\s+/))] : []
  const hits = results(limit)
  const budget = new ScanBudget()
  const warnings: string[] = []
  const sources = entityLayout() === 'named' ? [true] : id ? [false] : [false, true]
  for (const named of sources) {
    await runInContext(root, ctxFS(), ctxSandbox(), async () => {
      const inventory = await documentInventory(id)
      warnings.push(...inventory.warnings)
      for (const key of inventory.ids.reverse()) {
        await collect(inventory.scan.get(key)!, named, terms, hits, warnings, budget, pending)
        if (budget.skipped.size && !budget.firstSkipped) budget.firstSkipped = (named ? '旧命名 ' : '现行 ') + key
      }
    }, named ? 'named' : 'current')
  }
  const lines = [(pending ? '待核实记录：' : '主题：') + clip(query ?? '全部', 120) + ' · ' + root]
  if (pending) lines.push('仅列未被取代的等待与暂定假设，实际是否仍待确认请核对原文。')
  const { shown } = hits
  for (const entity of new Set(shown.map(h => h.entity))) {
    const group = shown.filter(h => h.entity === entity)
    const source = group[0].named ? '旧命名 · 只读 · ' : ''
    lines.push(`${entity.id}  ${clip(entity.name, 80)} [${source}${entity.status}]  ${path.relative(root, entity.dir!)}`)
    for (const hit of group) lines.push('  ' + hit.source + (hit.text ? '  ' + hit.text : ''))
  }
  if (!shown.length) lines.push('已查范围内没有命中。')
  const remaining = hits.remaining()
  if (remaining.count) {
    const hint = limit < 20 ? '可将 limit 调高至 20，或增加关键词' : '请增加关键词'
    lines.push(`另有 ${remaining.count} 条（含旧命名 ${remaining.named} 条），${hint}${id ? '' : '或指定实体'}。`)
    if (pending) lines.push(historyHint?.(DECISION_LIMIT_MAX) ?? '可按实体查 status，kind 选 wait 或 progress，limit 最多 ' + DECISION_LIMIT_MAX + '。')
  }
  if (remaining.named && sources.length > 1) lines.push('仅查旧命名资料：CLI 加 --named，DSH 传 named:true。')
  if (budget.skipped.size) {
    const hint = id ? '请直接查阅原文。' : '请指定实体 ID 复查，旧命名资料需保留旧目录选项。'
    lines.push('已超出资料扫描预算（' + [...budget.skipped].join('、') + '），结果不完整。首次跳过资料的实体为 ' + budget.firstSkipped + '。' + hint)
  }
  if (warnings.length) lines.push('扫描告警（结果可能不完整）：', ...warnings.slice(0, 3).map(s => clip(s, 180)))
  return lines
}
