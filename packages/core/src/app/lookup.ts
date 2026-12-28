import path from 'node:path'
import { SanjiError } from '../infra/errors.ts'
import { acceptsEntityDir, compareEntityId, dataRoot, isDayDir, isYearMonthDir, parseDirName } from '../infra/paths.ts'
import { loadYamlText } from '../infra/yaml.ts'
import * as fsp from '../infra/fsp.ts'
import { ctxFS, entityLayout } from '../infra/context.ts'
import { entryInfoOf, isSafeRelPath, normalizeRelPath, parseEntity } from '../domain/entity.ts'
import type { EntryInfo, SanjiEntity } from '../domain/entity.ts'
import { latestBriefs, supersededNoteIds, decisionOf } from './status.ts'
import type { DecisionEvent } from './status.ts'

export type LookupScope = 'entity' | 'file' | 'event' | 'shared' | 'legacy'

export interface LookupOpts {
  query?: string
  /** 兼容旧参数：true 等价 status:'all'；false 只保留 active */
  all?: boolean
  scope?: LookupScope | 'all'
  status?: 'active' | 'closed' | 'all'
  limit?: number
  offset?: number
}

export type LookupRole = 'doc' | 'research' | 'script' | 'other' | 'shared'

export interface LookupHit {
  label: string
  /** 所属现行实体的 id（legacy 组不填，避免被误当现行 id 传入 status） */
  entityId?: string
  name?: string
  project?: string
  scope?: string
  status?: 'active' | 'closed'
  path?: string
  absolutePath?: string
  entry?: string
  entryExists?: boolean | null
  fallbackEntry?: EntryInfo
  lastActiveAt?: string
  briefs?: DecisionEvent[]
  eventId?: string
  kind?: string
  origin?: DecisionEvent['origin']
  /** event / 旧档创建时间 */
  at?: string
  excerpt?: string
  superseded?: boolean
  /** 旧 Pipeline 归档标记 */
  archived?: boolean
  /** legacy 组：实际存在且安全的产物文件，path 相对旧实体目录 */
  files?: { path: string; absolutePath: string }[]
  role?: LookupRole
  /** legacy 组：该账本内非法、缺失或越界的 produced 指针数 */
  unavailable?: number
  /** legacy 组：旧账本原 id（独立字段，不属于现行 ID 映射） */
  legacyId?: string
}

export interface LookupGroup {
  scope: LookupScope
  matched: number
  offset: number
  /** 还有更多时的下一起始偏移；否则 null */
  nextOffset: number | null
  hits: LookupHit[]
}

export interface LookupResult {
  root: string
  /** 去首尾空白后的查询词；无词为空串 */
  query: string
  groups: LookupGroup[]
  warnings: string[]
  partial: boolean
}

export const LOOKUP_SCOPES: readonly LookupScope[] = ['entity', 'file', 'event', 'shared', 'legacy']

function availableScopes(): readonly LookupScope[] {
  return entityLayout() !== 'compatible' ? ['entity', 'file', 'event'] : LOOKUP_SCOPES
}
export const LOOKUP_DEFAULT_LIMIT = 10
export const LOOKUP_WORKLIST_LIMIT = 20
export const LOOKUP_LIMIT_MAX = 20
export const LOOKUP_ALL_LIMIT = 3
export const LOOKUP_DIR_BUDGET = 10000
/** 旧 Pipeline 每个账本最多检查的 produced 项数 */
export const LOOKUP_LEGACY_PER_MANIFEST = 200
/** 一次调用最多检查的旧 produced 项数 */
export const LOOKUP_LEGACY_TOTAL = 2000

const SCRIPT_EXTS = new Set(['.sh', '.bash', '.ps1', '.bat', '.cmd', '.py', '.js', '.mjs', '.cjs', '.ts', '.tsx', '.jsx', '.rb', '.go', '.rs', '.lua', '.java', '.cs', '.cpp', '.c', '.h', '.swift', '.kt'])
const DOC_EXTS = new Set(['.md', '.mdx', '.markdown', '.txt', '.rst', '.adoc', '.html', '.htm', '.pdf', '.doc', '.docx'])
const SHARED_DOC_EXTS = new Set(['.md', '.mdx', '.markdown', '.txt', '.rst', '.adoc', '.html', '.htm', '.json', '.yaml', '.yml', '.csv'])
const BLACKLIST_DIRS = new Set(['node_modules', 'dependencies', 'dependency', 'vendor', 'vendors', 'dist', 'build', 'out', 'target', 'coverage', 'logs', 'log', 'raw', 'backup', 'backups', 'tmp', 'temp', 'cache', 'caches', '__pycache__', '.pytest_cache', '.venv', 'venv', 'env', 'plugins', 'pipeline'])
const BAD_FILE_EXTS = new Set(['.log', '.tmp', '.temp', '.bak', '.backup', '.orig', '.swp', '.swo', '.pyc', '.pyo', '.map', '.min.js', '.min.css', '.lock'])
const SYSTEM_ROOT_FILES = new Set(['entity.yaml', 'view.json'])
const SHARED_ROOTS = ['specs', 'domain-models'] as const
const SHARED_MAX_DEPTH = 4
const ENTITY_CANDIDATE_ROOTS = ['docs', 'research', 'scripts', 'src', 'package'] as const

function slash(p: string): string {
  return p.replace(/\\/g, '/')
}

function lower(s: string): string {
  return s.toLowerCase()
}

function compareCodepoint(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}

function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

/** 时间倒序：较新在前；缺失/非法时间排最后 */
function compareTimeDesc(a: string, b: string): number {
  const ta = Date.parse(a)
  const tb = Date.parse(b)
  const fa = Number.isFinite(ta) ? ta : -Infinity
  const fb = Number.isFinite(tb) ? tb : -Infinity
  return fa === fb ? 0 : fb > fa ? 1 : -1
}

function makeWarner(given?: (msg: string) => void): { list: string[]; push: (m: string) => void } {
  const list: string[] = []
  return {
    list,
    push(m: string) {
      list.push(m)
      try {
        given?.(m)
      } catch {
        // 告警回调自身的错误不能打断只读查询
      }
    },
  }
}

function normalizeOpts(opts: LookupOpts): {
  query: string
  hasQuery: boolean
  scope: LookupScope | 'all'
  status: 'active' | 'closed' | 'all'
  limit: number
  offset: number
} {
  if (opts === null || typeof opts !== 'object' || Array.isArray(opts)) {
    throw new SanjiError('USAGE', 'lookup 参数必须是对象', '例如 { query: "关键词", scope: "entity" }；省略即工作清单')
  }
  for (const k of ['all', 'limit', 'offset'] as const) {
    const v = (opts as unknown as Record<string, unknown>)[k]
    if (v !== undefined && typeof v !== typeof (k === 'all' ? true : 1)) {
      throw new SanjiError('USAGE', `${k} 类型非法：${String(v)}`, k === 'all' ? 'all 只接受布尔值或省略' : `${k} 只接受整数`)
    }
  }
  if (opts.query !== undefined && typeof opts.query !== 'string') {
    throw new SanjiError('USAGE', 'query 必须是字符串', '没有关键词时省略 query；它只接受字符串')
  }
  const query = (opts.query ?? '').trim()
  const hasQuery = query !== ''
  const rawScope = opts.scope
  if (rawScope !== undefined && rawScope !== 'all' && !availableScopes().includes(rawScope as LookupScope)) {
    throw new SanjiError('USAGE', `未知的 scope：${String(rawScope)}`, 'scope 只能是 ' + availableScopes().join(' / ') + ' 或 all')
  }
  let scope: LookupScope | 'all'
  if (!hasQuery) {
    if (rawScope !== undefined && rawScope !== 'entity') {
      throw new SanjiError('USAGE', '没有关键词时只支持实体工作清单（scope 省略或 entity）', '工作清单不枚举文件；查其他范围请带 query')
    }
    scope = 'entity'
  } else {
    scope = rawScope ?? 'all'
  }
  if (opts.status !== undefined && opts.status !== 'active' && opts.status !== 'closed' && opts.status !== 'all') {
    throw new SanjiError('USAGE', `未知的 status：${String(opts.status)}`, 'status 只能是 active / closed / all；只约束现行实体组')
  }
  let status: 'active' | 'closed' | 'all'
  if (opts.status !== undefined) status = opts.status
  else if (opts.all === true) status = 'all'
  else if (opts.all === false) status = 'active'
  else status = hasQuery ? 'all' : 'active'
  if (opts.limit !== undefined && (typeof opts.limit !== 'number' || !Number.isInteger(opts.limit) || opts.limit < 1 || opts.limit > LOOKUP_LIMIT_MAX)) {
    throw new SanjiError('USAGE', `limit 必须是 1..${LOOKUP_LIMIT_MAX} 的整数，收到：${String(opts.limit)}`, '单组默认 ' + LOOKUP_DEFAULT_LIMIT + '，工作清单默认和上限均为 20')
  }
  if (opts.offset !== undefined && (typeof opts.offset !== 'number' || !Number.isInteger(opts.offset) || opts.offset < 0)) {
    throw new SanjiError('USAGE', `offset 必须是非负整数，收到：${String(opts.offset)}`, 'offset 是命中列表的零基偏移')
  }
  if (scope === 'all' && (typeof opts.limit === 'number' || typeof opts.offset === 'number')) {
    throw new SanjiError('USAGE', 'scope=all 时每组固定最多 3 条，不接受 limit / offset', '要分页请指定单组，如 { query: "关键词", scope: "entity", limit: 10, offset: 0 }')
  }
  const limit = typeof opts.limit === 'number'
    ? opts.limit
    : scope === 'all'
      ? LOOKUP_ALL_LIMIT
      : scope === 'entity' && !hasQuery
        ? LOOKUP_WORKLIST_LIMIT
        : LOOKUP_DEFAULT_LIMIT
  return { query, hasQuery, scope, status, limit, offset: typeof opts.offset === 'number' ? opts.offset : 0 }
}

interface DirItem {
  name: string
  type: 'file' | 'directory' | 'other'
}

/**
 * 只读扫描上下文：共享目录项预算 + 不跟随链接的逐项检查
 * 宿主 ctx.fs 注入时用 resolve/listDir/lstat；独立调用用 node:fs 回退。
 */
class Scanner {
  root: string
  fs: ReturnType<typeof ctxFS>
  rootPresent = false
  partial = false
  entriesSeen = 0
  rawWarn: (msg: string) => void
  budgetWarned = false
  warnedNoLstat = false
  warnedNoContains = false
  warnCount = 0

  constructor(root: string, warn: (msg: string) => void) {
    this.root = root
    this.rawWarn = warn
    this.fs = ctxFS()
  }

  note(msg: string): void {
    this.warnCount++
    this.rawWarn(msg)
  }

  warnRun(msg: string): void {
    this.partial = true
    this.warnCount++
    this.rawWarn(msg)
  }

  hitBudget(): void {
    if (this.budgetWarned) {
      this.partial = true
      return
    }
    this.budgetWarned = true
    this.warnRun(`[sanji] 目录项预算 ${LOOKUP_DIR_BUDGET} 已用尽，停止继续枚举；结果不完整（partial）。请缩小关键词或指定单组范围`)
  }

  async lstat(p: string): Promise<{ type: string; size?: number } | undefined> {
    return fsp.lstatPath(p)
  }

  async probeRoot(): Promise<void> {
    let info: { type: string } | undefined
    try {
      info = await this.lstat(this.root)
    } catch (err) {
      this.warnRun(`[sanji] 无法检查数据根 ${this.root}：${errText(err)}；结果不完整`)
      return
    }
    if (!info) {
      this.note(`[sanji] 数据根不存在：${this.root}（尚未创建；按空库处理，不是扫描失败）`)
      return
    }
    if (info.type === 'symlink') {
      this.warnRun(`[sanji] 数据根 ${this.root} 本身是符号链接/联接；按不跟随链接规则不扫描，结果不完整`)
      return
    }
    if (info.type !== 'directory') {
      this.warnRun(`[sanji] 数据根 ${this.root} 不是目录；未扫描，结果不完整`)
      return
    }
    this.rootPresent = true
  }

  async listDir(dir: string): Promise<DirItem[]> {
    if (this.entriesSeen >= LOOKUP_DIR_BUDGET) {
      this.hitBudget()
      return []
    }
    if (dir === this.root && !this.rootPresent) return []
    // 对调用方给出的目录先做 canonical 复核（在 resolve/listDir 之前）；缺 contains 能力时告警不乐观放行
    if (this.fs) {
      if (typeof this.fs.lstat !== 'function' || typeof this.fs.contains !== 'function') {
        if (typeof this.fs.lstat !== 'function' && !this.warnedNoLstat) {
          this.warnedNoLstat = true
          this.warnRun('[sanji] 宿主 ctx.fs 缺少 lstat，无法确认目录与文件不是符号链接；结果不完整（partial）')
        } else if (typeof this.fs.contains !== 'function' && !this.warnedNoContains) {
          this.warnedNoContains = true
          this.warnRun('[sanji] 宿主 ctx.fs 缺少 contains，无法复核目录边界；结果不完整（partial）')
        } else {
          this.partial = true
        }
        return []
      }
      try {
        const ok = dir === this.root ? true : await fsp.containsPath(this.root, dir)
        if (!ok) {
          this.warnRun(`[sanji] 目录 ${slash(path.relative(this.root, dir)) || '.'} 不在数据根边界内，已跳过`)
          return []
        }
      } catch (err) {
        this.warnRun(`[sanji] 无法复核目录 ${slash(path.relative(this.root, dir)) || '.'} 的边界：${errText(err)}；已跳过`)
        return []
      }
    }
    let names: string[]
    if (this.fs) {
      if (typeof this.fs.lstat !== 'function') {
        if (!this.warnedNoLstat) {
          this.warnedNoLstat = true
          this.warnRun('[sanji] 宿主 ctx.fs 缺少 lstat，无法确认目录与文件不是符号链接；需要链接边界检查的范围已跳过，结果不完整（partial）')
        } else {
          this.partial = true
        }
        return []
      }
      try {
        const target = await this.fs.resolve(dir, { cwd: this.root })
        const entries = await this.fs.listDir(target)
        names = entries.map((e) => e.name)
      } catch (err) {
        this.warnRun(`[sanji] 无法列出目录 ${slash(path.relative(this.root, dir)) || '.'}：${errText(err)}；该目录未扫描，结果不完整`)
        return []
      }
    } else {
      try {
        names = await fsp.readDirNames(dir)
      } catch (err) {
        this.warnRun(`[sanji] 无法列出目录 ${slash(path.relative(this.root, dir)) || '.'}：${errText(err)}；该目录未扫描，结果不完整`)
        return []
      }
    }
    names.sort(compareCodepoint)
    const out: DirItem[] = []
    for (const name of names) {
      if (this.entriesSeen >= LOOKUP_DIR_BUDGET) {
        this.hitBudget()
        break
      }
      this.entriesSeen++
      // 不信任目录枚举器给的名字：拒绝含路径分隔符、盘符/冒号、控制字符或 . / .. 的条目，防出界
      if (
        typeof name !== 'string' ||
        name === '' ||
        name === '.' ||
        name === '..' ||
        /[\/\\:\0-\x1f\x7f]/.test(name) ||
        path.basename(name) !== name
      ) {
        this.warnRun(`[sanji] 目录枚举返回了非法条目名，已忽略：${JSON.stringify(name)}`)
        continue
      }
      const abs = path.join(dir, name)
      let info: { type: string } | undefined
      try {
        info = await fsp.lstatPath(abs)
      } catch (err) {
        this.warnRun(`[sanji] 无法检查路径 ${slash(path.relative(this.root, abs))}（${errText(err)}）：已跳过，结果不完整`)
        continue
      }
      if (!info) continue
      if (info.type === 'file') out.push({ name, type: 'file' })
      else if (info.type === 'directory') {
        // 子目录进入前也先复核其 canonical 归属（宿主有 contains 时）
        if (this.fs) {
          try {
            if (!(await fsp.containsPath(dir, abs))) {
              this.warnRun(`[sanji] 目录 ${slash(path.relative(this.root, abs))} 不在上级目录边界内，已跳过`)
              continue
            }
          } catch (err) {
            this.warnRun(`[sanji] 无法复核目录 ${slash(path.relative(this.root, abs))} 的边界：${errText(err)}；已跳过`)
            continue
          }
        }
        out.push({ name, type: 'directory' })
      }
      // 符号链接、联接、设备等一律不进入候选，不跟随
    }
    return out
  }

  /**
   * 检查 base 内的相对路径：逐段 lstat 拒绝任何链接/联接，并以 canonical/semantic containment 复核。
   * 宿主缺 contains 或宿主边界检查失败 → 告警并返回 false（不乐观放行）。
   */
  async safeFile(base: string, rel: string): Promise<boolean> {
    if (!isSafeRelPath(rel) || rel.includes('\0')) return false
    const segs = normalizeRelPath(rel).split('/').filter((s) => s !== '' && s !== '.')
    if (segs.length === 0 || segs.includes('..')) return false
    if (this.fs && typeof this.fs.contains !== 'function') {
      if (!this.warnedNoContains) {
        this.warnedNoContains = true
        this.warnRun('[sanji] 宿主 ctx.fs 缺少 contains，无法复核边界（除逐段 lstat 外）；依赖该复核的候选已跳过，结果不完整')
      } else {
        this.partial = true
      }
      return false
    }
    let cur = base
    for (let i = 0; i < segs.length; i++) {
      cur = path.join(cur, segs[i])
      let info: { type: string } | undefined
      try {
        info = await fsp.lstatPath(cur)
      } catch (err) {
        // IO/权限/宿主失败不是“确定不存在”或越界：必须告警并置 partial，不能静默当作普通坏指针
        this.warnRun(`[sanji] 无法检查候选路径 ${slash(path.relative(this.root, cur))}：${errText(err)}；该候选未验证`)
        return false
      }
      if (!info) return false
      if (i < segs.length - 1) {
        if (info.type !== 'directory') return false
      } else if (info.type !== 'file') return false
    }
    try {
      return await fsp.containsPath(base, path.join(base, ...segs))
    } catch (err) {
      this.warnRun(`[sanji] 无法复核 ${slash(path.relative(this.root, path.join(base, ...segs)))} 的边界：${errText(err)}；该候选未验证`)
      return false
    }
  }
}

/**
 * 定位器专用只读扫描：与 scanEntities 保留同样的年月日分层、id 校验与同 id 冲突裁决，
 * 但每一层都先 lstat（拒绝链接/联接）再进入，绝不使用默认会跟随目录链接的 scanEntities。
 */
async function safeScan(sc: Scanner): Promise<Map<string, SanjiEntity>> {
  const result = new Map<string, SanjiEntity>()
  if (!sc.rootPresent) return result
  if (sc.fs && (typeof sc.fs.lstat !== 'function' || typeof sc.fs.contains !== 'function')) {
    if (typeof sc.fs.lstat !== 'function' && !sc.warnedNoLstat) {
      sc.warnedNoLstat = true
      sc.warnRun('[sanji] 宿主 ctx.fs 缺少 lstat，无法确认目录与账本不是符号链接；现行实体未扫描，结果不完整')
    } else if (typeof sc.fs.contains !== 'function' && !sc.warnedNoContains) {
      sc.warnedNoContains = true
      sc.warnRun('[sanji] 宿主 ctx.fs 缺少 contains，无法复核边界；现行实体未扫描，结果不完整')
    } else {
      sc.partial = true
    }
    return result
  }
  const pickedName = new Map<string, { parsedName: string; dirName: string }>()
  const candidates = new Map<string, string[]>()
  const rootItems = await sc.listDir(sc.root)
  for (const ym of rootItems) {
    if (ym.type !== 'directory' || !isYearMonthDir(ym.name)) continue
    const ymDir = path.join(sc.root, ym.name)
    const ymItems = await sc.listDir(ymDir)
    for (const d of ymItems) {
      if (d.type !== 'directory' || !isDayDir(d.name)) continue
      const dayDir = path.join(ymDir, d.name)
      const dayItems = await sc.listDir(dayDir)
      for (const leaf of dayItems) {
        if (leaf.type !== 'directory') continue
        if (!acceptsEntityDir(ym.name, d.name, leaf.name)) continue
        const leafDir = path.join(dayDir, leaf.name)
        const parsed = parseDirName(leaf.name)
        if (!parsed) {
          if (leaf.name.includes('--')) {
            sc.warnRun(`[sanji] 目录 ${leaf.name} 看起来是实体目录，但名字解析不出 <name>--<id>，已跳过`)
          }
          continue
        }
        let contained = false
        try {
          contained = await fsp.containsPath(sc.root, leafDir)
        } catch (err) {
          sc.warnRun(`[sanji] 无法复核实体目录 ${leaf.name} 是否在数据根内：${errText(err)}；已跳过`)
          continue
        }
        if (!contained) {
          sc.warnRun(`[sanji] 实体目录 ${leaf.name} 不在数据根边界内，已跳过`)
          continue
        }
        const leafItems = await sc.listDir(leafDir)
        const ledger = leafItems.find((x) => x.name === 'entity.yaml')
        if (!ledger || ledger.type !== 'file') {
          sc.warnRun(`[sanji] 目录 ${leaf.name} 的名字像实体目录，但没有可读的普通 entity.yaml，已跳过`)
          continue
        }
        const file = path.join(leafDir, 'entity.yaml')
        try {
          const text = await fsp.readText(file)
          const e = parseEntity(text)
          e.dir = leafDir
          if (e.id !== parsed.id) {
            sc.warnRun(`[sanji] 实体目录 ${leaf.name} 的 entity.yaml id（${e.id}）与目录名不一致（${parsed.id}），已跳过`)
            continue
          }
          const list = candidates.get(e.id) ?? []
          list.push(leafDir)
          candidates.set(e.id, list)
          const picked = pickedName.get(e.id)
          if (
            picked === undefined ||
            compareCodepoint(parsed.name, picked.parsedName) < 0 ||
            (parsed.name === picked.parsedName && compareCodepoint(leaf.name, picked.dirName) < 0)
          ) {
            result.set(e.id, e)
            pickedName.set(e.id, { parsedName: parsed.name, dirName: leaf.name })
          }
        } catch (err) {
          sc.warnRun(`[sanji] 实体目录 ${leaf.name} 的 entity.yaml 解析失败，已跳过：${errText(err)}`)
        }
      }
    }
  }
  for (const [id, dirs] of candidates) {
    if (dirs.length < 2) continue
    const chosen = result.get(id)?.dir ?? ''
    sc.note(`[sanji] 实体 ${id} 有 ${dirs.length} 份 entity.yaml，按目录名码点序最小选中：${chosen}；全部候选：${dirs.join(' / ') }`)
  }
  return result
}

function lastAtOf(e: SanjiEntity): string {
  const log = e.event_log ?? []
  const last = log.length > 0 ? log[log.length - 1] : undefined
  return typeof last?.at === 'string' ? last.at : ''
}

function entryRelOf(e: SanjiEntity): string | null {
  try {
    return entryInfoOf(e).path
  } catch {
    return null
  }
}

function entityHit(e: SanjiEntity, root: string): LookupHit {
  const dir = e.dir ?? ''
  const hit: LookupHit = {
    label: e.name || e.id,
    entityId: e.id,
    name: e.name,
    status: e.status,
    path: slash(path.relative(root, dir)),
    absolutePath: dir,
    lastActiveAt: lastAtOf(e),
    briefs: latestBriefs(e),
  }
  const entry = entryRelOf(e)
  if (entry !== null) hit.entry = entry
  if (e.project) hit.project = e.project
  if (e.scope) hit.scope = e.scope
  return hit
}

function matchesEntityStatus(e: SanjiEntity, status: 'active' | 'closed' | 'all'): boolean {
  return status === 'all' || e.status === status
}

function sortEntitiesByActivity(rows: SanjiEntity[]): SanjiEntity[] {
  return rows.sort((a, b) => compareTimeDesc(lastAtOf(a), lastAtOf(b)) || compareEntityId(b.id, a.id))
}

function lookupEntities(sc: Scanner, scan: Map<string, SanjiEntity>, n: ReturnType<typeof normalizeOpts>): LookupHit[] {
  if (!n.hasQuery) {
    const rows = [...scan.values()].filter((e) => matchesEntityStatus(e, n.status))
    return sortEntitiesByActivity(rows).map((e) => entityHit(e, sc.root))
  }
  const q = lower(n.query)
  const ranked: { e: SanjiEntity; rank: number }[] = []
  for (const e of scan.values()) {
    if (!matchesEntityStatus(e, n.status)) continue
    const name = lower(e.name)
    const id = lower(e.id)
    const entry = entryRelOf(e)
    const ent = entry === null ? '' : lower(entry)
    let rank: number | undefined
    if (name === q || id === q) rank = 0
    else if (ent !== '' && ent === q) rank = 1
    else if (name.includes(q) || id.includes(q) || (ent !== '' && ent.includes(q))) rank = 2
    else if (e.project || e.scope) {
      const text = lower([e.name, e.project, e.scope].join(' '))
      if (q.split(/\s+/).every(word => text.includes(word))) rank = 3
    }
    if (rank !== undefined) ranked.push({ e, rank })
  }
  // 精确名/ID 先 → 同档按最后账本活动倒序 → 数值 ID 倒序兜底
  ranked.sort(
    (a, b) =>
      a.rank - b.rank ||
      compareTimeDesc(lastAtOf(a.e), lastAtOf(b.e)) ||
      compareEntityId(b.e.id, a.e.id),
  )
  return ranked.map((x) => entityHit(x.e, sc.root))
}

function excerptAround(text: string, qLower: string): string {
  const i = qLower === '' ? -1 : lower(text).indexOf(qLower)
  if (i < 0) return text.length > 240 ? text.slice(0, 240) + '…' : text
  const start = Math.max(0, i - 24)
  const end = Math.min(text.length, i + Math.max(qLower.length, 220))
  return (start > 0 ? '…' : '') + text.slice(start, end) + (end < text.length ? '…' : '')
}

function lookupEvents(scan: Map<string, SanjiEntity>, n: ReturnType<typeof normalizeOpts>, status: 'active' | 'closed' | 'all'): LookupHit[] {
  const q = lower(n.query)
  const out: { hit: LookupHit; superseded: boolean; at: string; entityId: string; index: number }[] = []
  for (const e of scan.values()) {
    if (!matchesEntityStatus(e, status)) continue
    const log = e.event_log ?? []
    const sup = supersededNoteIds(log)
    log.forEach((ev, index) => {
      const item = decisionOf(ev, index)
      if (!item) return
      // 只查 note 原文 / mark 理由，以及精确 eventId；不按 kind、状态或实体名搜出一串历史
      const idExact = lower(item.eventId) === q
      const textHit = lower(item.text).includes(q)
      if (!idExact && !textHit) return
      const isSup = item.type === 'note' && sup.has(item.eventId)
      const hit: LookupHit = {
        label: item.eventId,
        entityId: e.id,
        status: e.status,
        eventId: item.eventId,
        kind: item.type === 'mark' ? 'mark' : item.kind,
        ...(item.origin && { origin: item.origin }),
        at: item.at,
        excerpt: textHit ? excerptAround(item.text, q) : excerptAround(item.text, ''),
        superseded: isSup,
      }
      out.push({ hit, superseded: isSup, at: item.at, entityId: e.id, index })
    })
  }
  // 未取代在前 → 时间倒序 → 数值实体 ID 倒序 → 原账本位置升序（同实体稳定）
  out.sort((a, b) => {
    const sa = (a.superseded ? 1 : 0) - (b.superseded ? 1 : 0)
    if (sa !== 0) return sa
    return compareTimeDesc(a.at, b.at) || compareEntityId(b.entityId, a.entityId) || a.index - b.index
  })
  return out.map((x) => x.hit)
}

async function lookupShared(sc: Scanner, q: string): Promise<LookupHit[]> {
  if (!sc.rootPresent) return []
  const lq = lower(q)
  const cands: { hit: LookupHit; rank: number; path: string }[] = []
  for (const sharedRoot of SHARED_ROOTS) {
    const baseAbs = path.join(sc.root, sharedRoot)
    let info: { type: string } | undefined
    try {
      info = await fsp.lstatPath(baseAbs)
    } catch (err) {
      sc.warnRun(`[sanji] 无法检查共享根 ${sharedRoot}：${errText(err)}；该根未扫描，结果不完整`)
      continue
    }
    if (!info) continue // 缺根是正常空，不算 partial
    if (info.type === 'symlink') {
      sc.warnRun(`[sanji] 共享根 ${sharedRoot} 是符号链接/联接，按不跟随链接规则跳过；该根未扫描`)
      continue
    }
    if (info.type !== 'directory') continue
    await walkShared(sc, baseAbs, sharedRoot, [], lq, cands)
  }
  cands.sort((a, b) => a.rank - b.rank || compareCodepoint(a.path, b.path))
  return cands.map((c) => c.hit)
}

async function walkShared(
  sc: Scanner,
  dirAbs: string,
  sharedRoot: string,
  relSegs: string[],
  lq: string,
  cands: { hit: LookupHit; rank: number; path: string }[],
): Promise<void> {
  if (relSegs.length >= SHARED_MAX_DEPTH) return
  const items = await sc.listDir(dirAbs)
  for (const it of items) {
    // 黑名单在递归前判，不进入点/下划线/依赖/日志/原始/备份/缓存/构建目录
    if (isBlacklistedName(it.name, it.type === 'directory')) continue
    const segs = [...relSegs, it.name]
    const abs = path.join(dirAbs, it.name)
    if (it.type === 'directory') {
      await walkShared(sc, abs, sharedRoot, segs, lq, cands)
      continue
    }
    if (it.type !== 'file') continue
    if (segs.length > SHARED_MAX_DEPTH) continue
    if (!SHARED_DOC_EXTS.has(path.extname(lower(it.name)))) continue
    const relRoot = segs.join('/')
    const hay = lower(relRoot)
    const lname = lower(it.name)
    const stem = lname.includes('.') ? lname.slice(0, lname.lastIndexOf('.')) : lname
    let rank: number | undefined
    if (lname === lq || stem === lq || hay === lq) rank = 0
    else if (lname.includes(lq) || stem.includes(lq)) rank = 1
    else if (hay.includes(lq)) rank = 2
    if (rank === undefined) continue
    // 命中的共享文件也要复核确实属于该共享根/数据根边界（不信任枚举结果，防链接/越界）
    let bounded = false
    try {
      bounded = await fsp.containsPath(sc.root, abs)
    } catch (err) {
      sc.warnRun(`[sanji] 无法复核共享文件 ${sharedRoot}/${relRoot} 的边界：${errText(err)}；该候选未验证`)
    }
    if (!bounded) continue
    const hit: LookupHit = {
      label: relRoot,
      path: sharedRoot + '/' + relRoot,
      absolutePath: abs,
      role: 'shared',
    }
    cands.push({ hit, rank, path: hit.path as string })
  }
}

function roleForEntityFile(rel: string): LookupRole {
  const segs = rel.split('/').filter((s) => s !== '')
  const top = segs.length > 1 ? lower(segs[0]) : ''
  if (top === 'docs') return 'doc'
  if (top === 'research') return 'research'
  if (top === 'scripts') return 'script'
  if (top === 'src' || top === 'package') return 'other'
  // 根级文件按扩展名/名字给 doc/script/other
  const base = lower(segs[segs.length - 1] ?? '')
  const ext = path.extname(base)
  if (SCRIPT_EXTS.has(ext)) return 'script'
  if (DOC_EXTS.has(ext) || /^(readme|index)(\.|$)/.test(base)) return 'doc'
  return 'other'
}

export function isBlacklistedName(name: string, isDir: boolean): boolean {
  const low = lower(name)
  if (name.startsWith('.') || name.startsWith('_')) return true
  if (isDir) return BLACKLIST_DIRS.has(low)
  return BAD_FILE_EXTS.has(path.extname(low))
}

interface FileCand {
  hit: LookupHit
  rank: number
  rel: string
  isEntry: boolean
}

async function lookupFiles(sc: Scanner, scan: Map<string, SanjiEntity>, q: string, status: 'active' | 'closed' | 'all'): Promise<LookupHit[]> {
  if (!sc.rootPresent) return []
  const lq = lower(q)
  const cands: FileCand[] = []
  const entities = [...scan.values()].filter((e) => matchesEntityStatus(e, status))
  entities.sort((a, b) => compareEntityId(a.id, b.id))
  for (const e of entities) {
    const base = e.dir
    if (!base) continue
    // 候选：实体根的直接文件；docs/research/scripts/src/package 本层的文件与其直接子目录一层的文件
    const files: { rel: string; abs: string }[] = []
    const seenRel = new Set<string>()
    const addFile = (rel: string, abs: string): void => {
      if (seenRel.has(rel)) return
      seenRel.add(rel)
      files.push({ rel, abs })
    }
    const rootItems = await sc.listDir(base)
    for (const it of rootItems) {
      if (it.type !== 'file') continue
      if (SYSTEM_ROOT_FILES.has(lower(it.name)) || isBlacklistedName(it.name, false)) continue
      addFile(it.name, path.join(base, it.name))
    }
    const roots = entityLayout() === 'named' ? [...ENTITY_CANDIDATE_ROOTS, 'notes', 'reviews', 'artifacts'] : ENTITY_CANDIDATE_ROOTS
    for (const top of roots) {
      const ti = rootItems.find((x) => x.name === top && x.type === 'directory')
      if (!ti) continue
      const topAbs = path.join(base, top)
      const level1 = await sc.listDir(topAbs)
      for (const it of level1) {
        // 黑名单先判，禁止进入 logs/raw/cache/node_modules 等目录再事后过滤
        if (isBlacklistedName(it.name, it.type === 'directory')) continue
        const abs = path.join(topAbs, it.name)
        if (it.type === 'file') addFile(top + '/' + it.name, abs)
        else if (it.type === 'directory') {
          // 只下探一层：列出该直接子目录里的普通文件，不再继续递归
          const level2 = await sc.listDir(abs)
          for (const sub of level2) {
            if (sub.type !== 'file') continue
            if (isBlacklistedName(sub.name, false)) continue
            addFile(top + '/' + it.name + '/' + sub.name, path.join(abs, sub.name))
          }
        }
      }
    }
    // 显式 entry 可能在候选范围之外/更深：逐段 lstat + containment 验证为真实普通非链接文件后才纳入
    const entryRel = entryRelOf(e)
    if (entryRel !== null && !seenRel.has(entryRel)) {
      let ok = false
      try {
        ok = await sc.safeFile(base, entryRel)
      } catch (err) {
        sc.warnRun(`[sanji] 无法验证显式入口 ${e.id}/${entryRel}：${errText(err)}`)
        ok = false
      }
      if (ok) {
        const abs = path.join(base, ...normalizeRelPath(entryRel).split('/').filter((s) => s !== '' && s !== '.'))
        addFile(normalizeRelPath(entryRel), abs)
      }
    }
    for (const f of files) {
      const segs = f.rel.split('/')
      const name = segs[segs.length - 1]
      const lname = lower(name)
      const stem = lname.includes('.') ? lname.slice(0, lname.lastIndexOf('.')) : lname
      const lrel = lower(f.rel)
      let rank: number | undefined
      if (lname === lq || stem === lq) rank = 0
      else if (lname.includes(lq) || stem.includes(lq)) rank = 1
      else if (lrel.includes(lq)) rank = 2
      if (rank === undefined) continue
      // 每个命中文件在返回前复核 canonical containment，确认落入所属实体目录（不依赖枚举顺序或 entry 特判）
      let bounded = false
      try {
        bounded = await fsp.containsPath(base, f.abs)
      } catch (err) {
        sc.warnRun(`[sanji] 无法复核实体文件 ${e.id}/${f.rel} 的边界：${errText(err)}；该候选未验证`)
      }
      if (!bounded) continue
      // 每个候选都经 listDir 逐项 lstat 或显式入口 safeFile 验证为普通非链接文件
      const isEntry = entryRel !== null && normalizeRelPath(entryRel) === f.rel
      const hit: LookupHit = {
        label: f.rel,
        entityId: e.id,
        status: e.status,
        path: f.rel,
        absolutePath: f.abs,
        role: roleForEntityFile(f.rel),
      }
      if (entryRel !== null) hit.entry = entryRel
      cands.push({ hit, rank, rel: f.rel, isEntry })
    }
  }
  // 匹配档位 → 同档已登记且确实存在的入口优先 → 稳定相对路径 → 实体数值 ID 倒序
  cands.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank
    if (a.isEntry !== b.isEntry) return a.isEntry ? -1 : 1
    return compareCodepoint(a.rel, b.rel) || compareEntityId(b.hit.entityId ?? '', a.hit.entityId ?? '')
  })
  return cands.map((c) => c.hit)
}

interface LegacyState {
  pointersChecked: number
}

/** 归一化旧 produced.path：非法/越界返回 undefined；旧路径是相对旧实体目录 */
function normalizeLegacyPointer(raw: unknown): string | undefined {
  if (typeof raw !== 'string' || raw.includes('\0') || !isSafeRelPath(raw)) return undefined
  const norm = normalizeRelPath(raw)
  if (norm.startsWith('/') || /^[A-Za-z]:/.test(norm)) return undefined
  const segs = norm.split('/').filter((s) => s !== '' && s !== '.')
  if (segs.length === 0 || segs.includes('..')) return undefined
  return segs.join('/')
}

async function listLegacy(sc: Scanner, q: string, state: LegacyState): Promise<LookupHit[]> {
  if (!sc.rootPresent) return []
  const pipeline = path.join(sc.root, 'Pipeline')
  let pinfo: { type: string } | undefined
  try {
    pinfo = await fsp.lstatPath(pipeline)
  } catch (err) {
    sc.warnRun(`[sanji] 无法检查旧 Pipeline 根：${errText(err)}；旧档未扫描，结果不完整`)
    return []
  }
  if (!pinfo) return []
  if (pinfo.type === 'symlink') {
    sc.warnRun('[sanji] Pipeline 根是符号链接/联接，按不跟随链接规则跳过；旧档未扫描')
    return []
  }
  if (pinfo.type !== 'directory') return []
  try {
    if (!(await fsp.containsPath(sc.root, pipeline))) {
      sc.warnRun('[sanji] 旧 Pipeline 根不在数据根边界内，已跳过')
      return []
    }
  } catch (err) {
    sc.warnRun(`[sanji] 无法复核旧 Pipeline 根边界：${errText(err)}；旧档未扫描`)
    return []
  }
  // 只认 Pipeline/<name>--<id>/entity.yaml 与 Pipeline/_archive/<name>--<id>/entity.yaml；绝无年月层
  const legacyDirNameRe = /^(.+)--(\d{8}-\d+)$/
  const dirs: { name: string; abs: string; archived: boolean; relPrefix: string }[] = []
  const pipelineItems = await sc.listDir(pipeline)
  for (const it of pipelineItems) {
    if (it.type !== 'directory' || it.name === '_archive') continue
    if (!legacyDirNameRe.test(it.name)) continue
    dirs.push({ name: it.name, abs: path.join(pipeline, it.name), archived: false, relPrefix: 'Pipeline/' + it.name })
  }
  const archItem = pipelineItems.find((x) => x.name === '_archive' && x.type === 'directory')
  if (archItem) {
    const archiveAbs = path.join(pipeline, '_archive')
    const archItems = await sc.listDir(archiveAbs)
    for (const it of archItems) {
      if (it.type !== 'directory') continue
      if (!legacyDirNameRe.test(it.name)) continue
      dirs.push({ name: it.name, abs: path.join(archiveAbs, it.name), archived: true, relPrefix: 'Pipeline/_archive/' + it.name })
    }
  }
  const lq = lower(q)
  const rows: { hit: LookupHit; rank: number; createdAt: string; ledgerPath: string }[] = []
  for (const d of dirs) {
    const mName = legacyDirNameRe.exec(d.name)
    // 只直读旧实体目录的 entity.yaml，不递归旧实体子目录；父目录链已由 listDir 逐项 lstat 确认非链接
    const ledgerAbs = path.join(d.abs, 'entity.yaml')
    let li: { type: string } | undefined
    try {
      li = await fsp.lstatPath(ledgerAbs)
    } catch (err) {
      sc.warnRun(`[sanji] 无法检查旧账本 ${d.relPrefix}/entity.yaml：${errText(err)}；已跳过`)
      continue
    }
    if (!li) continue // 非旧实体目录（可能只是空目录），不算 partial
    if (li.type !== 'file') {
      sc.warnRun(`[sanji] 旧账本 ${d.relPrefix}/entity.yaml 不是普通文件（链接/目录等），按不跟随链接规则跳过`)
      continue
    }
    let raw: Record<string, unknown>
    try {
      const parsed = loadYamlText(await fsp.readText(ledgerAbs))
      if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) {
        sc.warnRun(`[sanji] 旧账本 ${d.relPrefix}/entity.yaml 解析结果不是对象，已跳过`)
        continue
      }
      raw = parsed as Record<string, unknown>
    } catch (err) {
      sc.warnRun(`[sanji] 旧账本 ${d.relPrefix}/entity.yaml 解析失败，已跳过：${errText(err)}`)
      continue
    }
    const matchedDir = mName as RegExpExecArray
    const legacyId = typeof raw.id === 'string' && raw.id !== '' ? raw.id : matchedDir[2]
    const name = typeof raw.name === 'string' && raw.name !== '' ? raw.name : matchedDir[1]
    const createdAt = typeof raw.created_at === 'string' ? raw.created_at : ''
    const archived = d.archived || raw.archived === true
    // 产物指针：先去重；非法、缺失、越界/经链接不可用都计入 unavailable；每个原始项与安全观察都受限额约束
    const produced = Array.isArray(raw.produced) ? raw.produced : []
    let unavailable = 0
    let ptrsThisManifest = 0
    const seenPtr = new Set<string>()
    const ptrList: string[] = []
    for (const p of produced) {
      if (ptrsThisManifest >= LOOKUP_LEGACY_PER_MANIFEST || state.pointersChecked >= LOOKUP_LEGACY_TOTAL) {
        sc.warnRun(`[sanji] 旧档 ${d.relPrefix} 的产物检查超出限额（每账本 ${LOOKUP_LEGACY_PER_MANIFEST} / 全调用 ${LOOKUP_LEGACY_TOTAL}），后续产物未验证；结果不完整`)
        break
      }
      state.pointersChecked++
      ptrsThisManifest++
      if (!p || typeof p !== 'object' || Array.isArray(p)) {
        unavailable++
        continue
      }
      const clean = normalizeLegacyPointer((p as Record<string, unknown>).path)
      if (clean === undefined) {
        unavailable++
        continue
      }
      if (seenPtr.has(clean)) continue
      seenPtr.add(clean)
      ptrList.push(clean)
    }
    const safeFiles: { path: string; absolutePath: string }[] = []
    const matchedPtrs: { path: string; absolutePath: string; fileNameHit: boolean; pathHit: boolean }[] = []
    for (const p of ptrList) {
      const warningsBefore = sc.warnCount
      let ok = false
      try {
        ok = await sc.safeFile(d.abs, p)
      } catch (err) {
        sc.warnRun(`[sanji] 无法验证旧档 ${d.relPrefix} 的产物 ${p}：${errText(err)}`)
        ok = false
      }
      if (!ok) {
        // 边界复核失败（缺能力/容器错误）已由 safeFile 告警并置 partial，不算“确定不存在/越界”的坏指针
        if (sc.warnCount === warningsBefore) unavailable++
        continue
      }
      const f = { path: p, absolutePath: path.join(d.abs, ...p.split('/')) }
      safeFiles.push(f)
      const pseg = p.split('/')
      const baseName = lower(pseg[pseg.length - 1])
      const stem = baseName.includes('.') ? baseName.slice(0, baseName.lastIndexOf('.')) : baseName
      const fileNameHit = baseName === lq || stem === lq || baseName.includes(lq) || stem.includes(lq)
      const pathHit = lower(p).includes(lq)
      if (fileNameHit || pathHit) matchedPtrs.push({ ...f, fileNameHit, pathHit })
    }
    const lname = lower(name)
    const lid = lower(legacyId)
    const nameSub = lname.includes(lq) || lid.includes(lq) || lower(d.name).includes(lq)
    const isExactEntity = lname === lq || lid === lq || lower(d.name) === lq
    let rank: number | undefined
    if (isExactEntity) rank = 0
    else if (matchedPtrs.some((x) => x.fileNameHit)) rank = 1
    else if (nameSub || matchedPtrs.length > 0) rank = 2
    if (rank === undefined) continue
    // 名称/ID 命中保留全部安全存在产物；只靠产物词命中只留匹配的产物
    const files = rank === 0 || nameSub
      ? safeFiles
      : matchedPtrs.map(({ path: p, absolutePath }) => ({ path: p, absolutePath }))
    const ledgerRel = d.relPrefix + '/entity.yaml'
    const hit: LookupHit = {
      label: `${name}（${legacyId}）`,
      name,
      legacyId,
      path: ledgerRel,
      absolutePath: ledgerAbs,
      archived,
      at: createdAt,
      files,
      unavailable,
    }
    rows.push({ hit, rank, createdAt, ledgerPath: ledgerRel })
  }
  // 精确名/ID → 文件名命中 → 名称/ID/路径子串；同档创建时间倒序（缺/非法时间最后）→ 旧账本相对路径稳定
  rows.sort((a, b) => {
    if (a.rank !== b.rank) return a.rank - b.rank
    return compareTimeDesc(a.createdAt, b.createdAt) || compareCodepoint(a.ledgerPath, b.ledgerPath)
  })
  return rows.map((r) => r.hit)
}

function groupOf(scope: LookupScope, hits: LookupHit[], offset: number, limit: number): LookupGroup {
  const page = hits.slice(offset, offset + limit)
  const next = page.length > 0 && offset + page.length < hits.length ? offset + page.length : null
  return { scope, matched: hits.length, offset, nextOffset: next, hits: page }
}

function emptyGroups(n: ReturnType<typeof normalizeOpts>): LookupGroup[] {
  if (n.scope === 'all') return availableScopes().map((s) => groupOf(s, [], 0, LOOKUP_ALL_LIMIT))
  return [groupOf(n.scope as LookupScope, [], n.offset, n.limit)]
}

/**
 * 只读定位：不带词列现行实体工作清单；带词可按 scope 查单组或固定五组（每组最多 3 条）。
 * @param opts 查询条件，非法值抛 SanjiError('USAGE')
 * @param scan 可选注入已扫描的现行实体表（仅供测试复用，不缓存；生产路径自己进行 no-links 安全扫描）
 * @param warn 可选告警回调；告警同时进入 result.warnings
 */
export async function lookupCmd(
  opts: LookupOpts = {},
  scan?: Map<string, SanjiEntity>,
  warn?: (msg: string) => void,
): Promise<LookupResult> {
  const n = normalizeOpts(opts)
  const root = dataRoot()
  const w = makeWarner(warn)
  const sc = new Scanner(root, w.push)
  let current: Map<string, SanjiEntity> = new Map()
  if (scan) {
    current = scan
    sc.rootPresent = true
  } else {
    await sc.probeRoot()
    if (!sc.rootPresent) {
      return { root, query: n.hasQuery ? n.query : '', groups: emptyGroups(n), warnings: w.list, partial: sc.partial }
    }
    const needEntities = n.scope === 'all' || n.scope === 'entity' || n.scope === 'file' || n.scope === 'event'
    if (needEntities) current = await safeScan(sc)
  }
  const state: LegacyState = { pointersChecked: 0 }
  const runScope = async (scope: LookupScope): Promise<LookupHit[]> => {
    switch (scope) {
      case 'entity':
        return lookupEntities(sc, current, n)
      case 'event':
        return lookupEvents(current, n, n.status)
      case 'file':
        return lookupFiles(sc, current, n.query, n.status)
      case 'shared':
        return lookupShared(sc, n.query)
      case 'legacy':
        return listLegacy(sc, n.query, state)
    }
  }
  if (n.scope !== 'all') {
    let hits: LookupHit[] = []
    try {
      hits = await runScope(n.scope as LookupScope)
    } catch (err) {
      // 单组意外失败也要明确说明：partial + warning + 空组（不能伪装成零匹配）
      sc.partial = true
      w.push(`[sanji] 检索 ${n.scope} 组失败：${errText(err)}；该组结果不完整`)
      hits = []
    }
    return {
      root,
      query: n.hasQuery ? n.query : '',
      groups: [groupOf(n.scope as LookupScope, hits, n.offset, n.limit)],
      warnings: w.list,
      partial: sc.partial,
    }
  }
  const groups: LookupGroup[] = []
  for (const scope of availableScopes()) {
    if (sc.entriesSeen >= LOOKUP_DIR_BUDGET && scope !== 'legacy') {
      sc.hitBudget()
      groups.push(groupOf(scope, [], 0, LOOKUP_ALL_LIMIT))
      continue
    }
    let hits: LookupHit[] = []
    try {
      hits = await runScope(scope)
    } catch (err) {
      sc.partial = true
      w.push(`[sanji] 检索 ${scope} 组失败：${errText(err)}；该组结果不完整`)
      hits = []
    }
    // all 固定每组最多 3 条且不接受分页：该组不是可分页窗口，nextOffset 恒 null
    groups.push({ ...groupOf(scope, hits, 0, LOOKUP_ALL_LIMIT), nextOffset: null })
  }
  return { root, query: n.query, groups, warnings: w.list, partial: sc.partial }
}
