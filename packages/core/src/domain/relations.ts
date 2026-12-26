// domain/relations.ts — 只读展示旧账本记录的来源指针。
import { isSafeRelPath, normalizeRelPath } from './entity.ts'
import type { SanjiEntity } from './entity.ts'

/** 旧账本中登记过的上游 ID 和相对其目录的路径。 */
export interface ConsumerInfo {
  consumer: string
  files: string[]
  at: string
}

/** 返回非空的旧来源指针，不观察文件是否仍存在，也不反向查询。 */
export function sourcesOf(entity: SanjiEntity): ConsumerInfo[] {
  const out: ConsumerInfo[] = []
  for (const s of entity.relationships?.sources ?? []) {
    const files = [...new Set((s.files ?? []).filter(isSafeRelPath).map(normalizeRelPath))]
    if (!/^\d{8}-\d+$/.test(s.entity) || files.length === 0) continue
    out.push({ consumer: s.entity, files, at: s.at })
  }
  return out
}
