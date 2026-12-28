import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { makeFakeFs } from '../../core/tests/helpers/fake-fs.ts'
import { makeLocalFs } from './helpers/local-fs.ts'
import { apply, define } from '../lib/tool.ts'
// 工具名清单用数据表的正本，不在这里再抄一份固定数组（更不写死总数）
import { allToolNames } from '../lib/tools.ts'

/** 每个测试一个临时工作区（跑完删）—— 保证 `.sanji` 落在这里而不是仓库里。 */
const tmpDirs: string[] = []
function tmpCwd(): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-preset-'))
  tmpDirs.push(d)
  return d
}
after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true })
})

interface Registered {
  name: string
  description: string
  parameters: Record<string, unknown>
  /** 兼容项的延迟加载标记（宿主 ToolSchema 已查证的字段；主工具应为 undefined） */
  deferLoading?: boolean
  output: { schema: unknown; render: (a: unknown, v: unknown) => unknown }
  execute: (args: unknown, exec: unknown) => Promise<unknown>
}

/** 会话执行上下文（cwd 用临时目录）。 */
function execIn(cwd: string) {
  return { agent: { session: { header: { cwd }, current: cwd } }, callId: 'c' }
}

function makeCtx(services: Record<string, unknown> = {}): {
  ctx: never
  registered: Registered[]
  getCalls: string[]
} {
  const registered: Registered[] = []
  const getCalls: string[] = []
  const host: Record<string, unknown> = {
    fs: makeLocalFs(),
    workingDirectory: { get: (session: { current: string }) => session.current, host: () => undefined },
    ...services,
  }
  const ctx = {
    workingDirectory: host.workingDirectory,
    get(name: string) {
      getCalls.push(name)
      return host[name]
    },
    tools: {
      register(def: Registered) {
        registered.push(def)
        return () => {}
      },
    },
  }
  return { ctx: ctx as never, registered, getCalls }
}

test('DSH 文件服务缺失或不完整时所有工具都明确失败，不触碰工作区', async () => {
  for (const fsService of [undefined, null, {}, { ...makeLocalFs(), contains: undefined }, { ...makeLocalFs(), lstat: undefined }]) {
    const { ctx, registered } = makeCtx({ fs: fsService })
    await apply(ctx)
    const cwd = tmpCwd()
    for (const tool of registered) {
      const out = await tool.execute({ name: '不得写入' }, execIn(cwd))
      assert.match(String(out), /\[sanji:IO\].*ctx\.fs 不可用/, tool.name)
    }
    assert.deepEqual(fs.readdirSync(cwd), [])
  }
})

test('会话目录无效、已删除或选中远程主机时拒绝操作，不回退到初始目录', async () => {
  const cwd = tmpCwd()
  const remote = { id: 'remote', cwd }
  const local = { get: () => cwd, host: () => undefined }
  for (const workingDirectory of [
    undefined, {}, { get: () => cwd }, { ...local, get: () => undefined },
    { ...local, get: () => path.join(cwd, 'missing') }, { ...local, host: () => remote },
  ]) {
    const { ctx, registered } = makeCtx({ workingDirectory })
    await apply(ctx)
    const init = registered.find(r => r.name === 'sanji_init')!
    const out = await init.execute({ name: '不得写入' }, execIn(cwd))
    assert.match(String(out), /\[sanji:IO\].*(工作目录|远程执行主机)/)
  }
  const { ctx, registered } = makeCtx()
  await apply(ctx)
  const out = await registered.find(r => r.name === 'sanji_init')!.execute({ name: '不得写入' }, { ...execIn(cwd), host: remote })
  assert.match(String(out), /远程执行主机/)
  assert.deepEqual(fs.readdirSync(cwd), [])
})

test('同一会话切换 checkout 后同 ID 的 note、列表、视图和接手只使用新目录', async () => {
  const a = tmpCwd()
  const b = tmpCwd()
  const exec = execIn(a)
  const { ctx, registered } = makeCtx()
  await apply(ctx)
  const call = async (name: string, args: Record<string, unknown>) =>
    String(await registered.find(t => t.name === 'sanji_' + name)!.execute(args, exec))
  const first = idAndDir(await call('init', { name: 'checkout A', scaffold: true }))
  const ledger = path.join(first.dir, 'entity.yaml')
  const original = fs.readFileSync(ledger, 'utf8')
  const view = path.join(a, '.sanji', 'view.json')
  const originalView = fs.readFileSync(view, 'utf8')
  exec.agent.session.current = b
  const { id, dir } = idAndDir(await call('init', { name: 'checkout B', scaffold: true }))
  assert.equal(id, first.id)
  assert.equal(exec.agent.session.header.cwd, a)
  assert.match(await call('note', { id, kind: 'progress', text: '切换后仅写入 B' }), /切换后仅写入 B/)
  assert.match(await call('list', {}), /checkout B/)
  assert.match(await call('handoff', { id }), /checkout B/)
  assert.match(fs.readFileSync(path.join(dir, 'entity.yaml'), 'utf8'), /切换后仅写入 B/)
  assert.match(fs.readFileSync(path.join(b, '.sanji', 'view.json'), 'utf8'), /checkout B/)
  assert.equal(fs.readFileSync(ledger, 'utf8'), original)
  assert.equal(fs.readFileSync(view, 'utf8'), originalView)
})

test('读取账本途中切换目录，阻止旧请求继续写入', async () => {
  const a = tmpCwd()
  const b = tmpCwd()
  const exec = execIn(a)
  const local = makeLocalFs()
  const { ctx, registered } = makeCtx({ fs: local })
  await apply(ctx)
  const init = registered.find(t => t.name === 'sanji_init')!
  const { id, dir } = idAndDir(String(await init.execute({ name: '中途切换' }, exec)))
  const ledger = path.join(dir, 'entity.yaml')
  const original = fs.readFileSync(ledger, 'utf8')
  const read = local.readText
  local.readText = async target => {
    const content = await read(target)
    if (target === ledger) exec.agent.session.current = b
    return content
  }
  const result = await registered.find(t => t.name === 'sanji_note')!.execute({ id, kind: 'progress', text: '旧请求' }, exec)
  assert.match(String(result), /工作目录已变更/)
  assert.equal(fs.readFileSync(ledger, 'utf8'), original)
  assert.deepEqual(fs.readdirSync(b), [])
})

test('S16 apply 注册出的工具，名字与数据表逐项一致', async () => {
  const { ctx, registered } = makeCtx()
  await apply(ctx, { dataRootDir: '.sanji' })
  assert.deepEqual(registered.map((r) => r.name), allToolNames())
})

test('S16 每个注册的工具都带 description / parameters / output.render', async () => {
  const { ctx, registered } = makeCtx()
  await apply(ctx, {})
  for (const r of registered) {
    assert.ok(r.description.length > 10, r.name + ' 描述太短')
    assert.equal(r.parameters.additionalProperties, false, r.name + ' 缺 additionalProperties:false')
    assert.equal(typeof r.output.render, 'function', r.name + ' 缺 render')
    const blocks = r.output.render(undefined, 'hi') as { type: string; text: string }[]
    assert.equal(blocks[0].type, 'text')
    assert.equal(blocks[0].text, 'hi', '返回必须是文本（模型读的）')
  }
})

test('注册时只查询可选会话投影服务', async () => {
  const { ctx, getCalls } = makeCtx()
  await apply(ctx, {})
  assert.deepEqual(getCalls, ['sessionProjections'])
})

test('投影和工具共用有效数据目录，缓存中不持久化配置', async () => {
  interface Projection {
    key: string
    stateSchema: { parse(value: unknown): null }
    init(): null
    apply(state: null): null
    wire: { summary: boolean; view(state: null): string; viewSchema: { parse(value: unknown): string } }
  }
  let cached: null = null
  for (const [dataRootDir, expected] of [['.custom', '.custom'], ['../invalid', '.sanji']]) {
    const projections: Projection[] = []
    const { ctx, registered } = makeCtx({ sessionProjections: { register: async (p: Projection) => projections.push(p) } })
    await apply(ctx, { dataRootDir })
    const p = projections[0]
    assert.equal(p.key, 'sanjiDataRoot')
    assert.equal(p.wire.summary, false)
    assert.equal(p.init(), null)
    cached = p.apply(p.stateSchema.parse(cached))
    assert.equal(cached, null)
    assert.equal(p.wire.viewSchema.parse(p.wire.view(cached)), expected)
    assert.throws(() => p.stateSchema.parse(expected))
    assert.throws(() => p.wire.viewSchema.parse('.another'))
    const cwd = tmpCwd()
    const result = await registered.find(r => r.name === 'sanji_init')!.execute({ name: '数据目录' }, execIn(cwd))
    assert.match(String(result), /已建实体/)
    assert.deepEqual(fs.readdirSync(cwd), [expected])
  }
})

test('S16 ⭐ 执行时才取宿主服务，且【每次调用现取】（不缓存、不放模块级）', async () => {
  const { ctx, registered, getCalls } = makeCtx()
  await apply(ctx, {})
  getCalls.length = 0
  const list = registered.find((r) => r.name === 'sanji_list')!
  await list.execute({}, execIn(tmpCwd()))
  // 一次 execute 会现取：引擎上下文（fs / sandboxPolicy）
  // sanji_run 删除后不再取 sessionController / workspaceRegistry / agents，那三个只服务建会话 + 判存活 + 写 session_id
  const expected = ['fs', 'sandboxPolicy']
  assert.deepEqual([...getCalls].sort(), expected, '执行时应取这些；实际：' + [...getCalls].sort().join(', '))
  getCalls.length = 0
  await list.execute({}, execIn(tmpCwd()))
  assert.deepEqual([...getCalls].sort(), expected, '第二次调用应【重新】取，而不是用缓存的')
})

test('S16 ⭐⭐ 并发两次 execute 不会串味（宿主服务按调用传入，不是模块级变量）', async () => {
  // 用 const ctxRef = {} 在 execute 里写、在 runTool 里读 ⇒ 两个会话并发时后一个会在前一个读到之前覆盖它
  // ⇒ 现在 host 作为参数逐层传下去。这条测试用两个不同的 ctx 并发跑，各取各的
  const a = makeCtx()
  const b = makeCtx()
  await apply(a.ctx, {})
  await apply(b.ctx, {})
  const toolA = a.registered.find((r) => r.name === 'sanji_list')!
  const toolB = b.registered.find((r) => r.name === 'sanji_list')!
  const [ra, rb] = await Promise.all([
    toolA.execute({}, execIn(tmpCwd())),
    toolB.execute({}, execIn(tmpCwd())),
  ])
  assert.equal(typeof ra, 'string')
  assert.equal(typeof rb, 'string')
  // 两个 ctx 各自被问到
  assert.ok(a.getCalls.length > 0 && b.getCalls.length > 0)
})

test('S16 dataRootDir 缺省回退到引擎的 DATA_ROOT_DIR（不另写一份 .sanji）', async () => {
  const { ctx, registered } = makeCtx()
  await apply(ctx, undefined as never)
  assert.equal(registered.length, allToolNames().length, 'config 不传也要能注册出全部工具')
  const list = registered.find((r) => r.name === 'sanji_list')!
  const out = await list.execute({}, execIn(tmpCwd()))
  assert.equal(typeof out, 'string')
})

test('S16 ⭐ 兼容项 sanji_mark 注册时带 deferLoading:true，主工具不带', async () => {
  // 宿主 ToolSchema 已查证支持 deferLoading：兼容项不该和主工具一样常驻
  // 这里验的是 define 把 spec 上的标记透传到注册定义上（不塞给别的工具）
  const { ctx, registered } = makeCtx()
  await apply(ctx, {})
  const byName = Object.fromEntries(registered.map((r) => [r.name, r as unknown as Record<string, unknown>]))
  assert.equal(byName['sanji_mark'].deferLoading, true, 'sanji_mark 是兼容项，注册时应带 deferLoading:true')
  for (const n of ['sanji_init', 'sanji_list', 'sanji_status', 'sanji_update', 'sanji_note']) {
    assert.equal(byName[n].deferLoading, undefined, n + ' 是主工具，不该带 deferLoading')
  }
})

test('S16 ⭐ 工具面上【没有任何工具】在无审批服务时被挡住（0 必审的后果）', async () => {
  // 0 必审 ⇒ 没有工具会因为缺少审批服务而拒绝执行
  // 审批机制本身仍然在（define 里那条分支还在），它的守由下面的审批闸组用假 spec 驱动，不是靠这个循环
  const { ctx, registered } = makeCtx()
  await apply(ctx, {})
  const cwd = tmpCwd()
  for (const r of registered) {
    const out = (await r.execute(
      { id: '20990101-1', status: 'closed', reason: 'x', name: 'n', kind: 'goal', text: 't' },
      execIn(cwd),
    )) as string
    assert.doesNotMatch(out, /审批服务不可用/, r.name + ' 不该因为缺少审批服务而被挡住（它没有 approval）')
  }
})

test('S16 ⭐ 非必审工具不碰审批（没有审批服务也能跑）', async () => {
  const { ctx, registered } = makeCtx()
  await apply(ctx, {})
  const init = registered.find((r) => r.name === 'sanji_init')!
  const out = (await init.execute({ name: 'a/b' }, execIn(tmpCwd()))) as string
  // name 非法 ⇒ 引擎抛 USAGE ⇒ 被工具层渲染成文本（不是抛出去）
  assert.match(out, /\[sanji:USAGE\]/, '错误必须渲染成文本返回，不抛')
})

test('S16 ⭐⭐ 非 SanjiError 也【就地渲染】，绝不让工具 execute 抛出（W-2 修复）', async () => {
  // 若工具 execute rejected（让 registry 标 isError）：消息一律中文带 hint 失效、必审 fail-closed 文案失效，模型看到的是未经渲染的宿主原始错误
  // ⇒ 现在渲染成一条明确标注为内部错误的文本，原始信息原样保留，不伪装成业务错误（不给 sanji: 业务码）
  // 怎么造一个真的非 SanjiError：让宿主服务的方法抛普通 Error（模拟宿主有 bug / 服务未实现）
  const { ctx, registered } = makeCtx({
    fs: {
      ...makeFakeFs(),
      resolve: async () => {
        throw new TypeError('host fs service exploded')
      },
    },
  })
  await apply(ctx, {})
  const init = registered.find((r) => r.name === 'sanji_init')!
  const out = (await init.execute({ name: 'ok' }, execIn(tmpCwd()))) as string

  assert.equal(typeof out, 'string', '工具必须返回文本，不能抛')
  assert.match(out, /内部错误/, '要标注这是内部错误，不是用法问题')
  assert.match(out, /TypeError/, '原始类型名要保留')
  assert.match(out, /host fs service exploded/, '原始 message 要保留（不被改写）')
  assert.match(out, /提示：/, '设计承诺：消息带 hint')
  // 关键：不该伪装成业务错误（六个码是设计定死的全集）
  assert.doesNotMatch(out, /\[sanji:(USAGE|NOT_FOUND|CONFLICT|VALIDATION|DEADLOCK|IO)\]/)
})

test('工作目录包含 NUL 时返回 IO 错误', async () => {
  const { ctx, registered } = makeCtx()
  await apply(ctx, {})
  const init = registered.find((r) => r.name === 'sanji_init')!
  const badExec = execIn(tmpCwd() + '\0bad')
  const out = (await init.execute({ name: 'ok' }, badExec)) as string
  assert.match(out, /\[sanji:(IO|USAGE)\]/, '应是业务码，而不是未渲染的原始错误：' + out.slice(0, 80))
  assert.match(out, /提示：/)
})

test('S16 非必审工具在临时工作区里真能建实体（顺带证明没往仓库写）', async () => {
  const { ctx, registered } = makeCtx()
  await apply(ctx, {})
  const cwd = tmpCwd()
  const init = registered.find((r) => r.name === 'sanji_init')!
  const out = (await init.execute({ name: '落盘探针' }, execIn(cwd))) as string
  assert.match(out, /已建实体/, 'init 失败：' + out)
  // 判据改成形状而不是某个固定目录名：去掉了 Pipeline/、年月合并成一层
  // ⇒ 写死 Pipeline 会立刻红；现在查的是数据根下真有一个 <YYYY>-<MM>/<DD>
  const root = path.join(cwd, '.sanji')
  assert.equal(fs.existsSync(root), true, '数据根应该落在临时工作区里')
  const ym = fs.readdirSync(root).filter((n) => /^\d{4}-\d{2}$/.test(n))
  assert.equal(ym.length >= 1, true, '数据根下该有年月目录；实际：' + fs.readdirSync(root).join(', '))
  const days = fs.readdirSync(path.join(root, ym[0])).filter((n) => /^\d{2}$/.test(n))
  assert.equal(days.length >= 1, true, '年月目录下该有日目录')
})
test('S16 ⭐⭐⭐ sanji_mark 的成功路径：打印的目录必须是【事实】目录（不许按 yaml 的 name 重算）', async () => {
  // 这条守成功路径：只测过两条失败路径（审批被拒 / 审批服务不可用）时，把 dir: r.dir 改回 core.entityDir(id, r.entity.name) 全部断言仍绿
  // 缺陷形状：markCmd 自己写账本走 entityFilePath（以目录名为准，对的），只有渲染那一行拿 yaml 里的 name 重算 ⇒ 手改 name 之后：
  //   事实目录             = …\E原名--<id>
  //   按 yaml 的 name 重算 = …\手改的名字--<id>
  // ⇒ 同一个实体，sanji_status 说一个路径、sanji_mark 说另一个 —— 正是 entityFilePath 要消除的那类问题（一个工具说正常、另一个说不存在）
  // mark 现在免审，本来不需要审批服务；这里给一个是为了与审批可用的真实部署同形，顺便证明免审之后给它审批服务也不会反而被问
  const { ctx, registered } = makeCtx({
    approval: { request: async () => 'allowed-once' },
  })
  await apply(ctx, {})
  const cwd = tmpCwd()
  const exec = execIn(cwd)

  const init = registered.find((r) => r.name === 'sanji_init')!
  const mark = registered.find((r) => r.name === 'sanji_mark')!
  const status = registered.find((r) => r.name === 'sanji_status')!

  const initOut = (await init.execute({ name: 'E原名' }, exec)) as string
  const id = /已建实体 (\S+)/.exec(initOut)![1]
  const dirFromInit = /目录：(.+)/.exec(initOut)![1].trim()

  // 手改 yaml 里的 name（目录名与 id 都不动）
  const ledger = path.join(dirFromInit, 'entity.yaml')
  fs.writeFileSync(ledger, fs.readFileSync(ledger, 'utf-8').replace('name: E原名', 'name: 手改的名字'), 'utf-8')

  const markOut = (await mark.execute({ id, status: 'closed', reason: 'x' }, exec)) as string
  const dirFromMark = /目录未动：(.+)/.exec(markOut)?.[1]?.trim()
  assert.ok(dirFromMark, 'mark 的输出里应当有一行「目录未动：<路径>」，实际：' + markOut)
  assert.equal(dirFromMark, dirFromInit, 'mark 打印的目录必须是【事实】目录（与 init 报的同一个）')
  assert.doesNotMatch(dirFromMark, /手改的名字/, '不许按 yaml 里的 name 重算目录')

  // 与 sanji_status 一致（两个工具不许各说一个路径）
  const statusOut = (await status.execute({ id }, exec)) as string
  assert.match(statusOut, new RegExp(id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')), 'status 该报出这个实体')
  // status 是接手时第一个读的工具：它必须把目录直接交出来，且与 init / mark 说同一个
  //    会话拿这行去列目录，就不用自己拼 <数据根>/<年-月>/<日>/<name>--<id>（yaml name 被改过时会拼错）
  const dirFromStatus = /目录：(.+)/.exec(statusOut)?.[1]?.trim()
  assert.ok(dirFromStatus, 'status 的输出里应当有一行「目录：<路径>」，实际：' + statusOut)
  assert.equal(dirFromStatus, dirFromInit, 'status 给的目录必须与 init 报的是同一个（事实目录）')
  assert.doesNotMatch(dirFromStatus, /手改的名字/, 'status 不许按 yaml 的 name 重算目录')
})

// Full access 例外：主人会话自己选了完全权限 ⇒ 跳过审批
// 子代理（宿主钉的 never，含义是无人盯审批）不享此放行
// 宿主 decide() 里策略为 never 时确定性拒绝且不弹窗 ⇒ 那道门永远不会打开 ⇒ 必审工具在该会话里永久不可用
// 而 never 有两个来源、含义相反 —— 判据写漏了 source，子代理就会静默获得免审；这组就是钉那个区分的

/** 造一个带 `approval/policy` 事件的假会话（形状照宿主 `setApprovalPolicy` 的 append）。 */
function execWithPolicy(cwd: string, policyEvent: Record<string, unknown> | null, sessionId = 's') {
  const events = policyEvent ? [{ type: 'approval/policy', data: policyEvent }] : []
  return {
    agent: { id: sessionId, session: { header: { cwd }, current: cwd, events } },
    callId: 'c',
  }
}


// 审批闸本身（生产上零消费者，但机制仍在）
// 工具面上 0 个必审（sanji_run 删除、sanji_mark 免审），而 define() 里的审批分支、fullAccessApprovalOff、requestApproval 都还留着
// 若把这组测试一起删掉，那套机制就没有任何东西能驱动，变成一段看起来被守着、实际从没跑过的代码
// ⇒ 用一个只为测试存在的假 spec 驱动它：不注册进 TOOL_SPECS（工具面仍然是 7 个），只验证闸门本身的判据
// 其中最要紧的一条是子代理不享 Full access 放行：宿主把子代理策略无条件钉成 never（source: "delegation"），判据只看 policy === 'never' 的话，子代理会静默获得免审

/** 一个假的必审工具：只为驱动审批闸，不注册进工具面。 */
const GATED_SPEC = {
  name: 'fake_gated_tool',
  description: '测试用：驱动审批闸',
  params: { id: { type: 'string' as const, required: true, description: 'x' } },
  approval: (args: Record<string, unknown> | undefined) => `做个动作：${String(args?.id ?? '')}`,
}

test('审批期间切换目录时在审批完成后解析工作目录', async () => {
  const exec = execIn(tmpCwd())
  const b = tmpCwd()
  const { ctx } = makeCtx({ approval: { request: async () => {
    exec.agent.session.current = b
    return 'allowed-once'
  } } })
  const def = define(GATED_SPEC, async (_args, ec) => ec.root, ctx, '.sanji') as Registered
  assert.equal(await def.execute({ id: 'X' }, exec), path.join(b, '.sanji'))
})

/** 用假 spec 注册一个必审工具，返回它的 execute。 */
async function gatedTool(services: Record<string, unknown> = {}) {
  const { ctx } = makeCtx(services)
  const run = async () => 'executed'
  const def = define(GATED_SPEC, run as never, ctx as never, '.sanji') as {
    execute: (a: unknown, e: unknown) => Promise<string>
  }
  return def
}

test('⭐⭐ 主人会话选了 Full access ⇒ 必审工具跳过审批（那道门本来就打不开）', async () => {
  const asked: string[] = []
  const tool = await gatedTool({
    approval: {
      request: async (r: unknown) => {
        asked.push(String((r as { toolName?: unknown })?.toolName ?? ''))
        return 'allowed-once'
      },
    },
  })
  // 主人会话自己选的完全权限（没有 source ⇒ 不是 delegation）
  const out = await tool.execute({ id: 'X' }, execWithPolicy(tmpCwd(), { policy: 'never' }))
  assert.deepEqual(asked, [], '⚠️ Full access 主人会话不该被问 —— 那道门本来就打不开')
  assert.match(out, /executed/, '跳过审批后要真的执行')
})

test('⭐⭐⭐ 子代理（source: delegation）**不享**此放行 —— 它的 never 是"无人盯审批"', async () => {
  // 宿主 dsh-subagent 的 captureDelegatedPolicyOverrides() 把子代理策略无条件钉成 never
  //    （原文："pinned to 'never' regardless of the parent's own policy"），
  //    并带 source: "delegation" 写进日志
  //    若判据只看 policy === 'never'，子代理会静默获得免审，那才是真绕过
  const asked: string[] = []
  const tool = await gatedTool({
    approval: {
      request: async (r: unknown) => {
        asked.push(String((r as { toolName?: unknown })?.toolName ?? ''))
        return 'allowed-once'
      },
    },
  })
  // 子代理：策略同样是 never，但来源是 delegation
  const out = await tool.execute({ id: 'X' }, execWithPolicy(tmpCwd(), { policy: 'never', source: 'delegation' }))
  assert.deepEqual(
    asked,
    ['fake_gated_tool'],
    '⚠️⚠️ 子代理必须**仍然**被问（或 fail-closed）—— 它的 never 是"无人盯审批"，放行它等于给子代理免审',
  )
  assert.match(out, /executed/, '被问了、且获批后仍要执行')
})

test('⭐ 会话策略是 ask ⇒ 不享例外（走正常审批）', async () => {
  const asked: string[] = []
  const tool = await gatedTool({
    approval: {
      request: async (r: unknown) => {
        asked.push(String((r as { toolName?: unknown })?.toolName ?? ''))
        return 'allowed-once'
      },
    },
  })
  await tool.execute({ id: 'X' }, execWithPolicy(tmpCwd(), { policy: 'ask' }))
  assert.deepEqual(asked, ['fake_gated_tool'], 'ask 策略必须走正常审批')
})

test('⭐ 读不到会话日志 ⇒ fail-closed（照常问，不默认放行）', async () => {
  // 没有 events（老宿主 / standalone）时不许默认放行，拿不到证据就多问一次
  const asked: string[] = []
  const tool = await gatedTool({
    approval: {
      request: async (r: unknown) => {
        asked.push(String((r as { toolName?: unknown })?.toolName ?? ''))
        return 'allowed-once'
      },
    },
  })
  // execIn 的会话没有 events 字段
  await tool.execute({ id: 'X' }, execIn(tmpCwd()))
  assert.deepEqual(asked, ['fake_gated_tool'], '读不到日志时必须照常审批（fail-closed）')
})

test('⭐⭐ 审批服务不可用 ⇒ 必审工具 fail-closed（拒绝执行）', async () => {
  const tool = await gatedTool({})
  const out = await tool.execute({ id: 'X' }, execIn(tmpCwd()))
  assert.match(out, /审批服务不可用/, '没有审批服务时必须拒绝，不许静默放行')
  assert.doesNotMatch(out, /executed/, '被拒时不该执行')
})

test('⭐⭐ 人拒绝 ⇒ 不执行，且说清是被拒（不是"没能问"）', async () => {
  const tool = await gatedTool({ approval: { request: async () => 'rejected' } })
  const out = await tool.execute({ id: 'X' }, execIn(tmpCwd()))
  assert.match(out, /未获批准|被拒/, '要说清是人拒绝了')
  assert.doesNotMatch(out, /executed/, '被拒时不该执行')
})

test('⭐ 审批 request 抛错（无 open turn）⇒ 说清"没能问"，不是"被拒"', async () => {
  const tool = await gatedTool({
    approval: {
      request: async () => {
        throw new Error('no open turn')
      },
    },
  })
  const out = await tool.execute({ id: 'X' }, execIn(tmpCwd()))
  assert.match(out, /没能|无法|审批/, '要说清是"没能问"')
  assert.doesNotMatch(out, /executed/, '没能问时不该执行')
})

// 桥接契约：schema → execute → 核心 → 渲染文本（真临时目录，不碰仓库）
// tools.test.ts 只验纯数据表、format.test.ts 只验纯渲染函数，两者都碰不到 execute 把参数交给核心的那一层
//   · entry / supersedes / eventId / 定位筛选必须原样透传，工具层不许 String() 或 coerce（把坏输入折成合法值，模型就再也不知道自己传错了）
//   · sanji_update 是主工具，sanji_mark 只是旧调用兼容并实际 deferLoading:true
//   · 渲染文本的基本形状（入口行、操作名、目录事实）不随核心内部实现漂移
// 未运行（当前禁止执行项目脚本）：这些断言表达契约，不表示已通过

async function plainTools() {
  const { ctx, registered } = makeCtx()
  await apply(ctx, {})
  const tool = (n: string): Registered => {
    const t = registered.find((r) => r.name === n)
    assert.ok(t, 'apply 没注册 ' + n)
    return t
  }
  return { registered, tool }
}

/** 从 init 输出里取 id 与目录（这是渲染层的稳定契约）。 */
function idAndDir(out: string): { id: string; dir: string } {
  const id = /已建实体 (\S+)/.exec(out)?.[1]
  const dir = /目录：(.+)/.exec(out)?.[1]?.trim()
  assert.ok(id, 'init 输出缺实体 id：' + out)
  assert.ok(dir, 'init 输出缺目录：' + out)
  return { id, dir }
}

test('桥接 init：真实落盘，输出含入口与目录；id 形态 YYYYMMDD-N', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const out = (await tool('sanji_init').execute({ name: '责任单元甲' }, execIn(cwd))) as string
  assert.match(out, /已建实体/)
  assert.match(out, /入口：（未指定）/, '没传 entry 时要明确是未指定，不编造路径')
  const { id, dir } = idAndDir(out)
  assert.equal(fs.existsSync(path.join(dir, 'entity.yaml')), true, '账本必须真的写出来')
  assert.equal(fs.existsSync(path.join(cwd, '.sanji')), true, '数据根要落在临时工作区，不是仓库')
  assert.match(id, /^\d{8}-\d+$/, 'id 形态沿用 YYYYMMDD-N（不补零）')
})

test('桥接 init ⭐ 不把非法 name String() 成合法值（数字 name 必须 USAGE）', async () => {
  const { tool } = await plainTools()
  const out = (await tool('sanji_init').execute({ name: 123 }, execIn(tmpCwd()))) as string
  assert.match(
    out,
    /\[sanji:USAGE\]/,
    '非法 name 应被核心拒绝；若工具层 String() 了，123 会被当成合法名字',
  )
})

test('桥接 init：一次给 name 即建好（不强制先搜/确认/分类）；schema 不再接受 sources', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const out = (await tool('sanji_init').execute({ name: '一次建好' }, execIn(cwd))) as string
  assert.match(out, /已建实体/)
  const { id } = idAndDir(out)
  const status = (await tool('sanji_status').execute({ id }, execIn(cwd))) as string
  assert.match(status, /实体 一次建好（/)
  assert.doesNotMatch(status, /sources|消费来源|消费方|旧账本登记/)
  const initDef = tool('sanji_init')
  assert.equal('sources' in ((initDef.parameters.properties ?? {}) as Record<string, unknown>), false, 'init schema 不再有 sources')
  const listed = allToolNames()
  assert.equal(listed.includes('sanji_consume'), false)
  assert.equal(listed.includes('sanji_trace'), false)
  assert.deepEqual(listed, ['sanji_init', 'sanji_list', 'sanji_status', 'sanji_update', 'sanji_note', 'sanji_context', 'sanji_revise', 'sanji_handoff', 'sanji_search', 'sanji_doctor', 'sanji_scaffold', 'sanji_doc', 'sanji_mark'])
})

test('桥接 init：宿主未拦的已退役 sources 不得被悄悄丢弃，明确 USAGE 且不新建实体/目录', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const out = (await tool('sanji_init').execute(
    { name: '不该被建出来', sources: [{ entity: '20261216-9', files: ['x.md'] }] },
    execIn(cwd),
  )) as string
  assert.match(out, /\[sanji:USAGE\]/)
  assert.match(out, /sources.*退役|不再接受 sources/)
  assert.match(out, /真实文件路径|sanji_update/)
  assert.equal(fs.existsSync(path.join(cwd, '.sanji')), false, '被拒的 init 不该落任何账本或数据根')
  const list = (await tool('sanji_list').execute({}, execIn(cwd))) as string
  assert.match(list, /尚无数据根可查|当前范围内没有实体/)
  assert.doesNotMatch(list, /不该被建出来/)
})

test('桥接 list：工作清单列出实体、入口声明与目录（入口存在性留给 status 观察）', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  await tool('sanji_init').execute({ name: '甲' }, execIn(cwd))
  const out = (await tool('sanji_list').execute({}, execIn(cwd))) as string
  assert.match(out, /【实体 entity】命中 1 条/)
  assert.match(out, /甲/)
  assert.match(out, /入口：/, 'list 行要带入声明入口（未指定也明确显示）')
})

test('桥接 status：入口行 / 目录行都在，且不宣称材料已验证', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const { id } = idAndDir((await tool('sanji_init').execute({ name: '乙' }, execIn(cwd))) as string)
  const out = (await tool('sanji_status').execute({ id }, execIn(cwd))) as string
  assert.match(out, /实体 乙（/)
  assert.match(out, /入口：/, 'status 要交出入口事实')
  assert.match(out, /目录：/, 'status 要交出事实目录')
  assert.match(out, /不代表已验证有效/, '"未被取代"要明说不是"已验证有效"')
})

test('桥接 note：真实写入一条陈述，正文与 kind 人话都上屏', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const { id } = idAndDir((await tool('sanji_init').execute({ name: '丙' }, execIn(cwd))) as string)
  const out = (await tool('sanji_note').execute(
    { id, kind: 'decision', text: '选 A 不选 B，因为 ...' },
    execIn(cwd),
  )) as string
  assert.match(out, /已记：/)
  assert.match(out, /决定/)
  assert.match(out, /选 A 不选 B/)
})

test('桥接 mark（兼容）：成功路径打印事实目录（与 init 同一个）并支持重开', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const { id, dir } = idAndDir((await tool('sanji_init').execute({ name: '丁' }, execIn(cwd))) as string)
  const out = (await tool('sanji_mark').execute({ id, status: 'closed', reason: '做完了' }, execIn(cwd))) as string
  const printed = /目录未动：(.+)/.exec(out)?.[1]?.trim()
  assert.equal(printed, dir, 'mark 打印的目录必须是引擎交出来的事实目录')
  const reopened = (await tool('sanji_mark').execute({ id, status: 'active', reason: '继续' }, execIn(cwd))) as string
  assert.match(reopened, /已重开/)
})

test('桥接 update（主工具）：原地改名并交回事实目录，不挪目录', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const { id, dir } = idAndDir((await tool('sanji_init').execute({ name: '旧名' }, execIn(cwd))) as string)
  const out = (await tool('sanji_update').execute(
    { id, name: '新名', reason: '改名不挪目录' },
    execIn(cwd),
  )) as string
  assert.match(out, /^已更新：/, 'update 的成功路径要渲染成文本')
  assert.match(out, /目录未动：/, 'update 要交出事实目录（不挪目录）')
  assert.equal(/目录未动：(.+)/.exec(out)?.[1]?.trim(), dir, 'update 报的目录必须与 init 一致')
  assert.doesNotMatch(out, /\[sanji:/, '合法更新不该返回业务错误：' + out)
})

test('桥接 mark ⭐⭐ 不 coerce 非法 status 到 closed（Archive 必须 USAGE，且状态不变）', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const { id } = idAndDir((await tool('sanji_init').execute({ name: '戊' }, execIn(cwd))) as string)
  const bad = (await tool('sanji_mark').execute({ id, status: 'Archive', reason: 'x' }, execIn(cwd))) as string
  assert.match(bad, /\[sanji:USAGE\]/, '非法 status 应被核心拒绝，不能被静默当成 closed')
  const status = (await tool('sanji_status').execute({ id }, execIn(cwd))) as string
  assert.match(status, /status：active/, '被拒绝的调用不许改动状态')
})

// ── 定位器/摘要/精确事件的桥接：真临时工作区（不碰仓库或真实数据根） ──

test('桥接 list：工作清单带数据根与实体摘要，目录真实存在；不标注为已验证', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const { id, dir } = idAndDir((await tool('sanji_init').execute({ name: '定位甲' }, execIn(cwd))) as string)
  await tool('sanji_note').execute({ id, kind: 'goal', text: '目标改为走真实货币链。\n第二行细节' }, execIn(cwd))
  const out = (await tool('sanji_list').execute({}, execIn(cwd))) as string
  assert.match(out, /^数据根：/m)
  assert.match(out, /工作清单/)
  assert.match(out, /定位甲/)
  assert.ok(out.includes(id))
  assert.match(out, new RegExp('目录：' + dir.replace(/\\/g, '\\\\')))
  assert.match(out, /goal（目标变了）/)
  assert.match(out, /目标改为走真实货币链。 第二行细节/)
  assert.doesNotMatch(out, /\[sanji:/, '合法工作清单不该返回业务错误：' + out)
})

test('桥接 list：有词默认三组、scope all 不接受 limit/offset，空词是工作清单', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const { id } = idAndDir((await tool('sanji_init').execute({ name: '货币链重组' }, execIn(cwd))) as string)
  const out = (await tool('sanji_list').execute({ query: '货币' }, execIn(cwd))) as string
  for (const s of ['entity', 'file', 'event']) assert.match(out, new RegExp('【[^】]+ ' + s + '】命中'))
  assert.match(out, /货币链重组/)
  const bad = (await tool('sanji_list').execute({ query: '货币', limit: 2 }, execIn(cwd))) as string
  assert.match(bad, /\[sanji:USAGE\]/, 'scope:all + limit 必须由核心拒绝：' + bad)
  const bad2 = (await tool('sanji_list').execute({ query: '货币', offset: 0 }, execIn(cwd))) as string
  assert.match(bad2, /\[sanji:USAGE\]/)
  const work = (await tool('sanji_list').execute({ query: '' }, execIn(cwd))) as string
  assert.match(work, /工作清单/)
  const blank = (await tool('sanji_list').execute({ query: '   ' }, execIn(cwd))) as string
  assert.match(blank, /工作清单/, '仅空白的关键词与核心一致按工作清单处理')
  // 旧 all:true 兼容
  const all = (await tool('sanji_list').execute({ all: true }, execIn(cwd))) as string
  assert.match(all, /status=all/)
  // 单组分页 worklist 也可用 limit
  const paged = (await tool('sanji_list').execute({ limit: 1 }, execIn(cwd))) as string
  assert.match(paged, /本次显示第 1–1 条/)
  assert.match(paged, new RegExp(id))
})

test('桥接 list：文件/事件/共享/旧档都能定位，事件带 eventId；不同 scope 用 limit 分页', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const { id, dir } = idAndDir((await tool('sanji_init').execute({ name: '文档实体' }, execIn(cwd))) as string)
  fs.mkdirSync(path.join(dir, 'docs'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'docs', '货币链说明--20261216.md'), '# 货币链\n这不是账本\n', 'utf-8')
  await tool('sanji_note').execute({ id, kind: 'decision', text: '选择框架货币链，而不是自建兑换。' }, execIn(cwd))
  const file = (await tool('sanji_list').execute({ query: '货币链', scope: 'file' }, execIn(cwd))) as string
  assert.match(file, /【文件 file】/)
  assert.match(file, /货币链说明--20261216\.md/)
  assert.ok(file.includes(dir), '文件命中要给可打开的绝对路径')
  const ev = (await tool('sanji_list').execute({ query: '框架货币链', scope: 'event' }, execIn(cwd))) as string
  assert.match(ev, /【事件 event】/)
  // 事件行格式：`  - 事件 <eventId>  @ <at>  属于实体 ...`；不能用贪婪到中文后缀的 \S+，会把「事件】命中」吃进去
  const eventId = /^\s*- 事件 (event-[0-9a-f-]+)/m.exec(ev)?.[1]
  assert.ok(eventId, '事件命中要给 eventId：' + ev)
  const exact = (await tool('sanji_status').execute({ id, eventId }, execIn(cwd))) as string
  assert.match(exact, /原文：/)
  assert.match(exact, /选择框架货币链，而不是自建兑换。/)
  assert.match(exact, /取代状态：未被显式取代/)
  assert.doesNotMatch(exact, /交接摘要|决策历史（最近的在后）/, 'eventId 精确模式不兼带旧全文默认段')
  const missing = (await tool('sanji_list').execute({ query: '绝不存在xyz', scope: 'file' }, execIn(cwd))) as string
  assert.match(missing, /没有匹配/)
})

test('桥接 list：尚不存在的数据根 = 尚未建实体，不冒充扫描失败；不自动创建数据根或索引', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const out = (await tool('sanji_list').execute({}, execIn(cwd))) as string
  assert.match(out, /数据根状态：尚不存在/)
  assert.match(out, /按空库处理，不是扫描失败/)
  assert.match(out, /尚无数据根可查：这里不是「查过且没有」/)
  assert.doesNotMatch(out, /部分可用（partial）/, '缺根是正常空库，不该冒充扫描失败')
  assert.doesNotMatch(out, /本次范围内没有匹配/, '缺根不冒充已查后零匹配')
  assert.doesNotMatch(out, /扫描告警|工具里看不到/, '缺根是正常空库，不把它重复误报成扫描告警')
  assert.equal(fs.existsSync(path.join(cwd, '.sanji')), false, '只读查询不自动创建数据根')
  const q = (await tool('sanji_list').execute({ query: '任意', scope: 'entity' }, execIn(cwd))) as string
  assert.match(q, /数据根状态：尚不存在/)
  assert.match(q, /尚无数据根可查/)
  assert.equal(fs.existsSync(path.join(cwd, '.sanji')), false)
})

test('桥接 status：默认每类摘要、不重复旧全文；显式 limit 回旧格式；eventId 可达已取代原文；非法参数 USAGE', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const { id } = idAndDir((await tool('sanji_init').execute({ name: '摘要实体' }, execIn(cwd))) as string)
  const oldOut = (await tool('sanji_note').execute({ id, kind: 'decision', text: '旧决定：本句不该在默认摘要里出现。' }, execIn(cwd))) as string
  const oldId = /事件 (event-[^\s）]+)/.exec(oldOut)?.[1]
  assert.ok(oldId, 'note 返回要带事件 id：' + oldOut)
  await tool('sanji_note').execute({ id, kind: 'goal', text: '最新目标：' + '走框架货币链'.repeat(22) + 'TAIL_SHOULD_NOT_APPEAR' }, execIn(cwd))
  const newOut = (await tool('sanji_note').execute({ id, kind: 'decision', text: '新决定：旧决定已被取代。', supersedes: [oldId] }, execIn(cwd))) as string
  const newId = /事件 (event-[^\s）]+)/.exec(newOut)?.[1]
  assert.ok(newId)

  const def = (await tool('sanji_status').execute({ id }, execIn(cwd))) as string
  assert.match(def, /交接摘要/)
  assert.match(def, /goal（目标变了）/)
  assert.match(def, /新决定：旧决定已被取代。/)
  assert.doesNotMatch(def, /本句不该在默认摘要里出现/, '已取代的不该出现在默认摘要')
  assert.doesNotMatch(def, /TAIL_SHOULD_NOT_APPEAR/, '超过 100 字的原文尾部不该进默认摘要')
  assert.match(def, /（摘要 100 字，原文 \d+ 字）/, '超过 100 字的摘要要标明截断')
  assert.doesNotMatch(def, /决策历史（最近的在后）/, '默认不兼带旧全文段')

  const filtered = (await tool('sanji_status').execute({ id, kind: 'decision' }, execIn(cwd))) as string
  assert.match(filtered, /决策历史（最近的在后）/)
  assert.match(filtered, /新决定：旧决定已被取代。/)
  assert.doesNotMatch(filtered, /交接摘要/)
  const limited = (await tool('sanji_status').execute({ id, limit: 1 }, execIn(cwd))) as string
  assert.match(limited, /决策历史（最近的在后）/)
  const since = (await tool('sanji_status').execute({ id, since: '2000-01-01T00:00:00Z' }, execIn(cwd))) as string
  assert.match(since, /决策历史（最近的在后）/)

  const old = (await tool('sanji_status').execute({ id, eventId: oldId }, execIn(cwd))) as string
  assert.match(old, /旧决定：本句不该在默认摘要里出现。/, '已取代的原文要能精确读到')
  assert.match(old, /已被显式取代/)
  assert.doesNotMatch(old, /交接摘要|决策历史（最近的在后）/)
  const markOut = (await tool('sanji_mark').execute({ id, status: 'closed', reason: '验收通过' }, execIn(cwd))) as string
  assert.match(markOut, /已了结/)
  const st = (await tool('sanji_status').execute({ id }, execIn(cwd))) as string
  assert.match(st, /status：closed/)
  const notFound = (await tool('sanji_status').execute({ id, eventId: 'event-no-such-id' }, execIn(cwd))) as string
  assert.match(notFound, /\[sanji:NOT_FOUND\]/)
  for (const bad of [null, '', 123]) {
    const out = (await tool('sanji_status').execute({ id, eventId: bad }, execIn(cwd))) as string
    assert.match(out, /\[sanji:USAGE\]/, '非法 eventId 要 USAGE，收到 ' + JSON.stringify(bad) + '：' + out)
  }
})

test('桥接 list：非法 scope/status/limit/offset 由核心拒绝，不静默忽略', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  await tool('sanji_init').execute({ name: '校验实体' }, execIn(cwd))
  for (const args of [{ scope: 'unknown' }, { status: 'archived' }, { limit: 0, scope: 'entity' }, { limit: 21, scope: 'entity' }, { offset: -1, scope: 'entity' }, { query: '校验', scope: 'entity', limit: 100 }]) {
    const out = (await tool('sanji_list').execute(args, execIn(cwd))) as string
    assert.match(out, /\[sanji:(USAGE|VALIDATION)\]/, '非法参数应被拒：' + JSON.stringify(args) + ' -> ' + out)
  }
})

test('桥接 list：status 只约束现行实体，closed 默认工作清单不列，status:all 可列；partial 时明确提示', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const { id } = idAndDir((await tool('sanji_init').execute({ name: '已结束成果' }, execIn(cwd))) as string)
  await tool('sanji_update').execute({ id, status: 'closed', reason: '收尾' }, execIn(cwd))
  const activeList = (await tool('sanji_list').execute({}, execIn(cwd))) as string
  assert.doesNotMatch(activeList, /已结束成果/)
  const closed = (await tool('sanji_list').execute({ status: 'closed' }, execIn(cwd))) as string
  assert.match(closed, /已结束成果/)
  const all = (await tool('sanji_list').execute({ status: 'all' }, execIn(cwd))) as string
  assert.match(all, /已结束成果/)
  const noActive = (await tool('sanji_list').execute({ query: '已结束成果' }, execIn(cwd))) as string
  assert.match(noActive, /已结束成果/, '有词默认含已了结的现行成果')
})

test('DSH 通过注入的文件服务创建、检索、接手、检查，同一目录不会落到磁盘', async () => {
  const cwd = tmpCwd()
  const host = makeFakeFs()
  host.dirs.add(cwd.replaceAll('\\', '/'))
  host.lstat = p => host.stat(p)
  const { ctx, registered } = makeCtx({ fs: host })
  await apply(ctx, { dataRootDir: '.test-root' })
  const call = async (name: string, args: Record<string, unknown>) =>
    String(await registered.find(t => t.name === 'sanji_' + name)!.execute(args, execIn(cwd)))
  const { id, dir } = idAndDir(await call('init', { name: '宿主交接', project: '本地项目', scope: '算法维护', entry: 'docs/INDEX.md', scaffold: true }))
  const key = dir.replaceAll('\\', '/')
  assert.ok(key.includes('/.test-root/'))
  for (const file of ['HANDOFF.md', 'docs/INDEX.md', 'research/INDEX.md']) assert.ok(host.files.has(key + '/' + file))
  const doc = await call('doc', { id, title: '权限验证', state: 'current' })
  assert.match(doc, /已创建并登记/)
  assert.match(host.files.get(key + '/docs/INDEX.md')!.content, /\[current\]/)
  assert.match(await call('doc', { id, title: '权限验证' }), /CONFLICT/)
  const file = [...host.files.keys()].find(k => k.includes('权限验证--'))!
  host.seed(file, '# 设计\n正文独有词')
  host.seed(key + '/work/草案.md', '不应入库')
  assert.match(await call('context', { query: '本地项目 正文独有词' }), /current.*正文独有词/)
  assert.doesNotMatch(await call('search', { query: '不应入库', id }), /草案.md/)
  assert.match(await call('search', { query: '不应入库', id, includeWork: true }), /草案.md/)
  assert.doesNotMatch(await call('list', { query: '算法维护', compact: true }), /数据根：/)
  const relative = file.slice(key.length + 1)
  assert.match(await call('revise', { id, path: relative, state: 'reference' }), /\[reference\]/)
  assert.match(await call('revise', { id, path: relative, state: 'current' }), /\[current\]/)
  assert.match(await call('revise', { id, path: relative, state: 'unknown', named: true }), /只支持读取/)
  host.seed(key + '/HANDOFF.md', '## 下一步\n验证宿主')
  assert.match(await call('scaffold', { id }), /保留已有文件/)
  assert.match(await call('note', { id, kind: 'wait', text: '不要泄露到清单' }), /已记/)
  await call('note', { id, kind: 'progress', text: '宿主已测试' })
  await call('note', { id, kind: 'progress', origin: 'feedback', text: '意见单列' })
  await call('note', { id, kind: 'progress', origin: 'assumption', text: '假设尚未确认' })
  const writes = host.writeAttempts.length
  const brief = await call('list', { brief: true })
  assert.ok(brief.includes(id), brief)
  assert.doesNotMatch(brief, /不要泄露|目录：|sanji handoff/)
  assert.match(brief, /sanji_handoff/)
  const handoff = await call('handoff', { id })
  assert.match(handoff, /下一步：验证宿主/)
  assert.match(handoff, /交接时间未知.*宿主已测试/)
  assert.match(handoff, /交接时间未知.*\[feedback\].*意见单列/)
  assert.match(handoff, /交接时间未知.*\[assumption\].*假设尚未确认/)
  assert.match(handoff, /sanji_status/)
  assert.doesNotMatch(handoff, /sanji status|不要泄露/)
  assert.match(await call('search', { id, query: '正文独有词' }), /\.md:2.*设计.*current/)
  assert.match(await call('doctor', { id }), /需关注 0 个/)
  assert.equal(host.writeAttempts.length, writes)
  assert.deepEqual(fs.readdirSync(cwd), [])
})

test('DSH 文档工具拒绝无效范围与参数，旧目录不参与结果', async () => {
  const cwd = tmpCwd()
  const { tool } = await plainTools()
  const call = async (name: string, args: Record<string, unknown>) =>
    String(await tool('sanji_' + name).execute(args, execIn(cwd)))
  const { id } = idAndDir(await call('init', { name: '当前' }))
  const old = path.join(cwd, '.sanji', '2026-01', '02', '旧稿--20260102-1')
  fs.mkdirSync(old, { recursive: true })
  fs.writeFileSync(path.join(old, 'entity.yaml'), 'id: 20260102-1\nname: 旧稿\nstatus: active\nevent_log: []\n')
  fs.writeFileSync(path.join(old, 'test.md'), '旧稿')
  assert.match(await call('search', { query: '旧稿', all: true }), /没有命中/)
  assert.doesNotMatch(await call('list', { query: '旧稿' }), /20260102-1|shared|legacy/)
  assert.match(await call('handoff', { id: '20260102-1' }), /NOT_FOUND/)
  assert.match(await call('search', { id, all: true, query: '文本' }), /USAGE/)
  assert.match(await call('search', { id, limit: '2', query: '文本' }), /USAGE/)
  assert.match(await call('list', { brief: true, scope: 'file' }), /USAGE/)
  assert.match(await call('init', { name: '非法', scaffold: 'false' }), /USAGE/)
  assert.match(await call('doc', { id, title: '标题', state: 'bogus' }), /USAGE/)
})

test('DSH named 只查询旧实体，排除 Pipeline 和写工具', async () => {
  const cwd = tmpCwd()
  const { tool } = await plainTools()
  const call = async (n: string, args: Record<string, unknown>) =>
    String(await tool('sanji_' + n).execute({ ...args, named: true }, execIn(cwd)))
  const id = '20261209-1'
  const dir = path.join(cwd, '.sanji', '2026-12', '09', '名称-' + id)
  fs.mkdirSync(dir, { recursive: true })
  const event_log = ['甲', '乙'].map(text => ({ type: 'note', detail: { kind: 'wait', text } }))
  fs.writeFileSync(path.join(dir, 'entity.yaml'), JSON.stringify({ id, name: '老资料', status: 'active', event_log }))
  fs.writeFileSync(path.join(dir, '原件.md'), '只在历史库')
  assert.match(await call('list', { brief: true }), /sanji_handoff .*named: true/)
  assert.match(await call('list', { query: '旧' }), /只读/)
  assert.match(await call('handoff', { id }), /"named":true/)
  assert.match(await call('status', { id }), /老资料/)
  const pending = await call('context', { id, pending: true, limit: 1 })
  assert.match(pending, /sanji_status .*"kind":"wait".*"named":true/)
  assert.match(await call('search', { id, query: '只在历史库' }), /原件.md:1/)
  assert.match(await call('doc', { id, title: '误写' }), /USAGE/)
  assert.ok(!fs.existsSync(path.join(dir, 'docs')))
})

test('DSH 来源和待核实记录在工具 schema、执行、查询与交接中一致', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const call = async (name: string, args: Record<string, unknown>) =>
    String(await tool('sanji_' + name).execute(args, execIn(cwd)))
  const schema = tool('sanji_context').parameters
  assert.deepEqual(schema.required, [])
  assert.equal((schema.properties as { pending: { type: string } }).pending.type, 'boolean')
  const params = tool('sanji_note').parameters.properties as { origin: { enum: string[] } }
  assert.deepEqual(params.origin.enum, ['user', 'project', 'ai', 'assumption', 'feedback'])
  const { id, dir } = idAndDir(await call('init', { name: '宿主方案' }))
  fs.writeFileSync(path.join(dir, 'HANDOFF.md'), '# 交接\n已整理')
  assert.match(await call('context', { id }), /USAGE/)
  assert.match(await call('context', { pending: 'true' }), /USAGE/)
  assert.match(await call('note', { id, kind: 'decision', text: '错误', origin: null }), /USAGE/)
  const note = await call('note', { id, kind: 'progress', origin: 'assumption', text: '待核水量' })
  assert.match(note, /暂定假设/)
  const eventId = /事件 (event-[\w-]+)/.exec(note)![1]
  assert.match(await call('note', { id, kind: 'wait', text: '等待时限' }), /已记/)
  assert.match(await call('status', { id, eventId }), /progress（暂定假设）/)
  const handoff = await call('handoff', { id })
  assert.match(handoff, /待核实记录 2 条.*sanji_context .*"pending":true/)
  assert.doesNotMatch(handoff, /--pending/)
  const pending = await call('context', { id, query: '水量', pending: true })
  assert.match(pending, /assumption.*待核水量/)
  assert.doesNotMatch(pending, /等待时限/)
  assert.match(await call('context', { pending: true }), /等待时限/)
  assert.match(await call('note', { id, kind: 'decision', origin: 'user', text: '水量已定', supersedes: [eventId] }), /用户确认/)
  assert.doesNotMatch(await call('context', { pending: true }), /待核水量/)
  assert.match(await call('context', { query: '水量' }), /decision \[user\].*水量已定/)
})

test('暂定假设不能在没有普通进展时被提取成行动，待核实截断提供宿主查询', async () => {
  const { tool } = await plainTools()
  const cwd = tmpCwd()
  const call = async (name: string, args: Record<string, unknown>) =>
    String(await tool('sanji_' + name).execute(args, execIn(cwd)))
  const { id } = idAndDir(await call('init', { name: '文档' }))
  await call('note', { id, kind: 'progress', origin: 'assumption', text: '下一步：采用两列' })
  await call('note', { id, kind: 'wait', text: '等确认' })
  const fallback = await call('handoff', { id })
  assert.match(fallback, /暂定假设.*下一步：采用两列/)
  assert.match(fallback, /^下一步：未明确记录$/m)
  const more = await call('context', { id, pending: true, limit: 1 })
  for (const kind of ['wait', 'progress']) {
    assert.ok(more.includes('sanji_status ' + JSON.stringify({ id, kind, limit: 200 })), more)
  }
  assert.doesNotMatch(more, /sanji status/)
})
