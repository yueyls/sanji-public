import { withWorkspace, useProjection } from './workspace.ts'
// tests/render.test.ts —— 真 React 渲染烟测，jsdom + react-dom/client
//
// client.test.ts 那种假 React 抓不到这里的缺陷：它只把组件当普通函数调一次，看不见 React 的规则
// 若 if (!open) return null 写在 useCallback 上面，关着跑 4 个 hook、点开变 5 个
// React 会抛 Rendered more hooks than during the previous render
// 宿主错误边界把整个槽条目判废，Slot 树里 active: false
// 表现是点了没反应，页面上只留一行 Console，静默程度最高的一种失败
// 这里必须让同一条组件树经历关到开两次渲染，这正是每次新挂载和假 React 都漏掉的一步
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

// 先铺浏览器环境，再 import client.js，它一执行就调 window.__ModuleLoader__.load
const dom = new JSDOM('<!doctype html><html><body><div id="root"></div></body></html>', { pretendToBeVisual: true })
const g = globalThis as unknown as Record<string, unknown>
g.window = dom.window
g.document = dom.window.document
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
g.HTMLElement = dom.window.HTMLElement
g.requestAnimationFrame = dom.window.requestAnimationFrame?.bind(dom.window)
g.IS_REACT_ACT_ENVIRONMENT = true

const React = (await import('react')).default
const { createRoot } = await import('react-dom/client')
const { act } = await import('react')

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
await import('../client.js')
assert.ok(captured, 'client.js 没有调用 window.__ModuleLoader__.load')
const def: Loaded = captured

/** B3：正文从 shell.overlay 弹窗搬到了 sidebar.right.pane.tab */
const TAB_SLOT = 'sidebar.right.pane.tab'
/** v24：主区 View，与「上下文」「编队」同一行 */
const VIEW_SLOT = 'conversation.view'

interface Reg {
  key?: string
  opts: Record<string, any>
  comp: any
}
interface Wiring {
  tabComp: any
  /** v24：主区 View 的组件，纯 props 组件，不是 inject 工厂 */
  viewComp: any
  /** 正文的 inject 面要传 sessionId，签名是 (sessionId, actions) => face */
  face: (sessionId?: string) => Record<string, any>
  /** v24：给主区 View 的 props，sessionId + 数据源，与 face 对称 */
  viewProps: Record<string, any>
  registered: string[]
  localeRegistered: string[]
}

/** 假 ctx：形状与 client.test.ts 一致，收注册 + 假 remote 面 + 记录 locale 注册 */
function wire(viewText: string): Wiring {
  const regs: Reg[] = []
  const localeRegistered: string[] = []
  const ctx: Record<string, any> = {
    get: () => undefined,
    effect: (cb: () => unknown) => {
      cb()
      return () => {}
    },
    locale: {
      register: (ns: string) => {
        localeRegistered.push(ns)
        return () => {}
      },
    },
    remote: {
      workspaceFiles: {
        // 正本形状：RemoteResult 信封 {ok, value}，不是裸页
        read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: viewText } }),
      },
    },
    // 类型注册要调注册表
    sidebarRight: { openTab: () => undefined },
    sidebarRightTabs: { register: () => () => {} },
    slots: {
      inject(key: string, cb: () => unknown) {
        const before = regs.length
        cb()
        for (let i = before; i < regs.length; i++) regs[i].key = key
        return () => {}
      },
      register(opts: Record<string, any>, comp: unknown) {
        regs.push({ opts, comp })
        return () => {}
      },
    },
  }
  def.factory(() => React).apply(ctx)
  const tab = regs.filter((r) => r.key === TAB_SLOT)[0]
  const view = regs.filter((r) => r.key === VIEW_SLOT)[0]
  assert.ok(tab, '缺 tab 正文注册（' + TAB_SLOT + '）')
  assert.ok(view, '缺主区 View 注册（' + VIEW_SLOT + '）')
  return {
    tabComp: tab.comp,
    viewComp: view.comp,
    /**
     * 必须声明数据源 'snapshot'
     * 本文件的假 remote 只提供 view.json，没有年月目录、没有账本
     * 而数据源的默认值是 'ledger' 直读账本，不声明就一个实体都读不到
     * 面板渲染成空态，本文件所有断言都会红，而那不是被测的东西坏了
     * 碰默认值时要先想清谁依赖了旧默认
     * 走的是宿主本来就传的第二个参数 actions，不是我们发明的通道
     */
    face: (sessionId?: string) =>
      withWorkspace((tab.opts.inject as (s?: string, a?: unknown) => Record<string, any>)(sessionId, {
        dataSource: 'snapshot',
      })),
    viewProps: { useProjection, sessionId: 'session-abc', dataSource: 'snapshot' },
    registered: regs.map((r) => r.key || '?'),
    localeRegistered,
  }
}

/**
 * 固定包含两种状态和旧关系字段，不探测工作区或用户快照。
 *
 * 若 sample 只有一个 closed 实体、零个 active
 * 默认 filter === 'active' 时一张卡都不渲染，cards.length === 0
 * 那些 assert.equal(cards.length, actives.length) 变成 0 === 0
 * 过滤生效与过滤完全不做给出同一个数字
 * 同样地 if (cards.length) 那几条断言恒假，从未执行
 * 修法两条：
 * ① 夹具同时给 active 和 closed，这样只显示 active 才有判据
 * ② 把 if (cards.length) 那类守卫式早退删掉，改成无条件断言
 *   早退让没走到和走通了看起来一样，那是假绿最常见的样子
 */
function viewModelText(): { text: string; total: number } {
  const sample = {
    generatedAt: '2026-10-11T12:44:22.928Z',
    entities: [
      {
        id: '20261011-1',
        name: '样本实体-在做',
        // 必须有 active，默认过滤下要看得见卡片
        status: 'active',
        sessionId: 'session-x',
        createdAt: '2026-10-11T10:00:00.000Z',
        lastActiveAt: '2026-10-11T12:00:00.000Z',
        sources: [{ entity: '20261011-0', at: '2026-10-11T11:00:00.000Z', files: ['a.md'] }],
        delivers: [],
        events: [
          { at: '2026-10-11T10:00:00.000Z', type: 'init' },
          { at: '2026-10-11T11:00:00.000Z', type: 'consume', by: '20261011-0', detail: { to: '20261011-1', files: ['a.md'] } },
        ],
      },
      {
        id: '20261011-2',
        name: '样本实体-已了结',
        // 也要有 closed，「已了结」那条过滤才有判据
        status: 'closed',
        sessionId: 'session-y',
        createdAt: '2026-10-11T09:00:00.000Z',
        lastActiveAt: '2026-10-11T09:30:00.000Z',
        sources: [],
        delivers: [],
        events: [{ at: '2026-10-11T09:00:00.000Z', type: 'init' }],
      },
    ],
    edges: [],
    counts: { total: 2, active: 1, closed: 1, edges: 1 },
  }
  return { text: JSON.stringify(sample), total: 2 }
}

/** 宿主 SlotErrorBoundary 的等价物：把子组件的抛错收下来，不抛则条目不会被判废 */
function makeBoundary(errors: unknown[]) {
  return class Boundary extends React.Component {
    state: { error: Error | null } = { error: null }
    static getDerivedStateFromError(error: Error) {
      return { error }
    }
    componentDidCatch(error: Error) {
      errors.push(error)
    }
    render() {
      return this.state.error ? React.createElement('pre', null, 'CRASH') : (this.props as any).children
    }
  }
}

async function flush(ms = 40) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

function withRoot(fn: (root: any, container: HTMLElement) => Promise<void>) {
  return async () => {
    const container = dom.window.document.createElement('div')
    dom.window.document.body.appendChild(container)
    const root = createRoot(container)
    try {
      await fn(root, container)
    } finally {
      await act(async () => {
        root.unmount()
      })
      container.remove()
    }
  }
}

// B3 起：正文是 sidebar.right.pane.tab 的正文组件，不再是 shell.overlay 的弹窗
//
// 弹窗语义 role="dialog"、aria-modal="true"、Escape 关闭、遮罩点击关闭都不再存在
// 它是页面的一列，不是对话框，没有 role="dialog"
// Escape 是关弹窗的语义，tab 由框架的关闭控件关
// 没有遮罩，README 原文：它是页面的一列，不是压在页面上的卡片
// 留着旧断言会逼着我们为了测试而保留弹窗的形状，那就本末倒置了
// 原来那三条测试要防的真实事故仍然要防，只是换了形状：
// hook 数变化导致整个槽条目被判废、点了没反应，现在防的是反复挂载/卸载不许抛
// 点击后不许抛保留，那是点了没反应的现场
// 过滤/卡片/详情这些数据路径断言原样保留，只是选择器不再限定 [role="dialog"]

test('⭐ 反复挂载/卸载不许抛（Rules of Hooks 那类事故的 B3 形状）', withRoot(async (root, container) => {
  // 正文没有关这个状态，tab 开着就是开着，但挂载/卸载更频繁
  // 切 tab、切会话、收起整列、拖去浮窗都会卸载再挂载
  // 要防的是同一条树反复 mount → unmount → mount 不许抛
  // 正文里仍有 useState / useCallback / useEffect，规则同样适用
  const { tabComp, face } = wire(viewModelText().text)
  const errors: unknown[] = []
  const Boundary = makeBoundary(errors)
  const tree = () => React.createElement(Boundary, null, React.createElement(tabComp, face('session-abc')))

  // ① 挂载
  await act(async () => {
    root.render(tree())
  })
  await flush()
  assert.deepEqual(errors, [], '初次挂载不该抛：' + String((errors[0] as Error)?.message))
  assert.match(container.textContent || '', /实体/, '正文该渲染出内容')

  // ② 卸载（切走）
  await act(async () => {
    root.render(React.createElement(Boundary, null, null))
  })
  await flush()
  assert.deepEqual(errors, [], '卸载不该抛')

  // ③ 再挂载（切回来）—— 这条是"切回来重新读快照"的路径
  await act(async () => {
    root.render(tree())
  })
  await flush()
  assert.deepEqual(errors, [], '重新挂载不该抛（切 tab / 切会话都会走这条路）')
  assert.match(container.textContent || '', /实体/, '切回来仍要有内容')
}))

test('⭐ B3 端到端：正文渲染看板 → 卡片 → 详情（含时间线）；且**没有**弹窗语义残留', withRoot(async (root, container) => {
  const model = viewModelText()
  const { tabComp, face, localeRegistered } = wire(model.text)
  assert.deepEqual(localeRegistered, ['sanji-entities'], '文案要走 locale：字典必须注册')

  const errors: unknown[] = []
  const Boundary = makeBoundary(errors)
  await act(async () => {
    root.render(React.createElement(Boundary, null, React.createElement(tabComp, face('session-abc'))))
  })
  await flush(80)
  assert.deepEqual(
    errors,
    [],
    '正文渲染不许抛（这条就是"点了没反应"的现场）：' + String((errors[0] as Error)?.message),
  )

  // 弹窗语义必须一个都不剩，每一条都是这里还是弹窗的证据
  assert.equal(container.querySelector('[role="dialog"]'), null, 'B3 之后不该再有 role="dialog"')
  assert.equal(container.querySelector('[aria-modal="true"]'), null, '不该再有 aria-modal')
  assert.equal(container.querySelector('[role="presentation"]'), null, '不该再有遮罩层')

  // 看板结构 A5/A8：按状态分组的卡片，默认 filter = active 只显示 active 的卡片
  // 若按 [aria-expanded] 猜哪些元素带这个语义属性，判据本身不牢：
  // 裸 [aria-expanded] 会撞上顶栏按钮，靠限定在 [role="dialog"] 内躲开
  // dialog 没了改成排除 aria-haspopup 也会失效
  // 分组标题也成了 button aria-expanded 时，3 张卡的地方会数出 9 个
  // 正解是让卡片自带一个标记 data-sanji-card，见 EntityCard
  // 选择器认这个标记，不再依赖页面上还有谁碰巧带某个 aria 属性
  const parsed = JSON.parse(model.text)
  const actives = parsed.entities.filter((e: { status: string }) => e.status === 'active')
  const cards = Array.from(container.querySelectorAll('[data-sanji-card]'))

  // 先钉住夹具给了判据
  // 若夹具一个 active 都没有，cards.length 恒为 0，下面那条 0 === 0 恒真
  // 把「在做」过滤整个删掉，测试照样绿
  // 现在 fixture 保证两边都有，这条断言就守住夹具不会退化成没有判据
  assert.ok(actives.length > 0, '⚠️ 夹具必须给至少一个 active 实体，否则"只显示在做"没有判据')
  assert.ok(
    parsed.entities.some((e: { status: string }) => e.status !== 'active'),
    '⚠️ 夹具也必须给至少一个非 active 实体，否则"过滤掉了别的"没有判据',
  )
  assert.equal(
    cards.length,
    actives.length,
    '默认（只显示在做）应渲染 ' + actives.length + ' 张卡片；快照共 ' +
      parsed.entities.length + ' 个实体，实际渲染 ' + cards.length,
  )
  assert.match(container.textContent || '', /实体/, '要有统计行')

  // 搜索框 + 过滤按钮 + 排序（A4）
  assert.ok(container.querySelector('input[type="search"]'), '要有搜索框')
  assert.ok(container.querySelectorAll('select').length >= 1, '要有排序选择器')

  // 点第一张卡片展开详情
  // 若这里包着 if (cards.length) 而 cards.length 恒为 0，下面三条断言从未执行过
  // 插一个 assert.fail 进去测试照样绿
  // 要删掉守卫改成无条件执行，没走到和走通了不许看起来一样
  assert.ok(cards.length > 0, '至少要有 1 张卡才谈得上"点卡片看详情"（夹具保证）')
  await act(async () => {
    cards[0].dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()
  assert.deepEqual(errors, [], '展开详情不该抛（入口/决策历史/元数据这条路径）')
  const detail = container.querySelector('[data-sanji-detail]')
  assert.ok(detail, '详情要展开')
  // 退役：只留入口 + 决策历史（+ 底部元数据），旧的来源/去向/消费边/打开文件一个都不许回流
  assert.deepEqual(
    Array.from(detail!.querySelectorAll('[data-sanji-section]')).map((n) => n.getAttribute('data-sanji-section')),
    ['决策历史'],
    '详情唯一的 section 是决策历史',
  )
  assert.ok(detail!.querySelector('[data-sanji-entry]'), '入口指针仍在')
  assert.match(container.textContent || '', /决策历史/, '详情要有事件时间线（A3）')
  // 时间线里也得真出现事件，否则有时间线可能只是个空标题
  assert.match(container.textContent || '', /建立/, '时间线里要有事件（init → 建立）')
  assert.equal(detail!.querySelectorAll('button:not([data-sanji-materials],[data-sanji-plans],[data-sanji-pending])').length, 0, '无可用资料时只允许详情导航按钮')

  // 面板里不许出现解释性文字或内部名词
  // 把删掉的那几处逐条钉住，防止哪天又被好心加回来：
  // 谁给了我什么这类括号解释，来源本来就是谁给了我
  // event_log 是内部字段名
  // 三季人、只画直接上下游是内部黑话与设计说明
  // 由下游账本的 sources 反推是纯实现说明，用户不能因此做任何事
  // 已了结的默认不显示与看得见的筛选控件重复
  const bodyText = container.textContent || ''
  // 这条守卫的覆盖面有限，它只看这一个测试渲染出来的那一屏，看板 + 展开的详情
  // 时间线视图 B7、日历面板、空态那些屏不在这条的射程内
  // 而解释性文字恰恰容易在别的屏上冒出来，比如空态最爱写长句
  // 真要全守得在每个视图各断言一遍，现在没有，这是一处已知的覆盖缺口
  for (const banned of [
    '谁给了我',
    '谁拿走了',
    'event_log',
    '三季人',
    '只画直接上下游',
    '反推',
    '不受筛选影响',
    '受上面的',
    '它是起点',
    '账本快照',
    'workspaceFiles',
    'dataRootDir',
    // 账本里的键名与程序的空值同样不该上屏，如 session_id：null
    'session_id',
    '：null',
    // 引擎新增字段的内部名：认得就摊成人话，不认得才落到兜底分支（alignment.test.ts 逐条判行为）
    'previousFiles',
    'supersedes',
    'changes',
    // 退役的消费关系 UI（第 7 轮）：文本、计数、文件 chip、谱系都不再渲染
    '消费来源',
    '消费去向',
    '消费边',
    '在侧栏打开',
    '交付',
    'a.md',
  ]) {
    assert.ok(
      !bodyText.includes(banned),
      '⚠️ 界面里不许出现「' + banned + '」—— 那是解释性文字或内部名词（第 4 轮用户裁定）。实测正文：' +
        bodyText.slice(0, 400),
    )
  }

  // 不做 Escape 断言，见本节开头的说明
  // Escape 在 tab 形态下不该关任何东西，这条反过来也值得钉住
  await act(async () => {
    dom.window.document.dispatchEvent(new dom.window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  await flush()
  assert.deepEqual(errors, [], 'Escape 不该抛')
  assert.match(container.textContent || '', /实体/, '⚠️ Escape **不该**让正文消失 —— 关 tab 是框架的职责，不是我们的')
}))

test('⭐ 过滤切换：选「已了结」后能看到 closed 的卡片（A5-b 的反面）', withRoot(async (root, container) => {
  const model = viewModelText()
  const { tabComp, face } = wire(model.text)
  const errors: unknown[] = []
  const Boundary = makeBoundary(errors)
  await act(async () => {
    root.render(React.createElement(Boundary, null, React.createElement(tabComp, face('session-abc'))))
  })
  await flush(80)

  const parsed = JSON.parse(model.text)
  const closed = parsed.entities.filter((e: { status: string }) => e.status === 'closed')
  // 若早退写成真快照里可能没有 closed 那这条测试无事可做不算失败
  // 是把没判据和通过了混为一谈
  // 夹具只有一个 closed 实体、零个 active 时
  // cards.length === closed.length 是 1 === 1
  // 过滤生效与过滤完全不做给出同一个数字
  // 把「已了结」的过滤条件整个删掉测试仍然全绿
  // 现在夹具两边都有、早退改成硬断言
  assert.ok(closed.length > 0, '⚠️ 夹具必须给至少一个 closed 实体，否则这条没有判据')
  assert.ok(
    parsed.entities.some((e: { status: string }) => e.status !== 'closed'),
    '⚠️ 也必须给非 closed 的 —— 否则"只看已了结"与"什么都不过滤"结果相同',
  )

  // 找「已了结」那个过滤按钮（按 aria-pressed 组找）
  const group = container.querySelector('[role="group"][aria-label="status filter"]')
  assert.ok(group, '要有状态过滤组')
  const buttons = group!.querySelectorAll('button')
  const closedBtn = Array.from(buttons).find((b) => /已了结|closed/i.test(b.textContent || ''))
  assert.ok(closedBtn, '过滤组里要有「已了结」')
  await act(async () => {
    ;(closedBtn as HTMLButtonElement).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()
  assert.deepEqual(errors, [], '切到「已了结」不该抛')
  // 用卡片的稳定标记，见上面那条测试里关于选择器的说明
  const cards = Array.from(container.querySelectorAll('[data-sanji-card]'))
  assert.equal(cards.length, closed.length, '切到「已了结」后应只显示 closed 的卡片')
  // 关键补强：必须证明 active 那个真的被过滤掉了
  // 否则 closed.length === cards.length 在过滤失效时也成立
  const shownIds = cards.map((x) => x.getAttribute('data-sanji-card'))
  for (const e of parsed.entities) {
    if (e.status === 'closed') continue
    assert.ok(
      !shownIds.includes(e.id),
      '⚠️ 非 closed 的实体 ' + e.id + '（' + e.status + '）不该出现在「已了结」视图里：' + JSON.stringify(shownIds),
    )
  }
}))

// v24：主区 View 宽屏格式与窄栏 tab 共用 EntitiesBody，只换头部

test('⭐⭐ v24→退役：宽屏 View 恰好 3 张实体统计卡，数值取自 model.counts，不再有消费边卡', withRoot(async (root, container) => {
  const model = viewModelText()
  const parsed = JSON.parse(model.text)
  const { viewComp, viewProps } = wire(model.text)
  const errors: unknown[] = []
  const Boundary = makeBoundary(errors)

  await act(async () => {
    root.render(React.createElement(Boundary, null, React.createElement(viewComp, viewProps)))
  })
  await flush(80)
  assert.deepEqual(errors, [], '宽屏 View 渲染不许抛：' + String((errors[0] as Error)?.message))

  assert.ok(container.querySelector('[data-sanji-view="wide"]'), '根元素要标出宽屏 View')

  const cards = Array.from(container.querySelectorAll('[data-sanji-stat]'))
  assert.equal(cards.length, 3, '宽屏头部必须恰好 3 张统计卡，实际 ' + cards.length)
  const keys = cards.map((c) => c.getAttribute('data-sanji-stat')).sort()
  assert.deepEqual(keys, ['active', 'closed', 'total'])
  assert.equal(container.querySelector('[data-sanji-stat="edges"]'), null, '消费边计数不许再显示')
  // 旧快照的 counts 还带 edges；不要据此说它被归一化成了别的数，也不能有卡片显示「消费边」
  assert.ok(!(container.textContent || '').includes('消费边'), '统计区不许出现消费边')

  // 值必须逐一对上 model.counts，只数 3 张卡是假绿，数字全 0 也能过
  for (const key of ['total', 'active', 'closed'] as const) {
    const el = container.querySelector('[data-sanji-stat="' + key + '"]')!
    assert.equal(
      el.getAttribute('data-sanji-stat-value'),
      String((parsed.counts || {})[key]),
      key + ' 的数值必须来自 model.counts，不许自己编',
    )
  }
  // 两屏切换、搜索、卡片仍在 —— 宽屏只是换壳，不是新功能
  assert.ok(container.querySelector('[data-sanji-screens]'), '两屏切换仍在')
  assert.ok(container.querySelector('input[type="search"]'), '搜索仍在')
  assert.ok(container.querySelector('[data-sanji-card]'), '实体卡片仍在')
}))

test('⭐⭐ v24→退役：窄栏 tab 没有统计卡，单行摘要只保留实体计数与时间（不再有消费边）', withRoot(async (root, container) => {
  const model = viewModelText()
  const { tabComp, face } = wire(model.text)
  const errors: unknown[] = []
  const Boundary = makeBoundary(errors)

  await act(async () => {
    root.render(React.createElement(Boundary, null, React.createElement(tabComp, face('session-abc'))))
  })
  await flush(80)
  assert.deepEqual(errors, [], '窄栏 tab 渲染不许抛：' + String((errors[0] as Error)?.message))

  assert.equal(container.querySelector('[data-sanji-view="wide"]'), null, '窄栏不该有宽屏标记')
  assert.equal(container.querySelectorAll('[data-sanji-stat]').length, 0, '窄栏不该出现统计卡')
  // 单行摘要：N 个实体（在做 … / 已了结 …）· <时间>；消费边已退役
  const parsed = JSON.parse(model.text)
  const text = container.textContent || ''
  assert.match(text, /个实体/, '窄栏的单行摘要必须原样保留')
  assert.ok(
    text.includes(parsed.counts.total + ' 个实体（在做 ' + parsed.counts.active + ' / 已了结 ' + parsed.counts.closed + '）'),
    '三项实体计数仍要与 model.counts 一致：' + text.slice(0, 160),
  )
  assert.ok(!text.includes('消费边'), '摘要里不许再有消费边数：' + text.slice(0, 160))
  assert.ok(!/·\s*·/.test(text), '去掉消费边后摘要不许留下空的「· ·」占位：' + text.slice(0, 160))
  assert.ok(/\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(text), '摘要时间戳仍在')
  assert.ok(container.querySelector('[data-sanji-card]'), '窄栏的实体卡片仍在')
}))

/** 给 tabComp 传一个自定义 readView，绕开 wire 的假 remote，精确控制 skipped */
function faceWith(viewText: string, skipped: number) {
  const { tabComp, face } = wire(viewText)
  const base = face('session-abc')
  return {
    tabComp,
    face: {
      ...base,
      readView: async () => ({
        model: JSON.parse(viewText),
        dataRoot: '.sanji',
        skipped,
        source: 'snapshot',
      }),
    },
  }
}

test('⭐⭐ skipped 常驻：有健康实体 + 坏账本时也要说「少了几个」', withRoot(async (root, container) => {
  const text = viewModelText().text
  const { tabComp, face } = faceWith(text, 3)
  await act(async () => {
    root.render(React.createElement(tabComp, face))
  })
  await flush(80)
  const badge = container.querySelector('[data-sanji-skipped]')
  assert.ok(badge, '有坏账本时必须常驻显示，不能只在空态说')
  assert.equal(badge!.getAttribute('data-sanji-skipped'), '3')
  assert.ok(container.querySelector('[data-sanji-card]'), '健康实体仍要照常显示')
  // 反向：skipped=0 时不许冒出这一行（另起一个容器，别动 withRoot 管的 root）
  const clean = faceWith(text, 0)
  const holder2 = dom.window.document.createElement('div')
  dom.window.document.body.appendChild(holder2)
  const root2 = createRoot(holder2)
  await act(async () => { root2.render(React.createElement(clean.tabComp, clean.face)) })
  await flush(80)
  assert.equal(holder2.querySelector('[data-sanji-skipped]'), null, '没有坏账本时不该多一行')
  await act(async () => { root2.unmount() })
  holder2.remove()
}))

test('⭐ 名称被 ellipsis 截断时仍可悬停看全（卡片 / 详情两处；旧文件 chip 已退役）', withRoot(async (root, container) => {
  const longName = '这是一个非常长的实体名称用来触发省略号截断'
  const longEntry = 'docs/这是一个很长很长的入口文件路径用来触发省略号截断--20261011.md'
  const legacyFile = '一份很长的交付文件名--20261011.md'
  const model = {
    generatedAt: '2026-10-11T12:44:22.928Z',
    entities: [{
      id: '20261011-1', name: longName, status: 'active', entry: longEntry,
      createdAt: '2026-10-11T10:00:00.000Z', lastActiveAt: '2026-10-11T12:00:00.000Z',
      // 旧快照里的关系文件不再渲染，长名 title 的第三处（文件 chip）随之退役
      sources: [{ entity: '20261011-0', at: '2026-10-11T11:00:00.000Z', files: [legacyFile] }],
      delivers: [], eventCounts: { init: 1 },
      events: [{ at: '2026-10-11T10:00:00.000Z', type: 'init' }],
    }],
    edges: [], counts: { total: 1, active: 1, closed: 0, edges: 0 },
  }
  const { tabComp, face } = faceWith(JSON.stringify(model), 0)
  await act(async () => { root.render(React.createElement(tabComp, face)) })
  await flush(80)
  // ① 卡片名：带 ellipsis 的那个 span 必须有 title，且 title 就是名字本身
  const cardNamed = Array.from(container.querySelectorAll('[data-sanji-card] span'))
    .filter((el) => (el.getAttribute('style') || '').includes('text-overflow'))
  assert.ok(cardNamed.length > 0, '要渲染出带省略号的卡片名')
  for (const el of cardNamed) {
    assert.equal(el.getAttribute('title'), longName, '卡片名 title 必须是全名')
  }
  // ② 卡片入口路径：有值才占一行，同样可悬停看全
  const cardEntry = container.querySelector('[data-sanji-card-entry="20261011-1"] code')!
  assert.ok(cardEntry, '有入口的卡片要显示入口路径')
  assert.equal(cardEntry.getAttribute('title'), longEntry, '卡片入口路径 title 必须是完整路径')
  // 点开卡片 ⇒ 详情
  const card = container.querySelector('[data-sanji-card]') as HTMLElement
  assert.ok(card, '要渲染出卡片')
  await act(async () => { card.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush(80)
  // ③ 详情名：fontSize 16 的那个 span（实体名）
  const detailNamed = Array.from(container.querySelectorAll('span'))
    .filter((el) => (el.getAttribute('style') || '').includes('font-size: 16px'))
  assert.ok(detailNamed.length > 0, '详情里要有 16px 的实体名')
  for (const el of detailNamed) {
    assert.equal(el.getAttribute('title'), longName, '详情名 title 必须是全名')
  }
  // ④ 详情入口路径：悬停看全（之前这里检的是来源里的文件 chip，已随消费 UI 退役）
  const detEntry = container.querySelector('[data-sanji-detail] [data-sanji-entry="20261011-1"] code')!
  assert.ok(detEntry, '详情要显示入口路径')
  assert.equal(detEntry.getAttribute('title'), longEntry, '详情入口路径 title 必须是完整路径')
  // 反向：旧关系文件名不上屏，也不再有 break-all 的文件 chip
  assert.ok(!(container.textContent || '').includes(legacyFile), '旧 sources 里的文件名不许上屏')
  assert.equal(
    Array.from(container.querySelectorAll('code')).filter((el) => (el.getAttribute('style') || '').includes('break-all')).length,
    0,
    '文件 chip 已退役，面板里不该再有 break-all 的 code',
  )
}))

test('⭐⭐ 时间是本地时区但仍保留定宽 HH:MM:SS（features.test.ts 的倒序判据不许被削）', withRoot(async (root, container) => {
  // 用带显式偏移的 ISO 串，让 UTC 时区的 CI 里 UTC 小时也必然不同于本地小时
  // 12:00:00+08:00 的 UTC 是 04:00，本地化后必然不是 04 点那一串
  const iso = '2026-10-11T12:00:00+08:00'
  const model = {
    generatedAt: iso,
    entities: [{
      id: '20261011-1', name: '时区样本', status: 'active',
      createdAt: iso, lastActiveAt: iso,
      sources: [], delivers: [], eventCounts: {}, events: [],
    }],
    edges: [], counts: { total: 1, active: 1, closed: 0, edges: 0 },
  }
  const text = JSON.stringify(model)
  const { tabComp, face } = faceWith(text, 0)
  await act(async () => { root.render(React.createElement(tabComp, face)) })
  await flush(80)
  // 定宽格式本身就是判据：features.test.ts 靠它的字典序判同一天内倒序
  const stamps = Array.from(container.querySelectorAll('span')).map((s) => s.textContent || '')
    .filter((s) => /\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(s))
  const utcHH = new Date(iso).toISOString().slice(11, 13)
  const localHH = String(new Date(iso).getHours()).padStart(2, '0')
  assert.ok(stamps.length > 0, '定宽时刻列仍要存在（否则别的判据会失去判别力）')
  assert.notEqual(localHH, utcHH, '前提：这个偏移必须让本地小时不同于 UTC 小时，否则断言会退化成恒真')
  assert.ok(
    stamps.some((s) => s.includes(' ' + localHH + ':')),
    '时间要是本地时区（' + localHH + '），不是 UTC 原文（' + utcHH + '）',
  )
}))

test('⭐⭐ Timeline 超长时渲染层收起：数据全量不变，默认只铺 20 行 + 展开按钮', withRoot(async (root, container) => {
  // 25 条 note 超过 TIMELINE_VISIBLE=20，且都是非-consume，全进决策历史
  const events = []
  for (let i = 0; i < 25; i++) {
    events.push({ at: '2026-10-11T12:00:' + String(i).padStart(2, '0') + '.000Z', type: 'note', detail: { kind: 'decision', text: '第 ' + i + ' 条' } })
  }
  const model = {
    generatedAt: '2026-10-11T12:44:22.928Z',
    entities: [{
      id: '20261011-1', name: '长历史实体', status: 'active',
      createdAt: '2026-10-11T10:00:00.000Z', lastActiveAt: '2026-10-11T12:00:24.000Z',
      eventCounts: { note: 25 }, events, sources: [], delivers: [],
    }],
    edges: [], counts: { total: 1, active: 1, closed: 0, edges: 0 },
  }
  const text = JSON.stringify(model)
  const { tabComp, face } = faceWith(text, 0)
  await act(async () => { root.render(React.createElement(tabComp, face)) })
  await flush(80)
  // 点开卡片，详情含 Timeline
  const card = container.querySelector('[data-sanji-card]') as HTMLElement
  assert.ok(card, '要渲染出卡片')
  await act(async () => { card.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush(80)
  const btn = Array.from(container.querySelectorAll('button')).find((b) => /展开全部/.test(b.textContent || ''))
  assert.ok(btn, '超过 20 条时要有「展开全部」按钮')
  assert.match(btn!.textContent || '', /还有 5 条/, '按钮要说清被收起多少条')
  // 数据源仍是 25 条：标题计数与按钮的 5 相加要等于它，而不是渲染行数 20
  assert.match(container.textContent || '', /25/, '详情标题仍报决策集合的全量条数')
  // 收起时渲染层只铺 20 行，直接数第 N 条，最早那 5 条还没上屏
  const body = container.textContent || ''
  const rendered = Array.from({ length: 25 }, (_, i) => i).filter((i) => body.includes('第 ' + i + ' 条'))
  assert.equal(rendered.length, 20, '收起时只渲染 20 行，不是 25 行')
  assert.ok(!body.includes('第 0 条'), '最早那条在收起状态不该上屏')
  assert.ok(body.includes('第 24 条'), '最近那条要在收起状态就上屏')
  // 展开后按钮消失、25 条都在
  await act(async () => { btn!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true })) })
  await flush(80)
  assert.equal(Array.from(container.querySelectorAll('button')).filter((b) => /展开全部/.test(b.textContent || '')).length, 0, '展开后按钮要消失')
  assert.match(container.textContent || '', /第 0 条/, '展开后最早那条也在（数据层全量没被动过）')
  assert.match(container.textContent || '', /第 24 条/, '展开后最近那条仍在')
}))

test('旧目录按钮可切换并返回默认清单', withRoot(async (root, container) => {
  const {tabComp, face} = faceWith(viewModelText().text, 0)
  const calls: unknown[] = []
  const readView = async (mode?: string) => {
    calls.push(mode)
    return face.readView()
  }
  await act(async () => { root.render(React.createElement(tabComp, { ...face, readView })) })
  await flush()
  for (const label of [/旧目录|Old folders/, /返回现行|Back to current/]) {
    const button = Array.from(container.querySelectorAll('button')).find(b => label.test(b.textContent || ''))
    assert.ok(button)
    await act(async () => { button.click() })
    await flush()
  }
  assert.deepEqual(calls, [undefined, 'named', undefined])
}))

async function renderDiscovery(root: any, entities: Record<string, any>[], skipped = 0) {
  const snapshot = { entities, counts: { total: entities.length, active: entities.filter(e => e.status === 'active').length, closed: entities.filter(e => e.status === 'closed').length } }
  const { tabComp, face } = faceWith(JSON.stringify(snapshot), skipped)
  await act(async () => { root.render(React.createElement(tabComp, face)) })
  await flush()
}

async function queryEntities(input: HTMLInputElement, value: string) {
  const setter = Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value')!.set!
  await act(async () => {
    setter.call(input, value)
    input.dispatchEvent(new dom.window.Event('input', { bubbles: true }))
  })
}

const survey = {
  id: '20261103-1', name: '图集校对', status: 'active', project: 'Demo Studio', scope: '主题配色覆盖', entry: 'docs/palette.md',
  events: [{ type: 'mark', detail: { changes: { project: { from: null, to: 'Demo Studio' }, scope: { from: '配色', to: '主题配色覆盖' } }, reason: '正文独有词' } }],
}

test('实体定位：名称、ID、项目、维护范围、入口均可查，不查事件正文；公告给出命中数', withRoot(async (root, container) => {
  await renderDiscovery(root, [survey, { id: '20261001-1', name: '旧图录', status: 'closed', project: survey.project }])
  const input = container.querySelector<HTMLInputElement>('input[type="search"]')!
  const cards = () => Array.from(container.querySelectorAll('[data-sanji-card]'), b => b.getAttribute('data-sanji-card'))
  for (const term of ['图集', '20261103', '  DEMO sTuDio ', 'Demo   Studio', '配色覆', 'PALETTE.md']) {
    await queryEntities(input, term)
    assert.deepEqual(cards(), [survey.id], term)
  }
  const description = container.ownerDocument.getElementById(input.getAttribute('aria-describedby') || '')?.textContent || ''
  assert.match(description, /现行/, '输入后占位消失，仍须看得见当前查询的是哪个目录')
  assert.match(description, /名称.*ID.*项目.*维护范围.*入口/)
  assert.match(description, /不搜.*正文/)
  assert.match(input.getAttribute('aria-label') || '', /现行/)
  assert.match(container.querySelector('[role="status"]')?.textContent || '', /1 个实体/)
  await queryEntities(input, '正文独有词')
  assert.deepEqual(cards(), [])
  assert.match(container.textContent || '', /没有符合条件的实体/)
  await act(async () => { container.querySelector<HTMLButtonElement>('[data-sanji-screen="timeline"]')!.click() })
  assert.doesNotMatch(container.textContent || '', /还没有任何事件/)
  assert.match(container.textContent || '', /没有符合条件的实体/)
  const oldFolders = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '旧目录')!
  await act(async () => { oldFolders.click() })
  await flush()
  const oldInput = container.querySelector<HTMLInputElement>('input[type="search"]')!
  assert.match(oldInput.getAttribute('aria-label') || '', /旧目录/)
  await queryEntities(oldInput, 'Demo Studio')
  assert.match(container.ownerDocument.getElementById(oldInput.getAttribute('aria-describedby') || '')?.textContent || '', /旧目录/)
  assert.deepEqual(cards().sort(), ['20261001-1', survey.id], '旧目录默认不限状态')
}))

test('实体定位：跨日期命中直接可见；清空后恢复手动折叠，并把焦点还给搜索框', withRoot(async (root, container) => {
  const old = { id: '20260901-3', name: '图集归档', status: 'active' }
  await renderDiscovery(root, [survey, old])
  await act(async () => { container.querySelector<HTMLInputElement>('[data-sanji-by-date]')!.click() })
  const latest = Array.from(container.querySelectorAll<HTMLButtonElement>('button[aria-expanded]')).find(b => b.textContent?.includes('2026-11'))!
  await act(async () => { latest.click() })
  assert.equal(container.querySelector('[data-sanji-card]'), null)
  const input = container.querySelector<HTMLInputElement>('input[type="search"]')!
  await queryEntities(input, '图集')
  assert.deepEqual(Array.from(container.querySelectorAll('[data-sanji-card]'), b => b.getAttribute('data-sanji-card')).sort(), [old.id, survey.id])
  const clear = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '清空搜索')!
  await act(async () => { clear.focus(); clear.click() })
  assert.equal(input.value, '')
  assert.equal(container.ownerDocument.activeElement, input)
  assert.equal(container.querySelector('[data-sanji-card]'), null)
  assert.equal(container.querySelector('button[aria-expanded]')!.getAttribute('aria-expanded'), 'false')
}))

test('实体定位：卡片可辨识项目、维护范围、状态和入口，更新事件有相同字段名', withRoot(async (root, container) => {
  await renderDiscovery(root, [survey, { id: '20261103-2', name: '只记名称', status: 'active' }])
  const card = container.querySelector<HTMLButtonElement>(`[data-sanji-card="${survey.id}"]`)!
  assert.match(card.textContent || '', /项目.*Demo Studio/)
  assert.match(card.textContent || '', /维护范围.*主题配色覆盖/)
  assert.match(card.textContent || '', /在做/)
  assert.match(card.textContent || '', /palette[.]md/)
  assert.doesNotMatch(container.querySelector('[data-sanji-card="20261103-2"]')?.textContent || '', /项目|维护范围|未指定|undefined/)
  await act(async () => { card.click() })
  const details = container.querySelector('[data-sanji-detail]')?.textContent || ''
  assert.match(details, /项目：.*未指定.* → Demo Studio/)
  assert.match(details, /维护范围：配色 → 主题配色覆盖/)
}))

test('实体定位：仅有已了结时可从筛选无匹配恢复，真空库不提示清除筛选', withRoot(async (root, container) => {
  await renderDiscovery(root, [{ ...survey, status: 'closed' }])
  assert.match(container.textContent || '', /没有符合条件的实体/)
  const reset = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '清除筛选')
  assert.ok(reset, '要提供一步恢复')
  await act(async () => { reset.click() })
  assert.ok(container.querySelector(`[data-sanji-card="${survey.id}"]`))
  await act(async () => { root.render(null) })
  await renderDiscovery(root, [])
  assert.match(container.textContent || '', /暂无实体/)
  assert.doesNotMatch(container.textContent || '', /没有符合条件的实体|清除筛选/)
  await act(async () => { root.render(null) })
  await renderDiscovery(root, [], 2)
  assert.doesNotMatch(container.textContent || '', /暂无实体|清除筛选/)
  assert.match(container.textContent || '', /读取不完整：有 2 处目录或账本未能完整读取/)
}))
