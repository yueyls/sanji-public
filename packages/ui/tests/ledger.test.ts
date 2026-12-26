import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { JSDOM } from 'jsdom'


const dom = new JSDOM('<!doctype html><html><body></body></html>', { pretendToBeVisual: true })
const g = globalThis as unknown as Record<string, unknown>
g.window = dom.window as unknown as Window & typeof globalThis
g.document = dom.window.document
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
g.HTMLElement = dom.window.HTMLElement
g.requestAnimationFrame = dom.window.requestAnimationFrame?.bind(dom.window)
g.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default

interface Loaded {
  id: string
  factory: (req: (name: string) => unknown) => { inject?: string[]; apply: (ctx: unknown) => void }
}
let captured: Loaded | undefined
;(dom.window as unknown as Record<string, unknown>).__ModuleLoader__ = {
  load(def: Loaded) {
    captured = def
  },
}
await import('../client.js?ledger')
assert.ok(captured, 'client.js 没有调用 window.__ModuleLoader__.load')
const def: Loaded = captured

const TAB_SLOT = 'sidebar.right.pane.tab'

/**
 * 一个真的会读文件系统的 `remote.workspaceFiles` 假实现。
 *
 *  为什么不用更省事的"手写 entries"：
 *   本条的要点是真目录树 + 真账本。手写目录表就把"扫描形状对不对"
 *   这件事测掉了 —— 而那正是直读账本最容易错的地方（年月/日/目录名的形状判定）。
 *  形状刻意做成真契约的样子（`{ ok, value: { entries } }` 信封 +
 *   `{ offset, lines, eof, text }` 分页页），与服务端的用法一致。
 *
 *  面板眼里的工作区根是数据根的父目录：面板问工作区相对路径，而数据根是
 *  工作区下的点前缀子目录，locateDataRoot 的探测逻辑正是这么假设的
 *  所以必须以 dataRoot 的父目录为基准，list('.') 才能列出 .sanji-demo
 */
function realFsRemote(dataRoot: string, currentSnapshot?: string) {
  const WORKSPACE = path.resolve(dataRoot, '..')
  const rel = (p: string) => {
    const s = String(p || '.')
    if (s === '.' || s === '') return WORKSPACE
    // 面板传进来的是工作区相对路径（如 `.sanji-demo/2026-08`）
    return path.join(WORKSPACE, s)
  }
  const toWorkspaceRel = (abs: string) => path.relative(WORKSPACE, abs).split(path.sep).join('/')
  /**
   *  第 1 参是 workspaceFileScope，wire 类型 SessionId，必须是非空字符串
   *  传 { sessionId } 对象时本文件全绿（没有判据），而真宿主解析不出会话会报
   *  gateway/lookup-not-found，面板一个实体都没有且不抛，因为调用点的兜底吞掉了
   *  所以这里照真契约校验，参数不带下划线以免放弃这条判据
   */
  const checkScope = (label: string, scope: unknown) => {
    if (typeof scope !== 'string' || scope === '') {
      throw new Error(
        label + ' 的第 1 参必须是 SessionId 字符串，收到 ' + (scope === null ? 'null' : typeof scope),
      )
    }
  }
  return {
    workspaceFiles: {
      async list(scope: unknown, p: string) {
        checkScope('workspaceFiles.list', scope)
        const abs = rel(p)
        let ents: { name: string; type: string }[] = []
        try {
          ents = fs.readdirSync(abs, { withFileTypes: true }).map((e) => ({
            name: e.name,
            type: e.isDirectory() ? 'directory' : 'file',
          }))
        } catch {
          //  真契约里"不是目录会抛"（`workspace-file/not-directory`）—— 这里照它抛
          throw new Error('workspace-file/not-found: ' + p)
        }
        return { ok: true, value: { path: toWorkspaceRel(abs), entries: ents, truncated: false } }
      },
      async read(scope: unknown, p: string, range?: { offset?: number }) {
        checkScope('workspaceFiles.read', scope)
        const abs = rel(p)
        let text: string
        try {
          text = currentSnapshot !== undefined && abs === path.join(dataRoot, 'view.json')
            ? currentSnapshot
            : fs.readFileSync(abs, 'utf8')
        } catch {
          return { ok: false, error: { code: 'workspace-file/not-found', message: 'no such file: ' + p } }
        }
        // 按行分页（与真契约同形；这里一次给完）
        const lines = text.split('\n')
        const offset = range && typeof range.offset === 'number' ? range.offset : 1
        const slice = lines.slice(offset - 1)
        return { ok: true, value: { offset: offset, lines: slice.length, eof: true, text: slice.join('\n') } }
      },
    },
  }
}

function wire(remote: unknown) {
  const regs: any[] = []
  const ctx: any = {
    get: () => undefined,
    effect: (cb: any) => {
      cb()
      return () => {}
    },
    locale: { register: () => () => {} },
    remote,
    sidebarRight: { openTab: () => undefined },
    sidebarRightTabs: { register: () => () => {} },
    slots: {
      inject(key: string, cb: any) {
        const b = regs.length
        cb()
        for (let i = b; i < regs.length; i++) regs[i].key = key
        return () => {}
      },
      register: (o: any, c: any) => {
        regs.push({ opts: o, comp: c })
        return () => {}
      },
    },
  }
  def.factory(() => React).apply(ctx)
  const tab = regs.find((r) => r.key === TAB_SLOT)!
  return (tab.opts.inject as (sid?: string) => Record<string, any>)('s1')
}

test('⭐⭐ 直读旧账本保留 YAML 锚点引用的历史事件', withTempRoot([
  {
    dir: '2026-10/13/20261013-1',
    text: [
      'id: 20261013-1', 'name: 旧实体', 'status: active',
      'relationships:', '  sources:', '    - entity: 20261012-1', '      files: &ref_0 [old.md]',
      'event_log:', '  - type: consume', '    at: T1', '    detail:', '      files: *ref_0', '',
    ].join('\n'),
  },
], async (root) => {
  const led = await wire(realFsRemote(root)).readView('ledger')
  assert.equal(led.model.entities.length, 1)
  assert.deepEqual(led.model.entities[0].events[0].detail.files, ['old.md'])
  assert.equal('sources' in led.model.entities[0], false)
}))

//  下面两条补的是排序与 createdAt 的判定
//
// 排序必须按 id 的码点序，createdAt 必须按类型而不是按位置认
// 两条都没被抓住。查清后原因不是实现错了，而是演示数据在那个维度上是退化的：
//   · 演示数据同一天最多 5 个实体 ⇒ `\d{8}-\d` 的字符串序与数值序恰好同向
//     （要 ≥10 个才分叉：字符串序会把 `-9` 排在 `-12` 前面）
//   · `init` 事件恰好总是第一条 ⇒ 「认类型」与「认第一条」给出同样结果
// ⇒ 也就是说：验收测试在真数据上通过，但它证明不了这两条。
//   这正是"绿了但没判据"的形状 —— 而它从测试报告里看不出来。
//
// ⇒ 补法：造一个故意让两种写法分叉的夹具（不是靠"数据碰巧不触发"）。

/**
 * 造一个临时数据根，写入指定的账本（用完删掉）。
 *
 *  必须建成 <tmp>/.sanji-demo/… 而不是裸的 <tmp>/…：否则 demo 数据根不是点前缀目录，locateDataRoot 扫不到
 *    `locateDataRoot` 的探测逻辑是优先 `.sanji`，再列工作区根找点前缀目录
 *    （因为真数据根就是点前缀的）⇒ 一个裸名字的临时目录它根本不会认
 *    ⇒ 账本写进去了、却一个实体都读不到（表现是"面板空了"）。
 *     而这条不是实现的问题 —— 是夹具没有照真实布局搭。
 *    ⇒ 所以这里照真实布局：工作区（tmp）× 点前缀数据根（`.sanji-demo`）。
 *
 *  `dir` 由调用方给：既接受旧的 `<name>--<id>`，也接受新的 `<id>`
 *    （`withTempRoot` 不关心名字形态，只把给定的相对目录照建）。
 */
function withTempRoot(
  ledgers: { dir: string; text: string }[],
  fn: (root: string) => Promise<void>,
) {
  return async () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-ledger-'))
    const root = path.join(workspace, '.sanji-demo')
    try {
      for (const l of ledgers) {
        const d = path.join(root, l.dir)
        fs.mkdirSync(d, { recursive: true })
        fs.writeFileSync(path.join(d, 'entity.yaml'), l.text, 'utf8')
      }
      await fn(root)
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true })
    }
  }
}

/** 一条最小的账本文本。 */
function ledgerText(id: string, name: string, events: string[]): string {
  return (
    'id: ' + id + '\n' +
    'name: ' + name + '\n' +
    'status: active\n' +
    'session_id: null\n' +
    'relationships:\n' +
    '  sources: []\n' +
    'event_log:\n' +
    events.join('\n') + '\n'
  )
}

test(
  '⭐⭐ B8：实体排序必须是**数值序** —— 一天 ≥10 个实体时字符串序会分叉',
  withTempRoot(
    //  一天里放 12 个实体（`-1` … `-12`）：
    //    数值序：… -9, -10, -11, -12
    //    字符串序：… -10, -11, -12, -9   ← -9 跑到最后
    //    两种序必然不同 ⇒ 这条有判据（演示数据里最多 5 个 ⇒ 分叉不了）
    Array.from({ length: 12 }, (_, i) => ({
      dir: '2026-10/13/20261013-' + (i + 1),
      text: ledgerText('20261013-' + (i + 1), 'e' + (i + 1), [
        "  - at: '2026-10-13T01:00:00.000Z'",
        '    type: init',
      ]),
    })),
    async (root) => {
      const face = wire(realFsRemote(root))
      const led = await face.readView('ledger')
      assert.ok(led.model, '要能读出模型：' + JSON.stringify(led.error))
      const ids = led.model.entities.map((e: any) => e.id)
      assert.equal(ids.length, 12, '要读到 12 个实体：' + JSON.stringify(ids))
      //  本体：`-9` 必须在 `-10` 前面（数值序），字符串序会把它排到最后
      const i9 = ids.indexOf('20261013-9')
      const i10 = ids.indexOf('20261013-10')
      assert.ok(
        i9 >= 0 && i10 >= 0 && i9 < i10,
        '⚠️ 必须按**数值**排序（`-9` 在 `-10` 之前）。字符串序会给 ' + JSON.stringify(ids),
      )
      // 元断言：两种序在这份夹具上确实不同（否则这条没有判别力）
      const strSorted = ids.slice().sort()
      assert.notDeepEqual(
        ids,
        strSorted,
        '⚠️ 元断言：这份夹具必须让"数值序"与"字符串序"给出**不同**结果 —— 否则这条抓不到任何东西',
      )
    },
  ),
)

test(
  '⭐⭐ B8：`createdAt` 认**类型**（`init`）而不是认**位置**（第一条）—— 账本可能被手改',
  withTempRoot(
    [
      {
        dir: '2026-10/13/20261013-1',
        //  `init` 不是第一条（手改账本后顺序不保证）
        //    · 认类型 ⇒ createdAt = 第二条的 at（2026-10-13T02:00…）
        //    · 认位置 ⇒ createdAt = 第一条的 at（2026-10-13T01:00…）
        //    ⇒ 两种写法给出不同的 createdAt ⇒ 这条有判据
        //      （演示数据里 `init` 恰好总是第一条 ⇒ 分叉不了）
        text: ledgerText('20261013-1', 'x', [
          "  - at: '2026-10-13T01:00:00.000Z'",
          '    type: mark',
          "    detail: { status: active, reason: '先被手改过' }",
          "  - at: '2026-10-13T02:00:00.000Z'",
          '    type: init',
        ]),
      },
    ],
    async (root) => {
      const face = wire(realFsRemote(root))
      const led = await face.readView('ledger')
      assert.ok(led.model, '要能读出模型：' + JSON.stringify(led.error))
      const e = led.model.entities[0]
      assert.ok(e, '要读到一个实体')
      assert.equal(
        e.createdAt,
        '2026-10-13T02:00:00.000Z',
        '⚠️ `createdAt` 要认 **init** 那条（第二条），不是"第一条"。' +
          '认位置会给 ' + e.createdAt + ' —— 而账本顺序不保证（设计里"不手改"只是纪律）',
      )
      //  元断言：这条夹具确实让两种写法分叉（第一条 ≠ init 那条）
      assert.notEqual(
        e.createdAt,
        '2026-10-13T01:00:00.000Z',
        '元断言：夹具必须让"认类型"与"认位置"给出不同答案 —— 否则这条抓不到东西',
      )
    },
  ),
)

// 2026-11-13 代码审查抓出的 4 处两路分叉（每条都用真临时数据根，不靠演示数据）
//
//  共同形状：`readLedgerModel`（账本路）与 `buildViewModel`（快照路）本该
//    "逐字节一致"，但在下面四种输入上各走各的。演示数据碰巧不触发其中任何一种。

test(
  '忽略日期不符和旧命名目录',
  withTempRoot([
    { dir: '2026-10/14/旧名--20261014-1', text: ledgerText('20261014-1', '旧名', []) },
    { dir: '2026-10/14/20261015-1', text: ledgerText('20261015-1', '错日', []) },
    { dir: '2026-10/14/20261014-2', text: ledgerText('20261014-2', '当前', []) },
  ], async root => {
    const led = await wire(realFsRemote(root)).readView('ledger')
    assert.deepEqual(led.model.entities.map(e => e.id), ['20261014-2'])
  }),
)

test(
  '⭐⭐ 手改的 status 值：账本路必须与 core 同一条归一化（非 closed 一律算 active）',
  withTempRoot(
    [
      // `status` 改成 core 不认的值 ⇒ core 会算 active；账本路若原样保留，默认筛选下它就不见了
      { dir: '2026-10/14/20261014-2', text: ledgerText('20261014-2', 'BBB', ['  - { at: "2026-10-14T01:00:00Z", type: init }']).replace('status: active', 'status: done') },
    ],
    async (root) => {
      const face = wire(realFsRemote(root))
      const led = await face.readView('ledger')
      assert.ok(led.model, '要能读出来：' + JSON.stringify(led.error))
      assert.equal(led.model.entities.length, 1)
      assert.equal(
        led.model.entities[0].status,
        'active',
        '手改的 status（done/Closed/缺失）必须归一成 active —— 与 core 的 parseEntity 同一条表达式。' +
          '否则首屏默认"在做"会把它整张卡筛掉，用户以为实体没了。',
      )
      assert.equal(led.model.counts.active, 1, '计数也要跟着对')
    },
  ),
)

function scanWith(list: (p: string) => unknown, read: (p: string, range: { offset: number }) => unknown = () => { throw new Error('unexpected read') }) {
  return wire({ workspaceFiles: { list: (_: string, p: string) => list(p), read: (_: string, p: string, range: { offset: number }) => read(p, range) } }).readView('ledger')
}

const listedDirs = (...names: string[]) => ({ entries: names.map(name => ({ type: 'directory', name })) })
const denied = { ok: false, error: { code: 'workspace-file/denied', message: 'Access denied' } }
const missing = { ok: false, error: { code: 'workspace-file/not-found', message: 'No such directory' } }

test('读根失败与真空库、未建库分开，拒读的候选不遮住可读库', async () => {
  for (const list of [() => denied, (p: string) => p === '.' ? denied : missing,
    (p: string) => p === '.' ? listedDirs('.custom') : p === '.custom' ? denied : missing]) {
    const r = await scanWith(list)
    assert.match(r.error || '', /Access denied/)
    assert.equal(r.model, undefined)
  }
  for (const list of [() => listedDirs(), (p: string) => p === '.' ? listedDirs() : missing]) {
    const r = await scanWith(list)
    assert.deepEqual(r.model.entities, [])
    assert.equal(r.skipped, 0)
  }
  const incomplete = await scanWith(p => p === '.' ? { ...listedDirs(), truncated: true } : missing)
  assert.match(incomplete.error, /目录列表不完整/)
  const gateway = await scanWith(() => ({ ok: false, error: { code: 'gateway/lookup-not-found', message: 'no session' } }))
  assert.match(gateway.error, /gateway\/lookup-not-found/)
  const r = await scanWith(p => {
    if (p === '.') return listedDirs('.locked', '.custom')
    if (p === '.custom') return listedDirs('2026-12')
    if (p === '.locked') return denied
    return p === '.sanji' ? missing : listedDirs()
  })
  assert.equal(r.dataRoot, '.custom')
  assert.equal(r.skipped, 0)
})

test('不完整扫描提示漏读目录、截断列表和未完整的账本，并保留有效结果', async () => {
  const r = await scanWith(p => {
    if (p === '.sanji') return listedDirs('2026-10', '2026-11', '2026-12')
    if (p.endsWith('/2026-10')) throw new Error('Access denied')
    if (p.endsWith('/2026-11')) return listedDirs('21')
    if (p.endsWith('/2026-11/21')) return denied
    if (p.endsWith('/2026-12')) return listedDirs('21')
    return { ...listedDirs('20261221-1', '20261221-2', '20261221-3'), truncated: true }
  }, async (p, { offset }) => {
    if (p.includes('20261221-2') || offset > 1) return denied
    const partial = p.includes('20261221-3')
    return { text: ledgerText(partial ? '20261221-3' : '20261221-1', 'entity', []), eof: !partial, lines: 6, offset }
  })
  assert.deepEqual(r.model.entities.map((e: { id: string }) => e.id), ['20261221-1'])
  assert.equal(r.skipped, 5)
})

test(
  '⭐⭐ 坏账本被跳过时，`skipped` 必须交出来（读不到 ≠ 是空的）',
  withTempRoot(
    [
      { dir: '2026-10/14/20261014-3', text: ledgerText('20261014-3', 'CCC', ['  - { at: "2026-10-14T01:00:00Z", type: init }']) },
      // 坏 YAML：括号没闭合
      { dir: '2026-10/14/20261014-4', text: 'id: 20261014-4\nname: DDD\nrelationships: { sources: [ }\nevent_log: []\n' },
      // id 与目录名不符（手改/腐化）
      { dir: '2026-10/14/20261014-5', text: ledgerText('20261014-999', 'EEE', ['  - { at: "2026-10-14T01:00:00Z", type: init }']) },
    ],
    async (root) => {
      const face = wire(realFsRemote(root))
      const led = await face.readView('ledger')
      assert.ok(led.model, '要能读出来：' + JSON.stringify(led.error))
      assert.equal(led.model.entities.length, 1, '两份坏的都不该进模型')
      assert.equal(
        led.skipped,
        2,
        '两份被跳过的账本必须报出来（坏 YAML 1 + id 不符 1），实际：' + led.skipped,
      )
    },
  ),
)

test(
  '⭐⭐ 快照路与账本路在【同 id 双目录 + 手改 status】上仍要一致',
  withTempRoot(
    [
      { dir: '2026-10/14/20261014-6', text: ledgerText('20261014-6', 'FFF', ['  - { at: "2026-10-14T01:00:00Z", type: init }']).replace('status: active', 'status: weird') },
      { dir: '2026-10/14/FFF-繁--20261014-6', text: ledgerText('20261014-6', 'FFF-繁', ['  - { at: "2026-10-14T02:00:00Z", type: init }']) },
    ],
    async (root) => {
      const face = wire(realFsRemote(root))
      // 账本路
      const led = await face.readView('ledger')
      assert.ok(led.model, '账本路要能读：' + JSON.stringify(led.error))
      // 用 core 的真 buildViewModel 算快照路（这里直接调函数，不依赖 view.json 存在）
      //  走相对路径：packages/ui 刻意不依赖 @sanji/core（面板不该依赖引擎），
      //    所以这里不能 import 包名 —— 而测试要拿 core 的 buildViewModel 当参照。
      const { runInContext, scanEntities, buildViewModel } = await import('../../core/src/index.ts')
      const snap = await runInContext(root, undefined, undefined, async () => {
        const scan = await scanEntities(() => {})
        return buildViewModel(scan, new Date('2026-11-13T12:00:00Z'))
      }, 'current')
      // 两路实体集合必须相同（id + name + status）
      const pick = (m) => m.entities.map((e) => [e.id, e.name, e.status].join('|')).sort()
      assert.deepEqual(
        pick(led.model),
        pick(snap),
        '同 id 双目录 / 手改 status 这两处，两路必须选出同一个实体、同一个 status',
      )
    },
  ),
)

test(
  '⭐⭐ 旧账本里的 `session_id` ⇒ 账本路忽略它（模型里不再有该字段，也不是 null）',
  withTempRoot(
    [
      {
        dir: '2026-10/13/20261013-1',
        //  这份账本故意带着旧格式的 `session_id`（磁盘上 55 个旧实体就是这样）。
        //    它必须被读出来并忽略，而不是被当成"有个会话在做它"。
        //     且模型里不许出现 `sessionId` 这个键（core `ViewEntity` 没有它，
        //      造一个恒为 null 的键就是与 core 不同形）。
        text:
          "id: 20261013-1\nname: old\nstatus: active\nsession_id: session-abc\n" +
          'relationships:\n  sources: []\n' +
          "event_log:\n  - at: '2026-10-13T01:00:00.000Z'\n    type: init\n",
      },
    ],
    async (root) => {
      const face = wire(realFsRemote(root))
      const led = await face.readView('ledger')
      assert.ok(led.model, '旧账本要能读出来（不是坏账本）：' + JSON.stringify(led.error))
      const e = led.model.entities[0]
      assert.equal(e.id, '20261013-1')
      //  本体：旧字段被忽略，且模型里没有这个键
      assert.equal(
        'sessionId' in e,
        false,
        '旧账本的 session_id 必须被忽略（模型里不许有 sessionId 这个键，恒为 null 也不行）—— 谁把它接回读取路径，这条必须红',
      )
    },
  ),
)

// 2026-11-27 数据兼容：新目录 `<id>` + 旧目录 `<name>--<id>` 共存、entry、事件 id
//
// 同一数据根由两条真实路径读取，包含损坏条目以区分原位置编号与过滤后编号

/** 生成一份带 `entry` 的账本文本（`entry` 省略则不写该行）。 */
function ledgerWithEntry(id: string, name: string, entry: string | null, events: string[]): string {
  return (
    'id: ' + id + '\n' +
    'name: ' + name + '\n' +
    'status: active\n' +
    (entry === null ? '' : 'entry: ' + entry + '\n') +
    'relationships:\n' +
    '  sources: []\n' +
    'event_log:\n' +
    events.join('\n') + '\n'
  )
}

test(
  '⭐⭐ 新短目录 `<id>` 与旧 `<name>--<id>` 只读取短目录（数据根混合布局）',
  withTempRoot(
    [
      // 新：目录名就是 id（名称只在账本里）
      { dir: '2026-10/13/20261013-1', text: ledgerText('20261013-1', '新目录实体', ['  - { at: "2026-10-13T01:00:00Z", type: init }']) },
      // 旧：`<name>--<id>` 继续读取，不迁移
      { dir: '2026-10/13/旧目录实体--20261013-2', text: ledgerText('20261013-2', '旧目录实体', ['  - { at: "2026-10-13T02:00:00Z", type: init }']) },
    ],
    async (root) => {
      const face = wire(realFsRemote(root))
      const led = await face.readView('ledger')
      assert.ok(led.model, '混合布局要能读出来：' + JSON.stringify(led.error))
      const byId = new Map(led.model.entities.map((e) => [e.id, e]))
      assert.equal(byId.size, 1, '仅返回有效短目录：' + JSON.stringify([...byId.keys()]))
      assert.equal((byId.get('20261013-1') as any).name, '新目录实体')
      assert.equal(byId.has('20261013-2'), false)
    },
  ),
)

test(
  '⭐⭐ 同 id 的新短目录与旧 name--id 共存：短目录（解析 name 为空）优先，与 core 裁决一致',
  withTempRoot(
    [
      { dir: '2026-10/13/OLD--20261013-3', text: ledgerText('20261013-3', 'OLD', ['  - { at: "2026-10-13T01:00:00Z", type: init }']) },
      { dir: '2026-10/13/20261013-3', text: ledgerText('20261013-3', 'NEW', ['  - { at: "2026-10-13T02:00:00Z", type: init }']) },
    ],
    async (root) => {
      const face = wire(realFsRemote(root))
      const led = await face.readView('ledger')
      assert.ok(led.model, '要能读出来：' + JSON.stringify(led.error))
      assert.equal(led.model.entities.length, 1, '同 id 只许出一个实体')
      // 选中的是短目录那份（账本里的 name 是 NEW）——
      //  裁决比的是解析出的 name（短目录为空）而不是完整目录名。
      assert.equal(
        led.model.entities[0].name,
        'NEW',
        '同 id 时短目录的解析 name 为空、码点序最小 ⇒ 必须优先（与 core scanEntities 一致）',
      )
    },
  ),
)

test(
  '⭐⭐ 旧事件没有 id ⇒ 按原数组位置派生 legacy-<1-based>；损坏条目先占位再过滤',
  withTempRoot(
    [
      {
        dir: '2026-10/13/20261013-4',
        // 事件序列：[0] init、[1] null（损坏）、[2] consume
        // ⇒ 合法事件的 id 必须是 legacy-1 / legacy-3（不是 legacy-1 / legacy-2）：
        //    编号基于原数组位置，先编号再过滤；先过滤会让后面所有事件整体前移。
        text: ledgerWithEntry('20261013-4', 'legacy', null, [
          '  - { at: "2026-10-13T01:00:00Z", type: init }',
          '  - null',
          '  - { at: "2026-10-13T03:00:00Z", type: consume, by: "20261013-0", detail: { to: "20261013-4", files: ["a.md"] } }',
        ]),
      },
    ],
    async (root) => {
      const face = wire(realFsRemote(root))
      const led = await face.readView('ledger')
      assert.ok(led.model, '要能读出来：' + JSON.stringify(led.error))
      const events = led.model.entities[0].events
      assert.equal(events.length, 2, '损坏的 null 条目不进事件列表')
      assert.deepEqual(
        events.map((ev) => ev.id),
        ['legacy-1', 'legacy-3'],
        '⚠️ legacy id 必须按**原数组位置**（init=1、consume=3）——先过滤再编号会给 legacy-2',
      )
      // 元断言：两种编号确实不同（否则这条抓不到"先过滤"的实现）
      assert.notDeepEqual(events.map((ev) => ev.id), ['legacy-1', 'legacy-2'])
    },
  ),
)

test(
  '⭐⭐ entry 保留为 path string|null：带 entry 的新账本读出该路径，缺 entry 读出 null',
  withTempRoot(
    [
      { dir: '2026-10/13/20261013-5', text: ledgerWithEntry('20261013-5', '带入口', 'docs/START.md', ['  - { at: "2026-10-13T01:00:00Z", type: init }']) },
      { dir: '2026-10/13/20261013-6', text: ledgerWithEntry('20261013-6', '无入口', null, ['  - { at: "2026-10-13T02:00:00Z", type: init }']) },
    ],
    async (root) => {
      const face = wire(realFsRemote(root))
      const led = await face.readView('ledger')
      assert.ok(led.model, '要能读出来：' + JSON.stringify(led.error))
      const byId = new Map(led.model.entities.map((e) => [e.id, e]))
      assert.equal((byId.get('20261013-5') as any).entry, 'docs/START.md', 'entry 是目录内相对路径的事实')
      assert.equal((byId.get('20261013-6') as any).entry, null, '未指定 entry ⇒ null（不是空串，也不是缺键）')
    },
  ),
)

test(
  '⭐⭐ 账本里的 name 与目录名不同（手改/改名）也不影响定位：目录名决定 id，账本 name 决定显示',
  withTempRoot(
    [
      { dir: '2026-10/13/20261013-7', text: ledgerText('20261013-7', '改过的名字', ['  - { at: "2026-10-13T01:00:00Z", type: init }']) },
      { dir: '2026-10/13/原名--20261013-8', text: ledgerText('20261013-8', '另一个名字', ['  - { at: "2026-10-13T02:00:00Z", type: init }']) },
    ],
    async (root) => {
      const face = wire(realFsRemote(root))
      const led = await face.readView('ledger')
      assert.ok(led.model, '要能读出来：' + JSON.stringify(led.error))
      const byId = new Map(led.model.entities.map((e) => [e.id, e]))
      assert.equal((byId.get('20261013-7') as any).name, '改过的名字', '新短目录：显示名来自账本')
      assert.equal(byId.has('20261013-8'), false)
      assert.equal(
        Object.prototype.hasOwnProperty.call(byId.get('20261013-7'), 'dir'),
        false,
        '模型里不许出现实体自己的 dir（ViewEntity 没有它）',
      )
    },
  ),
)

// 比较真实 core 和客户端产物；字段缺失或键序漂移均必须失败
test(
  '非法 entry 不能被客户端当作未指定入口，需跳过并报告',
  withTempRoot(
    [
      { dir: '2026-10/13/20261013-11', text: ledgerText('20261013-11', '坏入口', ['  - { at: "2026-10-13T01:00:00Z", type: init }']) + 'entry: 42\n' },
      { dir: '2026-10/13/20261013-12', text: ledgerWithEntry('20261013-12', '空入口', '""', ['  - { at: "2026-10-13T01:00:00Z", type: init }']) },
      { dir: '2026-10/13/20261013-13', text: ledgerText('20261013-13', '正常', ['  - { at: "2026-10-13T01:00:00Z", type: init }']) },
    ],
    async (root) => {
      const led = await wire(realFsRemote(root)).readView('ledger')
      assert.ok(led.model, 'The valid entity must remain readable')
      assert.deepEqual(led.model.entities.map((e) => e.id), ['20261013-13'])
      assert.equal(led.skipped, 2, 'Malformed entry values must be reported rather than treated as absent')
    },
  ),
)

test(
  '⭐⭐ core 快照 vs 直读账本：新旧混合目录 + entry + 事件 id 必须同形',
  withTempRoot(
    [
      { dir: '2026-10/13/20261013-9', text: ledgerWithEntry('20261013-9', '新目录带入口', 'docs/START.md', ['  - { at: "2026-10-13T01:00:00Z", type: init }', '  - null', '  - { at: "2026-10-13T03:00:00Z", type: note, detail: { kind: goal, text: "换了目标" } }']) },
      { dir: '2026-10/13/旧名--20261013-10', text: ledgerText('20261013-10', '旧目录', ['  - { at: "2026-10-13T02:00:00Z", type: init }']) },
    ],
    async (root) => {
      const face = wire(realFsRemote(root))
      const led = await face.readView('ledger')
      assert.ok(led.model, '账本路要能读：' + JSON.stringify(led.error))
      const { runInContext, scanEntities, buildViewModel } = await import('../../core/src/index.ts')
      const snap = await runInContext(root, undefined, undefined, async () => {
        const scan = await scanEntities(() => {})
        return buildViewModel(scan, new Date('2026-11-27T12:00:00Z'))
      }, 'current')
      assert.equal(
        JSON.stringify(led.model.entities),
        JSON.stringify(snap.entities),
        '两条路必须同形且字段顺序一致（含 entry 与事件 id）；实现缺失必须失败，不能跳过',
      )
    },
  ),
)

test('项目和维护范围：生成快照、UI 读快照与直读账本同形', withTempRoot([
  "project: '  Sanji  '\nscope: '  定位成果  '",
  'project: 99\nscope: "有效范围"',
  'project: "另一项目"\nscope: "折行\\n范围"',
  '',
].map((metadata, index) => {
  const id = `20261221-${index + 1}`
  return { dir: '2026-12/21/' + id, text: ledgerText(id, id, []) + metadata }
}), async root => {
  const { runInContext, scanEntities, writeViewModel } = await import('../../core/src/index.ts')
  const written = await runInContext(root, undefined, undefined, async () => {
    return writeViewModel(await scanEntities(() => {}))
  }, 'current')
  assert.equal(written, true)
  const disk = JSON.parse(fs.readFileSync(path.join(root, 'view.json'), 'utf8'))
  const expected = [['Sanji', '定位成果'], [undefined, '有效范围'], ['另一项目', undefined], [undefined, undefined]]
  const face = wire(realFsRemote(root))
  assert.deepEqual(disk.entities.map(e => [e.project, e.scope]), expected)
  for (const source of ['snapshot', 'ledger']) {
    const { model } = await face.readView(source)
    assert.equal(JSON.stringify(model.entities), JSON.stringify(disk.entities), source)
  }
}))

test('面板旧目录单独读取并保留真实路径', withTempRoot([
  { dir: '2026-12/09/名称-20261209-1', text: ledgerText('20261209-1', '老资料', []) },
  { dir: '2026-12/09/另一个--20261209-2', text: ledgerText('20261209-2', '另一份', []) },
  { dir: '2026-12/09/20261209-1', text: ledgerText('20261209-1', '现行', []) },
  { dir: '2026-12/09/错日--20261210-1', text: ledgerText('20261210-1', '错日', []) },
], async root => {
  const face = wire(realFsRemote(root))
  const old = await face.readView('named')
  assert.deepEqual(old.model.entities.map(e => e.name), ['老资料', '另一份'])
  assert.equal(old.model.entities[0].namedDir, '2026-12/09/名称-20261209-1')
  const current = await face.readView()
  assert.deepEqual(current.model.entities.map(e => e.name), ['现行'])
}))
