import path from 'node:path'
import { randomUUID } from 'node:crypto'
import {
  compareDirName,
  acceptsEntityDir,
  dataRoot,
  parseDirName,
  isYearMonthDir,
  isDayDir,
} from '../infra/paths.ts'
import { loadYamlText, dumpYaml } from '../infra/yaml.ts'
import { SanjiError } from '../infra/errors.ts'
import * as fsp from '../infra/fsp.ts'
import { assertManagedPath } from '../infra/managed-path.ts'

export interface Source {
  entity: string
  at: string
  files: string[]
}

export type SanjiEventType = 'init' | 'consume' | 'mark' | 'note'

export interface EventLogEntry {
  /** 持久事件 id，形如 event-<UUID>，旧账本缺 id 时按原数组位置派生 legacy-<1-based index> */
  id?: string
  at: string
  type: SanjiEventType
  /**
   * 只有 consume 会写，值是上游实体 id
   * init / mark 不写这个键（没有实体上下文），无上下文就不写而不是填 null
   * 类型保留 | null 是读侧容忍手改 / 旧数据，代码不产生它
   */
  by?: string | null
  detail?: Record<string, unknown>
}

export interface SanjiEntity {
  id: string
  name: string
  project?: string
  scope?: string
  status: 'active' | 'closed'
  /**
   * 实体目录内的交接入口（安全相对路径），可指向尚未写出的文件
   * 存在事实由读取工具观察（见 EntryInfo）
   */
  entry?: string | null
  /**
   * 旧账本遗留的来源；新实体与解析缺省不含该键
   * 仅只读兼容展示（sourcesOf），不反向查消费者，不再写入
   */
  relationships?: { sources: Source[] }
  event_log: EventLogEntry[]
  dir?: string
}

/**
 * 入口事实（设计 EntryInfo）
 *
 * 未指定入口时 path / absolutePath / exists 全为 null
 * 指定且有效时 exists=false 表示文件尚未写出，不能称作已具备交接材料
 * 同步纯 statusOf 的 exists 恒为 null，statusCmd 用真实 fs 观察
 */
export interface EntryInfo {
  path: string | null
  absolutePath: string | null
  exists: boolean | null
}

/**
 * 顶层字段的稳定顺序（便于 diff 与人工读）
 * 旧账本里如果还带 session_id 读到就忽略，不报错、不迁移（见 parseEntity）
 */
const TOP_LEVEL_ORDER = ['id', 'name', 'project', 'scope', 'status', 'entry', 'relationships', 'event_log'] as const

export function routingFields(input: { project?: unknown; scope?: unknown }, ledger = false) {
  const fields: Pick<SanjiEntity, 'project' | 'scope'> = {}
  for (const key of ['project', 'scope'] as const) {
    const value = input[key]
    if (value === undefined || value === null) continue
    if (typeof value !== 'string' || !value.trim() || /[\x00-\x1f\x7f]/.test(value)) {
      if (ledger) continue
      throw new SanjiError('USAGE', key + ' 必须是非空单行文本')
    }
    fields[key] = value.trim()
  }
  return fields
}

/**
 * 实体名校验（D4）：拦 Windows 非法字符 + 控制字符 + 尾随点/空格
 * 落盘前必须复验，entity.yaml 可能被手改，path.join 可把产物写到数据根外（sanji_init "a/b" 会逃出时间目录）
 * 不拦设备名（CON/COM1 等），NTFS 可建目录
 */
const NAME_INVALID = /[/\\:*?"<>|]/

export function assertEntityName(name: unknown): string {
  if (!name || typeof name !== 'string') {
    throw new SanjiError('USAGE', 'name 不能为空', '实体必须有 name')
  }
  if (NAME_INVALID.test(name)) {
    throw new SanjiError('USAGE', 'name "' + name + '" 含非法字符', 'name 不能含 / \\ : * ? " < > |')
  }
  if (/[.\s]$/.test(name)) {
    throw new SanjiError('USAGE', 'name "' + name + '" 不能以点或空格结尾', 'Windows 会静默裁剪尾随点/空格')
  }
  if (/[\x00-\x1f\x7f]/.test(name)) {
    throw new SanjiError('USAGE', 'name 含控制字符', 'name 不能含控制字符（0x00-0x1F/0x7F，含换行、制表符）')
  }
  return name
}

// 相对路径安全
// normalizeRelPath / isSafeRelPath 是 consume 的 files 防线，不要挪到别处一起删掉

/**
 * 归一化相对路径：trim → \ 归一为 /
 * 反斜杠归一后接受不拒绝，否则 AI 填 Windows 路径会被静默丢弃，
 * 穿越风险由归一后再判覆盖（src\..\.. → src/../../ 含 .. 被拒）
 */
export function normalizeRelPath(p: string): string {
  return p.trim().replace(/\\/g, '/')
}

export function isSafeRelPath(p: unknown): boolean {
  if (typeof p !== 'string') return false
  const norm = normalizeRelPath(p)
  if (norm === '') return false
  if (norm.includes('\0')) return false
  if (norm.startsWith('/')) return false // 绝对路径（POSIX）
  if (/^[A-Za-z]:/.test(norm)) return false // 盘符（Windows）
  if (norm.split('/').includes('..')) return false // 穿越
  return true
}

/**
 * 校验入口路径：安全相对路径，可指向尚不存在的文件
 * null/undefined 表示清除入口（返回 null），不安全的值明确抛错不静默丢掉
 */
export function assertEntryPath(entry: unknown): string | null {
  if (entry === undefined || entry === null) return null
  if (!isSafeRelPath(entry)) {
    throw new SanjiError(
      'VALIDATION',
      'entry 非法：' + String(entry),
      'entry 必须是实体目录内的安全相对路径（不能是绝对路径、盘符或含 .. 逃逸）',
    )
  }
  return normalizeRelPath(entry as string)
}

/**
 * 事件的持久 id，旧事件缺 id 按原数组位置派生 legacy-<1-based index>
 * 位置必须在过滤损坏条目之前确定，本函数直接收原始数组下标，调用方不得先 filter 再编号，
 * 只读不迁移，追加写入时才把派生值持久化
 */
export function eventIdOf(ev: EventLogEntry, index: number): string {
  return typeof ev.id === 'string' && ev.id !== '' ? ev.id : `legacy-${index + 1}`
}

export function newEventId(): string {
  return 'event-' + randomUUID()
}

/**
 * 给缺 id 的事件补上 legacy-<1-based index>
 * 下标必须取原数组位置（在过滤 null / 坏条目之前），否则删掉/跳过一条后所有后续 id 都会漂移，
 * 就地修改数组元素，写入时将派生 id 持久化
 */
export function ensureEventIds(rawLog: unknown): void {
  if (!Array.isArray(rawLog)) return
  rawLog.forEach((ev, i) => {
    if (ev && typeof ev === 'object' && !Array.isArray(ev)) {
      const rec = ev as Record<string, unknown>
      if (typeof rec.id !== 'string' || rec.id === '') rec.id = `legacy-${i + 1}`
    }
  })
}

/**
 * 入口事实（同步纯版本）
 * exists 恒为 null，纯同步函数不碰 fs，真实存在性由 observeEntry 完成
 * 未指定入口三项全 null，已指定但非法明确抛错
 */
export function entryInfoOf(entity: SanjiEntity): EntryInfo {
  const entry = assertEntryPath(entity.entry)
  if (entry === null) return { path: null, absolutePath: null, exists: null }
  const base = entity.dir ?? ''
  return {
    path: entry,
    absolutePath: base ? path.join(base, entry) : null,
    exists: null,
  }
}

/**
 * 用真实 fs 补全入口存在性，并做 canonical containment
 * 不存在（含未写出）给 exists: false 不是错误，文件系统错误不折成不存在照原样抛出，
 * entry 越界（含中间符号链接逃逸）给 VALIDATION 不静默
 */
export async function observeEntry(entity: SanjiEntity): Promise<EntryInfo> {
  const info = entryInfoOf(entity)
  if (info.path === null) return info
  const base = entity.dir ?? ''
  if (!base) {
    throw new SanjiError('VALIDATION', '实体缺少 dir，无法观察入口：' + entity.id, '实体应从 loadEntity / scanEntities 取得')
  }
  const abs = info.absolutePath as string
  await fsp.assertContained(base, abs, '入口')
  const stat = await fsp.stat(abs)
  if (stat === undefined) return { ...info, exists: false }
  // 入口必须是普通文件，目录 / 设备等不能算已具备交接材料
  if (!stat.isFile) {
    throw new SanjiError(
      'VALIDATION',
      '入口不是普通文件：' + info.path,
      'entry 必须是实体目录内的普通文件；目录、符号链接目标等要改成一个实际文件',
    )
  }
  return { ...info, exists: true }
}

/**
 * 取实体的账本文件路径，一律以目录名为准
 * 不能用 entityFile(id, entity.name)：entity.name 读自 yaml 而 yaml 可能被手改，
 * 手改后 entityFile 会拼出不存在的路径报 NOT_FOUND，
 * 只改 yaml 的 name 时 status 走 scan 正常而 mark / consume 报账本不存在，
 * 同一个实体一个工具说正常另一个说不存在
 * entity.dir 是 loadEntity / scanEntities 用目录名算出的派生字段，直接用它
 */
export function entityFilePath(entity: SanjiEntity): string {
  if (!entity.dir) {
    throw new SanjiError(
      'VALIDATION',
      '实体缺少 dir 派生字段（内部错误）：' + entity.id,
      '实体应从 loadEntity / scanEntities 取得（它们会填 dir），不要手拼对象',
    )
  }
  return path.join(entity.dir, 'entity.yaml')
}

/**
 * 按 TOP_LEVEL_ORDER 排好序，再补上契约之外但确实存在的键
 * 第二段循环是兜底，删一个字段不能只从 TOP_LEVEL_ORDER 里删，
 * 对象上还挂着它时会被原样写回，所以删字段要同时改 TOP_LEVEL_ORDER 与 SanjiEntity 类型，
 * 少了后一处类型检查过不去的地方会用 as 绕过而数据照样落盘
 * 不直接只写 TOP_LEVEL_ORDER 里的键，是因为手写进去的额外键不该在下次写回时被静默抹掉
 */
function ordered(e: SanjiEntity): Record<string, unknown> {
  const src = e as unknown as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const k of TOP_LEVEL_ORDER) {
    if (k in src && k !== 'dir') out[k] = src[k]
  }
  for (const k of Object.keys(src)) {
    if (k === 'dir' || k in out) continue
    out[k] = src[k]
  }
  return out
}

export function serializeEntity(e: SanjiEntity): string {
  return dumpYaml(ordered(e))
}

/**
 * 解析实体 YAML 文本（宽松：缺字段按缺省展开，存量手改数据不崩）
 * 宽松必须宽到元素级而不只是是不是数组，账本会被手改、被同步工具截断，
 * sources:[null] 会让 consumersOf 读 s.entity 抛 TypeError，
 * files: design.md 是字符串，[...s.files] 会把文件名按字符展开，
 * 任意一份坏账本都会让别的健康实体的 status / trace 一起抛，
 * 而 writeViewModel 吞异常返回 false 让面板显示一个实体都没有
 * 在这一处收口（唯一的账本解析入口），别指望每个消费点各自防御
 */
export function parseEntity(text: string): SanjiEntity {
  const raw = (loadYamlText(text) ?? {}) as Record<string, unknown>
  const rel = (raw.relationships ?? {}) as Record<string, unknown>
  const sources = Array.isArray(rel.sources) ? rel.sources.filter(isPlainObject).map(normalizeSource) : []
  // 先给原始数组（含 null/坏条目）按位置派生 legacy id 再过滤，
  // 顺序反过来会让删掉一条后所有后续 id 漂移，只读路径只改内存不落盘
  ensureEventIds(raw.event_log)
  const eventLog = Array.isArray(raw.event_log) ? raw.event_log.filter(isPlainObject) : []
  // relationships 只在旧账本确实携带时保留（规范后）；缺省不补空对象，避免新写出凭空多出字段
  const relationships =
    raw.relationships !== undefined && isPlainObject(raw.relationships) ? { sources } : undefined
  // 旧账本可能带 session_id，读到就丢掉不报错，只读侧忽略不主动迁移旧账本
  return {
    id: String(raw.id ?? ''),
    name: String(raw.name ?? ''),
    ...routingFields(raw, true),
    status: raw.status === 'closed' ? 'closed' : 'active',
    ...parsedEntryField(raw.entry),
    ...(relationships !== undefined ? { relationships } : {}),
    event_log: eventLog as EventLogEntry[],
  }
}

/**
 * 解析账本里的 entry
 * 缺省 / null 没有入口（旧数据容忍），非空字符串原样保留
 * （安全校验由 assertEntryPath 在读取工具里做），
 * 数字 / 对象 / 数组 / 空串明确 VALIDATION，不静默丢掉手改坏值
 */
function parsedEntryField(value: unknown): { entry?: string } {
  if (value === undefined || value === null) return {}
  if (typeof value === 'string' && value !== '') return { entry: value }
  throw new SanjiError(
    'VALIDATION',
    'Invalid entry value in ledger: expected a non-empty relative path string, got ' + describeValue(value),
    'Fix the entry field by hand (or clear it); the tool will not silently drop a malformed entry',
  )
}

function describeValue(value: unknown): string {
  if (typeof value === 'string') return JSON.stringify(value)
  if (value === null) return 'null'
  if (Array.isArray(value)) return 'array'
  return typeof value
}

/** 非 null 的普通对象（数组与标量都不算） */
function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v)
}

/**
 * 把一条 sources 规范成合法形状
 * files 非数组一律给 []，files: design.md 是字符串，[...str] 会把文件名拆成
 * 一个个字符（面板上这个文件显示成 8 个字符），比空更能骗人
 */
function normalizeSource(s: Record<string, unknown>): Source {
  return {
    entity: String(s.entity ?? ''),
    at: typeof s.at === 'string' ? s.at : '',
    files: Array.isArray(s.files) ? s.files.filter((f) => typeof f === 'string') : [],
  }
}

/**
 * 按 id 定位实体文件，扫时间分层，同 id 多目录时取目录名码点序最小（确定性）
 * 判据用 compareDirName 不用 localeCompare，后者依赖运行环境的 locale，
 * zh-CN 下 'e0'.localeCompare('乙') === 1 而码点序里 'e0' < '乙'，
 * 取 name 最小这条规则会随机器改变
 * 本函数与 scanEntities 的规则必须一致，两条路径各自取不同的赢家就是 bug，
 * 造 e0--<id> 与 乙--<id> 时 loadEntity 落到乙而 scanEntities 落到 e0，
 * 同一个实体一个工具说 A 另一个说 B
 */
export async function findEntityFileById(id: string): Promise<string | null> {
  // 裁决必须比较 parsed.name（目录名里 -- 之前的实体名），不是完整目录名
  // 新短目录 <id> 的 parsed.name 是空串，码点序最小，与旧 <name>--<id> 并存时一定选短目录，
  // 这必须与 scanEntities 用同一条规则
  const candidates: { parsedName: string; dirName: string; file: string }[] = []
  for (const leaf of await scanLeafDirs()) {
    const parsed = parseDirName(leaf.name)
    if (!parsed || parsed.id !== id) continue
    const file = await ledgerFile(leaf.dir)
    if (file) candidates.push({ parsedName: parsed.name, dirName: leaf.name, file })
  }
  if (candidates.length === 0) return null
  // 确定性：同 id 多目录时取 parsed.name 码点序最小，名字相同时再按完整目录名兜底
  // 读路径以目录名为准，不信 yaml 里的 name
  candidates.sort(
    (a, b) => compareDirName(a.parsedName, b.parsedName) || compareDirName(a.dirName, b.dirName),
  )
  return candidates[0].file
}

interface LeafDir {
  name: string
  dir: string
}

async function ledgerFile(dir: string) {
  const file = path.join(dir, 'entity.yaml')
  await assertManagedPath(dir, file, '实体账本')
  return await fsp.isFile(file) ? file : null
}

/**
 * 扫 <dataRoot>/<YYYY>-<MM>/<DD>/* 收集所有叶子实体目录，先扫年月、日两层再解析叶子目录名
 * 数据根下不只有年月目录，还有 view.json（GUI 快照）以及用户可能放进去的任何东西，
 * 安全性来自 isYearMonthDir / isDayDir 只收数字形状 + 只遍历目录，
 * view.json（文件）与 _archive 之类（形状不符）天然被跳过
 */
export async function scanLeafDirs(warn: (msg: string) => void = console.warn): Promise<LeafDir[]> {
  const root = dataRoot()
  const out: LeafDir[] = []
  async function directories(parent: string, accept: (name: string) => boolean) {
    const names: string[] = []
    for (const name of await fsp.readDirNames(parent)) {
      if (!accept(name)) continue
      const child = path.join(parent, name)
      try {
        // 宿主 listDir 可能报告链接目标的类型。
        const info = await fsp.lstatPath(child)
        if (info?.type === 'directory') names.push(name)
        else if (info?.type === 'symlink') warn('[sanji] 跳过链接目录：' + child)
      } catch (err) {
        warn('[sanji] 无法核对目录，已跳过：' + child + ' ' + String(err))
      }
    }
    return names
  }
  if (!(await fsp.isDir(root))) return out
  for (const ym of await directories(root, isYearMonthDir)) {
    const ymDir = path.join(root, ym)
    for (const d of await directories(ymDir, isDayDir)) {
      const dDir = path.join(ymDir, d)
      for (const leaf of await directories(dDir, name => acceptsEntityDir(ym, d, name))) {
        out.push({ name: leaf, dir: path.join(dDir, leaf) })
      }
    }
  }
  return out
}

/** 读一个实体（按 id，找不到返回 null） */
export async function loadEntity(id: string): Promise<SanjiEntity | null> {
  const file = await findEntityFileById(id)
  if (!file) return null
  return loadEntityFile(file, id)
}

export function assertLedgerId(file: string, id: unknown, requested?: string) {
  const expected = parseDirName(path.basename(path.dirname(file)))?.id
  if (!expected || expected !== id || (requested !== undefined && requested !== expected)) {
    throw new SanjiError('VALIDATION',
      `${file} 的账本 id（${String(id)}）与目录名不一致（${expected ?? '无法解析'}），请求 id：${requested ?? expected}`)
  }
}

export async function loadEntityFile(file: string, requested?: string): Promise<SanjiEntity> {
  const text = await fsp.readText(file)
  const e = parseEntity(text)
  assertLedgerId(file, e.id, requested)
  e.dir = path.dirname(file)
  return e
}

/**
 * 扫全部实体 → Map<id, SanjiEntity>
 * yaml.id 必须与目录名解析出的 id 一致，不一致（手改/腐化）时跳过并告警，
 * 否则 scan 与 resolve 会以不同 id 定位导致双目录分裂
 * 单文件坏 YAML 跳过 + 告警，不让单点拖垮 status/list 但不静默
 * 目录名解析不出、但看起来是实体目录时也要告警
 */
export async function scanEntities(warn: (msg: string) => void = console.warn): Promise<Map<string, SanjiEntity>> {
  const result = new Map<string, SanjiEntity>()
  const pickedName = new Map<string, { parsedName: string; dirName: string }>()
  /** 每个 id 见过的全部有效账本目录（冲突告警用，不参与裁决） */
  const candidates = new Map<string, string[]>()
  for (const leaf of await scanLeafDirs(warn)) {
    const parsed = parseDirName(leaf.name)
    if (!parsed) {
      // 这一支不许静默 continue，目录名解析不出时实体在 list / status / trace / GUI 快照里
      // 全部不存在，而目录和账本都还在磁盘上，用户只会以为数据丢了
      // init 拿到畸形序号（String(1e21) 是科学计数法不匹配 ID_RE）或手工建的畸形目录都会造出这种目录
      // 判据是看起来像实体目录，而不是解析不出就报，后者会把 .seq / view.json 全报一遍，
      // 形状标记用 --（实体目录名 <name>--<id> 的分隔符）
      if (leaf.name.includes('--')) {
        warn(
          `[sanji] 目录 ${leaf.name} 看起来是实体目录，但名字解析不出 \`<name>--<id>\`（id 必须是 \`YYYYMMDD-<数字>\`），已跳过` +
            ` —— ⚠️ 它现在对 list / status / trace / 面板【全部不可见】，但目录还在磁盘上`,
        )
      }
      continue
    }
    try {
      const file = await ledgerFile(leaf.dir)
      if (!file) {
        warn(`[sanji] 目录 ${leaf.name} 没有 entity.yaml（空目录或残留），已跳过，实体不可见`)
        continue
      }
      const e = await loadEntityFile(file, parsed.id)
      // 记下这份有效账本的完整路径（同 id 多份时用于告警，不改裁决策略）
      const list = candidates.get(e.id) ?? []
      list.push(leaf.dir)
      candidates.set(e.id, list)
      // 这一支必须取目录名最小不能是先到先得，先到取决于 readDirNames 的枚举顺序，
      // 同 id 双目录时本函数与 findEntityFileById 会落到不同目录，
      // 造 e0--<id> + 乙--<id> 时 findEntityFileById 落到乙而 scanEntities 落到 e0，
      // 同一个实体一个工具说 A 另一个说 B
      // 两处共用 compareDirName（码点序），用 pickedName 记住当前入选的目录名
      const picked = pickedName.get(e.id)
      // 裁决键是 parsed.name（目录名里 -- 之前的实体名），不是完整目录名
      // 新短目录 <id> 的 parsed.name 为空串必定优先，这必须与 findEntityFileById 同规则，
      // 名字相同时再按完整目录名兜底，保证跨平台确定性
      if (
        picked === undefined ||
        compareDirName(parsed.name, picked.parsedName) < 0 ||
        (parsed.name === picked.parsedName && compareDirName(leaf.name, picked.dirName) < 0)
      ) {
        result.set(e.id, e)
        pickedName.set(e.id, { parsedName: parsed.name, dirName: leaf.name })
      }
    } catch (err) {
      warn(`[sanji] 实体目录 ${leaf.name} 的 entity.yaml 解析失败，已跳过：` + ((err as { message?: string })?.message ?? err))
    }
  }
  // 同 id 多份有效账本必须说出来，调用方不知道工具实际指向哪一份，
  // 裁决仍是码点序最小，这里只把入选的完整路径与全部候选路径交给调用方核对
  for (const [id, dirs] of candidates) {
    if (dirs.length < 2) continue
    const chosen = result.get(id)?.dir ?? ''
    warn(
      `[sanji] 实体 ${id} 有 ${dirs.length} 份 entity.yaml，工具按目录名码点序最小选中：` +
        chosen + '；全部候选：' + dirs.join(' / ') +
        ' —— 请核对待读的是哪一份，别把另一份当成已同步',
    )
  }
  return result
}
