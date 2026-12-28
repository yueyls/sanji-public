import { contextView } from '@sanji/dsh-preset/lib/topic.ts'
import { reviseView } from '@sanji/dsh-preset/lib/relations.ts'
import { docView, doctorView, handoffView, scaffoldView, searchView } from '@sanji/dsh-preset/lib/document-views.ts'
import { boolOpt, intOpt, stringOpt, usageError } from './args.ts'
import type { CmdResult, CommandContext } from './commands.ts'

function command(usage: string, count: number | [number, number], view: (ctx: CommandContext) => Promise<string>) {
  return async (ctx: CommandContext): Promise<CmdResult> => {
    const actual = ctx.args.positionals.length
    const [min, max] = typeof count === 'number' ? [count, count] : count
    if (actual < min || actual > max) throw usageError('用法：sanji ' + usage)
    return { code: 0, stdout: await view(ctx), stderr: '' }
  }
}

export const runHandoff = command('handoff <实体 id>', 1, ({ args, style }) =>
  handoffView({ id: args.positionals[0] }, style))

export const runDoctor = command('doctor [实体 id]', [0, 1], ({ args }) =>
  doctorView({ id: args.positionals[0] }))

export const runScaffold = command('scaffold <实体 id>', 1, ({ args }) =>
  scaffoldView({ id: args.positionals[0] }))

export const runDoc = command('doc <实体 id> <标题> [--research] [--state <状态>]', 2, ({ args }) =>
  docView({ id: args.positionals[0], title: args.positionals[1], research: boolOpt(args, 'research'), state: stringOpt(args, 'state') }))

export const runSearch = command('search <关键词> (--id <实体 id> | --all)', 1, ({ args, style }) =>
  searchView({
    query: args.positionals[0],
    id: stringOpt(args, 'id'),
    compact: boolOpt(args, 'compact'),
    includeWork: boolOpt(args, 'include-work'),
    all: boolOpt(args, 'all'),
    limit: intOpt(args, 'limit'),
    offset: intOpt(args, 'offset'),
  }, style))

export const runContext = command('context [主题] [--pending] [--id <实体 id>] [--limit n]', [0, 1], ({ args, style }) =>
  contextView({
    query: args.positionals[0],
    pending: boolOpt(args, 'pending'),
    id: stringOpt(args, 'id'),
    limit: intOpt(args, 'limit'),
  }, style))

export const runRevise = command('revise <实体 id> <文档路径> --state <状态>', 2, ({ args, style }) =>
  reviseView({ id: args.positionals[0], path: args.positionals[1], state: stringOpt(args, 'state'),
    by: stringOpt(args, 'by'), targetId: stringOpt(args, 'target-id') }, style))
