import path from 'node:path'
import { SanjiError } from './errors.ts'
import { assertContained, lstatPath } from './fsp.ts'

export async function assertManagedPath(base: string, target: string, label: string) {
  await assertContained(base, target, label)
  let current = base
  for (const name of path.relative(base, target).split(path.sep)) {
    current = path.join(current, name)
    const info = await lstatPath(current)
    if (!info) break
    if (info.type === 'symlink') throw new SanjiError('VALIDATION', label + '包含符号链接或目录联接：' + current)
  }
}
