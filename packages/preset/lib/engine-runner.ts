import path from 'node:path'
import { runInContext, DATA_ROOT_DIR, DATA_ROOT_DIR_RE, SanjiError, scanEntities, writeViewModel } from '@sanji/core'
import type { FsLike, SandboxLike } from '@sanji/core'

export interface HostContext {
  get(name: string): unknown
  workingDirectory?: {
    get(session: unknown): unknown
    host(session: unknown): unknown
    defaultDirectory?: string
  }
}

export interface Execution {
  agent?: { session?: unknown }
  host?: unknown
  parent?: { token?: unknown }
  signal?: AbortSignal
}

interface SessionProjections {
  getProjections(session: unknown, keys: string[]): { values: { workingDirectory?: unknown } }
}

export function workspaceOf(ctx: HostContext, exec: Execution): string {
  const session = exec.agent?.session
  const service = ctx.workingDirectory
  if (!session || typeof service?.get !== 'function' || typeof service.host !== 'function') {
    throw new SanjiError('IO', 'DSH 会话或工作目录服务不可用', '请检查当前会话和 ctx.workingDirectory')
  }
  if (exec.host != null || service.host(session) != null) {
    throw new SanjiError('IO', 'Sanji 工具不支持远程执行主机', '请切换到本地工作目录再执行')
  }
  const cwd = service.get(session)
  if (typeof cwd !== 'string' || cwd.includes('\0') || !path.isAbsolute(cwd) ||
    (process.platform === 'win32' && path.parse(cwd).root.length === 1)) {
    throw new SanjiError('IO', '无法解析 DSH 会话工作目录', '请先为会话设置绝对路径')
  }
  // get() 可能在投影为空时返回部署默认目录。
  if (cwd === service.defaultDirectory) {
    const projections = ctx.get('sessionProjections') as SessionProjections | undefined
    if (projections?.getProjections(session, ['workingDirectory']).values.workingDirectory !== cwd) {
      throw new SanjiError('IO', 'DSH 会话尚未记录工作目录', '请先为会话设置工作目录')
    }
  }
  return cwd
}

export function resolveSandbox(sandboxPolicySvc: unknown, exec: Execution, cwd: string): SandboxLike {
  const svc = sandboxPolicySvc as { resolve?: (r: unknown) => unknown } | undefined
  const request = { session: exec.agent?.session, ...(exec.parent && { parent: exec.parent.token }) }
  return { cwd, policy: svc?.resolve?.(request) }
}

export function sanitizeDataRootDir(value: unknown, fallback: string = DATA_ROOT_DIR): string {
  if (typeof value !== 'string' || !DATA_ROOT_DIR_RE.test(value)) return fallback
  return value
}

export interface EngineCtx {
  named?: boolean
  root: string
  fsvc: FsLike
  sandbox: SandboxLike
  assertCurrent(): void
}

export async function engineCtxFrom(ctx: HostContext, exec: Execution, dataRootDir: string): Promise<EngineCtx> {
  const fs = ctx.get('fs') as FsLike | undefined
  if (!fs || (['resolve', 'stat', 'readText', 'writeText', 'listDir', 'contains', 'lstat'] as const).some(key => typeof fs[key] !== 'function')) {
    throw new SanjiError('IO', 'DSH 文件服务 ctx.fs 不可用', '请检查宿主文件服务是否已启用并正确加载')
  }
  const cwd = workspaceOf(ctx, exec)
  const directory = await fs.stat(await fs.resolve(cwd, { cwd }))
  if (directory?.type !== 'directory') {
    throw new SanjiError('IO', 'DSH 会话工作目录不可用：' + cwd, '请切换到存在的工作目录')
  }
  function assertCurrent() {
    exec.signal?.throwIfAborted()
    if (workspaceOf(ctx, exec) !== cwd) {
      throw new SanjiError('CONFLICT', 'DSH 会话工作目录已变更', '请在当前工作目录重试')
    }
  }
  return {
    root: path.join(cwd, sanitizeDataRootDir(dataRootDir)),
    sandbox: resolveSandbox(ctx.get('sandboxPolicy'), exec, cwd),
    assertCurrent,
    fsvc: {
      resolve: fs.resolve.bind(fs),
      stat: fs.stat.bind(fs),
      lstat: fs.lstat!.bind(fs),
      contains: fs.contains!.bind(fs),
      readText: fs.readText.bind(fs),
      listDir: fs.listDir.bind(fs),
      writeText(target, content, expected, signal, policy) {
        assertCurrent()
        return fs.writeText(target, content, expected, signal ?? exec.signal, policy)
      },
    },
  }
}

export function runEngine<T>(ec: EngineCtx, fn: () => Promise<T>, refresh = false): Promise<T> {
  return runInContext(ec.root, ec.fsvc, ec.sandbox, async () => {
    const out = await fn()
    if (refresh) {
      try {
        await writeViewModel(await scanEntities())
      } catch {
        // 快照坏了不影响真相（下一次写操作会重建）
      }
    }
    return out
  }, ec.named ? 'named' : 'current')
}

export { formatSanjiError } from '@sanji/core'
