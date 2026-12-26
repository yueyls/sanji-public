import path from 'node:path'
import type { SanjiEntity } from '../domain/entity.ts'
import { SanjiError } from '../infra/errors.ts'
import { entityLayout } from '../infra/context.ts'
import * as fsp from '../infra/fsp.ts'
import { assertManagedPath } from '../infra/managed-path.ts'
import { documentInventory, parseIndex, readCatalog, states, type Catalog, type State } from './documents.ts'

const relation = / → \[(替代文档|正式文档) (\d{8}-\d+)\]\(([^)]+)\)/g

export function documentDestination(row?: string) {
  if (!row) return ''
  const link = row.match(relation)?.[0]
  return link ? link.trim() : ''
}

function documentPath(file: string) {
  const parts = file.split('/')
  if (!['docs', 'research'].includes(parts[0]) || !/\.(md|markdown)$/i.test(file) || /^INDEX\.md$/i.test(parts.at(-1)!) ||
      parts.some(p => !p || /[. ]$|[\x00-\x1f\\:*?"<>|]/.test(p))) {
    throw new SanjiError('USAGE', '请提供 docs/ 或 research/ 下正文的相对路径：' + file)
  }
  return parts[0]
}

function url(file: string) {
  return file.replace(/[%# ()]/g, c => '%' + c.charCodeAt(0).toString(16))
}

function currentDir(scan: Map<string, SanjiEntity>, id: string) {
  const dir = scan.get(id)?.dir
  if (!dir || path.basename(dir) !== id) throw new SanjiError('NOT_FOUND', '未找到现行实体：' + id)
  return dir
}

async function requireDocument(dir: string, file: string) {
  const folder = documentPath(file)
  const name = path.join(dir, file)
  await assertManagedPath(dir, name, '文档')
  if (!await fsp.isFile(name)) throw new SanjiError('NOT_FOUND', '正文缺失：' + file)
  return path.join(dir, folder, 'INDEX.md')
}

async function requireCurrent(dir: string, file: string, catalog?: Catalog) {
  await requireDocument(dir, file)
  if ((catalog ?? await readCatalog(dir)).states.get(file) !== 'current') {
    throw new SanjiError('CONFLICT', '目标文档未标为 current：' + file)
  }
}

export async function reviseDocument(id: string, file: string, state: string, by?: string, targetId?: string) {
  if (entityLayout() === 'named') throw new SanjiError('USAGE', '旧命名实体只读')
  if (!states.includes(state as State)) throw new SanjiError('USAGE', 'state 可用值：' + states.join(' / '))
  if (targetId !== undefined && by === undefined) throw new SanjiError('USAGE', '指定目标实体时需要 by')
  if (by !== undefined && state !== 'reference' && state !== 'superseded') {
    throw new SanjiError('USAGE', '仅 reference 或 superseded 可指定 by')
  }
  const { scan } = await documentInventory(id)
  const dir = currentDir(scan, id)
  const index = await requireDocument(dir, file)
  await assertManagedPath(dir, index, '文档索引')
  const info = await fsp.stat(index)
  if (info && (!info.isFile || info.version == null)) throw new SanjiError('IO', '无法安全更新索引：' + index)
  const text = info ? await fsp.readText(index) : ''
  const folder = documentPath(file)
  const catalog = parseIndex(folder, text)
  const issue = catalog.issues.find(x => x.startsWith(file + ' '))
  if (issue) throw new SanjiError('CONFLICT', issue)
  const row = catalog.rows.get(file)
  let suffix = ''
  if (by !== undefined) {
    const key = targetId ?? id
    if (key === id && by.toLowerCase() === file.toLowerCase()) throw new SanjiError('USAGE', '文档不能指向自身')
    const target = currentDir(scan, key)
    await requireCurrent(target, by)
    const rel = path.relative(path.dirname(index), path.join(target, by)).split(path.sep).join('/')
    suffix = ' → [' + (state === 'superseded' ? '替代文档' : '正式文档') + ' ' + key + '](' + url(rel) + ')'
  }
  let next: string
  if (row) {
    const lines = text.split('\n')
    const base = by === undefined && catalog.states.get(file) === state ? row.text : row.text.replace(relation, '')
    const body = base.replace(/\[[\w-]+\]/, '[' + state + ']')
    lines[row.line] = body + suffix + (lines[row.line].endsWith('\r') ? '\r' : '')
    next = lines.join('\n')
  } else {
    const eol = text.includes('\r\n') ? '\r\n' : '\n'
    const title = path.posix.parse(file).name.replace(/[\[\]]/g, '')
    next = text + (text ? eol : '') + '- [' + state + '] [' + title + '](./' + url(file.slice(folder.length + 1)) + ')' + suffix + eol
  }
  if (parseIndex(folder, next).states.get(file) !== state) throw new SanjiError('CONFLICT', '索引格式异常，请核对：' + index)
  if (next !== text) {
    await fsp.writeText(index, next, info ? { kind: 'replaceIfVersion', version: info.version } : { kind: 'createIfAbsent' })
  }
  const hint = state === 'superseded' && scan.get(id)?.entry === file ? '\n登记入口已被取代，请核对并更新入口。' : ''
  return id + ' ' + file + ' [' + state + ']' + suffix + hint
}

export async function checkRelations(scan: Map<string, SanjiEntity>, id: string, catalog: Catalog) {
  const issues: string[] = []
  const cache = new Map([[id, catalog]])
  for (const [file, row] of catalog.rows) {
    const links = [...row.text.matchAll(relation)]
    if (links.length < (row.text.match(/ → \[(替代文档|正式文档) /g)?.length ?? 0)) issues.push(file + ' 文档去向格式错误')
    if (links.length > 1) issues.push(file + ' 标注了多个文档去向')
    for (const [, kind, key, href] of links) {
      if (catalog.states.get(file) !== (kind === '替代文档' ? 'superseded' : 'reference')) {
        issues.push(file + ' 状态与' + kind + '冲突')
      }
      try {
        const dir = currentDir(scan, key)
        const index = path.join(currentDir(scan, id), documentPath(file))
        const dest = path.resolve(index, decodeURIComponent(href))
        const target = path.relative(dir, dest).split(path.sep).join('/')
        if (key === id && file === target) throw new Error('文档指向自身')
        if (!cache.has(key)) cache.set(key, await readCatalog(dir))
        await requireCurrent(dir, target, cache.get(key))
      } catch (error) {
        issues.push(file + ' ' + kind + '失效：' + String(error))
      }
    }
  }
  return issues
}
