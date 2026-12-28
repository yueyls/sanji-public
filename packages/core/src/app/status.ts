// app/status.ts — status 用例：某实体的账本事实
//
// 「最后活动」= event_log 末条 at，恒有（init 就写了第一条），零新字段、零判据
// 明确不做停滞 / 超期的自动判定，超 N 小时 = 卡住了这个阈值是拍脑袋的，
// 跑了两天的长任务与死了在阈值上分不开，只给事实让人看着这个时间自己判断
// 不提供 staleSuspended / impossibleWait 这类派生段，它们随 suspended_on 一起去掉了
import { createHash } from 'node:crypto'
import path from 'node:path'
import { SanjiError } from '../infra/errors.ts'
import { entryInfoOf, eventIdOf, normalizeRelPath, observeEntry, scanEntities, serializeEntity } from '../domain/entity.ts'
import type { EntryInfo, SanjiEntity } from '../domain/entity.ts'
import { sourcesOf } from '../domain/relations.ts'
import type { ConsumerInfo } from '../domain/relations.ts'
import { NOTE_KINDS, assertNoteKind, validOrigin, type NoteOrigin } from './note.ts'
import * as fsp from '../infra/fsp.ts'

/** 一条决策类事件（mark 或 note），供 sanji_status 把它们读出来 */
export interface DecisionEvent {
  /** 事件持久 id（旧事件按原位置派生 legacy-<n>） */
  eventId: string
  at: string
  /** mark = 状态变更，note = 会话自己的陈述 */
  type: 'mark' | 'note'
  /** note 才有 goal / decision / wait / progress，mark 为 undefined */
  kind?: string
  origin?: NoteOrigin
  /**
   * 人读的那一行
   * note 取 detail.text，mark 取 detail.reason（mark 的正文就叫 reason），
   * 两处都缺时给空串，绝不编造
   */
  text: string
  /** mark 才有变更后的状态，note 为 undefined */
  status?: string
  /** note 才有本条显式取代的 note 事件 id */
  supersedes?: string[]
  /** 仅在精确单条读取或历史检索时标注：这条 note 是否已被更晚的 note 显式取代 */
  superseded?: boolean
}

/**
 * sanji_status 的可选查询条件，只筛选决策历史这一块，不改账本、不改其它字段
 * 全是查询不是判定，不做卡住了 / 已解除等待这类结论，
 * kind 让接手的人单独看一类陈述（例如 kind: 'wait' 只看在等），
 * 但工具不会替你判断哪条 wait 已经结束，账本里没有解除状态，
 * since / kind / limit 的非法值一律 USAGE，不静默忽略
 */
export interface StatusOpts {
  /** 决策历史保留的条数（覆盖默认的 DECISION_TAIL），必须是 1..200 的整数 */
  limit?: number
  /** ISO 8601 时间，只保留 at >= since 的决策（更早的不进历史） */
  since?: string
  /** 只保留 detail.kind 等于它的 note（mark 没有 kind 被排除），必须是四种 kind 之一 */
  kind?: string
  /** 精确读取一条 mark / note 的持久事件 id（含已取代与 legacy-N）；与 limit/since/kind 互斥 */
  eventId?: string
}

export interface StatusResult {
  entity: SanjiEntity
  /**
   * 实体目录的绝对路径（事实）
   * 取 entity.dir（loadEntityFile 用目录名算出的派生字段），不许用 entityDir(id, entity.name) 重算，
   * yaml 里的 name 可能被手改，重算会拼出不存在的路径
   * sanji_status 是接手时第一个读的工具，把这份现成事实交出去，
   * 会话就不用靠 <数据根>/<年-月>/<日>/<name>--<id> 自己拼也就不会拼错
   */
  dir: string
  /** 入口事实（同步 statusOf 的 exists 恒为 null，statusCmd 用真实 fs 补全） */
  entry: EntryInfo
  /**
   * 归一化账本事实（serializeEntity，排除 dir 等派生信息）的 SHA-256
   * 同一事实相同水位，任何已记录字段/事件变化都改变水位，不观察任意产物、不观察排版
   */
  ledgerWatermark: string
  /** 消费来源（上游交付了我什么） */
  sources: ConsumerInfo[]
  /** event_log 按类型分组计数（只给总数看不出发生过什么） */
  eventCounts: Record<string, number>
  /**
   * 最近几条决策类事件的内容（新的在后，最多 limit 条，默认 DECISION_TAIL）
   * 必须有这个字段，sanji_status 对事件只说 event_log：11 条（init 3 / consume 8）时
   * 那个计数能从别处推出来（调用方自己刚传了 id、自己知道刚消费了谁），
   * 模型拿不到能改变下一步动作的信息
   * 只取 mark 与 note 不取 init / consume，init 的创建时间已由 createdAt 表达，
    * 历史消费事件仍计入全量，不作为接手决定展示
   */
  recentDecisions: DecisionEvent[]
  /**
   * 通过 since / kind 筛选后但还没被 limit 截断的决策条数
   * 与 decisionTotal 的差值 = 被筛选条件挡掉的，与 recentDecisions.length 的差值 = 因 limit 截断的更早条目，
   * 渲染层靠这两个差值把筛掉与截断分开说
   */
  decisionMatched: number
  /**
   * 账本里 mark + note 的总条数（recentDecisions 只是筛选后尾部 limit 条）
   * 由引擎给不让渲染层自己再数一遍，重数等于把什么算决策事件这条规则写两份，两份迟早不一致
   */
  decisionTotal: number
  /**
   * 账本里被显式取代的 note 条数（decisionsSuperseded 单独计数）
   * decisionTotal 仍是全部 mark+note，本字段只统计被更早的 note 取代，
   * 与 recentDecisions 的默认过滤分开报告
   */
  decisionsSuperseded: number
  /** 最后活动时间 = event_log 末条 at（恒有） */
  lastActiveAt: string
  briefByKind?: DecisionEvent[]
  pendingCount?: number
  /** 入口未设或所声明的入口不存在时，真实存在的候选入口（先根 INDEX.md，再 docs/INDEX.md） */
  fallbackEntry?: EntryInfo
  /** 精确单条分支：按 eventId 找到的那一条 mark / note（含已取代与 legacy-N） */
  event?: DecisionEvent
}

/**
 * 最近决策保留的条数
 * 账本会一直增长而 sanji_status 是每次接手都要读的那一个工具会进上下文，
 * 默认只给最近 3 条：实测这轮会话的 note 普遍上千字符（单条最多 2757），
 * 8 条就是 7545 字符 —— 旧注释「8 条足以覆盖上一轮和上上一轮」的前提是
 * note 只有一两句，现在不成立了。实测里 `limit: 3` 被显式用过两次，
 * 对齐到已经被用过的档位，不引入没人要过的新数。
 * 代价：默认层覆盖不了「上一轮 + 上上一轮」。想看更多是显式动作（传 limit），
 * 要看全量有 GUI 面板（它不截断）。
 */
export const DECISION_TAIL = 3
/** limit 的上限，一次 status 返回不该把整本账本塞进上下文 */
export const DECISION_LIMIT_MAX = 200

export function suggestEntityIds(query: string, scan: Map<string, SanjiEntity>): string[] {
  const q = query.trim().toLowerCase()
  if (q.length < 2) return []
  const hits: string[] = []
  for (const e of scan.values()) {
    const id = String(e.id).toLowerCase()
    const name = String(e.name).toLowerCase()
    if (id.includes(q) || name.includes(q) || q.includes(id) || (name !== '' && q.includes(name))) {
      hits.push(`${e.id}（${e.name}）`)
      if (hits.length >= 3) break
    }
  }
  return hits
}

/** 校验 limit，必须是 1..DECISION_LIMIT_MAX 的整数，缺省用 DECISION_TAIL */
export function resolveDecisionLimit(limit: unknown): number {
  if (limit === undefined || limit === null || limit === '') return DECISION_TAIL
  const n = typeof limit === 'number' ? limit : Number(limit)
  if (!Number.isInteger(n) || n < 1 || n > DECISION_LIMIT_MAX) {
    throw new SanjiError(
      'USAGE',
      'limit 必须是 1..' + DECISION_LIMIT_MAX + ' 的整数，收到：' + String(limit),
      '不传 limit 用默认 ' + DECISION_TAIL + ' 条；想看更多传更大的整数',
    )
  }
  return n
}

/** 校验 since，必须是 ISO 8601 的日期时间串，否则 USAGE（不静默忽略） */
export function resolveDecisionSince(since: unknown): number | undefined {
  if (since === undefined || since === null || since === '') return undefined
  if (typeof since !== 'string') {
    throw new SanjiError('USAGE', 'since 必须是 ISO 8601 时间字符串', '例如 2026-11-19T00:00:00Z')
  }
  const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/
  if (!ISO.test(since)) {
    throw new SanjiError('USAGE', 'since 不是 ISO 8601 时间：' + since, '用完整时间，例如 2026-11-19T00:00:00Z')
  }
  const ms = Date.parse(since)
  if (!Number.isFinite(ms)) {
    throw new SanjiError('USAGE', 'since 不是有效时间：' + since, '用 ISO 8601，例如 2026-11-19T00:00:00Z')
  }
  return ms
}

/**
 * 看一个实体的账本事实
 * 同 listCmd 自己扫描，scan 是可选注入点（一次扫描多处复用），
 * scanEntities 已从包根导出（见 index.ts）
 */
export async function statusCmd(
  id: string,
  scan?: Map<string, SanjiEntity>,
  opts: StatusOpts = {},
): Promise<StatusResult> {
  const s = scan ?? (await scanEntities())
  const entity = s.get(id)
  if (!entity) {
    const cand = suggestEntityIds(id, s)
    const hint =
      (cand.length ? '是不是要找 ' + cand.join(' / ') + '？\n' : '') +
      '用 sanji_list 查看已有实体，确认 id 拼写'
    throw new SanjiError('NOT_FOUND', '实体 ' + id + ' 不存在', hint)
  }
  if (opts.eventId !== undefined) {
    return exactStatus(entity, opts)
  }
  const result = statusOf(entity, s, opts)
  // 用真实 fs 补全入口存在性（同步 statusOf 不碰 fs）
  result.entry = await observeEntry(entity)
  // 入口未设或声明了但不存在时，才给真实存在的候选（不改 entry 原声明）
  if (result.entry.path === null || result.entry.exists === false) {
    const fb = await findFallbackEntry(entity)
    if (fb) result.fallbackEntry = fb
  }
  return result
}

/**
 * 账本水位：归一化序列化事实（serializeEntity 已排除 dir）的 SHA-256
 * 同一事实相同水位，任何已记录的字段/事件变化都会改变它，
 * 不观察任意产物修改，也不观察 YAML 排版（序列化是归一化的）
 */
export function ledgerWatermark(entity: SanjiEntity): string {
  return createHash('sha256').update(serializeEntity(entity)).digest('hex')
}

/**
 * 计算被显式取代的 note 事件 id 集合
 * 必须基于完整账本、在应用 since/kind/limit 之前计算，
 * 单遍按历史顺序处理，只有当前 note 对它此前已见的 note 的引用才算数
 * 非 note 事件（手改的 init/consume）里的 detail.supersedes 不收，
 * 指向自身 / 未来 note / 不存在 id 的引用不收（当前 note 尚未加入已见集合），
 * 这样手改的坏引用不会隐藏不相干的陈述
 */
export function supersededNoteIds(log: SanjiEntity['event_log']): Set<string> {
  const seenNoteIds = new Set<string>()
  const superseded = new Set<string>()
  log.forEach((ev, i) => {
    if (!ev || ev.type !== 'note') return
    const eventId = eventIdOf(ev, i)
    const d = (ev.detail ?? {}) as Record<string, unknown>
    if (Array.isArray(d.supersedes)) {
      for (const t of d.supersedes) {
        // 只收当前 note 之前已出现的、真实存在的 note，自身与未来都尚未进入集合
        if (typeof t === 'string' && seenNoteIds.has(t)) superseded.add(t)
      }
    }
    seenNoteIds.add(eventId)
  })
  return superseded
}

/** 把一条 mark / note 原始事件投影成 DecisionEvent（不含取代标记） */
export function decisionOf(ev: SanjiEntity['event_log'][number], index: number): DecisionEvent | undefined {
  const type = typeof ev?.type === 'string' ? ev.type : ''
  if (type !== 'mark' && type !== 'note') return undefined
  const d = (ev?.detail ?? {}) as Record<string, unknown>
  const evKind = type === 'note' && typeof d.kind === 'string' ? d.kind : undefined
  const item: DecisionEvent = {
    eventId: eventIdOf(ev, index),
    at: typeof ev?.at === 'string' ? ev.at : '',
    type,
    text: typeof d.text === 'string' ? d.text : typeof d.reason === 'string' ? d.reason : '',
  }
  if (evKind !== undefined) item.kind = evKind
  if (validOrigin(evKind, d.origin)) item.origin = d.origin
  if (type === 'mark' && typeof d.status === 'string') item.status = d.status
  if (type === 'note' && Array.isArray(d.supersedes)) {
    item.supersedes = d.supersedes.filter((x): x is string => typeof x === 'string')
  }
  return item
}

export function isPending(item: DecisionEvent): boolean {
  return item.kind === 'wait' || item.origin === 'assumption'
}

export function latestBriefs(entity: SanjiEntity): DecisionEvent[] {
  const log = entity.event_log ?? []
  const superseded = supersededNoteIds(log)
  const latest = new Map<string, DecisionEvent>()
  log.forEach((ev, index) => {
    if (typeof ev?.type !== 'string' || ev.type !== 'note') return
    const eventId = eventIdOf(ev, index)
    if (superseded.has(eventId)) return
    const item = decisionOf(ev, index)
    if (!item || item.kind === undefined || !NOTE_KINDS.includes(item.kind as never)) return
    const group = item.kind === 'progress' && item.origin ? item.origin : item.kind
    latest.set(group, item)
  })
  const out: DecisionEvent[] = []
  for (const k of [...NOTE_KINDS, 'feedback', 'assumption']) {
    const item = latest.get(k)
    if (item) out.push({ ...item })
  }
  return out
}

/** 精确读取一条事件：只做 eventId 校验与匹配，不观察也不校验入口、不碰 fs */
function exactStatus(entity: SanjiEntity, opts: StatusOpts): StatusResult {
  const eventId = opts.eventId
  if (typeof eventId !== 'string' || eventId.trim() === '') {
    throw new SanjiError('USAGE', 'eventId 必须是非空字符串', '传 sanji_note / sanji_status 返回的 eventId（如 event-… 或 legacy-N）')
  }
  for (const key of ['limit', 'since', 'kind'] as const) {
    const v = opts[key]
    if (v !== undefined) {
      throw new SanjiError(
        'USAGE',
        `eventId 精确读取不能与 ${key} 同时使用，收到 ${key}=${String(v)}`,
        '看单条历史只传 eventId；看某类或最近多条请用 kind / since / limit',
      )
    }
  }
  const log = entity.event_log ?? []
  const superseded = supersededNoteIds(log)
  const counts: Record<string, number> = {}
  for (const ev of log) {
    const t = typeof ev?.type === 'string' ? ev.type : 'unknown'
    counts[t] = (counts[t] ?? 0) + 1
  }
  let total = 0
  let found: DecisionEvent | undefined
  log.forEach((ev, index) => {
    const type = typeof ev?.type === 'string' ? ev.type : ''
    if (type !== 'mark' && type !== 'note') return
    total++
    if (eventIdOf(ev, index) !== eventId) return
    const item = decisionOf(ev, index)
    if (!item) return
    item.superseded = superseded.has(item.eventId)
    found = item
  })
  if (!found) {
    throw new SanjiError(
      'NOT_FOUND',
      `事件 ${eventId} 不是实体 ${entity.id} 的 mark / note 事件`,
      'eventId 从 sanji_status 的历史或 sanji_note 返回中取；旧账本缺 id 的事件按位置派生 legacy-<n>（从 1 起）',
    )
  }
  const last = log.length > 0 ? log[log.length - 1] : undefined
  return {
    entity,
    dir: entity.dir ?? '',
    // 精确分支刻意不观察入口：不读盘、不校验是否存在/越界，避免无效入口阻断读历史
    entry: { path: null, absolutePath: null, exists: null },
    ledgerWatermark: ledgerWatermark(entity),
    sources: sourcesOf(entity),
    eventCounts: counts,
    recentDecisions: [],
    decisionMatched: 0,
    decisionTotal: total,
    decisionsSuperseded: superseded.size,
    lastActiveAt: typeof last?.at === 'string' ? last.at : '',
    event: found,
  }
}

/**
 * 入口回退候选：只在实体目录内找真实、普通、非符号链接的 INDEX.md（先根，再 docs/INDEX.md）
 * 任何候选不可用（不存在、越界、符号链接、IO 错误）都不算入口，也不让 status 失败
 */
async function findFallbackEntry(entity: SanjiEntity): Promise<EntryInfo | undefined> {
  const base = entity.dir ?? ''
  if (!base) return undefined
  for (const rel of ['INDEX.md', 'docs/INDEX.md']) {
    const abs = path.join(base, ...rel.split('/'))
    try {
      // 每一段都 lstat 拒绝符号链接/联接（含中间目录与最终文件本身），随后再用 canonical containment 复核
      const segs = rel.split('/')
      let cur = base
      let safe = true
      for (let i = 0; i < segs.length; i++) {
        cur = path.join(cur, segs[i])
        const info = await fsp.lstatPath(cur)
        if (!info || info.type !== (i < segs.length - 1 ? 'directory' : 'file')) {
          safe = false
          break
        }
      }
      if (!safe) continue
      await fsp.assertContained(base, abs, '候选入口')
      const st = await fsp.stat(abs)
      if (!st || !st.isFile) continue
      return { path: rel, absolutePath: abs, exists: true }
    } catch {
      // 某个候选不可用不影响尝试下一个；没有可用候选就不给 fallbackEntry
    }
  }
  return undefined
}

/** 已经拿到实体时用这个（免一次查找） */
export function statusOf(
  entity: SanjiEntity,
  _scan: Map<string, SanjiEntity>,
  opts: StatusOpts = {},
): StatusResult {
  if (opts.eventId !== undefined) {
    return exactStatus(entity, opts)
  }
  const limit = resolveDecisionLimit(opts.limit)
  const sinceMs = resolveDecisionSince(opts.since)
  const kind = opts.kind !== undefined && opts.kind !== null && opts.kind !== ''
    ? assertNoteKind(opts.kind)
    : undefined
  const counts: Record<string, number> = {}
  for (const ev of entity.event_log ?? []) {
    const t = typeof ev?.type === 'string' ? ev.type : 'unknown'
    counts[t] = (counts[t] ?? 0) + 1
  }

  const log = entity.event_log ?? []
  const last = log.length > 0 ? log[log.length - 1] : undefined

  // 决策类事件只取 mark / note（理由见 StatusResult.recentDecisions 的说明）
  // kind 只筛 note，mark 没有 kind，给它就等于把状态变更也过滤掉
  // 取代关系必须基于完整账本、在 since/kind/limit 之前算（见 supersededNoteIds），
  // 默认排除被显式取代的 note，mark 历史保留
  const superseded = supersededNoteIds(log)
  const decisions: DecisionEvent[] = []
  log.forEach((ev, index) => {
    const item = decisionOf(ev, index)
    if (!item) return
    const type = item.type
    const eventId = item.eventId
    // 被显式取代的 note 默认不进历史（mark 永远保留）
    if (type === 'note' && superseded.has(eventId)) return
    const at = item.at
    if (sinceMs !== undefined) {
      const t = Date.parse(at)
      if (!Number.isFinite(t) || t < sinceMs) return
    }
    if (kind !== undefined && item.kind !== kind) return
    decisions.push(item)
  })

  const result: StatusResult = {
    entity,
    dir: entity.dir ?? '',
    // 同步纯函数不碰 fs，exists 恒 null（真实存在性由 statusCmd 的 observeEntry 补全）
    entry: entryInfoOf(entity),
    ledgerWatermark: ledgerWatermark(entity),
    sources: sourcesOf(entity),
    eventCounts: counts,
    recentDecisions: decisions.slice(-limit),
    // 筛选后、截断前的条数，让渲染层能分开说筛掉与截断
    decisionMatched: decisions.length,
    // 全账本里 mark+note 的总数（不受 limit/since/kind/取代过滤影响）
    decisionTotal: (entity.event_log ?? []).filter((ev) => ev?.type === 'mark' || ev?.type === 'note').length,
    // 被显式取代的 note 单独计数（与 decisionTotal 分开报告）
    decisionsSuperseded: superseded.size,
    // 末条 at 理论上恒有（init 写了第一条），空账本时给空串而不是抛，只读工具不该炸
    lastActiveAt: typeof last?.at === 'string' ? last.at : '',
  }
  // 默认摘要只在没有任何显式过滤时给出（显式 limit / since / kind 继续走旧历史口径）
  const filtered =
    (opts.limit !== undefined && opts.limit !== null && opts.limit !== ('' as unknown)) ||
    (opts.since !== undefined && opts.since !== null && opts.since !== ('' as unknown)) ||
    (opts.kind !== undefined && opts.kind !== null && opts.kind !== '')
  if (!filtered) {
    result.briefByKind = latestBriefs(entity)
    result.pendingCount = decisions.filter(isPending).length
  }
  return result
}

/**
 * 渲染最后活动的相对时间（只给事实，不下卡住了的结论）
 * 只算距今多久这个事实，不做阈值判定
 */
export function humanizeSince(iso: string, now: Date = new Date()): string {
  if (!iso) return '（无记录）'
  const t = Date.parse(iso)
  if (!Number.isFinite(t)) return iso
  const ms = now.getTime() - t
  if (ms < 0) return iso // 时钟偏差原样给，不编造
  const minutes = Math.floor(ms / 60_000)
  if (minutes < 1) return '刚刚'
  if (minutes < 60) return `${minutes} 分钟`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours} 小时`
  const days = Math.floor(hours / 24)
  return `${days} 天`
}
