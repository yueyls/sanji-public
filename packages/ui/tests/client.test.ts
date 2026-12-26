// tests/client.test.ts —— 客户端半边的契约测试，不需要浏览器
//
// 客户端插件的失败方式大多是静默的：注册 key 拼错、inject 名单缺一项、
// apply 没注册任何东西，页面表现都是什么都没有，只在 Console 里留一行 slot entry crashed
// 用一个假的 window.__ModuleLoader__ 加假的 ctx.slots 把契约钉住
// 它不模拟真实渲染，只保证接线对：注册到哪两个槽、两槽怎么交接、数据从哪读、读不到给什么话
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..', '..')
const clientSrc = fs.readFileSync(path.join(repoRoot, 'packages', 'ui', 'client.js'), 'utf-8')

interface Loaded {
  id: string
  factory: (req: (name: string) => unknown) => {
    inject?: string[]
    apply: (ctx: unknown) => void
  }
}
interface Reg {
  injectedKey?: string
  opts?: Record<string, unknown>
  comp?: unknown
}

/** 假 React：够跑通接线 + 够浅渲染一个组件，不跑 effect */
const fakeReact = {
  createElement: (type: unknown, props: unknown, ...children: unknown[]) => ({ type, props, children }),
  useState: (init: unknown) => [init, () => {}],
  useReducer: (_reducer: unknown, init: unknown) => [init, () => {}],
  useRef: (init: unknown) => ({ current: init }),
  useEffect: () => {},
  useCallback: (fn: unknown) => fn,
}

// 只加载一次：ESM 模块有缓存，第二次 import 不会重新执行 load(...)
let captured: Loaded | undefined
;(globalThis as Record<string, unknown>).window = {
  __ModuleLoader__: {
    load(def: Loaded) {
      captured = def
    },
  },
}
await import('../client.js')
assert.ok(captured, 'client.js 没有调用 window.__ModuleLoader__.load')
const def: Loaded = captured

/** 用假 ctx 跑一遍 apply，收下每一次注册 */
function captureRegistrations(
  plugin: ReturnType<Loaded['factory']>,
  opts: { remote?: unknown; getImpl?: (name: string) => unknown } = {},
): Reg[] {
  return captureRegistrationsWith(plugin, opts)
}

/**
 * 同上，但可以替换宿主服务的假实现，要能注入会 throw 的 openTab
 * opts.services 是浅合并到基础假 ctx 上的，若按深合并写会覆盖掉整个服务面
 */
function captureRegistrationsWith(
  plugin: ReturnType<Loaded['factory']>,
  opts: { remote?: unknown; getImpl?: (name: string) => unknown; [svc: string]: unknown } = {},
): Reg[] {
  const regs: Reg[] = []
  const ctx: Record<string, unknown> = {
    get: opts.getImpl ?? (() => undefined),
    effect: (cb: () => unknown) => {
      cb()
      return () => {}
    },
    slots: {
      inject(key: string, cb: () => unknown) {
        const before = regs.length
        cb()
        for (let i = before; i < regs.length; i++) regs[i].injectedKey = key
        return () => {}
      },
      register(options: Record<string, unknown>, comp: unknown) {
        regs.push({ opts: options, comp })
        return () => {}
      },
    },
    // tab 导航控制器，保留假实现供历史用例的 ctx 形状对齐
    sidebarRight: { openTab: () => undefined },
    // tab 类型注册表（第①阶段注册）
    sidebarRightTabs: { register: () => () => {} },
  }
  if (opts.remote !== undefined) ctx.remote = opts.remote
  // 覆盖假实现（sidebarRight / sidebarRightTabs 等）
  for (const [k, v] of Object.entries(opts)) {
    if (k === 'remote' || k === 'getImpl') continue
    ctx[k] = v
  }
  plugin.apply(ctx)
  return regs
}

const findReg = (regs: Reg[], key: string): Reg | undefined =>
  regs.filter((r) => r.injectedKey === key)[0]

/**
 * 取一个注册项的 inject 面
 * sidebar.right.pane.tab 的 inject 是 (sessionId, actions) => face，正本是 sidebar-files 的 filesFace
 * 顶栏那个槽的 inject 不收参数，多传一个参数给不收参数的函数是无害的
 */
function face(reg: Reg, sessionId?: string): Record<string, any> {
  return (reg.opts!.inject as (sid?: string, actions?: unknown) => Record<string, any>)(sessionId)
}

const HEADER_SLOT = 'conversation.session.header.utilities'
/** 弹窗 shell.overlay 换成了右侧栏 tab 正文 */
const TAB_SLOT = 'sidebar.right.pane.tab'
/** v24：主区 View，与「上下文」「编队」同一行 */
const VIEW_SLOT = 'conversation.view'
const SNAPSHOT =
  '{"generatedAt":"2026-10-11T12:44:22.928Z","entities":[],"edges":[],"counts":{"total":9,"active":6,"closed":3,"edges":8}}'

test('产物形状：id 等于包名，factory 只 require react', () => {
  assert.equal(def.id, '@sanji/dsh-ui-entities')
  const asked: string[] = []
  const plugin = def.factory((name) => {
    asked.push(name)
    return fakeReact
  })
  assert.deepEqual(asked, ['react'], '只该 require react（practices.md：不许 import 别的客户端包）')
  assert.ok(typeof plugin.apply === 'function', 'factory 必须返回带 apply 的插件')
})

test('⭐⭐ inject 必须覆盖【代码里真正访问的】每个服务（不只是钉住一份清单）', () => {
  // 若把一份漏了项的清单用 assert.deepEqual 钉死，清单本身就是错的，断言只是在复述它
  // 例如 client.js 里 readSessionTimes 读 ctx.remote.session，它不在那五项里
  // 受限 ctx 访问未声明的服务会当场抛，被那个函数的 try/catch 吞掉
  // 它的契约是永不抛、拿不到就返回空表，于是最近会话时间那一列恒为 —，面板不报任何错
  // 要从代码里把真正访问的点号路径抠出来，逐个要求在 inject 里
  // 这样代码用了但没声明会红，声明了但没用也能看出来，见下面的反向断言
  // 宿主 5 个客户端插件各自都显式声明 'remote.session'
  // 父级 remote 不蕴含点号路径，两者都要声明，正本见 ui/README.md 坑二
  const src = clientSrc // 本文件顶部已读入 client.js 的全文
  const code = src
    .split('\n')
    .filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)) // 跳过纯注释行，注释里会举反例
    .join('\n')

  /**
   * 被访问的服务集合
   * 点号服务路径只有 remote.* 这一族，宿主 5 个客户端插件的 inject 里
   * 点号项全部是 remote.commands / remote.session / remote.subagents /
   * remote.messageFeedback / remote.sessionFeedback / remote.workspaceFiles
   * 其余 slots / locale / sidebarRight / uiSession / configForms 都是平级单名
   * 只有 remote 开头的路径逐层要求声明，其余只要首段声明即可
   * ctx.slots.inject(...) / ctx.locale.register(...) 里的 inject / register 是方法
   * 是调用后跟 ( ⇒ 去掉最后一段方法名
   * 已知边界：若将来真出现非 remote 的点号服务如 uiSession.foo，这条守卫会漏
   * 见下面 ③ 的元断言，它至少保证 remote.session 这类真正会被访问的服务在检查范围内
   */
  const accessed = new Set<string>()
  {
    const heads = new Set<string>()
    for (const m of code.matchAll(/\bctx\.([a-zA-Z][\w]*(?:\.[a-zA-Z][\w]*)*)\s*(\()?/g)) {
      const full = m[1]
      const isCall = m[2] === '('
      const parts = full.split('.')
      const head = parts[0]
      // ctx.get(...) / ctx.effect(...) / ctx.on(...) / ctx.logger 是 Cordis ctx 自身的成员
      // 不是 service，不需要 inject
      if (head === 'get' || head === 'effect' || head === 'on' || head === 'logger') continue
      heads.add(head)
      if (head === 'remote' && parts.length >= 2) {
        const svc = isCall ? parts.slice(0, -1) : parts
        accessed.add(svc.join('.'))
      }
    }
    for (const h of heads) accessed.add(h)
  }

  const plugin = def.factory(() => fakeReact)
  const declared = new Set(plugin.inject)

  // ① 每个被访问的服务，其自身与每一层父级都必须被声明
  //    宿主语义：父级 remote 不蕴含点号路径 remote.session，两者都要声明
  const missing: string[] = []
  for (const svc of accessed) {
    const parts = svc.split('.')
    for (let i = 1; i <= parts.length; i++) {
      const prefix = parts.slice(0, i).join('.')
      if (!declared.has(prefix)) missing.push(svc + '  （缺 ' + prefix + '）')
    }
  }
  assert.deepEqual(
    [...new Set(missing)],
    [],
    'client.js 访问了这些服务，但它们没在 inject 里 ⇒ 受限 ctx 下**当场抛**：\n' +
      [...new Set(missing)].join('\n') +
      '\n⚠️ 这类失败通常被 try/catch 吞掉 ⇒ 表现为「某一列恒为空」而不是报错。',
  )

  // ② 反向：清单里必须有这几项，它们是已知必需，防止被误删
  for (const must of ['slots', 'locale', 'remote', 'remote.workspaceFiles', 'remote.session', 'sidebarRight']) {
    assert.ok(declared.has(must), 'inject 少了必需的 ' + must)
  }
})

test('⭐ v25：注册面 = 右侧栏 tab 正文 + 主区 View；顶栏图标与弹窗位置一个都不许再占', () => {
  const regs = captureRegistrations(def.factory(() => fakeReact))

  // 注册总数也要钉住
  // 只留逐槽的 findReg 不够，它是 filter(...)[0] 只取第一个
  // 若同一个槽注册两次，只看到第一个不会红
  // 若任何没被列名的槽里多注册一个，也不会红
  // 要用完整清单断言，不是至少含这几个
  // v25 顶栏图标删除，清单从三处回到两处
  assert.deepEqual(
    regs.map((r) => r.injectedKey).sort(),
    [TAB_SLOT, VIEW_SLOT].sort(),
    '⚠️ 本包只许占这两个槽（多一个都不行）；而且每个槽只许注册一次。实际：' +
      JSON.stringify(regs.map((r) => r.injectedKey)),
  )

  const tab = findReg(regs, TAB_SLOT)
  const view = findReg(regs, VIEW_SLOT)
  assert.ok(tab, '缺右侧栏 tab 正文（' + TAB_SLOT + '）')
  assert.ok(view, '缺主区 View（' + VIEW_SLOT + '）')

  // v24：主区 View 的契约，照 dsh-context/lib/client.js 的活样板
  assert.equal(view.opts?.name, 'conversation.view')
  assert.equal(view.opts?.id, 'sanji.entities.view', 'list 槽必须给稳定 id')
  assert.equal(view.opts?.locale, 'sanji-entities', '填 locale 宿主才会把 t 传进组件')
  assert.equal(typeof view.opts?.label, 'function', '顶部 tab 要一个 label 函数')
  assert.equal(typeof view.comp, 'function', 'view 正文要是组件')
  // 20 = 上下文 · 30 = 编队，同号排序不稳定 ⇒ 必须错开
  assert.notEqual(view.opts?.order, 20, 'order 撞了「上下文」')
  assert.notEqual(view.opts?.order, 30, 'order 撞了「编队」')
  assert.equal(typeof view.opts?.order, 'number', 'list 槽要给 order')
  // conversation.view 没有 inject(sessionId, actions) 工厂，那是 sidebar tab 的契约
  // 若加回来就是一条没人调用的死面，且会让下一个人以为 sessionId 从那里来
  assert.equal(view.opts?.inject, undefined, '主区 View 的 options 不许有 inject 面')

  // 顶栏工具位不许再被占，回退到三处注册会在这里变红
  assert.equal(
    findReg(regs, HEADER_SLOT),
    undefined,
    'v25 起不再有顶栏图标；回退到三处注册会在这里变红',
  )
  // 弹窗那个槽必须不再被占，这是换形态的核心断言
  // 弹窗形状是 role="dialog" + 遮罩 + Escape
  assert.equal(findReg(regs, 'shell.overlay'), undefined, 'B3 之后不许再占 shell.overlay —— 面板已经不是弹窗了')

  // 左侧栏图标、主区最左边那个按钮、占掉主面板都不许注册
  for (const rejected of ['sidebar.panellist', 'main', 'conversation.header.leading']) {
    assert.equal(findReg(regs, rejected), undefined, rejected + ' 已经不需要了 —— 位置错了')
  }

  assert.equal(typeof tab.comp, 'function')

  // tab 正文的 key 必须是类型定义那个 id
  // 若写错，宿主按 kind 找不到正文，会静默渲染成 nothing can view this
  assert.equal(tab.opts?.key, '@sanji/dsh-ui-entities', 'tab 正文的 key 必须是类型的 id')
  assert.equal(tab.opts?.name, 'sidebar.right.pane.tab')
  assert.equal(tab.opts?.locale, 'sanji-entities', 'tab 正文也要 t（文案走 locale）')
  assert.equal(typeof tab.opts?.inject, 'function', 'tab 正文要给 inject 面（读快照/订阅/开文件）')
})

test('⭐⭐ B3：tab 类型的两阶段注册（类型 + 正文），id/kind 配套且不撞宿主的 kind', () => {
  // sidebarRightTabs.register 的失败方式是 throw
  // 同一 id 的第二次注册会 throw，kind 上的其它任何撞名也会 throw
  // throw 会被 ctx.effect 变成这个类型根本没注册，右侧栏那格在 tab 条里根本打不开
  // 整条链路的正确性挂在这两个常量上，必须钉住
  const registered: Record<string, any>[] = []
  const ctx: Record<string, any> = {
    get: () => undefined,
    effect: (cb: () => unknown) => {
      cb()
      return () => {}
    },
    locale: { register: () => () => {} },
    slots: {
      inject: (_key: string, cb: () => unknown) => {
        cb()
        return () => {}
      },
      register: () => () => {},
    },
    sidebarRight: { openTab: () => undefined },
    sidebarRightTabs: {
      register: (def: Record<string, any>) => {
        registered.push(def)
        return () => {}
      },
    },
  }
  def.factory(() => fakeReact).apply(ctx)

  assert.equal(registered.length, 1, '只该注册一个 tab 类型，实际：' + registered.length)
  const defn = registered[0]

  assert.equal(defn.id, '@sanji/dsh-ui-entities', 'id 取包名（README：包名是天然取值）')
  assert.equal(defn.kind, 'sanji.entities', 'kind 要避开宿主已占用的那些')
  assert.equal(typeof defn.title, 'function', 'title 必须是函数（chip 文字在打开时捕获）')
  assert.equal(typeof defn.title(), 'string')

  // 页类型不给 patterns，按 kind 打开
  // 若给 patterns 会让宿主按模式去认，而页类型没有模式
  assert.equal(defn.patterns, undefined, '我们是页类型（按 kind 打开）⇒ 不许给 patterns')

  // 不声明 keepMounted：声明它会在切走再切回时保留正文
  // 切回来重新挂载等于免费重新读一次快照
  assert.equal(defn.keepMounted, undefined, '不要声明 keepMounted —— 那会静默去掉一次刷新')

  // 恰好一个入口时直接打开对应页面是宿主 README 的说法，已被推翻
  // 它判的是全局引导入口数，宿主自己就注册了 3 个
  // tab 条的 + 恒打开引导页，用户再点我们的胶囊进来
  // 保留 guide 的意义是我们会出现在引导页上，不是点 + 直达
  assert.ok(Array.isArray(defn.guide), 'guide 要是个数组')
  assert.equal(defn.guide.length, 1, '恰好 1 个引导入口')
  assert.equal(typeof defn.guide[0].title, 'function')

  // order 必须避开宿主已用的号，否则会撞号
  // 宿主 asar 里已用 order：sidebar-files 的 workspace = 10
  // sidebar-terminal 的 new = 20，sidebar-browser 的 new = 30
  // guideEntries 的排序是 sort((l, r) => l.order - r.order)
  // 同号项的相对次序不保证，Array.prototype.sort 的稳定性不该被依赖
  // 若写成 20 就与 terminal 完全同号，所以取 15
  // 这条只能钉住不和已知的三个撞，宿主将来加新包这边看不见
  // 它是守卫，防止改回 20，不是永远保证唯一
  const HOST_GUIDE_ORDERS = [10, 20, 30]
  assert.ok(
    !HOST_GUIDE_ORDERS.includes(defn.guide[0].order),
    'guide order 撞上宿主已用的号（' + HOST_GUIDE_ORDERS.join('/') + '）：' + defn.guide[0].order,
  )
  assert.equal(typeof defn.guide[0].order, 'number', 'order 要给数字（否则排序按 undefined 走）')
})

test('⭐ 数据路径：ctx.remote.workspaceFiles.read(...) 取快照并解析出模型（**RemoteResult 信封**）', async () => {
  const calls: unknown[][] = []
  const remote = {
    workspaceFiles: {
      read: async (...args: unknown[]) => {
        calls.push(args)
        // 正本形状是信封不是裸页，dsh-client-ui-sidebar-documentpreview:1188 就是这么解的
        return { ok: true, value: { offset: 1, lines: 1, eof: true, text: SNAPSHOT } }
      },
    },
  }
  const regs = captureRegistrations(def.factory(() => fakeReact), { remote })
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')

  const r = (await tab.readView('snapshot')) as { model?: { counts?: { total?: number } } }
  assert.equal(r.model?.counts?.total, 9, '应当解析出 counts.total（否则弹窗永远是空的）')
  assert.equal(calls.length, 1)
  assert.equal(calls[0][0], 'session-abc', '第一个参数是会话 id')
  assert.deepEqual(
    calls[0][2],
    { offset: 1 },
    'range 只传 offset（正本不传 limit：页长由宿主 cap 决定，写死 5000 会在 maxLines 被调小时 bad-request）',
  )
})

test('⭐ 信封里的 `value` 才是页：按裸页读会恒为空（这条钉住那次"快照是空的"事故）', async () => {
  const remote = {
    workspaceFiles: {
      // 只给信封不给裸文本：旧代码读 raw.text 会得 undefined，显示快照是空的
      read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: SNAPSHOT } }),
    },
  }
  const regs = captureRegistrations(def.factory(() => fakeReact), { remote })
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')
  const r = (await tab.readView('snapshot')) as { model?: unknown; error?: string }
  assert.ok(r.model, '必须解开信封拿到 value，不能把信封当页读：' + JSON.stringify(r))
})

test('快照不止一页时接着读（按 **行** 分页，拼回完整 JSON）', async () => {
  // 真契约是按行分页：text 用 \n 拼行、lines 数行、offset 是 1-based 首行
  const full = JSON.stringify(JSON.parse(SNAPSHOT), null, 2).split('\n')
  const pageSize = 3
  const seen: number[] = []
  const remote = {
    workspaceFiles: {
      read: async (_sid: string, _path: string, range: { offset: number }) => {
        seen.push(range.offset)
        const slice = full.slice(range.offset - 1, range.offset - 1 + pageSize)
        const eof = range.offset - 1 + slice.length >= full.length
        return {
          ok: true,
          value: { offset: range.offset, lines: slice.length, eof: eof, text: slice.join('\n') },
        }
      },
    },
  }
  const regs = captureRegistrations(def.factory(() => fakeReact), { remote })
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')
  const r = (await tab.readView('snapshot')) as { model?: { counts?: { total?: number } }; error?: string }
  assert.ok(seen.length > 1, '第一页 eof=false ⇒ 必须接着读：' + JSON.stringify(seen))
  assert.deepEqual(seen, [1, 4, 7, 10], '每页 3 行，offset 按 lines 递推；最后一页 eof=true 停住')
  assert.equal(r.model?.counts?.total, 9, '多页要拼回完整 JSON：' + JSON.stringify(r.error))
})

test('兜底取法也对：remote 面拿不到时退到 ctx.get("remote.workspaceFiles")', async () => {
  const ns = { read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: SNAPSHOT } }) }
  const regs = captureRegistrations(def.factory(() => fakeReact), {
    getImpl: (name: string) => (name === 'remote.workspaceFiles' ? ns : undefined),
  })
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')
  const r = (await tab.readView('snapshot')) as { model?: { counts?: Record<string, unknown> } }
  // 旧 SNAPSHOT 还带 counts.edges=8，但退役后的模型只保留三项实体计数
  assert.deepEqual(r.model?.counts, { total: 9, active: 6, closed: 3 }, '兜底路径也要归一化掉退役的 counts.edges')
  assert.equal('edges' in (r.model?.counts || {}), false, '退役的消费边计数不许透传')
})

test('页里少了 `lines`（契约被违反）也不许把内容丢掉或死循环', async () => {
  const ns = { read: async () => ({ ok: true, value: { text: SNAPSHOT } }) }
  const regs = captureRegistrations(def.factory(() => fakeReact), {
    getImpl: (name: string) => (name === 'remote.workspaceFiles' ? ns : undefined),
  })
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')
  const r = (await tab.readView('snapshot')) as { model?: { counts?: { total?: number } }; error?: string }
  // 没有 eof/lines 时会一直翻页，由 MAX_PAGES / MAX_CHARS 兜住，最终给一句人话而不是挂住
  // 判据不钉死措辞：若断言具体读快照失败那句，改文案就会红
  // 守的是不许挂住，要么给数据要么给人话
  // 也不能松成有 error 就行，那连抛了个 SyntaxError 上去也算过，正是本条要防的
  assert.ok(
    r.model || /读取失败/.test(String(r.error)),
    '要么解析出来、要么给人话（读取失败…）：' + JSON.stringify(r),
  )
})

// 退役后的数据层归一化：旧快照可读入、旧多余字段不报错但被丢弃；新快照/旧快照同一形状；不改写事件与计数
const LEGACY_SNAPSHOT_MODEL = {
  generatedAt: '2026-10-13T12:00:00.000Z',
  entities: [
    {
      id: '20261013-1', name: '下游', status: 'active', sessionId: null,
      entry: 'docs/START.md',
      createdAt: '2026-10-13T01:00:00.000Z', lastActiveAt: '2026-10-13T02:00:00.000Z',
      eventCounts: { init: 1, consume: 1, mark: 1 },
      events: [
        { id: 'ev-1', at: '2026-10-13T01:00:00.000Z', type: 'init' },
        { id: 'ev-2', at: '2026-10-13T01:30:00.000Z', type: 'consume', by: '20261012-1', detail: { to: '20261013-1', files: ['x.md'], operation: 'append', previousFiles: [] } },
        { id: 'ev-3', at: '2026-10-13T02:00:00.000Z', type: 'mark', detail: { status: 'closed', reason: '完成' } },
      ],
      sources: [{ entity: '20261012-1', dir: '2026-10/12/上游--20261012-1', at: '2026-10-13T01:30:00.000Z', files: ['x.md'] }],
      delivers: [{ entity: '20261014-1', dir: '2026-10/14/下游--20261014-1', at: '2026-10-14T01:30:00.000Z', files: ['y.md'] }],
      extraLegacyField: 'should be dropped too',
    },
    { id: '20261013-2', name: '上游', status: 'active', entry: null, createdAt: '2026-10-13T00:00:00.000Z', lastActiveAt: '2026-10-13T00:00:00.000Z', eventCounts: { init: 1 }, events: [{ id: 'u-1', at: '2026-10-13T00:00:00.000Z', type: 'init' }], sources: [], delivers: [] },
  ],
  edges: [{ from: '20261012-1', to: '20261013-1', at: '2026-10-13T01:30:00.000Z', files: ['x.md'] }],
  counts: { total: 2, active: 2, closed: 0, edges: 1 },
}

test('⭐⭐ 退役：旧快照带 sources/delivers/edges/counts.edges 仍可读入，readView 返回的模型归一化为新形状且保留全量事件', async () => {
  const remote = {
    workspaceFiles: {
      read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: JSON.stringify(LEGACY_SNAPSHOT_MODEL) } }),
    },
  }
  const regs = captureRegistrations(def.factory(() => fakeReact), { remote })
  const r = (await face(findReg(regs, TAB_SLOT)!, 'session-abc').readView('snapshot')) as { model?: any; error?: string }
  assert.ok(r.model, '旧快照必须可读入：' + JSON.stringify(r.error))
  const m = r.model
  assert.deepEqual(Object.keys(m).sort(), ['counts', 'entities', 'generatedAt'], '归一化后的 ViewModel 只含三个顶层键')
  assert.ok(!('edges' in m), '旧 edges 不再透传')
  assert.deepEqual(m.counts, { total: 2, active: 2, closed: 0 }, 'counts 只留三项实体计数，旧 counts.edges 丢弃，不改写其它数值')
  assert.equal(m.generatedAt, LEGACY_SNAPSHOT_MODEL.generatedAt, 'generatedAt 保留原值')
  const e0 = m.entities[0]
  assert.deepEqual(
    Object.keys(e0),
    ['id', 'name', 'status', 'entry', 'lastActiveAt', 'createdAt', 'eventCounts', 'events'],
    'ViewEntity 只含当前字段（顺序稳定，无 sources/delivers/额外旧字段）',
  )
  assert.equal('sources' in e0, false, '旧 sources 不进入模型')
  assert.equal('delivers' in e0, false, '旧 delivers 不进入模型')
  assert.equal('extraLegacyField' in e0, false, '旧实体上的其它多余字段也不透传')
  assert.equal(e0.entry, 'docs/START.md', '入口指针保留')
  // 全量事件数据保留（含 legacy consume，不能因退役被删）
  assert.deepEqual(e0.events, LEGACY_SNAPSHOT_MODEL.entities[0].events, 'events 全量原样保留（含 legacy consume 的 detail）')
  assert.deepEqual(e0.eventCounts, { init: 1, consume: 1, mark: 1 }, 'eventCounts 保留全量计数')
  // 没有 sources/delivers 的实体照样有同样的字段集
  assert.deepEqual(Object.keys(m.entities[1]), Object.keys(e0), '新旧实体键集一致')
  assert.equal(m.entities[1].entry, null, '缺 entry 归一成 null')
  assert.equal(m.entities[1].name, '上游')
})

test('⭐⭐ 退役：新形状快照（无关系字段）与旧快照归一化后逐字节一致；幂等', async () => {
  const readOnce = async (text: string) => {
    const remote = { workspaceFiles: { read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text } }) } }
    const regs = captureRegistrations(def.factory(() => fakeReact), { remote })
    const r = (await face(findReg(regs, TAB_SLOT)!, 'session-abc').readView('snapshot')) as { model?: any }
    assert.ok(r.model)
    return r.model
  }
  const oldNorm = await readOnce(JSON.stringify(LEGACY_SNAPSHOT_MODEL))
  // 新 core 产出的形状：实体无 sources/delivers，顶层无 edges，counts 无 edges
  const newShape = {
    generatedAt: LEGACY_SNAPSHOT_MODEL.generatedAt,
    entities: LEGACY_SNAPSHOT_MODEL.entities.map((e) => ({ id: e.id, name: e.name, status: e.status, entry: e.entry, lastActiveAt: e.lastActiveAt, createdAt: e.createdAt, eventCounts: e.eventCounts, events: e.events })),
    counts: { total: 2, active: 2, closed: 0 },
  }
  const newNorm = await readOnce(JSON.stringify(newShape))
  assert.equal(JSON.stringify(oldNorm), JSON.stringify(newNorm), '旧/新快照归一化结果逐字节一致')
  const again = await readOnce(JSON.stringify(newNorm))
  assert.equal(JSON.stringify(again), JSON.stringify(newNorm), '对新形状再归一化是幂等的')
})

test('⭐ 退役：缺失 counts / counts 字段损坏沿既有容错（不抛，缺项按 0）', async () => {
  const bad = { generatedAt: 'x', entities: [{ id: '20261013-1', name: '缺计数', status: 'active', entry: null, events: [] }] }
  const remote = { workspaceFiles: { read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: JSON.stringify(bad) } }) } }
  const regs = captureRegistrations(def.factory(() => fakeReact), { remote })
  const r = (await face(findReg(regs, TAB_SLOT)!, 's').readView('snapshot')) as { model?: any; error?: string }
  assert.ok(r.model, '缺 counts/eventCounts 的旧快照不应导致读取失败：' + JSON.stringify(r.error))
  assert.deepEqual(r.model.counts, { total: 0, active: 0, closed: 0 }, '缺 counts 按 0 显示（沿用既有容错），不抛')
  assert.equal(r.model.entities.length, 1)
  assert.equal(r.model.entities[0].events.length, 0)
})

test('没有会话时给人话，不是空白也不是抛', async () => {
  // sessionId 由 inject(sessionId) 绑定时给，框架保证没有会话就没有 tab 正文
  // 没会话表现为 inject 拿到 undefined / null
  // 兜底仍须存在：inject 的实参在测试或降级路径下可能是空的
  // 否则 readView 会拿着 null 去读一个无名会话，报一个难懂的错误
  // 契约是任何情况下都要给没带上会话这句人话
  const regs = captureRegistrations(def.factory(() => fakeReact), {
    remote: { workspaceFiles: { read: async () => ({ ok: true, value: { text: '' } }) } },
  })
  for (const empty of [undefined, null, '']) {
    const tab = face(findReg(regs, TAB_SLOT)!, empty as string)
    const r = (await tab.readView('snapshot')) as { error?: string }
    const msg = String(r.error)
    assert.match(msg, /会话/, '要说清"没带上会话"（传 ' + String(empty) + '）：' + JSON.stringify(r))

    // 判据不能只是含会话两个字，那太松，说错方向也能过
    // 若正文搬进右侧栏 tab 后文案还是弹窗时代的顶栏那个按钮要在会话里点
    // 用户已经在一格里了，叫他去点顶栏按钮是指错方向
    // 钉住不许再出现弹窗时代的指路语，v25 连顶栏按钮都删了
    assert.doesNotMatch(
      msg,
      /顶栏/,
      '这句是**弹窗时代**的话（当时唯一入口是顶栏按钮）—— 现在顶栏按钮已删，' +
        '再叫用户去点它是**指错方向**：' + msg,
    )
    // 要带版本标记，用来分辨页面里跑的是哪一版代码
    assert.match(msg, /v\d+/, '要带 MARK 版本标记：' + msg)
  }
})

test('命名空间两种取法都失败时，诊断串要带版本标记 + 每种形状的结果', async () => {
  const regs = captureRegistrations(def.factory(() => fakeReact))
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')
  const r = (await tab.readView('snapshot')) as { error?: string }
  assert.match(String(r.error), /remote\.workspaceFiles=/, '诊断要含正本形状的结果：' + String(r.error))
  assert.match(String(r.error), /get=/, '也要含兜底形状的结果：' + String(r.error))
  assert.match(String(r.error), /v\d+/, '要带版本标记，用来分辨页面里跑的是哪一版代码')
})

test('快照还不存在（信封里的 error / 抛出来的 error 都算）⇒ 说清面板找的是哪 + 探测过哪些路径', async () => {
  // 若提示语只说让 sanji 写一次账本 init / consume / mark / run 就会生成
  // 在数据根配的不是 .sanji 时是错的建议：引擎写到 .myroot/view.json，面板却永远读 .sanji/view.json
  // 用户会照那句话反复写账本，而真因是路径对不上，错误信息与真实原因不符
  // 面板要运行时探测数据根，优先 .sanji 再列工作区根找带 view.json 的点前缀目录
  // 并把探测过的路径印进提示语
  // 判据是两条关于行为的断言：提示语必须印出探测路径，否则用户不知道面板在找哪
  // 必须让人知道下一步做什么，先让 sanji 写一次就会生成
  // 文案里探测过写成已试过，dataRootDir 写成数据根目录，配置键名不该上屏
  // 如果你改过数据根目录这句动作要留着
  // 判据跟着换成意图而不是原字符串：印出探测路径，指明下一步
  const notFound = () => {
    const err = new Error('workspace-file/not-found: .sanji/view.json')
    ;(err as unknown as Record<string, unknown>).code = 'workspace-file/not-found'
    return err
  }
  // ① 信封形式（正本：不抛，`ok:false` 里带 error）
  const viaEnvelope = captureRegistrations(def.factory(() => fakeReact), {
    remote: { workspaceFiles: { read: async () => ({ ok: false, error: notFound() }) } },
  })
  const a = (await face(findReg(viaEnvelope, TAB_SLOT)!, 'session-abc').readView('session-abc')) as { error?: string }
  assert.match(String(a.error), /已试过/, '要印出试过的路径：' + String(a.error))
  assert.match(String(a.error), /\.sanji\/view\.json/, '至少要印出默认那个候选：' + String(a.error))
  assert.match(
    String(a.error),
    /写一次|数据根目录/,
    '要说清下一步（"让 sanji 写一次就会生成"/"改过数据根目录"）—— 那才是没找到时该先查的：' + String(a.error),
  )
  // 反面：配置键名不该出现在给用户看的文案里
  assert.ok(
    !/dataRootDir/.test(String(a.error)),
    '⚠️ 不该把配置键名 `dataRootDir` 糊到用户脸上 —— 他改的是设置界面，不是 YAML：' + String(a.error),
  )

  // ② 抛出来（传输层失败）
  const viaThrow = captureRegistrations(def.factory(() => fakeReact), {
    remote: {
      workspaceFiles: {
        read: async () => {
          throw notFound()
        },
      },
    },
  })
  const b = (await face(findReg(viaThrow, TAB_SLOT)!, 'session-abc').readView('session-abc')) as { error?: string }
  assert.match(String(b.error), /已试过/, '抛出的错误也要印出探测路径：' + String(b.error))
  assert.match(String(b.error), /写一次|数据根目录/, '抛出的错误也要说下一步：' + String(b.error))
})

test('⭐ P5-3：数据根不是 .sanji 时，面板要能【探测到】它（不再写死路径）', async () => {
  // 面板必须先列工作区根、找到哪个点前缀目录里有 view.json，然后去读那一个
  // 若把 const VIEW_PATH = '.sanji/view.json' 硬编码，配成 .myroot 时永远读不到
  // 且提示语会把用户指向再写一次账本
  const readPaths: string[] = []
  const listed: string[] = []
  const registrations = captureRegistrations(def.factory(() => fakeReact), {
    remote: {
      workspaceFiles: {
        // `list` 的稳定契约：`{ path, entries: [{name, type}], truncated }`
        list: async (_scope: unknown, p: string) => {
          listed.push(p)
          if (p === '.sanji') return { entries: [] } // 默认根里没有 view.json
          if (p === '.') {
            return {
              entries: [
                { name: '.myroot', type: 'directory' },
                { name: 'node_modules', type: 'directory' },
                { name: 'src', type: 'directory' },
                { name: 'package.json', type: 'file' },
              ],
            }
          }
          if (p === '.myroot') return { entries: [{ name: 'view.json', type: 'file' }] }
          return { entries: [] }
        },
        read: async (_s: string, p: string) => {
          readPaths.push(p)
          return { ok: true, value: { text: '{"entities":[],"edges":[],"counts":{"total":0,"active":0,"closed":0,"edges":0}}', eof: true, lines: 1, offset: 1 } }
        },
      },
    },
  })
  const r = (await face(findReg(registrations, TAB_SLOT)!, 'session-abc').readView('session-abc')) as {
    model?: unknown
    error?: string
  }
  assert.equal(r.error, undefined, '探测到 .myroot 之后应当读成功：' + String(r.error))
  assert.ok(r.model, '应当解析出 model')
  assert.ok(
    readPaths.includes('.myroot/view.json'),
    `实际读的路径是 ${readPaths.join(', ')} —— 必须是探测到的 .myroot/view.json，不是写死的 .sanji/view.json`,
  )
  assert.equal(readPaths.includes('.sanji/view.json'), false, '默认根里没有它 ⇒ 不该去读那个不存在的路径')
  assert.ok(listed.includes('.'), '探测的第一步是列工作区根')
  assert.equal(listed.includes('node_modules'), false, '只试点前缀目录 —— 不该去列 node_modules')
})

test('⭐ P5-3：UI 里的数据根默认值必须与引擎的 `DATA_ROOT_DIR` 一致（两份真相会漂）', () => {
  // UI 是纯 JS 跑在客户端半边，不能 import 引擎的常量
  // 跨运行时且本包不依赖 @sanji/core，只能抄一份，是两份真相
  // 至少要钉住它们一致，读文件比对不需要运行时依赖
  // 若改了引擎那一份而忘了改 UI 这一份，这条会红
  const pathsSrc = fs.readFileSync(path.join(repoRoot, 'packages', 'core', 'src', 'infra', 'paths.ts'), 'utf-8')
  const engineDefault = /export const DATA_ROOT_DIR = '([^']+)'/.exec(pathsSrc)?.[1]
  assert.ok(engineDefault, '没从 paths.ts 里解析出 DATA_ROOT_DIR')

  const uiDefault = /const DEFAULT_ROOT = '([^']+)'/.exec(clientSrc)?.[1]
  assert.equal(
    uiDefault,
    engineDefault,
    `UI 的 DEFAULT_ROOT（${uiDefault}）与引擎的 DATA_ROOT_DIR（${engineDefault}）不一致 —— ` +
      `引擎会把快照写到 \`${engineDefault}/view.json\`，而面板先去试 \`${uiDefault}\``,
  )

  const viewFileName = /export const VIEW_FILE_NAME = '([^']+)'/.exec(
    fs.readFileSync(path.join(repoRoot, 'packages', 'core', 'src', 'app', 'view.ts'), 'utf-8'),
  )?.[1]
  const uiFileName = /const VIEW_FILE = '([^']+)'/.exec(clientSrc)?.[1]
  assert.equal(uiFileName, viewFileName, `UI 的 VIEW_FILE（${uiFileName}）与引擎的 VIEW_FILE_NAME（${viewFileName}）不一致`)
})

test('⭐ P5-3：UI 里不许再出现"写死的快照完整路径"（那是已修掉的形状）', () => {
  // 判据：不许有 '.sanji/view.json' 这种把数据根与文件名拼在一起的字面量
  // DEFAULT_ROOT + VIEW_FILE 分开写是允许的，那正是修好之后的形状
  // 必须先剥掉注释，否则会被改正说明里的引文判红
  // 注释要能引用旧形状来说明改了什么，所以判据落在代码上而不是在断言里堆白名单
  const code = clientSrc
    .split('\n')
    .map((l) => l.replace(/\/\/.*$/, '')) // 行注释
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '') // 块注释
  assert.doesNotMatch(
    code,
    /['"]\.sanji\/view\.json['"]/,
    'client.js 的【代码】里又出现了写死的 `.sanji/view.json` —— 数据根是可配置的，必须走 locateViewPath',
  )
})

// B5：数据层 openFile(relPath) → openResource 的地址契约仍保留
//
// 消费关系展示退役后，详情/卡片没有「在侧栏打开」入口；但 openInSidebar 的签名与编码/失败兜底不变，
// tab 注入面也仍暴露通用 openFile(relPath) 供其它调用方使用（传完整工作区相对路径，不再反查 sources/delivers）。
// 地址拼错不会报错、只会被宿主拒绝，所以编码与失败语义仍用单测钉住。

/** 旧快照仍能读入（带 sources 也不算坏数据），但 openFile 收的是完整相对路径，不依赖它 */
const B5_SNAPSHOT = JSON.stringify({
  generatedAt: '2026-10-13T12:00:00.000Z',
  entities: [
    {
      id: '20261013-1',
      name: '下游',
      status: 'active',
      sessionId: null,
      createdAt: '2026-10-13T01:00:00.000Z',
      lastActiveAt: '2026-10-13T01:00:00.000Z',
      entry: 'INDEX.md',
      sources: [
        { entity: '20261012-1', dir: '2026-10/12/上游实体--20261012-1', at: '2026-10-13T01:00:00.000Z', files: ['a.md'] },
      ],
      delivers: [],
      events: [],
    },
  ],
  edges: [],
  counts: { total: 1, active: 1, closed: 0, edges: 3 },
})

/** 造一个假 ctx，收下 openResource 的每一次调用 */
function b5ctx(opened: string[], opts: { throwOn?: RegExp } = {}) {
  return {
    sidebarRight: {
      openResource: (addr: string) => {
        if (opts.throwOn && opts.throwOn.test(addr)) {
          // 宿主对无人认领的地址就是 throw，那是接线错误不是用户错误
          throw new Error('no handler for ' + addr)
        }
        opened.push(addr)
      },
    },
  }
}

test('⭐⭐ B5：数据层 openFile(relPath) → `openResource` 的地址形状必须对（`dsh-resource://file/session/<sid>/<relpath>`）', () => {
  // 数据层保留的动作就是拼这个地址
  // 拼错的后果不是抛错，而是宿主那边文件不存在，是静默的
  const opened: string[] = []
  const regs = captureRegistrationsWith(def.factory(() => fakeReact), {
    remote: { workspaceFiles: { read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: B5_SNAPSHOT } }) } },
    ...b5ctx(opened),
  })
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')

  assert.equal(typeof tab.openFile, 'function', 'tab 注入面仍保留通用 openFile 数据能力')
  const err = tab.openFile('2026-10/12/上游实体--20261012-1/a.md')
  assert.equal(err, null, '成功时返回 null（失败才返回人话），实际：' + String(err))
  assert.deepEqual(
    opened,
    // 中文会被 encodeURIComponent 百分号编码，上游实体会变成 %E4%B8%8A...
    // 若把期望写成原文中文会当场红，而实现是对的
    // 断言要刻意把编码写出来：地址是发给宿主的 URL，编码是契约的一部分
    // 中文目录名在本项目里是常态，实体名就是中文
    [
      'dsh-resource://file/session/session-abc/2026-10/12/' +
        encodeURIComponent('上游实体--20261012-1') +
        '/a.md',
    ],
    '地址形状必须是 `dsh-resource://file/session/<sid>/<relpath>`（各段编码）',
  )
  // 元断言：确认确实发生了编码，否则上面那条在完全没编码的实现上也能通过
  assert.ok(
    !opened[0].includes('上游实体'),
    '⚠️ 元断言：中文段必须被编码（若这里没编码，说明 URL 里有裸中文 ⇒ 宿主可能解析失败）',
  )
})

test('⭐⭐ B5：路径里的每段**单独编码**，`/` 不能被编掉（编码错了宿主就找不到）', () => {
  // 不整体 encodeURIComponent，那会把 / 也编掉
  // 整体编码的后果：地址从 …/session/sid/a/b.md 变成 …/session/sid/a%2Fb.md
  // 宿主按一层文件名去找 a/b.md 会找不到，而它不会报错，只是文件不存在
  const opened: string[] = []
  const regs = captureRegistrationsWith(def.factory(() => fakeReact), {
    remote: { workspaceFiles: { read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: B5_SNAPSHOT } }) } },
    ...b5ctx(opened),
  })
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')

  tab.openFile('a b/c#d.md') // 空格与 # 都必须编码
  assert.equal(opened.length, 1, '要发出一次地址')
  const addr = opened[0]

  // ① / 必须仍在，这是本条的要点
  assert.ok(
    addr.includes('/a%20b/c%23d.md'),
    '每一段单独编码、`/` 保留：实际 ' + addr,
  )
  // ② 空格与 # 必须被编码，# 在 URL 里是 fragment 分隔符，不编码会被截断
  assert.ok(!addr.includes(' '), '空格要编码成 %20：' + addr)
  assert.ok(!addr.includes('#'), '`#` 要编码成 %23（否则它后面的部分会被当成 fragment 丢掉）：' + addr)

  // ③ 会话 id 也要编码（它可能含特殊字符）
  tab.openFile('x.md')
  assert.match(opened[1], /^dsh-resource:\/\/file\/session\/session-abc\//, '会话段要保留前缀：' + opened[1])
})

test('⭐⭐ B5：拿不到 `openResource`（宿主没这服务）要返回**人话**，不许抛', () => {
  // 本包纪律：绝不 throw，组件抛错会让槽条目变空白
  // 宿主没这个服务是可能的，老宿主或接线错
  const regs = captureRegistrationsWith(def.factory(() => fakeReact), {
    remote: { workspaceFiles: { read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: B5_SNAPSHOT } }) } },
    sidebarRight: {}, // 有 sidebarRight 但没有 openResource
  })
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')
  const err = tab.openFile('a.md')
  assert.ok(typeof err === 'string' && err.length > 0, '要返回人话而不是抛：' + String(err))
  assert.match(err!, /打不开/, '提示要能看懂（走 t()）：' + err)
})

test('⭐⭐ B5：宿主对地址 **throw** 时必须接住并给人话（否则整块面板变空白）', () => {
  // 宿主对非 dsh-resource:// 地址或无人认领的地址会 throw
  // 不接住则异常冒到事件处理器，表现是点了没反应，而面板不会报错
  const opened: string[] = []
  const regs = captureRegistrationsWith(def.factory(() => fakeReact), {
    remote: { workspaceFiles: { read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: B5_SNAPSHOT } }) } },
    ...b5ctx(opened, { throwOn: /a\.md/ }),
  })
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')

  let err: unknown
  try {
    err = tab.openFile('a.md')
  } catch (e) {
    assert.fail('不许把宿主的 throw 漏出去（那会让"点了没反应"）：' + String(e))
  }
  assert.ok(typeof err === 'string' && err.length > 0, '要返回人话：' + String(err))
  assert.match(err!, /打不开/, '人话里要有"打不开"：' + err)
  assert.equal(opened.length, 0, '抛了就不该记成功')
})

test('⭐ B5：缺会话 / 缺路径 ⇒ 早退并给人话（不发半截地址）', () => {
  const opened: string[] = []
  const regs = captureRegistrationsWith(def.factory(() => fakeReact), {
    remote: { workspaceFiles: { read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: B5_SNAPSHOT } }) } },
    ...b5ctx(opened),
  })
  // 会话为空
  const noSid = face(findReg(regs, TAB_SLOT)!, undefined)
  const e1 = noSid.openFile('a.md')
  assert.ok(typeof e1 === 'string', '没有会话时要早退并给人话：' + String(e1))
  // 路径为空
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')
  const e2 = tab.openFile('')
  assert.ok(typeof e2 === 'string', '路径为空时要早退：' + String(e2))
  assert.deepEqual(opened, [], '这两种情况都不该发出地址（半截地址会被宿主当成接线错误）')
})

test('⭐⭐ B5：嵌套相对路径逐段保留（openFile 不再从关系里反查目录）', () => {
  // 消费关系退役后 openFile 只接收调用方给的完整相对路径，不再有 sources/delivers 反查
  const opened: string[] = []
  const regs = captureRegistrationsWith(def.factory(() => fakeReact), {
    remote: { workspaceFiles: { read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: B5_SNAPSHOT } }) } },
    ...b5ctx(opened),
  })
  const tab = face(findReg(regs, TAB_SLOT)!, 'session-abc')

  // 嵌套路径直接传完整相对路径（含数据根与实体目录段），/ 全部保留
  const err = tab.openFile('2026-10/12/上游实体--20261012-1/notes/b.md')
  assert.equal(err, null, '嵌套路径也要能拼对：' + String(err))
  assert.deepEqual(
    opened,
    [
      'dsh-resource://file/session/session-abc/2026-10/12/' +
        encodeURIComponent('上游实体--20261012-1') +
        '/notes/b.md',
    ],
    '前缀（会话 + 上游目录）不许丢；⚠️ 目录里的 `/` 与嵌套的 `/` 都要保留（只编码各段）',
  )
  // 元断言：路径里恰好有 5 个 / 分隔的段，年月 / 日 / 目录 / notes / b.md
  // 若整体编码了，/ 会变成 %2F 段数塌掉，宿主按一层文件名去找会找不到
  const rel = opened[0].slice('dsh-resource://file/session/session-abc/'.length)
  assert.equal(
    rel.split('/').length,
    5,
    '相对路径应当有 5 段（年月/日/实体目录/notes/b.md）：' + rel,
  )
  assert.ok(!rel.includes('%2F'), '⚠️ 不许把 `/` 编码成 %2F（那会把嵌套路径压成一层）：' + rel)
})
