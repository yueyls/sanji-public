import fs from 'node:fs'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { SanjiError } from '@sanji/core'
import type { FsLike } from '@sanji/core'

function inspect(file: string, follow = true) {
  let info
  try {
    info = (follow ? fs.statSync : fs.lstatSync)(file, { throwIfNoEntry: false })
  } catch (e) {
    throw new SanjiError('IO', String(e), '请检查文件路径')
  }
  if (!info) return
  return {
    type: info.isFile() ? 'file' : info.isDirectory() ? 'directory' : 'symlink',
    size: info.size,
    mtimeMs: info.mtimeMs,
    version: [info.dev, info.ino, info.size, info.mtimeMs].join(':'),
  }
}

export function makeLocalFs(): FsLike {
  return {
    async resolve(file) { return path.resolve(file) },
    async stat(target) { return inspect(String(target)) },
    async lstat(file) { return inspect(file, false) },
    async readText(target) { return fs.readFileSync(String(target), 'utf8') },
    async writeText(target, content, expected) {
      const file = String(target)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      if (expected?.kind === 'createIfAbsent') {
        return fs.writeFileSync(file, content, { flag: 'wx' })
      }
      if (expected?.kind === 'replaceIfVersion' && inspect(file)?.version !== expected.version) {
        throw Object.assign(new Error('版本不匹配'), { code: 'FS_STALE_VERSION' })
      }
      const staged = file + '.' + randomUUID()
      fs.writeFileSync(staged, content)
      try {
        fs.renameSync(staged, file)
      } finally {
        fs.rmSync(staged, { force: true })
      }
    },
    async listDir(target) {
      return fs.readdirSync(String(target), { withFileTypes: true }).map(entry => ({
        name: entry.name,
        type: entry.isDirectory() ? 'directory' : entry.isFile() ? 'file' : 'symlink',
      }))
    },
    contains(parent, child) {
      const rel = path.relative(String(parent), String(child))
      return !!rel && !path.isAbsolute(rel) && rel !== '..' && !rel.startsWith('..' + path.sep)
    },
  }
}
