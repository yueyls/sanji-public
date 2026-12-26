import * as core from '@sanji/core'
import type { RenderStyle } from './format.ts'

export async function contextView(args: { query?: unknown; id?: unknown; limit?: unknown }, _style: RenderStyle = {}) {
  const { query, id, limit } = args
  if (typeof query !== 'string' || (id !== undefined && typeof id !== 'string') ||
    (limit !== undefined && typeof limit !== 'number')) {
    throw new core.SanjiError('USAGE', 'query、id 应为字符串，limit 应为整数')
  }
  return (await core.topicContext(query, id, limit)).join('\n')
}
