import * as core from '@sanji/core'
import { flag } from './document-views.ts'
import type { RenderStyle } from './format.ts'

export async function contextView(args: { query?: unknown; id?: unknown; limit?: unknown; pending?: unknown }, style: RenderStyle = {}) {
  const { query, id, limit } = args
  const pending = flag(args.pending, 'pending')
  if ((query !== undefined && typeof query !== 'string') || (id !== undefined && typeof id !== 'string') ||
    (limit !== undefined && typeof limit !== 'number')) {
    throw new core.SanjiError('USAGE', 'query、id 应为字符串，limit 应为整数')
  }
  function historyHint(max: number) {
    const target = id ?? '<实体 id>'
    const status = (kind: string) => style.surface === 'cli'
      ? `sanji status ${target} --kind ${kind} --limit ${max}` + (style.rootFlag ? ' ' + style.rootFlag : '')
      : 'sanji_status ' + JSON.stringify({ id: target, kind, limit: max, named: style.named || undefined })
    return '按实体查等待和进展历史，核对暂定假设。\n' + status('wait') + '\n' + status('progress')
  }
  return (await core.topicContext(query, id, limit, pending, historyHint)).join('\n')
}
