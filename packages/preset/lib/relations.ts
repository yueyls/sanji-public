import { reviseDocument, SanjiError } from '@sanji/core'
import type { RenderStyle } from './format.ts'

function text(value: unknown, name: string) {
  if (typeof value !== 'string' || !value.trim()) throw new SanjiError('USAGE', name + ' 必须是非空字符串')
  return value
}

export async function reviseView(args: { id?: unknown; path?: unknown; state?: unknown; by?: unknown; targetId?: unknown }, style: RenderStyle = {}) {
  if (style.named) throw new SanjiError('USAGE', '旧命名实体只读')
  return reviseDocument(text(args.id, 'id'), text(args.path, 'path'), text(args.state, 'state'),
    args.by === undefined ? undefined : text(args.by, 'by'), args.targetId === undefined ? undefined : text(args.targetId, 'targetId'))
}
