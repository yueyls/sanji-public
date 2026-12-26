// 测试辅助：内存 fs（实现 FsLike），让引擎的 CAS 逻辑能在纯 node 下被确定性测试
// 不用 node:fs 回退真跑 CAS：其 version 是 `dev:ino:size:mtimeMs`，同长度改写中令牌可能不变
// ⇒ 拿它跑 CAS 会测出假绿（碰巧 size 不同就"通过"了）；这个 fake 能精确控制 version，重试与错误分类可确定性断言
import type { FsLike, FsStat, FsDirEntry, FsWriteIntent } from '../src/infra/context.ts'

export interface FakeFile {
  content: string
  version: string
}

export interface FakeFsOptions {
  /** 每次 writeText 前调用；返回非 undefined 则抛该错误（模拟宿主 CAS 失败）。 */
  beforeWrite?: (path: string, attempt: number, intent: FsWriteIntent | undefined) => unknown
}

/** 错误码形状（识别"版本不符"用；宿主侧是 FsError，这里用同款 code 字符串）。 */
export class FakeStaleVersionError extends Error {
  readonly code = 'FS_STALE_VERSION'
  constructor(message: string) {
    super(message)
    this.name = 'FakeStaleVersionError'
  }
}

export class FakeSandboxDeniedError extends Error {
  readonly code = 'FS_SANDBOX_DENIED'
  constructor(message: string) {
    super(message)
    this.name = 'FakeSandboxDeniedError'
  }
}

/**
 * 内存 fs。目录用"路径前缀集合"表示，够用（引擎只会 mkdir 父目录 + 写文件）。
 */
export function makeFakeFs(opts: FakeFsOptions = {}): FsLike & {
  files: Map<string, FakeFile>
  writeAttempts: string[]
  dirs: Set<string>
  /** 直接塞一个文件（不走 writeText 的 intent 判定），模拟"别人写的"。 */
  seed(path: string, content: string, version?: string): void
} {
  const files = new Map<string, FakeFile>()
  const dirs = new Set<string>()
  const writeAttempts: string[] = []
  let seq = 0
  const nextVersion = () => 'v' + ++seq

  // 路径键统一归一成正斜杠
  // 生产代码用 `path.join` 拼路径，Windows 下产出反斜杠；真实 fs 两种分隔符都认
  // 若 fake 只对目录归一、对文件不归一，会出现"目录找得到、文件找不到"的假失败
  const k = (p: string): string => p.replace(/\\/g, '/')

  const ensureParents = (p: string) => {
    const parts = k(p).split('/')
    for (let i = 1; i < parts.length; i++) dirs.add(parts.slice(0, i).join('/'))
  }

  const fake: FsLike & {
    files: Map<string, FakeFile>
    writeAttempts: string[]
    dirs: Set<string>
    seed(path: string, content: string, version?: string): void
  } = {
    files,
    writeAttempts,
    dirs,

    seed(p, content, version) {
      ensureParents(p)
      files.set(k(p), { content, version: version ?? nextVersion() })
    },

    async resolve(p: string) {
      return p
    },

    async lstat(p: string) {
      return this.stat(p)
    },

    async stat(p: string): Promise<FsStat | undefined> {
      const f = files.get(k(p))
      if (f) return { type: 'file', size: f.content.length, version: f.version }
      if (dirs.has(k(p))) return { type: 'directory', size: 0 }
      return undefined
    },

    async readText(p: string): Promise<string> {
      const f = files.get(k(p))
      if (!f) throw new Error('ENOENT: ' + p)
      return f.content
    },

    async writeText(p: string, content: string, expected?: FsWriteIntent): Promise<unknown> {
      writeAttempts.push(p)
      const injected = opts.beforeWrite?.(p, writeAttempts.length, expected)
      if (injected !== undefined) throw injected

      const key = k(p)
      const cur = files.get(key)
      if (expected?.kind === 'createIfAbsent') {
        if (cur) throw new FakeStaleVersionError('目标已存在：' + p)
      } else if (expected?.kind === 'replaceIfVersion') {
        if (!cur) throw new FakeStaleVersionError('目标不存在：' + p)
        if (cur.version !== expected.version) {
          throw new FakeStaleVersionError('版本不符：' + p)
        }
      }
      ensureParents(p)
      const version = nextVersion()
      files.set(key, { content, version })
      return { operation: cur ? 'update' : 'create', version, before: cur?.content ?? null, after: content }
    },

    async listDir(p: string): Promise<FsDirEntry[]> {
      const prefix = k(p).replace(/\/$/, '') + '/'
      const out = new Map<string, FsDirEntry>()
      for (const key of files.keys()) {
        if (!key.startsWith(prefix)) continue
        const rest = key.slice(prefix.length)
        if (rest.includes('/')) continue
        out.set(rest, { name: rest, type: 'file' })
      }
      for (const d of dirs) {
        if (!d.startsWith(prefix)) continue
        const rest = d.slice(prefix.length)
        if (rest === '' || rest.includes('/')) continue
        if (!out.has(rest)) out.set(rest, { name: rest, type: 'directory' })
      }
      return [...out.values()]
    },

    // 对应的 `resolve` 直接返回入参字符串，故 contains 只需按正斜杠比较前缀。
    // 语义与真实 API 一致：child 必须严格位于 parent 之内。
    contains(parent: unknown, child: unknown): boolean {
      const p = k(String(parent)).replace(/\/$/, '')
      const c = k(String(child))
      return c.startsWith(p + '/')
    },
  }
  return fake
}
