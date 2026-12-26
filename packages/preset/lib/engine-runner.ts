import path from 'node:path'
import { runInContext, DATA_ROOT_DIR, DATA_ROOT_DIR_RE, scanEntities, writeViewModel } from '@sanji/core'
import type { FsLike, SandboxLike } from '@sanji/core'

export function workspaceOf(exec: unknown): string {
  const header = (exec as { agent?: { session?: { header?: { cwd?: unknown } } } })?.agent?.session?.header
  const cwd = header?.cwd
  return typeof cwd === 'string' && cwd.length > 0 ? cwd : process.cwd()
}

export function sessionOf(exec: unknown): unknown {
  return (exec as { agent?: { session?: unknown } })?.agent?.session
}

export function resolveSandbox(sandboxPolicySvc: unknown, exec: unknown): SandboxLike | undefined {
  const svc = sandboxPolicySvc as { resolve?: (r?: unknown) => unknown } | undefined
  if (!svc || typeof svc.resolve !== 'function') return undefined
  const session = sessionOf(exec)
  const policy = svc.resolve(session ? { session } : {}) as { workspaceRoot?: string } | undefined
  const header = (exec as { agent?: { session?: { header?: { cwd?: unknown } } } })?.agent?.session?.header
  const cwd = policy?.workspaceRoot ?? (typeof header?.cwd === 'string' ? header.cwd : undefined)
  return { cwd, policy }
}

export function sanitizeDataRootDir(value: unknown, fallback: string = DATA_ROOT_DIR): string {
  if (typeof value !== 'string' || !DATA_ROOT_DIR_RE.test(value)) return fallback
  return value
}

export interface EngineCtxConfig {
  named?: boolean
  fsvc?: FsLike
  sandboxPolicySvc?: unknown
}

export function engineRoot(exec: unknown, dataRootDir: string) {
  return path.join(workspaceOf(exec), sanitizeDataRootDir(dataRootDir))
}

export function runEngine<T>(
  ctxConfig: EngineCtxConfig,
  exec: unknown,
  dataRootDir: string,
  fn: () => Promise<T>,
  refresh = false,
): Promise<T> {
  const root = engineRoot(exec, dataRootDir)
  return runInContext(root, ctxConfig.fsvc, resolveSandbox(ctxConfig.sandboxPolicySvc, exec), async () => {
    const out = await fn()
    if (refresh) {
      try {
        await writeViewModel(await scanEntities())
      } catch {
        // 快照坏了不影响真相（下一次写操作会重建）
      }
    }
    return out
  }, ctxConfig.named ? 'named' : 'current')
}

export { formatSanjiError } from '@sanji/core'
