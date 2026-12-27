import { withWorkspace } from './workspace.ts'
// tests/defects.test.ts —— P-1 / P-2 / B11-4b 三条缺陷的回归测试
//
// 若往 render.test.ts 里加这些断言，它的兜底夹具在修这三条之前也是全绿的
// 那个夹具只有 1 个 closed 实体：默认 filter = active 时一张卡都不渲染
// P-1 的卡片路径走不到，点不到卡片详情不展开，P-2 的时间线走不到
// 只有 1 个组时组顺序无从谈起，B11-4b 没被覆盖
// 本文件的夹具故意造出多个月年组 + 多个日组 + consume 事件 + active 实体
// 让三条缺陷各自有一条会红的断言
// 每条断言都用把它改坏就会红当验收标准
// 对当前 client.js 逐条做定点变异，把该条对应的实现改坏，看它是否唯一地红
// 夹具必须让两种顺序必然冲突，09 月的实体名字排最前
// 若名字序与日期序同向，那条断言在坏代码下也绿，是假绿
import { after, test } from 'node:test'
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

interface Reg {
  key?: string
  opts: Record<string, any>
  comp: any
}

function wire(viewText: string) {
  const regs: Reg[] = []
  const ctx: Record<string, any> = {
    get: () => undefined,
    effect: (cb: () => unknown) => {
      cb()
      return () => {}
    },
    locale: { register: () => () => {} },
    remote: {
      workspaceFiles: {
        // 正本形状：RemoteResult 信封 {ok, value}，不是裸页
        read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: viewText } }),
      },
    },
    // 类型注册要调注册表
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
  assert.ok(tab, '缺 tab 正文注册（' + TAB_SLOT + '）')
  return {
    tabComp: tab.comp,
    /**
     * 必须声明数据源 'snapshot'
     * 本文件的假 remote 只有 view.json，而默认数据源是 'ledger' 直读账本
     * 不声明就读不到任何实体，面板空态，12 条断言全部变红
     * 而那不是被测的三条缺陷坏了，走宿主本来就传的 actions 参数
     */
    face: (sessionId?: string) =>
      withWorkspace((tab.opts.inject as (s?: string, a?: unknown) => Record<string, any>)(sessionId, {
        dataSource: 'snapshot',
      })),
  }
}

/**
 * 夹具：故意造成三条缺陷各自可判的形状
 *
 * | 造了什么 | 为了判哪条 |
 * |---|---|
 * | 2 个年月组（2026-10 / 2026-09）、3 个日组 | B11-4b 组顺序 |
 * | 2026-09 那个实体的名字排在最前，2026-10 的排在后面 | B11-4b，sort: name 下组顺序会乱 |
 * | status: 'active' 的实体 | P-1，卡片要渲染出来才看得到 chip |
 * | consume / mark 事件带 detail | P-2，时间线要走到 |
 *
 * 若 2026-09 的实体名字序与日期序恰好同向，切到按名字排序根本不改变组顺序
 * 那条断言在坏代码下也绿，证明不了任何事
 * 现在把名字故意反着起，09 的叫 aaa-*，让两种顺序必然冲突
 */
const FIXTURE = {
  generatedAt: '2026-10-13T12:00:00.000Z',
  entities: [
    {
      id: '20261013-1',
      name: 'mmm-最新',
      status: 'active',
      sessionId: null,
      createdAt: '2026-10-13T01:00:00.000Z',
      lastActiveAt: '2026-10-13T02:00:00.000Z',
      sources: [{ entity: '20261002-1', at: '2026-10-13T01:30:00.000Z', files: ['x.md'] }],
      delivers: [],
      events: [
        { at: '2026-10-13T01:00:00.000Z', type: 'init' },
        // 这条 to 等于自己，面板应略过它，consume 写在下游自己的账本里零信息
        { at: '2026-10-13T01:30:00.000Z', type: 'consume', by: '20261002-1', detail: { to: '20261013-1', files: ['x.md'] } },
      ],
    },
    {
      id: '20261002-1',
      name: 'nnn-居中',
      status: 'active',
      sessionId: null,
      createdAt: '2026-10-02T01:00:00.000Z',
      lastActiveAt: '2026-10-02T02:00:00.000Z',
      sources: [],
      delivers: [{ entity: '20261013-1', at: '2026-10-13T01:30:00.000Z', files: ['x.md'] }],
      events: [{ at: '2026-10-02T01:00:00.000Z', type: 'init' }],
    },
    {
      // 名字排最前、日期却最老，名字序与日期序必然冲突，这条是判 B11-4b 的关键
      id: '20260901-1',
      name: 'aaa-最早',
      status: 'active',
      sessionId: null,
      createdAt: '2026-09-01T01:00:00.000Z',
      lastActiveAt: '2026-09-01T02:00:00.000Z',
      sources: [],
      delivers: [],
      events: [{ at: '2026-09-01T01:00:00.000Z', type: 'init' }],
    },
    // 同一天两个实体 ⇒ 保证日组有内容、且组内排序可判
    {
      id: '20261013-2',
      name: 'zzz-同日的另一个',
      status: 'closed',
      sessionId: null,
      createdAt: '2026-10-13T03:00:00.000Z',
      lastActiveAt: '2026-10-13T03:00:00.000Z',
      sources: [],
      delivers: [],
      events: [
        { at: '2026-10-13T03:00:00.000Z', type: 'init' },
        // mark 的 detail：P-2 要把它摊成人话，写成裸 JSON 就错
        { at: '2026-10-13T04:00:00.000Z', type: 'mark', detail: { status: 'closed', reason: '做完了' } },
      ],
    },
  ],
  edges: [{ from: '20261002-1', to: '20261013-1', at: '2026-10-13T01:30:00.000Z', files: ['x.md'] }],
  counts: { total: 4, active: 3, closed: 1, edges: 1 },
}

async function flush(ms = 40) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

/**
 * 挂载正文，也就是 tab 正文
 * 正文就是 tab，宿主只在 tab 打开时渲染它，直接挂载正文即可
 * 点顶栏开 tab 那条链路由 client.test.ts 的 openTab 断言 + render.test.ts
 * 的失败提示断言各自覆盖，本文件关心的是正文里的三条缺陷，与怎么打开的无关
 */
async function openPanel(viewText: string, sessionId = 'session-abc') {
  const container = dom.window.document.createElement('div')
  dom.window.document.body.appendChild(container)
  const root = createRoot(container)
  after(async () => { await act(async () => root.unmount()) })
  const { tabComp, face } = wire(viewText)
  const errors: unknown[] = []
  class Boundary extends React.Component {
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
  await act(async () => {
    root.render(React.createElement(Boundary, null, React.createElement(tabComp, face(sessionId))))
  })
  await flush(80)
  return { container, errors, root }
}

const text = (el: Element | Document | null) => (el ? el.textContent || '' : '')

/** 切到「全部」过滤，closed 默认不显示，要判 closed 的卡必须先切 */
async function showAll(container: Element) {
  const group = container.querySelector('[role="group"][aria-label="status filter"]')!
  const allBtn = Array.from(group.querySelectorAll('button')).find((b) => /全部/.test(text(b)))!
  await act(async () => {
    ;(allBtn as HTMLButtonElement).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()
}

async function groupByDate(container: Element) {
  const toggle = container.querySelector<HTMLInputElement>('[data-sanji-by-date]')
  assert.ok(toggle)
  await act(async () => { toggle.click() })
}

/** 切换到某个排序 */
async function setSort(container: Element, value: string) {
  const select = container.querySelector('select[aria-label="sort"]') as HTMLSelectElement
  assert.ok(select, '要有排序选择器')
  await act(async () => {
    select.value = value
    select.dispatchEvent(new dom.window.Event('change', { bubbles: true }))
  })
  await flush()
}

/**
 * 把两级分组全部展开
 * 折叠的默认只展开最新一组，而本文件好几条断言要数所有组的顺序
 * 在默认态下只能看到第一组
 * 这些测试必须先展开，否则量到的不是排序对不对，而是折叠生效了
 * 展开是逐层的：点开年月组之后它里面的日组才出现在 DOM 里
 * 必须循环点到没有可点的为止，一次点不完
 */
async function expandAll(container: Element) {
  for (let pass = 0; pass < 12; pass++) {
    const shut = Array.from(container.querySelectorAll('[aria-expanded="false"]')).filter(
      (el) => !el.hasAttribute('data-sanji-card'),
    )
    if (!shut.length) return
    for (const el of shut) {
      await act(async () => {
        ;(el as HTMLElement).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
      })
    }
    await flush()
  }
  assert.fail('expandAll 点了 12 轮还有收起的组 —— 可能是自增的死循环')
}

/**
 * 从 DOM 里抽年月组标题的顺序
 * 不能用 textContent 上的正则配空白：组标题是两个相邻的 span 中间没有空白字符
 * 2026-10 加 3 个会拼成 2026-103 个
 * 若正则要求 \s+ 会一个都没匹配上，断言拿到空数组
 * 改成按结构找：标题元素恰好有 3 个元素子节点，三角 + 组名 + 计数
 * 且文本以 <YYYY-MM><N> 个收尾
 * 标题是 button aria-expanded 整行可点开合，所以按 [aria-expanded] 找
 * 再加一层 [data-sanji-card] 排除，卡片也带 aria-expanded 但文本不是这个形状
 */
function ymOrder(container: Element): string[] {
  const out: string[] = []
  for (const el of Array.from(container.querySelectorAll('[aria-expanded]'))) {
    if (el.hasAttribute('data-sanji-card')) continue
    const m = /(\d{4}-\d{2})(\d+) 个$/.exec(el.textContent || '')
    if (m && el.children.length === 3) out.push(m[1])
  }
  return out
}

/**
 * 抽日分组标题的顺序，标题是 button aria-expanded，两个子节点：三角 + 日期
 */
function dayOrder(container: Element): string[] {
  const out: string[] = []
  for (const el of Array.from(container.querySelectorAll('[aria-expanded]'))) {
    if (el.hasAttribute('data-sanji-card')) continue
    if (el.children.length !== 3) continue
    const m = /(\d{4}-\d{2}-\d{2})/.exec(el.textContent || '')
    if (m) out.push(m[1])
  }
  return out
}

// P-1：状态 chip 必须走翻译

test('P-1 状态 chip 走翻译（修前：卡片上恒为英文 active / closed）', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛：' + String((errors[0] as Error)?.message))

  // 默认只展开最新一组，要先展开才数得到全部卡片
  // 否则量到的是折叠生效了，不是 chip 翻译对不对
  await expandAll(container)

  const dialog = container!
  const cards = dialog.querySelectorAll('[data-sanji-card]')
  assert.equal(cards.length, 3, '默认（只显示在做）应有 3 张卡；夹具共 4 个实体、1 个 closed')

  // 若 statusChip 里硬编码状态，卡片右上角会出现裸 active
  const joined = text(dialog)
  assert.ok(!/\bactive\b/.test(joined), '卡片上不许再出现裸英文 active —— 实际：' + joined.slice(0, 300))
  assert.ok(!/\bclosed\b/.test(joined), '卡片上不许再出现裸英文 closed')

  // 与工具条同一套词
  assert.match(joined, /在做/, '卡片上要显示「在做」（字典 stat.active）')

  // 每一张卡自己都要有 chip 文字，不是只有工具条有
  for (const c of Array.from(cards)) {
    assert.match(text(c), /在做/, '每张在做状态的卡都要有中文 chip：' + text(c))
  }
})

test('P-1 反面：未知状态退化为原值，不吞不猜（账本可能被手改）', async () => {
  const weird = JSON.parse(JSON.stringify(FIXTURE))
  weird.entities[0].status = 'paused' // 引擎不会写这个值，手改出来的
  weird.counts.active = 2
  const { container, errors } = await openPanel(JSON.stringify(weird))
  assert.deepEqual(errors, [], '未知状态也不许抛')
  // 工具条的 filter=active 按 status==='active' 判，这张卡默认不出现，用「全部」再验
  await showAll(container)
  assert.match(
    text(container),
    /paused/,
    '未知状态要原样显示出来（不许静默丢）',
  )
})

// P-2：决策历史不许打印裸 JSON

// consume 与消费来源是同一份事实，24 个演示实体里两者 24/24 完全一致
// 它被移出决策历史后，原先那条断言失去了对象
// 这条测试真正要守的是别把内部 JSON 直接抖到屏幕上
// 判据在仍然会显示的事件上守，这里是 init
// 并且反向钉住 consume 不再出现在决策历史里
// 否则没有裸 JSON 可以靠整块不渲染来作弊
test('P-2 决策历史摊成人话（修前：JSON.stringify(ev.detail) 原样上屏）', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')

  const dialog = container!
  const cards = dialog.querySelectorAll('[data-sanji-card]')

  // 点「mmm-最新」那张（它有 init + consume）
  const target = Array.from(cards).find((c) => /mmm-最新/.test(text(c)))!
  assert.ok(target, '夹具里应有 mmm-最新 这张卡')
  await act(async () => {
    ;(target as HTMLButtonElement).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()

  const detail = text(container)
  assert.match(detail, /决策历史/, '详情要展开')

  // 若 detail 直接原样上屏，会出现 {"to":"20261013-1","files":["x.md"]}
  assert.ok(!/\{"to"/.test(detail), '不许把 detail 的原始 JSON 上屏：' + detail.slice(0, 400))
  assert.ok(!/JSON/.test(detail), '不许出现 JSON 字面量')
  assert.ok(!/\{"files"/.test(detail), '也不许把 files 的原始数组上屏')

  // 事件名要人话，写成裸 init 就是错的，这条与 consume 无关
  assert.match(detail, /建立/, '事件名要显示「建立」（ev.init）')

  // 反向判据：consume 不再出现在决策历史里
  // 拿它当判据，是为了让摊人话这条不能靠整块不渲染来通过
  assert.ok(
    !/交付/.test(detail),
    '⚠️ `consume` 事件不该再出现在决策历史里（它与「消费来源」是同一份事实）：' + detail.slice(0, 400),
  )
})

// mark 仍然在决策历史里显示，且同样是 detail JSON
test('P-2 决策历史：`mark` 事件的人话与裸 JSON 守卫在同一屏上都成立', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await showAll(container)

  const cards = container!.querySelectorAll('[data-sanji-card]')
  const target = Array.from(cards).find((c) => /mmm-最新/.test(text(c)))!
  await act(async () => {
    ;(target as HTMLButtonElement).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()

  const detail = text(container)
  // 本体：这一屏不许有裸 JSON，每一类事件的 detail 都不许
  assert.ok(!/\{"to"/.test(detail), '不许裸 JSON（to）：' + detail.slice(0, 400))
  assert.ok(!/\{"files"/.test(detail), '不许裸 JSON（files）')
  assert.ok(!/\{"status"/.test(detail), '不许裸 JSON（status）')
  // consume 已移出决策历史，见上一条
  assert.ok(!/交付/.test(detail), '`consume` 不该出现在决策历史里')
})

test('P-2 mark 事件：状态与理由都要人话（修前同样是裸 JSON）', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await showAll(container)

  const cards = container!.querySelectorAll('[data-sanji-card]')
  const target = Array.from(cards).find((c) => /zzz-同日的另一个/.test(text(c)))!
  await act(async () => {
    ;(target as HTMLButtonElement).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()

  const detail = text(container)
  assert.ok(!/\{"status"/.test(detail), 'mark 的 detail 也不许裸 JSON：' + detail.slice(0, 400))
  assert.match(detail, /更新/, 'mark 要显示「更新」（ev.update）—— sanji_update 的名称/入口/状态三类变更都走 mark 事件')
  assert.match(detail, /状态：已了结/, 'mark 的 status 要摊成人话，且与 chip 同一套词')
  assert.match(detail, /理由：做完了/, 'mark 的 reason 要摊出来')
})

// 注入位置建在 init 上
// 若往 events[1] 那条 consume 的 detail 里加字段，那条路径不再渲染
// 测试会红，而红的不是静默丢数据，是这个字段压根不再属于这一屏
// init 仍然在决策历史里显示，所以不认得的字段照常显示这条纪律仍然被真的检查到
test('P-2 反面：认不出的字段【仍然显示】—— 显示层不许静默丢数据', async () => {
  const withExtra = JSON.parse(JSON.stringify(FIXTURE))
  // events[0] 是 init 仍在决策历史里渲染，events[1] 是已移出的 consume
  assert.equal(withExtra.entities[0].events[0].type, 'init', '前置：events[0] 得是仍在渲染的 init')
  withExtra.entities[0].events[0].detail = { engineAddsLater: '新字段' } // 模拟引擎将来加字段
  const { container, errors } = await openPanel(JSON.stringify(withExtra))
  assert.deepEqual(errors, [], '不该抛')
  const dialog = container!
  const target = Array.from(dialog.querySelectorAll('[data-sanji-card]')).find((c) => /mmm-最新/.test(text(c)))!
  await act(async () => {
    ;(target as HTMLButtonElement).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()
  const detail = text(container)
  assert.match(
    detail,
    /engineAddsLater：新字段/,
    '不认得的字段要用「键：值」照常显示（静默丢掉比难看更糟）：' + detail.slice(0, 400),
  )
})

// B11-4b：组顺序恒按日期倒序，与「排序」解耦

test('B11-4b 切到「名字」排序后，年月组顺序仍然是日期倒序（修前会变成 09 → 10）', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await showAll(container)
  await groupByDate(container)

  // 默认排序（session）：本来就该是倒序
  assert.deepEqual(ymOrder(container), ['2026-10', '2026-09'], '默认排序下年月组应倒序')

  // 关键：切到「名字」排序，若组顺序跟着名字走，aaa-最早 在 09 会让 09 跑到最前
  await setSort(container, 'name')

  assert.deepEqual(
    ymOrder(container),
    ['2026-10', '2026-09'],
    '「排序」只该管【组内】，组与组的先后恒按日期倒序 —— 这是折叠（默认展开最新一组）的前提',
  )
})

// 切排序后若变成 ['2026-09-01','2026-10-13','2026-10-02']
// 月份组的先后变了，跨组的日跟着乱，09-01 被顶到最前
test('B11-4b 日的顺序跨组也是日期倒序，且不被排序改坏', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await showAll(container)
  await groupByDate(container)
  // 默认只展开最新一组，要先全展开才量得到跨组的日顺序
  await expandAll(container)

  // 夹具里 2026-10 组有两天 10-13 与 10-02，日的排序可判
  // 默认排序 session 下这条本来就是对的，会话时间恰好与日期同向，它抓不到坏实现
  // 真正会红的是下面切到「名字」之后那次
  const before = dayOrder(container)
  assert.deepEqual(before, ['2026-10-13', '2026-10-02', '2026-09-01'], '日应跨组按时间倒序')

  await setSort(container, 'name')

  // 这条同时覆盖两件事：组的先后不许变，09-01 不许被顶到最前
  // 组内顺序应该跟着排序走，所以只比日的先后，不该冻结组内卡片顺序
  assert.deepEqual(dayOrder(container), before, '日的先后不许被排序改坏')
})

test('B11-4b 反面：「（无日期）」恒排最后，不靠字符串比较（全角括号会跑到最前）', async () => {
  const odd = JSON.parse(JSON.stringify(FIXTURE))
  // 引擎不会产出这种 id，但目录名可以被手改，扫描器可能读进认不出日期的 id
  odd.entities.push({
    id: '手改的目录名',
    name: '没有日期',
    status: 'active',
    sessionId: null,
    createdAt: '2026-10-13T05:00:00.000Z',
    lastActiveAt: '2026-10-13T05:00:00.000Z',
    sources: [],
    delivers: [],
    events: [],
  })
  odd.counts.total = 5
  odd.counts.active = 4
  const { container, errors } = await openPanel(JSON.stringify(odd))
  assert.deepEqual(errors, [], '不该抛')
  await showAll(container)
  await groupByDate(container)

  const order = ymOrder(container)
  assert.ok(order.includes('2026-10'), '年月组要出现：' + JSON.stringify(order))
  assert.ok(order.includes('2026-09'), '年月组要出现：' + JSON.stringify(order))

  // 「（无日期）」不是 YYYY-MM 形状，上面那个抽取函数抓不到它
  // 用它在整个看板文本里的位置与 09 / 10 比，必须更靠后
  const t = text(container)
  const idxUndated = t.indexOf('（无日期）')
  const idxSep = t.indexOf('2026-09')
  const idxOct = t.indexOf('2026-10')
  assert.ok(idxUndated >= 0, '认不出日期的要成组显示')
  assert.ok(idxSep >= 0 && idxOct >= 0)
  assert.ok(
    idxUndated > idxSep && idxUndated > idxOct,
    '「（无日期）」是"不知道"不是"最早" ⇒ 必须排最后（字符串比较会因全角括号把它排到最前）',
  )
})

// P-6：详情必须贴着它自己的卡片，不许渲染在所有分组之后

/**
 * 若判据是详情出现在卡片的文本之后，会漏判
 * 详情挂在看板最末尾时当然也在所有卡片后面，那条断言在两种实现下都绿
 * 更靠后和紧贴着是两件事，文字位置区分不出来
 * 正解是判结构，三条一起：
 * ① data-sanji-detail 存在，详情有稳定标记，与卡片的 data-sanji-card 对称
 * ② 详情的前一个兄弟必须是选中那张卡，data-sanji-card 值相同
 *    若前一个兄弟是最后一张卡或某个组容器，就不是被点的那张
 * ③ 它们同一个父节点，详情真的在网格里那张卡旁边
 *    否则跨容器相邻也能骗过 ②
 */
test('⭐⭐ P-6：详情必须是【选中那张卡的下一个兄弟】，不许挂在整个看板之后', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')

  // 先全展开：默认只展开最新一组，只有 1 天的卡在 DOM 里
  // 那种情况下详情紧跟着它可能只是因为它是最后一张，是假绿
  await expandAll(container)

  const cards = Array.from(container.querySelectorAll('[data-sanji-card]'))
  assert.ok(cards.length >= 3, '夹具要多于一张卡才判得出"贴着哪一张"：' + cards.length)

  // 点第一张卡不是最后一张，这是本条的关键设计
  // 若详情挂在整个看板末尾，点最后一张卡时详情碰巧就在它附近，判据会失效
  // 点第一张时详情与卡片的位置差别最大，判据才有判别力
  const target = cards[0] as HTMLButtonElement
  const targetId = target.getAttribute('data-sanji-card')!
  await act(async () => {
    target.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()

  const details = Array.from(container.querySelectorAll('[data-sanji-detail]'))
  assert.equal(details.length, 1, '应当恰好有一份详情，实际 ' + details.length)

  const detail = details[0]
  assert.equal(
    detail.getAttribute('data-sanji-detail'),
    targetId,
    '详情的标记要指向被点的那张卡',
  )

  // ② 本体：详情的前一个元素兄弟就是被点的卡
  const prev = detail.previousElementSibling
  assert.ok(prev, '详情前面必须有东西（否则它不在卡片旁边）：' + text(container).slice(0, 300))
  assert.equal(
    prev!.getAttribute('data-sanji-card'),
    targetId,
    '⚠️ P-6 的本体：详情的【前一个兄弟】必须是选中那张卡（' +
      targetId +
      '），实际是 ' +
      String(prev!.getAttribute('data-sanji-card')) +
      ' —— 修之前它是整个看板的最后一个兄弟，前一个兄弟是最后一张卡或某个组容器',
  )

  // ③ 同一个父节点，真在网格里相邻，不是跨容器碰巧挨着
  assert.equal(
    prev!.parentElement,
    detail.parentElement,
    '详情与卡片必须在同一个父节点里（同一个网格）',
  )

  // ④ 跨整行：详情要占满网格宽度，否则它会挤进半满的那一行、卡在卡片旁边
  // 这条判的是看起来在下方，与 ② 的结构上贴着是两件不同的事
  // 只满足 ② 而漏掉 ④ 时，详情会横着挤在卡片右边，那时 ② 仍然绿
  assert.equal(
    (detail as HTMLElement).style.gridColumn,
    '1 / -1',
    '详情要横跨整行（`grid-column: 1 / -1`）才会落到卡片下一行',
  )
})

/**
 * P-6 的第二本体：点一张卡片不许把它卸载重建
 *
 * 若 map 写成 selected === e.id ? [card, detailFor(e)] : card
 * 选中就多带一个详情读起来天经地义，但 map 的返回值形状一变
 * 元素与嵌套数组之间切换时，React 会认为那个位置的孩子换了身份
 * 把卡片卸载重建，sameNode=false、旧节点脱离文档
 * 后果不是闪一下，而是焦点被丢掉：卡片是 button，鼠标点它本来会把焦点给它
 * 重建之后 document.activeElement 变回 body
 * 键盘用户点开一张卡就丢失了当前位置，再按 Tab 是从整个文档开头重新走
 * 而这件事没有任何报错：没有 key 警告、没有异常、DOM 结构看起来完全正确
 * P-6 那条结构断言在坏版本上也是绿的，只有真在浏览器里按一次 Tab 才感觉得到
 * 所以这条必须单独钉住，功能测试抓不到它
 * 两条分支都返回数组，形状恒定，见 client.js 里那段说明
 */
test('⭐⭐ P-6 的回归：点卡片不许把它卸载重建 —— 那会【静默丢掉焦点】', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)

  const before = container.querySelector('[data-sanji-card]') as HTMLButtonElement
  const id = before.getAttribute('data-sanji-card')!
  before.focus()
  assert.equal(dom.window.document.activeElement, before, '前置：聚焦应当生效（否则这条判不出东西）')

  await act(async () => {
    before.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()

  const after = container.querySelector('[data-sanji-card="' + id + '"]') as HTMLButtonElement
  assert.ok(after, '卡片还在（' + id + '）')

  // ① 节点身份：同一个 DOM 节点说明没有被卸载重建
  assert.ok(
    after === before,
    '⚠️ 点一下卡片不许把它卸载重建（React 认为"那个位置的孩子换了身份"时会这么做）',
  )
  assert.ok(container.contains(before), '旧节点不许脱离文档')

  // ② 后果：焦点必须还在那张卡上
  assert.ok(
    dom.window.document.activeElement === after,
    '⚠️ 焦点必须留在被点的卡上 —— 丢了焦点意味着键盘用户点开一张卡后要从文档开头重新 Tab',
  )
})

/**
 * P-6 的反面：详情要跟着卡片一起被筛掉
 *
 * 语义：看不到那张卡，就不该看到它的详情
 * 若详情独立于筛选，在 all 里查而不在 rows 里查
 * 会出现卡片被筛掉了详情还挂在下面的怪相，见 client.js 里 detailFor 的说明
 * 判据要落在被点的那张卡上，不是卡片数为 0
 * 夹具里恰好有 1 个 closed 实体，切到「已了结」之后还剩 1 张卡
 * 若断言 cards.length === 0 会当场红，那是探针写错不是实现错
 */
test('P-6 反面：选中的卡片被筛掉时，它的详情要一起消失', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)

  // 点一张 active 的卡，默认筛选就是「在做」
  const card = container.querySelector('[data-sanji-card]') as HTMLButtonElement
  const id = card.getAttribute('data-sanji-card')!
  await act(async () => {
    card.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()
  assert.equal(container.querySelectorAll('[data-sanji-detail]').length, 1, '点了卡就该有详情')

  // 切到「已了结」，刚才那张 active 的卡被筛掉，closed 的那张留下
  const group = container.querySelector('[role="group"][aria-label="status filter"]')!
  const closedBtn = Array.from(group.querySelectorAll('button')).find((b) => /已了结/.test(text(b)))!
  await act(async () => {
    ;(closedBtn as HTMLButtonElement).dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()

  // 前置：那张卡确实被筛掉了，否则下面那条在没筛掉时也绿
  assert.equal(
    container.querySelectorAll('[data-sanji-card="' + id + '"]').length,
    0,
    '前置：被点的那张卡（' + id + '）应当已被筛掉',
  )
  assert.equal(
    container.querySelectorAll('[data-sanji-detail]').length,
    0,
    '⚠️ 卡片看不见了，它的详情也不许挂着（修前会挂 —— 详情是在 all 里查的，不看筛选）',
  )
})

/**
 * P-6 的第二反面：折叠收起那个日组时，详情要一起消失
 * 与上一条是不同的触发路径，筛选 vs 折叠，两条都要判
 */
test('P-6 反面：折叠收起它所在的日组时，详情要一起消失（展开回来要自己回来）', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await groupByDate(container)
  await expandAll(container)

  const card = container.querySelector('[data-sanji-card]') as HTMLButtonElement
  const id = card.getAttribute('data-sanji-card')!
  await act(async () => {
    card.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()
  assert.equal(container.querySelectorAll('[data-sanji-detail]').length, 1, '点了卡就该有详情')

  /**
   * 收起紧包着这张卡的日组标题
   * 结构：卡片 → 网格 div → 日组 div，日组里是 [日标题 button, 网格 div]
   * 要找的按钮是网格的兄弟，在网格的父节点上，不在网格里
   * 若往上找时拿到的是点击前抓的那个节点，而它正好被上一条那个回归卸载掉了
   * parentElement 是 null，整个查找返回 null，报找不到日组标题
   * 一个测试里的失败可能是另一个缺陷的症状，要先查清是哪个再改
   */
  const dayTitle = (function () {
    let el: Element | null = container.querySelector('[data-sanji-card="' + id + '"]')!.parentElement
    while (el && el !== container) {
      const btn = Array.from(el.children).find(
        (c) => c.tagName === 'BUTTON' && c.hasAttribute('aria-expanded') && !c.hasAttribute('data-sanji-card'),
      )
      if (btn) return btn as HTMLButtonElement
      el = el.parentElement
    }
    return null
  })()
  assert.ok(dayTitle, '找得到包着这张卡的日组标题')
  await act(async () => {
    dayTitle!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()

  assert.equal(
    container.querySelectorAll('[data-sanji-card][data-sanji-card="' + id + '"]').length,
    0,
    '那张卡应当随日组一起收起：' + id,
  )
  assert.equal(
    container.querySelectorAll('[data-sanji-detail]').length,
    0,
    '⚠️ 卡收起了，详情也不许留着',
  )

  // 反向：再展开回来，详情要自己回来，selected 状态没被清掉，这是明写的语义
  await act(async () => {
    dayTitle!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()
  assert.equal(
    container.querySelectorAll('[data-sanji-detail]').length,
    1,
    '⭐ 折叠只是暂时看不见 ⇒ 展开回来详情要**自己回来**（`selected` 不该被清）',
  )
})
