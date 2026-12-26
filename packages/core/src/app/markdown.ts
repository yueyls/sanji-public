import { readLines, readDirEntries } from '../infra/fsp.ts'
import { readCatalog } from './documents.ts'
import path from 'node:path'
import type { SanjiEntity } from '../domain/entity.ts'

async function* markdownFiles(dir: string, warnings: string[], includeWork: boolean): AsyncGenerator<string> {
  let entries
  try {
    entries = await readDirEntries(dir)
  } catch (err) {
    warnings.push(dir + '：' + String(err))
    return
  }
  entries.sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0)
  for (const entry of entries) {
    if (!includeWork && entry.isDir && entry.name.toLowerCase() === 'work') continue
    const file = path.join(dir, entry.name)
    if (entry.isDir) yield* markdownFiles(file, warnings, true)
    else if (entry.isFile && /\.(md|markdown)$/i.test(entry.name)) yield file
  }
}

export async function* searchMarkdown(entity: SanjiEntity, query: string, warnings: string[], includeWork = false) {
  const needle = query.toLowerCase()
  const dir = entity.dir!
  const catalog = await readCatalog(dir)
  warnings.push(...catalog.issues.map(issue => entity.id + ' ' + issue))
  for await (const file of markdownFiles(dir, warnings, includeWork)) {
    const relative = path.relative(dir, file).split(path.sep).join('/')
    const state = catalog.states.get(relative) ?? 'unknown'
    const entry = relative === entity.entry
    try {
      let lineNumber = 0
      let heading = ''
      let fence = ''
      for await (const line of readLines(file)) {
        lineNumber++
        const marker = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line)
        let isTitle = false
        if (fence) {
          if (marker && marker[1].startsWith(fence) && !marker[2].trim()) fence = ''
        } else if (marker) {
          fence = marker[1]
        } else {
          const title = /^ {0,3}#{1,6}[ \t]+(.+)$/.exec(line)
          isTitle = Boolean(title)
          if (title) heading = Array.from(title[1].trim()).slice(0, 80).join('')
        }
        if (line.toLowerCase().includes(needle)) {
          const rank = state === 'superseded' ? 5 : entry ? 0 : state === 'current' ? 1 :
            state === 'reference' || relative.startsWith('research/') ? 4 : isTitle ? 2 : 3
          const text = `${entity.id} [${entity.status}] ${relative}:${lineNumber}${heading ? '  § ' + heading : ''}`
          yield { rank, text: text + '  [' + state + (entry ? ' · 入口' : '') + ']' }
        }
      }
    } catch (err) {
      warnings.push(file + '：' + String(err))
    }
  }
}
