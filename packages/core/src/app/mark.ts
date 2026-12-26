// app/mark.ts — mark 用例：设状态（不是单向的归档）
//
// status: 'closed' 标记已了结（做完了或不做了，不区分），status: 'active' 重开，
// 可重开是 mark 本身的能力
// closed 实体拒绝对它的写（consume 到它 / run 它 / 再调 mark closed），
// 只有 sanji_mark { status: 'active' } 能改，状态是断言必须可靠，
// 否则读的人以为"了结了"但内容在变
// 写保护的范围是对它自己的写不是拒绝一切写：closed 的 A 仍可对外交付（consume from: A, to: B），
// 而那次交付在 A 自己的账本上不留痕（事实记在下游账本），
// 引擎的保证面只有 from ≠ to、两个 id 存在、to 不是 closed 三件
// 不挪目录，实体永远待在它创建那天的时间目录里，
// 目录会移动会让每个读取点都得写 live 空 → 回退 _archive
import { SanjiError } from '../infra/errors.ts'
import {
  assertEntityName,
  routingFields,
  assertEntryPath,
  entityFilePath,
  loadEntity,
  newEventId,
  observeEntry,
  parseEntity,
} from '../domain/entity.ts'
import type { EntryInfo, SanjiEntity } from '../domain/entity.ts'
import { updateEntity } from '../infra/cas.ts'
import { dumpYaml } from '../infra/yaml.ts'

export interface MarkResult {
  entity: SanjiEntity
  /** 状态变更前的值（供渲染 active → closed） */
  previousStatus: 'active' | 'closed'
  /**
   * 本次写进账本的理由，必须由 fn 交出来不能让渲染层从 event_log 回读
   * 渲染层若取 e.event_log[e.event_log.length - 1].detail.reason 拿到的是整份账本的末条，
   * 它未必是本次 mark 写的那条，CAS 写成功之后、回读之前别的会话可能又追加了一条
   * （consume / note / 另一次 mark），印出来的是别人的理由，
   * 若末条恰好是 consume（它的 detail 没有 reason）本次理由整行消失
   */
  reason: string
  /**
   * 实体目录的绝对路径（事实，供渲染目录未动）
   * 必须是这里交出去不能由渲染层重算，渲染层若用 entityDir(id, r.entity.name) 重算，
   * 那个 name 读自 yaml 而 yaml 可能被手改，只改 yaml 里的 name 时
   * entity.dir 是 E原名--20261012-5 而重算得到 手改的名字--20261012-5，
   * 同一个实体 sanji_status 说一个路径 sanji_mark 说另一个
   */
  dir: string
}

/** mark 的合法状态（单一正本），工具层的 enum 与它靠守卫对齐 */
export const MARK_STATUSES = ['closed', 'active'] as const

/**
 * 校验 status，不合法时把合法值列出来（否则模型只能靠猜重试）
 * 必须在这里判不能只靠 JSON Schema 的 enum：markCmd({ status: 'Archive' }) 成功时
 * 磁盘落下 status: Archive 而返回的 entity.status 是 active（回读经 parseEntity 折过），
 * 返回值与磁盘相反，此后 markCmd({ status: 'active' }) 会抛已经是 active 无需重复设置，
 * 用 mark 永远修不回来
 * 工具层 args.status === 'active' ? 'active' : 'closed' 更坏，
 * 它把任何非 active 的入参静默当成 closed（reopen 也会被当成关闭），
 * 而审批弹窗显示的是原值，人点的是他看到的那个执行的是另一件事
 */
export function assertMarkStatus(status: unknown): 'closed' | 'active' {
  if (status === 'closed' || status === 'active') return status
  throw new SanjiError(
    'USAGE',
    'status 必须是 ' + MARK_STATUSES.join(' / ') + ' 之一，收到：' + String(status),
    'closed = 已了结 / active = 重开',
  )
}

/**
 * 设状态（旧调用面兼容），委托给 updateCmd
 * closed 是 active → closed，已 closed 再调拒绝（无实际变化）
 * active 是唯一能改 closed 实体的操作
 * 返回契约保持旧形状（MarkResult），元数据更新的完整结果见 updateCmd
 */
export async function markCmd(input: {
  id: string
  status: 'closed' | 'active'
  reason: string
}): Promise<MarkResult> {
  const { id, reason } = input
  const status = assertMarkStatus(input.status)

  const r = await updateCmd({ id, status, reason })
  return {
    entity: r.entity,
    previousStatus: r.previousStatus,
    reason: r.reason,
    dir: r.dir,
  }
}

// 设计 entity-files / 变更契约：update 是主工具，mark 是兼容调用面
// 字段变化的完整前后值走 UpdateResult.changes，事件类型仍为 mark

export type EntityStatus = 'active' | 'closed'

export interface UpdateInput {
  id: string
  name?: string
  project?: string | null
  scope?: string | null
  entry?: string | null
  status?: EntityStatus | string
  reason: string
}

export type FieldChange<T> = { from: T; to: T }

export interface UpdateChanges {
  name?: FieldChange<string>
  project?: FieldChange<string | null>
  scope?: FieldChange<string | null>
  entry?: FieldChange<string | null>
  status?: FieldChange<EntityStatus>
}

export interface UpdateResult {
  entity: SanjiEntity
  dir: string
  previousName: string
  previousEntry: string | null
  previousStatus: EntityStatus
  reason: string
  changes: UpdateChanges
  entry: EntryInfo
  eventId: string
  at: string
}

/** 校验 reason，必填且非空 */
function assertUpdateReason(reason: unknown): string {
  if (typeof reason !== 'string' || reason.trim() === '') {
    throw new SanjiError('USAGE', 'reason 不能为空', '写明这次改动的原因；空原因会让状态与名称变更无据可查')
  }
  return reason.trim()
}

/**
 * 原地更新元数据（名称 / 入口 / 状态）
 * reason 必填且非空，至少一个字段实际变化否则拒绝且不写空事件
 * name 沿用既有校验，entry: null 清除入口，未知/非法值拒绝
 * closed 仅允许明确重开为 active，可在同一次重开中改其他字段
 * 原地 CAS 写保留历史，事件类型仍为 mark，detail.changes 存前后值，
 * detail.reason 存原因，仅 status 实际变化时写 detail.status
 */
export async function updateCmd(input: UpdateInput): Promise<UpdateResult> {
  const id = String(input.id ?? '')
  const reason = assertUpdateReason(input.reason)

  // 入参形状先校验（不碰账本），非法值一律明确拒绝不静默
  const wantName = input.name === undefined ? undefined : assertEntityName(input.name)
  const wantEntry = input.entry === undefined ? undefined : assertEntryPath(input.entry)
  const wantStatus = input.status === undefined ? undefined : assertMarkStatus(input.status)
  const fields = routingFields(input)
  if (wantName === undefined && input.entry === undefined && wantStatus === undefined &&
      input.project === undefined && input.scope === undefined) {
    throw new SanjiError('USAGE', '没有任何要改的字段', '至少给出 name / entry / status / project / scope 之一，并说明 reason')
  }

  const entity = await loadEntity(id)
  if (!entity) {
    throw new SanjiError('NOT_FOUND', '实体 ' + id + ' 不存在', '用 sanji_list 查看已有实体，确认 id 拼写')
  }
  const file = entityFilePath(entity)
  const dir = entity.dir as string

  // 事件 ID 在 CAS 之外固定，一次调用一个 id，重试不改变它
  const eventId = newEventId()
  const outcome = await updateEntity(file, async (raw) => {
    const prevStatus: EntityStatus = raw.status === 'closed' ? 'closed' : 'active'
    const prevName = typeof raw.name === 'string' ? raw.name : ''
    const prevEntry = typeof raw.entry === 'string' && raw.entry !== '' ? raw.entry : null

    // closed 写保护：只有明确重开为 active 才能改动（含同一次改其他字段）
    if (prevStatus === 'closed' && wantStatus !== 'active') {
      throw new SanjiError(
        'CONFLICT',
        '实体 ' + id + ' 已了结，拒绝修改',
        '先 sanji_update { id, status: "active", reason: "..." } 重开，再改其他字段',
      )
    }

    const changes: UpdateChanges = {}
    for (const key of ['project', 'scope'] as const) {
      if (input[key] === undefined) continue
      const from = raw[key] ?? null
      if (from !== null && typeof from !== 'string') {
        throw new SanjiError('VALIDATION', key + ' 不是文本，无法安全覆盖')
      }
      const to = fields[key] ?? null
      if (from !== to) changes[key] = { from, to }
    }
    if (wantName !== undefined && wantName !== prevName) changes.name = { from: prevName, to: wantName }
    if (input.entry !== undefined && wantEntry !== undefined && wantEntry !== prevEntry) {
      changes.entry = { from: prevEntry, to: wantEntry }
    }
    if (wantStatus !== undefined && wantStatus !== prevStatus) changes.status = { from: prevStatus, to: wantStatus }

    if (Object.keys(changes).length === 0) {
      throw new SanjiError(
        'CONFLICT',
        '实体 ' + id + ' 已经是 ' + (wantStatus ?? prevStatus) + '，无需重复设置或没有字段实际变化',
        wantStatus === prevStatus
          ? wantStatus === 'closed'
            ? '它已经了结了；想接着做就 sanji_update { id, status: "active", reason: "..." }'
            : '它已经在做；了结用 sanji_update { id, status: "closed", reason }'
          : '要改的值与当前值相同；换一个值，或不必调用 update',
      )
    }

    if (changes.name) raw.name = changes.name.to
    for (const key of ['entry', 'project', 'scope'] as const) {
      const change = changes[key]
      if (!change) continue
      if (change.to === null) delete raw[key]
      else raw[key] = change.to
    }
    if (changes.status) raw.status = changes.status.to

    const nowIso = new Date().toISOString()
    const log = Array.isArray(raw.event_log) ? (raw.event_log as unknown[]) : []
    const detail: Record<string, unknown> = { changes, reason }
    if (changes.status) detail.status = changes.status.to
    log.push({ id: eventId, at: nowIso, type: 'mark', detail })
    raw.event_log = log

    const committed = parseEntity(dumpYaml(raw))
    committed.dir = dir
    // CAS 重读后再观察这一版本的目标入口，外部预检会在重试时返回旧入口事实
    const entry = await observeEntry(committed)
    return { changes, prevName, prevEntry, prevStatus, eventId, at: nowIso, entity: committed, entry }
  }, { id })

  const committed = outcome.entity
  return {
    entity: committed,
    dir,
    previousName: outcome.prevName,
    previousEntry: outcome.prevEntry,
    previousStatus: outcome.prevStatus,
    reason,
    changes: outcome.changes,
    entry: outcome.entry,
    eventId: outcome.eventId,
    at: outcome.at,
  }
}
