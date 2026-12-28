// app/note.ts — note 用例：会话自己往账本里写一条陈述
//
// mark 改 status（有权威的事实：这事情还做不做了）必审人点头，
// note 只追加一条陈述不改任何字段不审，每记一笔决策都要人点头会回到零事件那个状态
// note 不改 status，写 note 不会把 closed 变回 active 也不会把 active 变 closed
import { SanjiError } from '../infra/errors.ts'
import { entityFilePath, eventIdOf, loadEntity, newEventId, parseEntity } from '../domain/entity.ts'
import type { SanjiEntity } from '../domain/entity.ts'
import { updateEntity } from '../infra/cas.ts'
import { dumpYaml } from '../infra/yaml.ts'

export type NoteKind = 'goal' | 'decision' | 'wait' | 'progress'

const originKinds = {
  user: 'decision', project: 'decision', ai: 'decision',
  assumption: 'progress', feedback: 'progress',
} as const

export type NoteOrigin = keyof typeof originKinds

export function validOrigin(kind: string | undefined, value: unknown): value is NoteOrigin {
  return typeof value === 'string' && Object.hasOwn(originKinds, value) && originKinds[value as NoteOrigin] === kind
}

/** 四种 kind 的合法值（供校验与文案复用，单一正本） */
export const NOTE_KINDS: readonly NoteKind[] = ['goal', 'decision', 'wait', 'progress']

/** note 正文的长度上限（字符） */
export const NOTE_MAX_CHARS = 4000

export interface NoteResult {
  entity: SanjiEntity
  /** 实体目录的绝对路径（事实，由 loadEntity 用目录名算出，不重算） */
  dir: string
  kind: NoteKind
  origin?: NoteOrigin
  /**
   * 落盘的那份正文（trim 之后的那一份）
   * 必须一起交出来，渲染层若从 entity.event_log 回读拿到的是末条事件，
   * 而并发写入时末条未必是这条 note，显示的正文会串到别人的事件上
   */
  text: string
  at: string
  eventId: string
  supersedes: string[]
}

/** 校验 kind，不合法时把合法值列出来（否则模型只能靠猜重试） */
export function assertNoteKind(kind: unknown): NoteKind {
  if (typeof kind !== 'string' || !NOTE_KINDS.includes(kind as NoteKind)) {
    throw new SanjiError(
      'USAGE',
      'kind 必须是 ' + NOTE_KINDS.join(' / ') + ' 之一，收到：' + String(kind),
      'goal = 目标变了 / decision = 做了个决定 / wait = 在等什么 / progress = 验证边界、暂定假设或用户意见',
    )
  }
  return kind as NoteKind
}

/**
 * 校验正文
 * 不许空，一条空的 note 会在 sanji_status 里占一行、什么也不说
 * 只 trim 首尾，内部的换行原样保留，note 可以写几段话
 */
export function assertNoteText(text: unknown): string {
  if (typeof text !== 'string') {
    throw new SanjiError('USAGE', 'text 不能为空', '写上"变了什么 / 决定了什么 / 在等什么"')
  }
  const t = text.trim()
  if (t === '') {
    throw new SanjiError('USAGE', 'text 不能为空', '写上"变了什么 / 决定了什么 / 在等什么"')
  }
  if (t.length > NOTE_MAX_CHARS) {
    throw new SanjiError(
      'USAGE',
      'text 过长（' + t.length + ' 字符，上限 ' + NOTE_MAX_CHARS + '）',
      '账本里只放结论与理由；长篇分析、方案全文写进实体目录里的文档',
    )
  }
  return t
}

/**
 * 往账本里记一条陈述
 * 走 updateEntity（CAS），别的会话可能同时在写这份账本（上游 consume 进来、或别人 mark），
 * 裸 load → push → save 会静默丢更新
 * by 不写（与 init / mark 一致），note 是我自己的陈述，by 只能填被写方自己的 id 零信息，
 * D14 那条只对 consume 成立（那条里 by 是上游身份）
 * detail 里不重复 to，note 写进的就是它自己的账本，再带一个指向自己的 to 能从别处推出来
 */
export async function noteCmd(input: {
  id: string
  kind: NoteKind | string
  origin?: string
  text: string
  supersedes?: string[]
}): Promise<NoteResult> {
  const id = String(input.id ?? '')
  const kind = assertNoteKind(input.kind)
  const text = assertNoteText(input.text)
  const origin = input.origin
  if (origin !== undefined && !validOrigin(kind, origin)) {
    throw new SanjiError('USAGE', 'origin 与 kind 不匹配。decision 可用 user、project、ai，progress 可用 assumption、feedback，其他类型省略 origin')
  }

  // supersedes 去重（保持输入顺序），元素必须是字符串
  const rawSupersedes = input.supersedes
  if (rawSupersedes !== undefined) {
    if (!Array.isArray(rawSupersedes)) {
      throw new SanjiError('USAGE', 'supersedes 必须是事件 id 数组', '给出同一实体内更早 note 的 eventId')
    }
    for (const s of rawSupersedes) {
      if (typeof s !== 'string' || s === '') {
        throw new SanjiError('USAGE', 'supersedes 含非法值：' + String(s), '每项必须是 note 的 eventId 字符串')
      }
    }
  }
  const supersedes = rawSupersedes ? [...new Set(rawSupersedes)] : []

  const entity = await loadEntity(id)
  if (!entity) {
    throw new SanjiError('NOT_FOUND', '实体 ' + id + ' 不存在', '用 sanji_list 查看已有实体，确认 id 拼写')
  }
  // 用 entityFilePath（以目录名为准），不是 entityFile(id, entity.name)
  const file = entityFilePath(entity)
  const dir = entity.dir as string
  // 事件 ID 在 CAS 之外固定，一次调用一个 id，重试不改变它
  const eventId = newEventId()

  const outcome = await updateEntity(file, (raw) => {
    // 领域拒绝，closed 拒绝对它的写
    // 判定放在 fn 里（跑在刚读到的版本上，与写同一次操作）没有先查再写的窗口
    if (raw.status === 'closed') {
      throw new SanjiError(
        'CONFLICT',
        '实体 ' + id + ' 已了结，拒绝记事',
        '先 sanji_mark { id, status: "active", reason: "..." } 重开，再记',
      )
    }

    const log = Array.isArray(raw.event_log) ? (raw.event_log as unknown[]) : []
    // supersedes 只能引用同实体已存在的更早 note，不存在或非 note 引用拒绝无写入
    // 当前 note 尚未 push，所以账本里的 note 全部是更早的（自身/未来都进不了集合）
    if (supersedes.length > 0) {
      const noteIds = new Set<string>()
      log.forEach((ev, i) => {
        const rec = ev as { type?: unknown } | null
        if (rec && typeof rec === 'object' && rec.type === 'note') noteIds.add(eventIdOf(ev as never, i))
      })
      for (const target of supersedes) {
        if (!noteIds.has(target)) {
          throw new SanjiError(
            'VALIDATION',
            'supersedes 引用了不存在或非 note 的事件：' + target,
            '只能引用同一实体内更早 note 的 eventId；先看 sanji_status 的 recentDecisions',
          )
        }
      }
    }

    const nowIso = new Date().toISOString()
    const detail: Record<string, unknown> = { kind, text }
    if (origin) detail.origin = origin
    if (supersedes.length > 0) detail.supersedes = supersedes
    log.push({ id: eventId, at: nowIso, type: 'note', detail })
    raw.event_log = log
    const committed = parseEntity(dumpYaml(raw))
    committed.dir = dir
    return { at: nowIso, eventId, entity: committed }
  }, { id })

  const committed = outcome.entity
  return { entity: committed, dir, kind, origin, text, at: outcome.at, eventId: outcome.eventId, supersedes }
}
