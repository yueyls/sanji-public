import path from 'node:path'
import { DATA_ROOT_DIR } from '@sanji/core'
import { usageError } from './args.ts'

export interface ResolvedRoot {
  absolute: string
  explicit: boolean
}

export function resolveRoot(cwd: string, raw: string | undefined): ResolvedRoot {
  if (raw !== undefined) {
    if (raw.trim() === '') {
      throw usageError('--root 不能为空', '写一个目录路径，例如 --root D:/proj/.sanji；省略则表示 <cwd>/.sanji')
    }
    return { absolute: path.resolve(cwd, raw), explicit: true }
  }
  return { absolute: path.join(cwd, DATA_ROOT_DIR), explicit: false }
}

export function rootFlagFor(root: ResolvedRoot, raw: string | undefined): string {
  if (!root.explicit || raw === undefined) return ''
  return /^\S+$/.test(raw) ? '--root ' + raw : '--root "' + raw + '"'
}
