// infra/fsp.ts — 异步 fs 门面（DIP），引擎所有文件 IO 走这里，不直接 import node:fs
//
// 读/写/列/stat 优先走 DSH ctx.fs（sandbox 强制执行 + fs/observed 可观测），
// standalone 无 DSH ctx.fs 时整体回退 node:fs
// 只保留有消费方的函数，unlink / rmdir / removeOrThrow / rename 服务的是已取消的机制
import fs from 'node:fs'
import path from 'node:path'
import { createHash } from 'node:crypto'
import { ctxFS, ctxSandbox } from './context.ts'
import type { FsTarget, FsWriteIntent } from './context.ts'
import { SanjiError } from './errors.ts'

export type { FsWriteIntent }

// 把 DSH 底层 FsError 归一化成 sanji 自己的 SanjiError，沙箱拒绝（FS_SANDBOX_DENIED）时
// 给清晰的「为何失败 + 怎么升级」提示，而非冒泡未格式化的底层错误
function normalizeFsError(e: unknown): unknown {
  if (e && typeof e === 'object' && (e as { code?: string }).code === 'FS_SANDBOX_DENIED') {
    const err = e as { message?: string }
    return new SanjiError(
      'IO',
      '沙箱拒绝写入：' + (err.message || '文件访问被拒'),
      '当前沙箱模式不允许写该路径（如 read-only），或目标在 workspace 之外；请将沙箱升级到 workspace-write 或确认数据根在会话工作区内',
    )
  }
  return e
}

// resolve 选项携带会话 cwd，ctx.fs.resolve 不带 cwd 时回退部署默认 process.cwd()，
// 会让沙箱 containment 用错根、把数据根误判越界，standalone 时为 undefined
function resolveOpts(): { cwd: string } | undefined {
  const cwd = ctxSandbox()?.cwd
  return cwd ? { cwd } : undefined
}

// writeText 的 sandboxPolicy 透传，让 ctx.fs.writeText 的 checkedTarget 用会话 workspace root，
// 而非 ctx.sandboxPolicy.resolve() 无参时的部署默认根
function writePolicy(): unknown {
  return ctxSandbox()?.policy
}

/**
 * stat 结果 `{ isFile, isDir, size, version } | undefined`（不存在 = undefined）
 *
 * version 声明为 unknown 不许收窄成 string，它要原样传回
 * writeText(expected: {kind:'replaceIfVersion', version})，而 DSH 的 FsVersion 是不透明类型，
 * String() 化会毁掉身份，让 CAS 永远失败或误判无冲突
 * node:fs 回退的 version 是 dev:ino:size:mtimeMs 拼出来的，不可靠，
 * 回退路径上的 CAS 只适合单机/测试，生产正确性来自宿主 ctx.fs
 */
export interface FsStatInfo {
  mtimeMs?: number
  isFile: boolean
  isDir: boolean
  size: number
  version: unknown
}

/**
 * node:fs 回退路径的版本令牌，必须包含内容哈希否则会静默丢写
 * 只用 dev:ino:size:mtimeMs 时 mtimeMs 分辨率有限且 size 在同长度改写时不变，
 * 令牌一字不差，replaceIfVersion 会把别人已改过当成没变而放行，
 * 两个并发写账本都返回成功而账本只剩后者
 * 内容哈希只加在回退路径，生产路径用宿主的不透明 FsVersion
 * 别把令牌退化成 mtime + size，它们都可能在内容变化时保持不变
 */
function nodeFsVersion(p: string, s: fs.Stats): string {
  let digest = 'nohash'
  try {
    digest = createHash('sha256').update(fs.readFileSync(p)).digest('hex').slice(0, 16)
  } catch {
    // 读不到（权限/竞态）退化为无哈希令牌（此时 mtime+size 是唯一线索）
  }
  return `${s.dev}:${s.ino}:${s.size}:${s.mtimeMs}:${digest}`
}

function statSyncVersion(p: string): string | undefined {
  try {
    return nodeFsVersion(p, fs.statSync(p))
  } catch {
    return undefined
  }
}

export async function stat(p: string): Promise<FsStatInfo | undefined> {
  const f = ctxFS()
  if (f) {
    const t = await f.resolve(p, resolveOpts())
    const info = await f.stat(t)
    if (!info) return undefined
    return {
      mtimeMs: info.mtimeMs,
      isFile: info.type === 'file',
      isDir: info.type === 'directory',
      size: typeof info.size === 'number' ? info.size : 0,
      version: info.version, // 原样透传，不 String() 化
    }
  }
  try {
    const s = fs.statSync(p)
    return {
      mtimeMs: s.mtimeMs,
      isFile: s.isFile(),
      isDir: s.isDirectory(),
      size: s.size,
      version: nodeFsVersion(p, s),
    }
  } catch (e) {
    // 只把 ENOENT 当不存在，写成 catch { return undefined } 会把权限错误 / ENOTDIR 都吞成不存在，
    // updateEntity 会把它们报成 NOT_FOUND「账本不存在」，诊断方向完全错
    // 无条件抛会改变 stat 被大量用于存在性判断的语义（exists 就是 stat !== undefined），
    // 所以 ENOENT 给 undefined，其余归一化成 SanjiError('IO') 并带上 errno
    const code = (e as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT') return undefined
    throw new SanjiError(
      'IO',
      '无法读取文件状态（' + p + '）：' + String(code) + ' ' + ((e as Error)?.message ?? String(e)),
      '这不是"实体不存在"，而是文件系统层面的失败（权限 / 路径类型 / 被占用）；请先解决它',
    )
  }
}

export async function exists(p: string): Promise<boolean> {
  return (await stat(p)) !== undefined
}

/**
 * Canonical path for containment checks on the standalone fallback.
 *
 * Must resolve real paths, including the nearest existing ancestor for a path
 * that does not exist yet. Lexical normalization alone would let a symlinked
 * intermediate directory escape the entity directory.
 */
function canonicalPath(p: string): string {
  let cur = path.resolve(p)
  const rest: string[] = []
  // Walk up to the nearest existing ancestor, then re-append the remainder.
  //
  // 只把 ENOENT 当成这一层还不存在，权限、ENOTDIR、IO 等错误必须明确抛出，
  // 把所有错误都当成继续向上找会退回纯词法路径，绕过 realpath 对中间符号链接的解析，
  // 使 containment 检查静默失效
  for (;;) {
    try {
      return path.join(fs.realpathSync(cur), ...rest)
    } catch (e) {
      const code = (e as NodeJS.ErrnoException)?.code
      if (code !== 'ENOENT') {
        throw new SanjiError(
          'IO',
          'Cannot resolve canonical path for ' + cur + ': ' + String(code) + ' ' + ((e as Error)?.message ?? String(e)),
          'File system error while resolving path; fix the underlying permission/type problem instead of skipping the containment check',
        )
      }
      let danglingLink = false
      try {
        danglingLink = fs.lstatSync(cur).isSymbolicLink()
      } catch (linkError) {
        if ((linkError as NodeJS.ErrnoException)?.code !== 'ENOENT') {
          throw new SanjiError('IO', 'Cannot inspect canonical path ancestor: ' + cur, String(linkError))
        }
      }
      // 断链本身存在，不能将它当作普通缺失目录并丢掉目标身份
      if (danglingLink) {
        throw new SanjiError('IO', 'Cannot resolve dangling symbolic link: ' + cur, 'Repair or remove the link before registering an entry')
      }
      const parent = path.dirname(cur)
      if (parent === cur) {
        // ENOENT all the way to the root: there is no existing ancestor to anchor
        // realpath. Refuse to fall back to a lexical path, because that would make
        // containment unverifiable.
        throw new SanjiError(
          'IO',
          'Cannot resolve canonical path for ' + path.resolve(p) + ': no existing ancestor',
          'The drive or root directory is missing or inaccessible; the containment check cannot be performed',
        )
      }
      rest.unshift(path.basename(cur))
      cur = parent
    }
  }
}

/**
 * Is `child` strictly inside `parent`?
 *
 * Host: delegated to `ctx.fs.contains` with opaque targets. If the host does
 * not expose `contains`, fail explicitly, silently skipping the check would
 * turn a safety boundary into an advisory.
 */
export async function containsPath(parent: string, child: string): Promise<boolean> {
  const f = ctxFS()
  if (f) {
    if (typeof f.contains !== 'function') {
      throw new SanjiError(
        'IO',
        '宿主 ctx.fs 缺少 contains，无法安全校验目录边界：' + child,
        '请升级宿主或改用带 contains 的 fs 服务；引擎不会退回按字符串比较路径',
      )
    }
    const parentTarget = await f.resolve(parent, resolveOpts())
    const childTarget = await f.resolve(child, resolveOpts())
    return Boolean(await f.contains(parentTarget, childTarget))
  }
  const rel = path.relative(canonicalPath(parent), canonicalPath(child))
  return rel !== '' && rel !== '..' && !rel.startsWith('..' + path.sep) && !path.isAbsolute(rel)
}

/** Assert containment, a failure is a VALIDATION error, not "not found" */
export async function assertContained(parent: string, child: string, what: string): Promise<void> {
  if (!(await containsPath(parent, child))) {
    throw new SanjiError(
      'VALIDATION',
      `${what}不在实体目录内（或经符号链接越界）：` + child,
      '路径必须是实体目录内的相对路径；中间目录的符号链接不能指向目录外',
    )
  }
}

/** lstat 的归一化结果：只暴露定位器需要的类型与大小，不泄漏宿主不透明版本 */
export interface LstatPathInfo {
  type: 'file' | 'directory' | 'symlink' | 'other'
  size?: number
}

/**
 * 观察路径本身（不跟随最后一段符号链接）
 * 宿主 ctx.fs 缺 lstat 能力时明确抛错，由定位器捕获并降级告警；
 * 不走会被跟随的 stat 冒充 no-links 检查。无宿主注入时用 node:fs.lstatSync。
 * 只把 ENOENT / ENOTDIR 当成不存在，其余 IO 错误照常抛出。
 */
export async function lstatPath(p: string): Promise<LstatPathInfo | undefined> {
  const f = ctxFS()
  if (f) {
    if (typeof f.lstat !== 'function') {
      throw new SanjiError(
        'IO',
        '宿主 ctx.fs 缺少 lstat，无法安全校验符号链接边界：' + p,
        '请升级宿主或补齐 ctx.fs.lstat；只读定位器会在缺该能力时降级并告警',
      )
    }
    const info = await f.lstat(p, resolveOpts())
    if (!info) return undefined
    const type = info.type === 'file' || info.type === 'directory' || info.type === 'symlink' ? info.type : 'other'
    return typeof info.size === 'number' ? { type, size: info.size } : { type }
  }
  try {
    const s = fs.lstatSync(p)
    return {
      type: s.isSymbolicLink() ? 'symlink' : s.isFile() ? 'file' : s.isDirectory() ? 'directory' : 'other',
      size: s.size,
    }
  } catch (e) {
    const code = (e as NodeJS.ErrnoException)?.code
    if (code === 'ENOENT' || code === 'ENOTDIR') return undefined
    throw new SanjiError(
      'IO',
      '无法读取路径状态（' + p + '）：' + String(code) + ' ' + ((e as Error)?.message ?? String(e)),
      '这是文件系统层面的失败（权限 / 路径类型 / 被占用）；请先解决它',
    )
  }
}

export async function isFile(p: string): Promise<boolean> {
  return (await stat(p))?.isFile === true
}

export async function isDir(p: string): Promise<boolean> {
  return (await stat(p))?.isDir === true
}

/** 读文本（不存在则抛错，同 readFileSync），maxBytes 可选只读前 N 字节 */
export async function readText(p: string, maxBytes: number | undefined = undefined): Promise<string> {
  const f = ctxFS()
  if (f) {
    const t = await f.resolve(p, resolveOpts())
    const text = await f.readText(t)
    return maxBytes && text.length > maxBytes ? text.slice(0, maxBytes) : text
  }
  if (maxBytes) {
    const buf = fs.readFileSync(p)
    return buf.subarray(0, maxBytes).toString('utf-8')
  }
  return fs.readFileSync(p, 'utf-8')
}

export async function writeText(
  p: string,
  content: string,
  expected?: FsWriteIntent,
): Promise<void> {
  const f = ctxFS()
  if (f) {
    const t = await f.resolve(p, resolveOpts())
    try {
      await f.writeText(t, content, expected, undefined, writePolicy())
    } catch (e) {
      throw normalizeFsError(e)
    }
    return
  }
  // node:fs 回退：也做原子写（点前缀临时 + rename），保持与宿主一致语义
  const dir = path.dirname(p)
  fs.mkdirSync(dir, { recursive: true })
  if (expected?.kind === 'replaceIfVersion') {
    const curVersion = statSyncVersion(p)
    if (curVersion === undefined) throw makeStaleVersionError('目标不存在：' + p, '重读后重试')
    if (curVersion !== expected.version) throw makeStaleVersionError('账本已被其他写入者改动：' + p, '重读后重试')
  }
  const tmp = path.join(dir, `.${path.basename(p)}.${process.pid}.${Math.random().toString(36).slice(2, 8)}.tmp`)
  fs.writeFileSync(tmp, content, { flag: 'wx' })
  let staged = true
  try {
    if (expected?.kind === 'createIfAbsent') {
      fs.linkSync(tmp, p)
    } else {
      fs.renameSync(tmp, p)
      staged = false
    }
  } catch (error) {
    if (expected?.kind === 'createIfAbsent' && (error as NodeJS.ErrnoException).code === 'EEXIST') {
      throw makeStaleVersionError('目标已存在：' + p, '重读后重试')
    }
    throw error
  } finally {
    if (staged) fs.rmSync(tmp, { force: true })
  }
}

function makeStaleVersionError(message: string, hint: string): SanjiError & { staleVersion: true } {
  const e = new SanjiError('CONFLICT', message, hint) as SanjiError & { staleVersion: true }
  e.staleVersion = true
  return e
}

export async function writeTextExclusive(p: string, content: string): Promise<'written' | 'exists'> {
  try {
    await writeText(p, content, { kind: 'createIfAbsent' })
    return 'written'
  } catch (error) {
    if (error instanceof SanjiError && error.code !== 'CONFLICT') throw error
    if (await isFile(p)) return 'exists'
    throw error
  }
}

/** 目录项 `{ name, isFile, isDir }` */
export interface DirEntry {
  name: string
  isFile: boolean
  isDir: boolean
}

/** 列目录（一层，非递归），不存在 = `[]` */
export async function readDirEntries(p: string): Promise<DirEntry[]> {
  if (!(await exists(p))) return []
  const f = ctxFS()
  if (f) {
    const t = await f.resolve(p, resolveOpts())
    const entries = await f.listDir(t)
    return entries.map((e) => ({
      name: e.name,
      isFile: e.type === 'file',
      isDir: e.type === 'directory',
    }))
  }
  return fs
    .readdirSync(p, { withFileTypes: true })
    .map((d) => ({ name: d.name, isFile: d.isFile(), isDir: d.isDirectory() }))
}

/** 目录名列表，不存在 = `[]` */
export async function readDirNames(p: string): Promise<string[]> {
  return (await readDirEntries(p)).map((e) => e.name)
}

/**
 * 递归删除目录，刻意不用 fs.rmSync
 *
 * Windows 上 fs.rmSync(p, { recursive: true }) 遇到目录名含中文的路径会让进程直接崩掉
 * （exit -1073740791 / 0xC0000409）而不是抛错，触发条件是被删那一层目录名含中文，
 * 删 ASCII 名父目录（内含中文子项）则不崩
 * sanji 的实体目录名 <name>--<id> 天然含中文，删它必然踩中
 * 所以自己递归：先 unlinkSync 删文件，再自底向上 rmdirSync 删空目录，
 * 删目录必须先清空子项再删父目录
 */
function removeDirRecursive(dir: string): void {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch (e) {
    if ((e as NodeJS.ErrnoException)?.code === 'ENOENT') return // 已经不在了 = 幂等
    throw e
  }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    // 目录递归，符号链接当文件删不跟进目标，免得删到别处
    if (e.isDirectory() && !e.isSymbolicLink()) removeDirRecursive(full)
    else fs.unlinkSync(full)
  }
  fs.rmdirSync(dir)
}

/**
 * 按路径删除（文件或目录，仅 node:fs）
 *
 * 生产消费者已没有了但刻意保留，它是唯一封装中文路径安全删除的地方，
 * cjk-paths.test.ts 用它验 rmSync 崩溃那条坑，删掉会让下一个需要删除的人回去用 fs.rmSync
 * 零消费者就删针对的是机制性的间接层，这里是被验证过的平台陷阱的安全封装
 * 已知局限：DSH 的 ctx.fs 没有删除能力，删除绕过沙箱围栏，
 * 只该用于刚由本进程创建的路径，这条纪律由调用方遵守，代码层不做强制
 */
export async function remove(p: string): Promise<void> {
  const info = await stat(p)
  if (info === undefined) return // 已不存在 = 幂等成功
  try {
    if (info.isDir) removeDirRecursive(p) // 不用 rmSync，中文路径会崩
    else fs.unlinkSync(p)
  } catch (e) {
    const err = e as NodeJS.ErrnoException
    if (err?.code === 'ENOENT') return // 竞态：刚被删 = 幂等成功
    throw new SanjiError(
      'IO',
      '删除失败（' + p + '）：' + (err?.message ?? String(e)),
      '文件可能被占用（Windows EBUSY）或权限不足；请先移除占用再重试',
    )
  }
}

export async function createDocumentFile(file: string, body: string): Promise<boolean> {
  return await writeTextExclusive(file, body) === 'written'
}

export async function prepareScripts(dir: string) {
  if (!ctxFS()) return fs.promises.mkdir(dir, { recursive: true })
  // 宿主只提供文件写入，首次写入时才创建父目录。
  if (!await isDir(dir)) await createDocumentFile(path.join(dir, '.gitkeep'), '')
}

export async function appendIndex(file: string, line: string) {
  const info = await stat(file)
  if (!info?.isFile || info.version == null) throw new SanjiError('IO', '索引缺少可用于更新的版本：' + file)
  const previous = await readText(file)
  await writeText(file, previous + line, { kind: 'replaceIfVersion', version: info.version })
}

export async function* readLines(file: string) {
  if (ctxFS()) {
    yield* (await readText(file)).replace(/^\uFEFF/, '').split(/\r\n|\n|\r/)
    return
  }
  const handle = await fs.promises.open(file, 'r')
  try {
    yield* handle.readLines({ encoding: 'utf8', crlfDelay: Infinity })
  } finally {
    await handle.close()
  }
}
