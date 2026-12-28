import path from 'node:path'
import { SanjiError } from '../infra/errors.ts'
import * as fsp from '../infra/fsp.ts'
import { scanEntities } from '../domain/entity.ts'
import { dataRoot } from '../infra/paths.ts'
import { assertManagedPath } from '../infra/managed-path.ts'

export async function documentInventory(id?: string) {
  const root = dataRoot()
  if (!await fsp.isDir(root)) throw new SanjiError('IO', '数据根不存在或不是目录：' + root)
  const warnings: string[] = []
  const scan = await scanEntities(msg => warnings.push(msg))
  if (id !== undefined && !scan.has(id)) {
    throw new SanjiError('NOT_FOUND', '实体不存在或未能读取：' + id, [root, ...warnings.slice(0, 3)].join('\n'))
  }
  return { root, scan, warnings, ids: id === undefined ? [...scan.keys()].sort() : [id] }
}

export const states = ['current', 'reference', 'superseded', 'unknown'] as const
export type State = typeof states[number]
const sections = ['当前目标', '已确认结论', '正在进行', '尚未解决', '下一步', '关键资料入口']
const handoffTemplate = '# 当前交接\n\n' + sections.map(name => '## ' + name + '\n\n').join('')
const folders = ['docs', 'research']
const indexTemplate = (folder: string) => folder === 'docs' ? '# 成果阅读顺序\n' : '# 调研与证据\n'

async function create(dir: string, file: string, body: string) {
  await assertManagedPath(dir, file, '模板或文档')
  try {
    return await fsp.createDocumentFile(file, body)
  } catch (error) {
    throw new SanjiError('IO', '无法创建 ' + file + '：' + String(error))
  }
}

async function ensureFolder(dir: string, folder: string) {
  const target = path.join(dir, folder)
  await create(dir, path.join(target, 'INDEX.md'), indexTemplate(folder))
  return target
}

export async function scaffold(dir: string) {
  await assertManagedPath(dataRoot(), dir, '实体目录')
  for (const folder of folders) await ensureFolder(dir, folder)
  await assertManagedPath(dir, path.join(dir, 'scripts'), '脚本目录')
  await fsp.prepareScripts(path.join(dir, 'scripts'))
  await create(dir, path.join(dir, 'HANDOFF.md'), handoffTemplate)
  return '已检查并补齐模板，保留已有文件：' + dir
}

async function optionalText(dir: string, file: string) {
  await assertManagedPath(dir, file, '交接或索引')
  const info = await fsp.stat(file)
  if (!info) return undefined
  if (!info.isFile) throw new SanjiError('IO', '不是普通文件：' + file)
  return fsp.readText(file)
}

export async function handoffSummary(dir: string, catalog?: Catalog,
  notes: { at: string; kind?: string; origin?: string; text: string }[] = []) {
  const file = path.join(dir, 'HANDOFF.md')
  const text = await optionalText(dir, file)
  if (!text?.trim()) return []
  const lines: string[] = []
  let title = ''
  let body: string[] = []
  function flush() {
    if (!body.length) return
    const chars = Array.from(body.join(' · '))
    lines.push((title ? title + '：' : '') + chars.slice(0, 200).join('') + (chars.length > 200 ? '…' : ''))
  }
  for (const line of text.split(/\r?\n/)) {
    const heading = /^#{1,2}\s+(.+)/.exec(line)
    if (heading) {
      flush()
      title = heading[1].trim().slice(0, 60)
      body = []
    } else if (line.trim()) body.push(line.trim())
  }
  flush()
  if (!lines.length) return []
  const handoffTime = (await fsp.stat(file))?.mtimeMs
  const ledgerTime = (await fsp.stat(path.join(dir, 'entity.yaml')))?.mtimeMs
  const stale = handoffTime !== undefined && ledgerTime !== undefined && ledgerTime > handoffTime
  const updates: string[] = []
  for (const note of notes) {
    const excerpt = Array.from(note.text.trim().replace(/\s+/g, ' ')).slice(0, 120).join('')
    const origin = note.origin ? '[' + note.origin + ']' : ''
    if (handoffTime === undefined) {
      if (note.kind !== 'decision' && note.kind !== 'progress') continue
      const label = note.kind === 'decision' ? '决定' : '进展'
      updates.push('账本最新' + label + '（交接时间未知）：' + (origin ? origin + ' ' : '') + excerpt)
      continue
    }
    const time = Date.parse(note.at)
    if (!Number.isFinite(time) || time <= handoffTime) continue
    const label = note.kind === 'wait' ? 'wait（需核实）' : (note.kind ?? 'note') + (origin ? ' ' + origin : '')
    updates.push('交接后账本 ' + label + ' ' + note.at.slice(0, 10) + '：' + excerpt)
  }
  if (handoffTime !== undefined) {
    const changed: string[] = []
    const files = new Set(['docs/INDEX.md', 'research/INDEX.md', 'scripts/INDEX.md'])
    for (const [name, state] of catalog?.states ?? []) if (state === 'current') files.add(name)
    for (const name of files) {
      if (name.includes('\\') || name.split('/').includes('..')) continue
      try {
        await assertManagedPath(dir, path.join(dir, name), '交接资料')
        const info = await fsp.stat(path.join(dir, name))
        if (info?.mtimeMs !== undefined && info.mtimeMs > handoffTime) changed.push(name)
      } catch {
        updates.push('无法核对更新时间：' + name)
      }
      if (changed.length >= 4 || updates.length >= 8) break
    }
    if (changed.length) updates.push('交接后有资料改动，请核对：' + changed.join('、') + (changed.length >= 4 ? ' 等' : ''))
  }
  return [...updates, 'HANDOFF.md' + (stale ? '（账本文件更新较晚，请用 status 核实）' : ''), ...lines.slice(0, 8),
    ...(lines.length > 8 ? ['其余章节见 HANDOFF.md'] : [])]
}

export interface Catalog {
  states: Map<string, State>
  linked: Set<string>
  issues: string[]
  rows: Map<string, { line: number; text: string }>
}

export function emptyCatalog(): Catalog {
  return { states: new Map(), linked: new Set(), issues: [], rows: new Map() }
}

export function parseIndex(folder: string, text: string, catalog = emptyCatalog()) {
  let fence = ''
  for (const [number, line] of text.split(/\r?\n/).entries()) {
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)
    if (marker) {
      if (!fence) fence = marker[1]
      else if (marker[1].startsWith(fence)) fence = ''
      continue
    }
    if (fence) continue
    for (const match of line.matchAll(/`([^`]+\.(?:md|markdown))`/gi)) {
      catalog.linked.add(path.posix.join(folder, match[1]))
    }
    const prefix = /^\s*[-*] +\[([\w-]+)\] +(?=\[)/.exec(line)
    for (const link of line.matchAll(/\[[^\]]*\]\((?:<([^>]+)>|([^)]*))\)/g)) {
      const tag = prefix && prefix[0].length === link.index ? prefix[1] : undefined
      const url = (link[1] ?? link[2]).split('#')[0]
      if (!url || /^(?:[a-z]+:|\/)/i.test(url)) continue
      let rel: string
      try {
        rel = path.posix.join(folder, decodeURIComponent(url))
      } catch {
        catalog.issues.push(folder + '/INDEX.md 链接编码异常：' + url)
        continue
      }
      if (!rel.startsWith(folder + '/') || !/\.(md|markdown)$/i.test(rel)) continue
      catalog.linked.add(rel)
      if (tag) {
        catalog.rows.set(rel, { line: number, text: line })
        if (!states.includes(tag as State)) catalog.issues.push(rel + ' 状态无效：' + tag)
        else if (catalog.states.has(rel)) {
          catalog.states.set(rel, 'unknown')
          catalog.issues.push(rel + ' 重复标注状态')
        } else catalog.states.set(rel, tag as State)
      }
    }
  }
  return catalog
}

export async function readCatalog(dir: string, check = false): Promise<Catalog> {
  const catalog = emptyCatalog()
  for (const folder of folders) {
    const base = path.join(dir, folder)
    const index = path.join(base, 'INDEX.md')
    try {
      const text = await optionalText(dir, index)
      if (text !== undefined) parseIndex(folder, text, catalog)
      if (!check) continue
      const files = await fsp.readDirEntries(base)
      if (!files.length) continue
      if (text === undefined) catalog.issues.push(folder + '/INDEX.md 缺失')
      else if (!text.trim()) catalog.issues.push(folder + '/INDEX.md 为空')
      const docs = new Set(files.filter(f => f.isFile && /\.(md|markdown)$/i.test(f.name))
        .map(f => folder + '/' + f.name))
      for (const file of docs) {
        if (path.posix.dirname(file) === folder && file !== folder + '/INDEX.md' && !catalog.linked.has(file)) catalog.issues.push('未索引：' + file)
      }
      for (const file of catalog.linked) {
        if (!file.startsWith(folder + '/') || docs.has(file)) continue
        await assertManagedPath(dir, path.join(dir, file), '索引目标')
        if (!await fsp.isFile(path.join(dir, file))) catalog.issues.push('索引目标缺失：' + file)
      }
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code !== 'ENOENT') catalog.issues.push(folder + '/INDEX.md 检查失败：' + String(err))
    }
  }
  return catalog
}

export async function createDocument(dir: string, title: string, research: boolean, state: string) {
  if (!states.includes(state as State)) throw new SanjiError('USAGE', '--state 可用值：' + states.join(' / '))
  if (!title.trim() || title !== title.trim() || /[\x00-\x1f<>:"/\\|?*\[\]]/.test(title) || title.length > 180) {
    throw new SanjiError('USAGE', '标题不能为空、包含路径或文件名特殊字符，长度上限 180')
  }
  const folder = research ? 'research' : 'docs'
  await assertManagedPath(dataRoot(), dir, '实体目录')
  const base = await ensureFolder(dir, folder)
  const now = new Date()
  const date = [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(n => String(n).padStart(2, '0')).join('')
  const file = title + '--' + date + '.md'
  const full = path.join(base, file)
  const catalog = await readCatalog(dir)
  if (catalog.linked.has(folder + '/' + file)) throw new SanjiError('CONFLICT', '索引已登记该路径：' + full)
  if (!await create(dir, full, '# ' + title + '\n')) throw new SanjiError('CONFLICT', '文件已存在：' + full)
  const url = file.replace(/[%# ()]/g, c => '%' + c.charCodeAt(0).toString(16))
  try {
    const index = path.join(base, 'INDEX.md')
    await assertManagedPath(dir, index, '文档索引')
    await fsp.appendIndex(index, `\n- [${state}] [${title}](./${url})\n`)
  } catch (err) {
    throw new SanjiError('IO', '文档已创建，追加索引失败：' + full + ' ' + String(err))
  }
  const prefix = folder + '/' + title + '--'
  const previous = [...catalog.linked].filter(name => catalog.states.get(name) !== 'superseded' &&
    name.startsWith(prefix) && /^\d{8}\.md$/.test(name.slice(prefix.length)))
  return ['已创建并登记：' + full + ' [' + state + ']', ...previous.map(name => '请核对同主题旧版是否应标为 superseded：' + name)].join('\n')
}
