import { contextView } from './topic.ts'
import { reviseView } from './relations.ts'
import { docView, doctorView, handoffView, scaffoldView, searchView, flag } from './document-views.ts'
import * as core from '@sanji/core'
import { TOOL_SPECS } from './tools.ts'
import { paramsToSchema } from './tool-spec.ts'
import type { ToolSpec } from './tool-spec.ts'
import { engineRoot, runEngine, formatSanjiError, workspaceOf } from './engine-runner.ts'
import { formatInit, formatMark, formatNote, formatUpdate } from './format.ts'
import { lookupView, statusView } from './views.ts'

export const name = 'sanji-tool'
export const inject = ['tools', 'fs']

interface PluginConfig {
  dataRootDir?: string
}

interface Ctx {
  get(name: string): unknown
  tools: { register(def: unknown): () => void }
}

interface Exec {
  callId?: string
  agent?: unknown
  signal?: AbortSignal
}

interface EngineCtx {
  named?: boolean
  fsvc: core.FsLike
  sandboxPolicySvc: unknown
  dataRootDir: string
}

type Runner = (
  args: Record<string, unknown>,
  exec: Exec,
  ec: EngineCtx,
) => Promise<string>

export async function apply(ctx: Ctx, config: PluginConfig = {}): Promise<void> {
  const dataRootDir =
    typeof config.dataRootDir === 'string' && config.dataRootDir.length > 0
      ? config.dataRootDir
      : core.DATA_ROOT_DIR

  for (const spec of TOOL_SPECS) {
    const run = RUNNERS[spec.name]
    if (!run) throw new Error('[sanji] tool spec has no runner: ' + spec.name)
    ctx.tools.register(define(spec, run, ctx, dataRootDir))
  }
}

function msgOf(e: unknown): string {
  return e instanceof Error ? e.message : String(e)
}

function documentTool(view: (args: Record<string, unknown>) => Promise<string>): Runner {
  return (args, exec, ec) => runEngine(ec, exec, ec.dataRootDir, () => view(args))
}

const RUNNERS: Record<string, Runner> = {
  sanji_context: documentTool(args => contextView(args, { named: args.named === true })),
  sanji_revise: documentTool(args => reviseView(args)),
  sanji_handoff: documentTool(args => handoffView(args, { named: args.named === true })),
  sanji_scaffold: documentTool(scaffoldView),
  sanji_doc: documentTool(docView),
  sanji_doctor: documentTool(doctorView),
  sanji_search: documentTool(searchView),
  sanji_init: async (args, exec, ec) => {
    if (args.sources !== undefined || args.operation !== undefined || args.from !== undefined || args.to !== undefined || args.files !== undefined) {
      throw new core.SanjiError(
        'USAGE',
        'sanji_init 不再接受 sources（旧消费登记已退役）；未知字段不会被悄悄忽略',
        '传 name 与可选 entry、project、scope、scaffold；交接依据请写进入口或交接文档，用已授权的真实文件路径；需要时再用 sanji_update 设置 entry',
      )
    }
    const templates = flag(args.scaffold, 'scaffold')
    const r = await runEngine(
      ec,
      exec,
      ec.dataRootDir,
      () => {
        const input = {
          project: args.project as string | undefined,
          scope: args.scope as string | undefined,
          name: args.name as string,
          entry: args.entry as string | null | undefined,
        }
        return core.initCmd(input)
      },
      true,
    )
    if (!templates) return formatInit(r)
    try {
      const output = await runEngine(ec, exec, ec.dataRootDir, () => core.scaffold(r.dir))
      return formatInit(r) + '\n' + output
    } catch (error) {
      throw new core.SanjiError('IO', '实体 ' + r.entity.id + ' 已创建，模板未完成：' + msgOf(error), '补齐模板用 sanji_scaffold ' + JSON.stringify({ id: r.entity.id }))
    }
  },

  sanji_list: async (args, exec, ec) => {
    const brief = flag(args.brief, 'brief')
    if (brief && args.scope !== undefined && args.scope !== 'entity') {
      throw new core.SanjiError('USAGE', 'brief 仅支持 entity')
    }
    return runEngine(ec, exec, ec.dataRootDir, () =>
      lookupView({ ...args, scope: brief ? 'entity' : args.scope } as Parameters<typeof lookupView>[0], { brief, compact: flag(args.compact, 'compact'), named: ec.named }))
  },

  sanji_status: async (args, exec, ec) =>
    runEngine(ec, exec, ec.dataRootDir, () =>
      statusView({
        id: args.id as string,
        limit: args.limit as number | undefined,
        since: args.since as string | undefined,
        kind: args.kind as string | undefined,
        eventId: args.eventId,
      }, { named: ec.named }),
    ),

  sanji_update: async (args, exec, ec) =>
    formatUpdate(
      await runEngine(ec, exec, ec.dataRootDir, async () => {
        const input = {
          id: args.id as string,
          project: args.project as string | null | undefined,
          scope: args.scope as string | null | undefined,
          name: args.name as string | undefined,
          entry: args.entry as string | null | undefined,
          status: args.status as 'closed' | 'active' | undefined,
          reason: args.reason as string,
        }
        return core.updateCmd(input)
      }, true),
    ),

  sanji_note: async (args, exec, ec) =>
    runEngine(
      ec,
      exec,
      ec.dataRootDir,
      async () => {
        const input = {
          id: args.id as string,
          kind: args.kind as string,
          text: args.text as string,
          supersedes: args.supersedes as string[] | undefined,
        }
        const r = await core.noteCmd(input)
        // 正文用 r.text（noteCmd 校验/裁剪过的那一份），不从 yaml 回读：末条未必是这条 note（并发写入时）
        return formatNote({
          id: r.entity.id,
          name: r.entity.name,
          kind: r.kind,
          text: r.text,
          at: r.at,
          dir: r.dir,
          eventId: r.eventId,
          supersedes: r.supersedes,
        })
      },
      true,
    ),

  sanji_mark: async (args, exec, ec) =>
    runEngine(
      ec,
      exec,
      ec.dataRootDir,
      async () => {
        const id = args.id as string
        const r = await core.markCmd({
          id,
          status: args.status as 'closed' | 'active',
          reason: args.reason as string,
        })
        return formatMark({
          entity: r.entity,
          previousStatus: r.previousStatus,
          reason: r.reason,
          dir: r.dir,
        })
      },
      true,
    ),
}

export function define(spec: ToolSpec, run: Runner, ctx: Ctx, dataRootDir: string): unknown {
  return {
    name: spec.name,
    description: spec.description,
    parameters: paramsToSchema(spec.params),
    ...(spec.deferLoading === true ? { deferLoading: true } : {}),
    output: {
      schema: { type: 'string' },
      render: (_args: unknown, value: unknown) => [{ type: 'text', text: String(value) }],
    },
    async execute(rawArgs: unknown, exec: Exec) {
      const args = (rawArgs && typeof rawArgs === 'object' ? rawArgs : {}) as Record<string, unknown>
      try {
        const ec = engineCtxFrom(ctx, dataRootDir)

        if (typeof spec.approval === 'function') {
          const reason = spec.approval(args, exec)
          if (reason && !fullAccessApprovalOff(ctx, exec)) {
            const denial = await requestApproval(ctx, spec.name, reason, exec)
            if (denial) return denial
          }
        }
        ec.named = flag(args.named, 'named')
        if (ec.named && !spec.params.named) throw new core.SanjiError('USAGE', '旧命名实体只支持读取')
        const text = await core.runCommand(engineRoot(exec, dataRootDir), spec.name.replace(/^sanji_/, ''), () => run(args, exec, ec))
        return ec.named ? '【旧命名实体 · 只读】以下内容仅供历史参考。\n' + text : text
      } catch (e) {
        return formatSanjiError(e)
      }
    },
  }
}

function engineCtxFrom(ctx: Ctx, dataRootDir: string): EngineCtx {
  const fsvc = ctx.get('fs') as core.FsLike | undefined
  if (!fsvc || (['resolve', 'stat', 'readText', 'writeText', 'listDir', 'contains', 'lstat'] as const).some(key => typeof fsvc[key] !== 'function')) {
    throw new core.SanjiError('IO', 'DSH 文件服务 ctx.fs 不可用', '请检查宿主文件服务是否已启用并正确加载')
  }
  return {
    fsvc,
    sandboxPolicySvc: (() => {
      try {
        return ctx.get('sandboxPolicy')
      } catch {
        return undefined
      }
    })(),
    dataRootDir,
  }
}

function fullAccessApprovalOff(ctx: Ctx, exec: Exec): boolean {
  try {
    const session = (exec as { agent?: { session?: { events?: unknown } } })?.agent?.session
    const events = session?.events
    if (!Array.isArray(events)) return false
    for (let i = events.length - 1; i >= 0; i--) {
      const e = events[i] as { type?: unknown; data?: unknown } | undefined
      if (!e || e.type !== 'approval/policy') continue
      const data = (e.data && typeof e.data === 'object' ? e.data : {}) as {
        policy?: unknown
        source?: unknown
      }
      // 子代理：宿主钉的 never，含义是无人盯审批 ⇒ 保持 fail-closed
      if (data.source === 'delegation') return false
      return data.policy === 'never'
    }
    return false
  } catch {
    return false
  }
}

async function requestApproval(
  ctx: Ctx,
  toolName: string,
  reason: string,
  exec: Exec,
): Promise<string | null> {
  const approval = ctx.get('approval') as
    | { request?: (r: unknown) => Promise<string>; overrideOf?: (s: unknown) => unknown }
    | undefined
  const agent = (exec as { agent?: unknown }).agent
  if (!approval || typeof approval.request !== 'function' || !agent) {
    // fail-closed：必审工具在审批服务不可用时拒绝执行（不静默放行）
    return `[sanji] 审批服务不可用：${toolName} 是必审工具，拒绝执行`
  }
  let outcome: string
  try {
    outcome = await approval.request({ agent, toolName, callId: exec.callId, reason })
  } catch (e) {
    return `[sanji] 未能取得审批（${msgOf(e)}）：${toolName} 是必审工具，未执行。${reason}`
  }
  if (outcome !== 'allowed-once') {
    const policy = policyOf(approval, agent)
    if (outcome === 'rejected' && policy === 'never') {
      return (
        `[sanji] ${toolName} 没执行：**本会话的审批提示被禁用**，` +
        `所以这次调用问不到人。${reason}`
      )
    }
    return `[sanji] 未获批准（${outcome}）：${reason}`
  }
  return null
}

function policyOf(approval: { overrideOf?: (s: unknown) => unknown }, agent: unknown): unknown {
  try {
    if (typeof approval.overrideOf !== 'function') return undefined
    const session = (agent as { session?: unknown } | undefined)?.session
    if (!session) return undefined
    return approval.overrideOf(session)
  } catch {
    return undefined
  }
}
