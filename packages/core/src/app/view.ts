// app/view.ts — 视图模型（一份正本，HTML 工具与 GUI 面板共用）
//
// GUI 面板读不到目录（枚举 API 的返回形状没有稳定契约），而读一个文件的通道是明确的
// （dsh-resource://file/session/<sid>/<path> / remote.workspaceFiles.read(sessionId, path)），
// 于是让账本自己产出一份 JSON 快照，面板只读这一个文件
// 快照是派生数据不是账本的一部分，它不在 entity.yaml 里也不参与 CAS、不参与 id 分配、不进 event_log，
// 丢了/写坏了不影响任何真相下次写盘自动重建，写入失败必须静默容忍，
// 绝不能让一个给人看的快照弄挂一个真工具
import path from 'node:path'
import { compareEntityId, dataRoot } from '../infra/paths.ts'
import * as fsp from '../infra/fsp.ts'
import { assertEntryPath, eventIdOf, routingFields } from '../domain/entity.ts'
import type { SanjiEntity } from '../domain/entity.ts'

/** 快照文件名（放在数据根下，扫描器天然忽略它，它不以 --<id> 结尾） */
export const VIEW_FILE_NAME = 'view.json'

/** 面板/工具要显示的一个实体 */
export interface ViewEntity {
  id: string
  name: string
  project?: string
  scope?: string
  status: 'active' | 'closed'
  /**
   * 入口（相对实体目录的安全路径，与客户端同形）
   * 快照必须用 scalar string|null，不能带机器绝对路径或 exists 观察值，
   * 那些是 status/list/init/update 的实时 EntryInfo 才有
   */
  entry: string | null
  /** 最后活动 = event_log 末条 at（恒有） */
  lastActiveAt: string
  /**
   * 创建时间 = event_log 里 type: 'init' 那条的 at
   * 认类型而不是第一条，账本可能被手改顺序不保证
   * 刻意不存 created_at 字段（at 即创建时间，避免同一事实两个字段），
   * 这里从事件里派生，账本一个字节不动
   */
  createdAt: string
  eventCounts: Record<string, number>
  /** 全部事件（全量、不截断） */
  events: { id: string; at: string; type: string; by?: string; detail?: unknown }[]
}

/** 整个快照 */
export interface ViewModel {
  /** 生成时刻（ISO） */
  generatedAt: string
  entities: ViewEntity[]
  counts: { total: number; active: number; closed: number }
}

/**
 * 从一次扫描算视图模型，纯函数（不碰 fs、不读 ALS）可单测、可被任意消费方复用
 * @param scan - scanEntities() 的结果
 * @param now - 生成时刻（默认当前时间，测试可注入）
 */
export function buildViewModel(
  scan: Map<string, SanjiEntity>,
  now: Date = new Date(),
): ViewModel {
  // 排序必须用 compareEntityId 不能用 a.id < b.id，字符串升序会把 -10 排在 -2 前面，
  // 快照里的实体顺序是乱的
  const all = [...scan.values()].sort((a, b) => compareEntityId(a.id, b.id))
  const entities: ViewEntity[] = all.map((e) => {
    const counts: Record<string, number> = {}
    let createdAt = ''
    for (const ev of e.event_log) {
      counts[ev.type] = (counts[ev.type] ?? 0) + 1
      // 创建时间认类型不认位置（手改 yaml 后顺序不保证）
      if (ev.type === 'init' && !createdAt) createdAt = ev.at
    }
    return {
      id: e.id,
      name: e.name,
      ...routingFields(e, true),
      status: e.status,
      entry: assertEntryPath(e.entry),
      lastActiveAt: e.event_log.length ? e.event_log[e.event_log.length - 1].at : '',
      createdAt,
      eventCounts: counts,
      events: e.event_log.map((ev, i) => ({
        // 事件 id 必须保留（旧事件按原数组位置派生，与 status 一致）
        id: eventIdOf(ev, i),
        at: ev.at,
        type: ev.type,
        ...(ev.by === undefined ? {} : { by: ev.by }),
        ...(ev.detail === undefined ? {} : { detail: ev.detail }),
      })),
    }
  })
  return {
    generatedAt: now.toISOString(),
    entities,
    counts: {
      total: entities.length,
      active: entities.filter((e) => e.status === 'active').length,
      closed: entities.filter((e) => e.status === 'closed').length,
    },
  }
}

/**
 * 把视图模型写成数据根下的 view.json（尽力而为）
 * 绝不抛，调用方是每次工具成功后顺手刷新，快照坏了不该影响真工具
 * 返回 false 表示没写成（调用方通常只需忽略）
 *
 * @param scan - 扫描结果（由调用方给，避免重复扫描）
 * @returns 是否写成功
 */
export async function writeViewModel(scan: Map<string, SanjiEntity>): Promise<boolean> {
  try {
    const model = buildViewModel(scan)
    const target = path.join(dataRoot(), VIEW_FILE_NAME)
    // 每次内容都不同（generatedAt）用普通 writeText 即可（不需要 CAS，它不是真相）
    await fsp.writeText(target, JSON.stringify(model, null, 2) + '\n')
    return true
  } catch {
    return false
  }
}
