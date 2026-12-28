import * as core from '@sanji/core'
import { parseArgs, usageError, type OptionSpecs, type ParsedArgs } from './args.ts'
import { resolveRoot, rootFlagFor } from './root.ts'
import { COMMANDS, OPTION_SPECS, type CmdResult, type CommandContext } from './commands.ts'

export interface MainIO {
  stdout(text: string): void
  stderr(text: string): void
  cwd: string
}

interface GlobalOptions {
  root?: string
  help: boolean
}

function splitGlobal(tokens: string[]): { global: GlobalOptions; rest: string[] } {
  const global: GlobalOptions = { help: false }
  const rest: string[] = []
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (t === '--') {
      rest.push(...tokens.slice(i))
      break
    }
    if (t === '--help' || t === '-h') {
      global.help = true
      continue
    }
    if (global.root !== undefined && (t === '--root' || t.startsWith('--root='))) {
      throw usageError('--root 只能出现一次')
    }
    if (t === '--root') {
      const v = tokens[i + 1]
      if (v === undefined || v.startsWith('--') || v === '-h') throw usageError('--root 缺少值', '写成 --root <数据根目录>')
      global.root = v
      i++
      continue
    }
    if (t.startsWith('--root=')) {
      global.root = t.slice('--root='.length)
      continue
    }
    rest.push(t)
  }
  return { global, rest }
}

const USAGE = [
  'sanji — 实体账本与定位线索的命令行入口（给 DSH 之外的 Agent 用；也可手动运行）',
  '',
  '用法：sanji <命令> [参数...] [--root <数据根>]',
  '',
  '命令：',
  '  context [主题] [--pending] [--id <实体 id>] [--limit n]  按主题找证据，--pending 单查待核实记录',
  '  revise <实体 id> <文档路径> --state <状态> [--by <正式文档路径> [--target-id <实体 id>]]',
  '  list   [关键词] [--brief] [--compact] [--scope <组>] [--status <active|closed|all>] [--all] [--limit <n>] [--offset <n>]',
  '         不带关键词 = 在做实体工作清单；带关键词 = 三组定位（entity/file/event）',
  '  lookup 与 list 相同（别名）',
  '  handoff <实体 id>    接手入口、近期决定、进度、等待线索和下一步',
  '  search <关键词> (--id <实体 id> | --all) [--include-work] [--compact] [--limit n] [--offset n]    检索 Markdown 正文',
  '  doctor [实体 id]     只读检查入口和索引，省略 ID 检查本库全部实体',
  '  status <实体 id> [--kind <goal|decision|wait|progress>] [--event-id <事件 id>] [--limit <n>] [--since <ISO 时间>]',
  '         默认给每类最新一条交接摘要；--event-id 读单条原文',
  '  init   <name> [--project <项目>] [--scope <维护范围>] [--entry <实体目录内相对路径>] [--scaffold]',
  '  scaffold <实体 id>   补齐交接、索引和目录模板',
  '  doc <实体 id> <标题> [--research] [--state current|reference|superseded|unknown]',
  '  note   <实体 id> <goal|decision|wait|progress> "<正文>" [--origin <来源>] [--supersedes <事件 id,...>]',
  '  update <实体 id> [--name <新名>] [--project <项目>] [--scope <维护范围>] [--entry <路径|none>] [--status active|closed] --reason "<理由>"',
  '',
  '全局选项：',
  '  除 context 跨实体查询外，默认只看 YYYY-MM/DD/YYYYMMDD-N。list、lookup、status、handoff、search 加 --named 单独只读旧命名目录。',
  '  --root <路径>  数据根目录；省略 = <当前工作目录>/.sanji（不与 DSH 的会话 cwd 混用，显式给最稳）',
  '  --version, -v  查看 CLI 版本和本地构建标识',
  '  --help, -h     看用法（sanji help <命令> 看单个命令）',
  '',
  '退出码：0 成功 / 1 执行失败 / 2 用法错误；失败原因在 stderr。',
].join('\n')

const COMMAND_HELP: Record<string, string> = {
  context: [
    'sanji context [主题] [--pending] [--id <实体 id>] [--limit 1..20] [--named] [--root <数据根>]',
    '默认必填主题，按空格分词，查决定、用户意见和资料。--pending 仅列未取代的等待和暂定假设，可省略主题。',
    '默认 8 条。未指定 ID 时查现行和旧命名资料，指定 ID 默认查现行，--named 只查旧目录。结果仅供定位，请核实原文。',
  ].join('\n'),
  revise: 'sanji revise <实体 id> <文档路径> --state current|reference|superseded|unknown [--by <正式文档路径> [--target-id <实体 id>]]\n只改来源索引。superseded 用 --by 指明替代文档，reference 可指向已吸收调研的正式文档。目标必须是 current，默认同实体。',
  scaffold: 'sanji scaffold <实体 id> [--root <数据根>]\n补齐 HANDOFF.md、docs/INDEX.md、research/INDEX.md 和 scripts/，保留已有文件。',
  doc: [
    'sanji doc <实体 id> <标题> [--research] [--state current|reference|superseded|unknown] [--root <数据根>]',
    '按本地日期创建 标题--YYYYMMDD.md 并追加索引。默认 docs/ 和 unknown，--research 默认 reference。',
    '修改状态用 sanji revise，也可直接编辑对应 INDEX.md 中的行，如 - [current] [设计](./设计.md)。',
  ].join('\n'),
  handoff: [
    '可加 --named 只读旧命名实体。',
    'sanji handoff <实体 id> [--root <数据根>]',
    '优先读 HANDOFF.md，缺失或只有空标题时回退到每类最新未显式取代的记录。下一步取自最新 progress 的“下一步：…”行。',
    '等待记录可能过期。用 status --event-id 核实原文。',
  ].join('\n'),
  search: [
    '可加 --named 只检索旧命名实体。',
    'sanji search <关键词> (--id <实体 id> | --all) [--include-work] [--compact] [--limit 1..50] [--offset n] [--root <数据根>]',
    '默认跳过实体 work/，--include-work 可纳入草稿。--compact 省略重复说明。逐行查找 UTF-8 .md 和 .markdown 文件，不区分大小写，按字面匹配。--all 含本库已了结实体。',
    '每行计一次，默认返回前 10 条的实体、状态、相对路径、行号和标题。按 --offset 跳过命中行。',
    '入口优先，其次为 current、普通标题、普通正文、参考和调研。superseded 始终排最后。',
  ].join('\n'),
  doctor: [
    'sanji doctor [实体 id] [--root <数据根>]',
    '检查入口、索引、未登记的文档、失效链接和状态冲突，不修改文件。',
    '省略 ID 时含本库已了结实体。检查完成返回 0，发现问题见报告。',
  ].join('\n'),
  list: [
    '找旧脚本或文档：sanji list --named --brief --all；sanji list <关键词> --named --scope file。',
    'sanji list [关键词] [--scope entity|file|event|all] [--status active|closed|all] [--all]',
    '           [--brief] [--compact] [--limit 1..20] [--offset n] [--root <数据根>]',
    '--compact：省略重复说明，保留分组、分页和告警。',
  '--brief：只列实体 ID、名称、状态和最后活动时间，省略摘要。可带关键词，范围限定为 entity。',
    '',
    '不带关键词：列出正在做的实体（默认只列 active；--all 或 --status all 含已了结）。',
    '带关键词：默认三组各最多 3 条（scope=all 不接受 --limit/--offset）；',
    '         指定单组（entity/file/event）可分页，单组默认 10 条，上限 20。',
    'list 检索实体、路径和账本，不读产物正文。查 Markdown 正文请用 sanji search。',
  ].join('\n'),
  lookup: 'sanji lookup 与 sanji list 完全相同；详见 sanji help list。',
  status: [
    '可加 --named 只读旧命名实体。',
    'sanji status <实体 id> [--kind goal|decision|wait|progress] [--since <ISO 8601 时间>] [--limit 1..200]',
    '             [--event-id <事件 id>] [--root <数据根>]',
    '',
    '默认：头部事实 + 每类最新一条未显式取代的交接摘要（不是全文）。',
    '--kind / --since / --limit：走历史格式并按条件筛选（可组合）。',
    '--event-id：只读那一条 mark/note 的完整原文与取代状态（与上面三个过滤互斥）。',
  ].join('\n'),
  init: [
    'sanji init <name> [--project <项目>] [--scope <维护范围>] [--entry <相对路径>] [--scaffold] [--root <数据根>]',
    '--scaffold 同时准备 HANDOFF.md、docs/INDEX.md、research/INDEX.md 和 scripts/。',
    '',
    '新建一个独立责任成果的实体：一次调用得到 id + 时间目录 + entity.yaml。',
    '只提供名字也可以；--entry 可指向尚未写出的文件。无确认、无先搜要求。',
  ].join('\n'),
  note: [
    'sanji note <实体 id> <goal|decision|wait|progress> "<正文>" [--origin <来源>] [--supersedes <事件 id,...>] [--root <数据根>]',
    'sanji note <实体 id> "<正文>" --kind <goal|decision|wait|progress>',
    '',
    '追加一条陈述到账本；不影响名称/入口/状态。正文是给下一位接手人的结论（首行一句话），',
    '理由与证据写在实体文档里。goal=目标变了 / decision=决定的取舍 / wait=在等什么 / progress=验证边界、暂定假设或用户意见。',
    '--origin：decision 可用 user（用户确认）、project（项目约束）、ai（AI 自主）。progress 可用 assumption（暂定假设）、feedback（用户意见，未必确认）。',
    '--supersedes：显式取代同一实体更早的 note（逗号分隔或重复给多次）。',
  ].join('\n'),
  update: [
    'sanji update <实体 id> [--name <新名>] [--project <项目>] [--scope <维护范围>] [--entry <相对路径|none>] [--status active|closed] --reason "<理由>"',
    '',
    '原地更新名称 / 项目 / 维护范围 / 入口 / 状态，项目和维护范围用 none 清除；至少一个字段真的变化，--reason 必填。',
    '--entry none 清除入口（或等价写 --entry-none）；目录不挪。closed 需显式 --status active 重开。',
  ].join('\n'),
}

export function renderError(e: unknown, asUsage: boolean): string {
  if (e instanceof core.SanjiError) return core.formatSanjiError(e)
  const name = e instanceof Error ? e.constructor.name : typeof e
  const msg = e instanceof Error ? e.message : String(e)
  return `[sanji] 内部错误（非 SanjiError）：${name}: ${msg}\n提示：这是实现或宿主侧的缺陷，不是你的用法问题；请把这条原文报告出来。`
}

export async function main(argv: string[], io: MainIO): Promise<number> {
  try {
    const { global, rest } = splitGlobal(argv)
    const cmd = rest[0]
    if (cmd === undefined) {
      io.stdout(USAGE)
      return global.help ? 0 : 2
    }
    if (cmd === 'help' || cmd === '--help' || cmd === '-h') {
      const topic = rest[1]
      if (topic && Object.hasOwn(COMMAND_HELP, topic)) io.stdout(COMMAND_HELP[topic])
      else io.stdout(USAGE)
      return 0
    }
    if (cmd === 'version' || cmd === '--version' || cmd === '-v') {
      const { getVersion, formatVersion } = await import('./version.mjs')
      io.stdout('sanji ' + formatVersion(getVersion()))
      return 0
    }
    const run = COMMANDS[cmd]
    if (!Object.hasOwn(COMMANDS, cmd)) {
      throw usageError(`未知命令：${cmd}`, `可用命令：${Object.keys(OPTION_SPECS).join(' / ')}；运行 sanji help 看用法`)
    }
    if (global.help) {
      io.stdout(COMMAND_HELP[cmd] ?? USAGE)
      return 0
    }
    const specs: OptionSpecs = { ...OPTION_SPECS[cmd] }
    if (['list', 'lookup', 'status', 'handoff', 'search', 'context'].includes(cmd)) specs.named = { type: 'boolean' }
    const parsed: ParsedArgs = parseArgs(rest.slice(1), specs, cmd)
    const root = resolveRoot(io.cwd, global.root)
    const named = parsed.values.named === true
    const rootFlag = [named ? '--named' : '', rootFlagFor(root, global.root)].filter(Boolean).join(' ')
    const style = { surface: 'cli' as const, named, rootFlag }
    const ctx: CommandContext = { args: parsed, style }
    const result: CmdResult = await core.runInContext(root.absolute, undefined, undefined, () => core.runCommand(root.absolute, cmd, () => run(ctx)), named ? 'named' : 'current')
    if (result.stdout) io.stdout((named ? '【旧命名实体 · 只读】以下内容仅供历史参考。\n' : '') + result.stdout)
    if (result.stderr) io.stderr(result.stderr)
    return result.code
  } catch (e) {
    const isUsage = e instanceof core.SanjiError && e.code === 'USAGE'
    io.stderr(renderError(e, isUsage))
    return isUsage ? 2 : 1
  }
}
