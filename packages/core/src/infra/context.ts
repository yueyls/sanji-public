import { AsyncLocalStorage } from 'node:async_hooks'

// DSH ctx.fs 的最小形状，只声明引擎实际读的字段，其余以 unknown 容忍，
// 避免把形状随宿主版本的外部对象硬套死
export interface FsStat {
  mtimeMs?: number
  type: string
  size?: number
  version?: unknown
}

export interface FsDirEntry {
  name: string
  type: string
}

export interface FsPathStat {
  type: string
  size?: number
  version?: unknown
}

/**
 * 宿主 ctx.fs.resolve 的目标句柄，刻意保持不透明
 * FsTarget 被 String() 化或自己拼路径会绕过宿主的 containment 判定
 */
export type FsTarget = unknown

/**
 * writeText 的写意图，对齐 DSH 的 FsWriteIntent
 * createIfAbsent 仅当目标不存在时创建，replaceIfVersion 版本没变才写
 */
export type FsWriteIntent =
  | { kind: 'createIfAbsent' }
  | { kind: 'replaceIfVersion'; version: unknown }

export interface FsLike {
  resolve(path: string, opts?: { cwd?: string }): Promise<FsTarget>
  stat(path: FsTarget): Promise<FsStat | undefined>
  readText(path: FsTarget): Promise<string>
  writeText(
    path: FsTarget,
    content: string,
    expected?: FsWriteIntent,
    signal?: AbortSignal,
    policy?: unknown,
  ): Promise<unknown>
  listDir(path: FsTarget): Promise<FsDirEntry[]>
  /**
   * 路径级观察，不跟随最后一段符号链接；只读定位扫描的安全边界需要它。
   * 可选以兼容未提供该能力的宿主/旧 mock；缺能力时定位器显式降级并告警。
   */
  lstat?(path: string, opts?: { cwd?: string }, signal?: AbortSignal): Promise<FsPathStat | undefined>
  /**
   * Containment check for opaque targets.
   *
   * OPTIONAL only to keep old mocks/callers source-compatible. Ops that need a
   * safety boundary must fail explicitly when absent, never fall back to lexical
   * paths or bypass the host.
   */
  contains?(parent: FsTarget, child: FsTarget): boolean | Promise<boolean>
}

export interface SandboxLike {
  cwd?: string
  policy?: unknown
}

interface CtxStore {
  layout: 'current' | 'named' | 'compatible'
  dataRoot?: string
  fs?: FsLike
  sandbox?: SandboxLike
}

const als = new AsyncLocalStorage<CtxStore>()

export function runInContext<T>(
  dataRoot: string,
  fs: FsLike | undefined,
  sandbox: SandboxLike | undefined,
  fn: () => T,
  layout: CtxStore['layout'] = 'compatible',
): T {
  return als.run({ dataRoot, fs, sandbox, layout }, fn)
}

export function entityLayout() {
  return als.getStore()?.layout ?? 'compatible'
}

/** 当前数据根（未注入 = undefined，由调用方报错，不读环境变量） */
export function ctxDataRoot(): string | undefined {
  return als.getStore()?.dataRoot
}

/** 当前 fs 服务（DSH ctx.fs），standalone 无 DSH 为 undefined，fsp 回退 node:fs */
export function ctxFS(): FsLike | undefined {
  return als.getStore()?.fs
}

/** 当前 sandbox 透传（DSH 桥接层注入），standalone 为 undefined */
export function ctxSandbox(): SandboxLike | undefined {
  return als.getStore()?.sandbox
}
