import { runContext, runRevise, runScaffold, runDoc, runDoctor, runHandoff, runSearch } from './knowledge.ts'
import * as core from '@sanji/core'
import {
  formatInit,
  formatNote,
  formatUpdate,
} from '@sanji/dsh-preset/lib/format.ts'
import { lookupView, statusView } from '@sanji/dsh-preset/lib/views.ts'
import {
  boolOpt,
  intOpt,
  multiOpt,
  stringOpt,
  usageError,
  type OptionSpecs,
  type ParsedArgs,
} from './args.ts'
import type { RenderStyle } from '@sanji/dsh-preset/lib/format.ts'

export interface CmdResult {
  code: number
  stdout: string
  stderr: string
}

export interface CommandContext {
  args: ParsedArgs
  style: RenderStyle
}

const listOptions: OptionSpecs = {
  brief: { type: 'boolean' },
  compact: { type: 'boolean' },
  query: { type: 'string' },
  scope: { type: 'string' },
  status: { type: 'string' },
  all: { type: 'boolean' },
  limit: { type: 'string' },
  offset: { type: 'string' },
}

export const OPTION_SPECS: Record<string, OptionSpecs> = {
  context: { id: { type: 'string' }, limit: { type: 'string' }, pending: { type: 'boolean' } },
  revise: { state: { type: 'string' }, by: { type: 'string' }, 'target-id': { type: 'string' } },
  scaffold: {},
  doc: { research: { type: 'boolean' }, state: { type: 'string' } },
  handoff: {},
  doctor: {},
  search: {
    compact: { type: 'boolean' },
    'include-work': { type: 'boolean' },
    id: { type: 'string' },
    all: { type: 'boolean' },
    limit: { type: 'string' },
    offset: { type: 'string' },
  },
  init: {
    project: { type: 'string' },
    scope: { type: 'string' },
    scaffold: { type: 'boolean' },
    entry: { type: 'string' },
  },
  list: listOptions,
  lookup: listOptions,
  status: {
    id: { type: 'string' },
    limit: { type: 'string' },
    since: { type: 'string' },
    kind: { type: 'string' },
    'event-id': { type: 'string' },
  },
  note: {
    text: { type: 'string' },
    kind: { type: 'string' },
    origin: { type: 'string' },
    supersedes: { type: 'multi' },
  },
  update: {
    project: { type: 'string' },
    scope: { type: 'string' },
    name: { type: 'string' },
    entry: { type: 'string' },
    'entry-none': { type: 'boolean' },
    status: { type: 'string' },
    reason: { type: 'string' },
  },
}

async function refreshView(): Promise<void> {
  try {
    await core.writeViewModel(await core.scanEntities())
  } catch {
    // 账本已提交，快照失败不能让调用方重试写入。
  }
}

function ok(text: string): CmdResult {
  return { code: 0, stdout: text, stderr: '' }
}

export async function runInit(ctx: CommandContext): Promise<CmdResult> {
  const name = ctx.args.positionals[0]
  if (name === undefined || name === '') throw usageError('sanji init 缺实体名', '用法：sanji init <name> [--entry <相对路径>] [--root <数据根>]')
  if (ctx.args.positionals.length > 1) throw usageError(`sanji init 只接受一个名字，多出来的：${ctx.args.positionals.slice(1).join(' ')}`, '名字含空格请用引号包住')
  const entry = stringOpt(ctx.args, 'entry')
  const r = await core.initCmd({ name, project: stringOpt(ctx.args, 'project'), scope: stringOpt(ctx.args, 'scope'), entry: entry as string | null | undefined })
  await refreshView()
  const output = formatInit(r, ctx.style)
  if (!boolOpt(ctx.args, 'scaffold')) return ok(output)
  try {
    return ok(output + '\n' + await core.scaffold(r.dir))
  } catch (err) {
    throw new core.SanjiError('IO', '实体 ' + r.entity.id + ' 已创建，模板未完成：' + String(err), '请用 sanji scaffold ' + r.entity.id + ' ' + ctx.style.rootFlag)
  }
}

export async function runList(ctx: CommandContext): Promise<CmdResult> {
  const brief = boolOpt(ctx.args, 'brief')
  const scope = stringOpt(ctx.args, 'scope')
  if (brief && scope !== undefined && scope !== 'entity') throw usageError('--brief 只支持 --scope entity')
  if (ctx.args.positionals.length && ctx.args.values.query !== undefined) throw usageError('位置关键词与 --query 只能给一个')
  const query = ctx.args.positionals[0] ?? stringOpt(ctx.args, 'query')
  if (ctx.args.positionals.length > 1) throw usageError(`sanji list 最多一个关键词，多出来的：${ctx.args.positionals.slice(1).join(' ')}`, '关键词含空格请用引号包住')
  const text = await lookupView(
    {
      query,
      scope: (brief ? 'entity' : scope) as never,
      status: stringOpt(ctx.args, 'status') as never,
      all: boolOpt(ctx.args, 'all'),
      limit: intOpt(ctx.args, 'limit'),
      offset: intOpt(ctx.args, 'offset'),
    },
    { ...ctx.style, brief, compact: boolOpt(ctx.args, 'compact') },
  )
  return ok(text)
}

export async function runStatus(ctx: CommandContext): Promise<CmdResult> {
  if (ctx.args.positionals.length && ctx.args.values.id !== undefined) throw usageError('位置 ID 与 --id 只能给一个')
  const id = ctx.args.positionals[0] ?? stringOpt(ctx.args, 'id')
  if (id === undefined || id === '') throw usageError('sanji status 缺实体 id', '用法：sanji status <实体 id> [--kind <kind>] [--event-id <id>] [--limit <n>]')
  if (ctx.args.positionals.length > 1) throw usageError(`sanji status 只接受一个实体 id，多出来的：${ctx.args.positionals.slice(1).join(' ')}`)
  const text = await statusView(
    {
      id,
      limit: intOpt(ctx.args, 'limit'),
      since: stringOpt(ctx.args, 'since'),
      kind: stringOpt(ctx.args, 'kind'),
      eventId: stringOpt(ctx.args, 'event-id'),
    },
    ctx.style,
  )
  return ok(text)
}

export async function runNote(ctx: CommandContext): Promise<CmdResult> {
  const [id, kindOrText, maybeText] = ctx.args.positionals
  if (id === undefined) throw usageError('sanji note 缺实体 id', '用法：sanji note <实体 id> <goal|decision|wait|progress> <text> 或 sanji note <id> <text> --kind <kind>')
  const kindOpt = stringOpt(ctx.args, 'kind')
  let kind: string | undefined
  let text: string | undefined
  if (maybeText !== undefined) {
    if (kindOpt !== undefined) throw usageError('位置类型与 --kind 只能给一个')
    kind = kindOrText
    text = maybeText
    if (ctx.args.positionals.length > 3) throw usageError(`sanji note 位置参数最多三个，多出来的：${ctx.args.positionals.slice(3).join(' ')}`, '正文请整段用引号包住，或改用 --text')
  } else {
    kind = kindOpt
    text = kindOrText ?? stringOpt(ctx.args, 'text')
  }
  const textOpt = stringOpt(ctx.args, 'text')
  if (textOpt !== undefined) {
    if (kindOrText !== undefined) {
      throw usageError('正文同时给了位置参数与 --text，只能给一种', '用 sanji note <id> <kind> "<正文>" 或 sanji note <id> --kind <kind> --text "<正文>"')
    }
    text = textOpt
  }
  if (text === undefined) throw usageError('sanji note 缺正文', '用法：sanji note <实体 id> <goal|decision|wait|progress> "<正文>"')
  if (kind === undefined) throw usageError('sanji note 缺 kind', 'kind 只能是 goal / decision / wait / progress；写在 id 之后第二个位置或 --kind')
  const supersedes = multiOpt(ctx.args, 'supersedes')
  const r = await core.noteCmd({ id, kind, text, origin: stringOpt(ctx.args, 'origin'), supersedes })
  await refreshView()
  return ok(
    formatNote({
      id: r.entity.id,
      name: r.entity.name,
      kind: r.kind,
      origin: r.origin,
      text: r.text,
      at: r.at,
      dir: r.dir,
      eventId: r.eventId,
      supersedes: r.supersedes,
    }),
  )
}

export async function runUpdate(ctx: CommandContext): Promise<CmdResult> {
  const [id] = ctx.args.positionals
  if (id === undefined || id === '') throw usageError('sanji update 缺实体 id', '用法：sanji update <实体 id> [--name <新名>] [--entry <路径|none>] [--status active|closed] --reason "<理由>"')
  if (ctx.args.positionals.length > 1) throw usageError(`sanji update 只接受一个实体 id，多出来的：${ctx.args.positionals.slice(1).join(' ')}`)
  const reason = stringOpt(ctx.args, 'reason')
  if (reason === undefined) throw usageError('sanji update 缺 --reason', '每个变更都要写理由；例如 --reason "为什么改这个字段"')
  const entryNone = boolOpt(ctx.args, 'entry-none') === true
  const entryRaw = stringOpt(ctx.args, 'entry')
  if (entryNone && entryRaw !== undefined) throw usageError('--entry 与 --entry-none 只能给一个', '清除入口写 --entry none 即可')
  let entry: string | null | undefined
  if (entryNone) entry = null
  else if (entryRaw !== undefined) entry = entryRaw === 'none' || entryRaw === 'null' ? null : entryRaw
  else entry = undefined
  const status = stringOpt(ctx.args, 'status')
  const name = stringOpt(ctx.args, 'name')
  const project = stringOpt(ctx.args, 'project')
  const scope = stringOpt(ctx.args, 'scope')
  const r = await core.updateCmd({ id, name, entry, project: project === 'none' ? null : project,
    scope: scope === 'none' ? null : scope, status: status as never, reason })
  await refreshView()
  return ok(
    formatUpdate({
      entity: r.entity,
      dir: r.dir,
      previousName: r.previousName,
      previousEntry: r.previousEntry,
      previousStatus: r.previousStatus,
      reason: r.reason,
      changes: r.changes,
      entry: r.entry,
      eventId: r.eventId,
      at: r.at,
    }),
  )
}

export const COMMANDS: Record<string, (ctx: CommandContext) => Promise<CmdResult>> = {
  context: runContext,
  revise: runRevise,
  scaffold: runScaffold,
  doc: runDoc,
  handoff: runHandoff,
  doctor: runDoctor,
  search: runSearch,
  init: runInit,
  list: runList,
  lookup: runList,
  status: runStatus,
  note: runNote,
  update: runUpdate,
}
