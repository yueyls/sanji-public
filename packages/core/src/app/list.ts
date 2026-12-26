// app/list.ts — list 用例：有哪些实体（默认只列 active）
//
// 输出面 id · name · status · entry
// sanji 不回答进度，没有进度列也没有挂起中清单（挂起机制已去掉）
// session_id 那一列随实体不再绑会话删掉了，
// flow / stage 与它们带来的 current_step 都不在契约里
import { SanjiError } from '../infra/errors.ts'
import { compareEntityId } from '../infra/paths.ts'
import { entryInfoOf, scanEntities } from '../domain/entity.ts'
import type { EntryInfo, SanjiEntity } from '../domain/entity.ts'

export interface ListRow {
  id: string
  name: string
  status: 'active' | 'closed'
  /** 入口事实（同步纯，exists 恒为 null，真实存在性看 statusCmd） */
  entry: EntryInfo
}

/**
 * 列出实体
 * 让视图类用例自己扫描，scan 变成可选的注入点供一次扫描多处复用，
 * scanEntities 确实从包根导出了（见 index.ts），照收紧导出面的结论会复现原始缺陷
 *
 * @param opts `all: true` 含 `closed`；`query` 按名称/ID 不区分大小写子串匹配
 * @param scan 可选，调用方已经扫过时传进来避免重复扫
 */
export async function listCmd(
  opts: { all?: boolean; query?: string } = {},
  scan?: Map<string, SanjiEntity>,
): Promise<ListRow[]> {
  if (opts.query !== undefined && typeof opts.query !== 'string') {
    throw new SanjiError('USAGE', 'query must be a string', 'Omit query to list entities without a name filter')
  }
  const s = scan ?? (await scanEntities())
  const q = opts.query?.trim().toLowerCase() ?? ''
  const rows: ListRow[] = []
  for (const e of s.values()) {
    if (!opts.all && e.status !== 'active') continue
    if (q !== '') {
      const id = String(e.id).toLowerCase()
      const name = String(e.name).toLowerCase()
      if (!id.includes(q) && !name.includes(q)) continue
    }
    rows.push({ id: e.id, name: e.name, status: e.status, entry: entryInfoOf(e) })
  }
  // 确定性排序最新 id 在前（同日则序号大的在前）
  // 排序必须用 compareEntityId 不能用 b.id.localeCompare(a.id)，
  // 字符串比较在序号 ≥10 时失效（12 个实体会得到 9 8 … 2 12 11 10 1，最新的 12 排在第 9 位），
  // 且 localeCompare 依赖 locale
  rows.sort((a, b) => compareEntityId(b.id, a.id))
  return rows
}

/** 计数（渲染共 N 个实体（active X / closed Y）用） */
export function countByStatus(scan: Map<string, SanjiEntity>): { total: number; active: number; closed: number } {
  let active = 0
  let closed = 0
  for (const e of scan.values()) {
    if (e.status === 'closed') closed++
    else active++
  }
  return { total: active + closed, active, closed }
}
