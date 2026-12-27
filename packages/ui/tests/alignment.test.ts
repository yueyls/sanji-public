import { withWorkspace } from './workspace.ts'
// tests/alignment.test.ts —— 面板与当前 sanji 的对齐（v26）
//
// 引擎侧在「责任单元 / 接手闭环」那一轮加了三样面板原先不认的东西：
//   · 实体有了 entry（接手入口指针）
//   · mark 事件改由 sanji_update 写，detail.changes 带名称/入口/状态的前后值
//   · consume 的 detail 带 operation / previousFiles，note 的 detail 带 supersedes
// 面板原先只认 status / reason / files / to / kind / text，于是这三样要么完全不显示（entry）、
// 要么以裸结构上屏（changes / operation / previousFiles / supersedes）。
// 同一轮还让实体不再绑会话，ViewEntity 里没有 sessionId ⇒「最近会话」排序与那一列恒为死代码。
//
// 本文件每条断言的验收标准都是「把对应实现改坏它就红」，不写只描述现状的断言。
import { after, test } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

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
await import('../client.js?alignment')
assert.ok(captured, 'client.js 没有调用 window.__ModuleLoader__.load')
const def: Loaded = captured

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
        read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: viewText } }),
      },
    },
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
  assert.ok(tab, '缺 tab 正文注册')
  return {
    tabComp: tab.comp,
    // 假 remote 只有 view.json，必须声明 snapshot（默认数据源是 ledger 直读账本）
    face: (sessionId?: string) =>
      withWorkspace((tab.opts.inject as (s?: string, a?: unknown) => Record<string, any>)(sessionId, { dataSource: 'snapshot' })),
  }
}

test('旧快照缺少项目或维护范围仍可读，坏的可选字段不影响其它元数据', async () => {
  const snapshot = { entities: [{ id: 'old' }, { id: 'partial', project: '  归档  ', scope: [] }] }
  const result = await wire(JSON.stringify(snapshot)).face('s1').readView()
  const [old, partial] = result.model.entities
  assert.equal(old.id, 'old')
  assert.equal('project' in old, false)
  assert.equal('scope' in old, false)
  assert.equal(partial.project, '归档')
  assert.equal('scope' in partial, false)
})

async function flush(ms = 40) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

async function openPanel(viewText: string) {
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
    root.render(React.createElement(Boundary, null, React.createElement(tabComp, face('session-abc'))))
  })
  await flush(80)
  return { container, errors, root }
}

const text = (el: Element | null) => (el ? el.textContent || '' : '')

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()
}

/** 切到「全部」过滤（closed 默认不显示）。 */
async function showAll(container: Element) {
  const group = container.querySelector('[role="group"][aria-label="status filter"]')!
  const allBtn = Array.from(group.querySelectorAll('button')).find((b) => /全部/.test(text(b)))!
  await click(allBtn)
}

/** 把两级分组全部展开。 */
async function expandAll(container: Element) {
  for (let pass = 0; pass < 12; pass++) {
    const shut = Array.from(container.querySelectorAll('[aria-expanded="false"]')).filter(
      (el) => !el.hasAttribute('data-sanji-card'),
    )
    if (!shut.length) return
    for (const el of shut) await click(el)
  }
  assert.fail('expandAll 点了 12 轮还有收起的组')
}

async function openCard(container: Element, nameRe: RegExp) {
  const card = Array.from(container.querySelectorAll('[data-sanji-card]')).find((c) => nameRe.test(text(c)))
  assert.ok(card, '找不到卡片：' + nameRe)
  await click(card!)
  return card!
}

/**
 * 夹具：三条对齐各自可判
 *
 * | 实体 | 造了什么 | 为了判哪条 |
 * |---|---|---|
 * | 有入口的 | entry: 'handoff.md' | 入口指针上屏 |
 * | 无入口的 | entry: null | 「未指定」与有值分开表达 |
 * | 改名改入口的 | mark.detail.changes | changes 摊成人话、不出裸 JSON |
 * | 收过交付的 | consume.detail.operation / previousFiles | 退役：只留在全量事件数据里，决策历史与活动流都不再展示 |
 * | 记过陈述的 | note.detail.supersedes | 内部字段名不上屏 |
 */
const FIXTURE = {
  generatedAt: '2026-10-13T12:00:00.000Z',
  entities: [
    {
      id: '20261013-1',
      name: '有入口的',
      status: 'active',
      entry: 'handoff.md',
      createdAt: '2026-10-13T01:00:00.000Z',
      lastActiveAt: '2026-10-13T04:00:00.000Z',
      sources: [{ entity: '20261012-1', at: '2026-10-13T01:30:00.000Z', files: ['x.md'] }],
      delivers: [],
      events: [
        { at: '2026-10-13T01:00:00.000Z', type: 'init' },
        // 引擎写的是 detail: { to, files, operation, previousFiles }（consume.ts:170）
        {
          at: '2026-10-13T01:30:00.000Z',
          type: 'consume',
          by: '20261012-1',
          detail: { to: '20261013-1', files: ['x.md', 'y.md'], operation: 'append', previousFiles: ['x.md'] },
        },
        // sanji_update 改名称与入口（mark.ts:207-209）
        {
          at: '2026-10-13T04:00:00.000Z',
          type: 'mark',
          detail: {
            changes: { name: { from: '旧名字', to: '有入口的' }, entry: { from: null, to: 'handoff.md' } },
            reason: '接手时补的',
          },
        },
      ],
    },
    {
      id: '20261012-1',
      name: '记过陈述的',
      status: 'active',
      entry: null,
      createdAt: '2026-10-12T01:00:00.000Z',
      lastActiveAt: '2026-10-12T03:00:00.000Z',
      sources: [],
      delivers: [{ entity: '20261013-1', at: '2026-10-13T01:30:00.000Z', files: ['x.md', 'y.md'] }],
      events: [
        { at: '2026-10-12T01:00:00.000Z', type: 'init' },
        {
          at: '2026-10-12T02:00:00.000Z',
          type: 'note',
          detail: { kind: 'decision', text: '先做 A', supersedes: ['ev-old-1', 'ev-old-2'] },
        },
        { at: '2026-10-12T03:00:00.000Z', type: 'note', detail: { kind: 'wait', text: '等上游' } },
      ],
    },
  ],
  edges: [{ from: '20261012-1', to: '20261013-1', at: '2026-10-13T01:30:00.000Z', files: ['x.md', 'y.md'] }],
  counts: { total: 2, active: 2, closed: 0, edges: 1 },
}

// 入口指针

test('⭐⭐ 入口指针：详情里显示路径，未指定时写「未指定」（不是省略）', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)

  // ① 有入口的
  await openCard(container, /有入口的/)
  let row = container.querySelector('[data-sanji-entry="20261013-1"]')
  assert.ok(row, '详情要有入口那一行的锚点 data-sanji-entry')
  assert.match(text(row), /入口/, '那一行要标明是入口')
  assert.match(text(row), /handoff\.md/, '入口路径要上屏：' + text(row))

  // ② 无入口的：收起上一张再点下一张
  await openCard(container, /有入口的/)
  await openCard(container, /记过陈述的/)
  row = container.querySelector('[data-sanji-entry="20261012-1"]')
  assert.ok(row, '没有入口的实体也要有那一行（省略会让「没入口」与「没显示」看起来一样）')
  assert.match(text(row), /未指定/, '未指定要写出来：' + text(row))
})

test('⭐ 入口指针：卡片上有值才占一行，未指定不占位（卡片要保持紧凑）', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)

  const withEntry = container.querySelector('[data-sanji-card-entry="20261013-1"]')
  assert.ok(withEntry, '有入口的卡片要显示入口')
  assert.match(text(withEntry), /handoff\.md/, '卡片入口要印路径')

  assert.equal(
    container.querySelector('[data-sanji-card-entry="20261012-1"]'),
    null,
    '未指定的卡片不该多一行空位',
  )
})

// mark 的 changes

test('⭐⭐ mark 的 changes：名称/入口的前后值摊成人话，不出裸 JSON', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)
  await openCard(container, /有入口的/)

  const det = container.querySelector('[data-sanji-detail]')!
  const body = text(det)

  assert.ok(!/\{"from"/.test(body), '不许把 changes 的 {from,to} 裸 JSON 上屏：' + body.slice(0, 500))
  assert.ok(!/changes/.test(body), '不许出现内部字段名 changes：' + body.slice(0, 500))
  assert.match(body, /名称：旧名字 → 有入口的/, '改名要读得出前后：' + body.slice(0, 500))
  // entry 的 from 是 null ⇒ 「未指定」而不是空串
  assert.match(body, /入口：（未指定） → handoff\.md/, '入口变更要读得出前后，null 要印成「未指定」：' + body.slice(0, 500))
})

test('⭐ mark 的事件名是「更新」不是「改状态」（sanji_update 承载三类变更）', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)
  await openCard(container, /有入口的/)

  const body = text(container.querySelector('[data-sanji-detail]'))
  assert.match(body, /更新/, 'mark 要显示「更新」')
  assert.ok(!/改状态/.test(body), '改了名字/入口却显示「改状态」是错的：' + body.slice(0, 400))
})

// 旧 consume 退役：全量事件仍可带 operation / previousFiles，但不再进入决策历史或全局活动流

test('⭐⭐ 退役：带 operation/previousFiles 的旧 consume 不出现在决策历史或活动流', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)

  // ① 单实体决策历史：建立/更新/记录仍在，旧 consume 不展示（也不露出它的字段）
  await openCard(container, /有入口的/)
  const detailBody = text(container.querySelector('[data-sanji-detail]'))
  assert.match(detailBody, /建立/, '建立要留着：' + detailBody.slice(0, 400))
  assert.match(detailBody, /更新/, 'mark/update 要留着：' + detailBody.slice(0, 400))
  for (const banned of ['交付', '操作：', '操作前：', '给到：', '文件：', 'append', 'previousFiles', 'operation']) {
    assert.ok(!detailBody.includes(banned), '决策历史不许再展示旧 consume 的「' + banned + '」：' + detailBody.slice(0, 500))
  }

  // ② 全局活动流同样按决策集合过滤：操作/操作前的旧人话映射已随 consume 退役一并移除
  const tlBtn = container.querySelector('[data-sanji-screen="timeline"]')!
  await click(tlBtn)
  const feed = container.querySelector('[data-sanji-feed]')
  assert.ok(feed, '时间线屏要有活动流')
  const body = text(feed)
  assert.match(body, /更新/, '其它决策事件仍要在活动流里')
  assert.match(body, /记录/, 'note 仍要在活动流里')
  for (const banned of ['交付', '追加', '操作：', '操作前：', '给到：', '文件：', 'append', 'previousFiles', 'operation']) {
    assert.ok(!body.includes(banned), '活动流不许再展示旧 consume 的「' + banned + '」：' + body.slice(0, 600))
  }
})

test('⭐ 退役：consume 里手改认不出的 operation 也不再上屏，且不影响其它事件', async () => {
  const odd = JSON.parse(JSON.stringify(FIXTURE))
  odd.entities[0].events[1].detail.operation = 'swap'
  const { container, errors } = await openPanel(JSON.stringify(odd))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)
  await click(container.querySelector('[data-sanji-screen="timeline"]')!)

  const feed = container.querySelector('[data-sanji-feed]')!
  const body = text(feed)
  assert.ok(!/swap/.test(body), '退役的 consume 整条不展示，未知 operation 也不得借兜底回流：' + body.slice(0, 600))
  assert.match(body, /建立/, '它的 init 仍在活动流里：' + body.slice(0, 600))
  assert.match(body, /更新/, '同一实体账本里的 mark 仍要正常展示：' + body.slice(0, 600))
})

// note 的 supersedes

test('⭐⭐ note 的 supersedes：以「显式取代」上屏，不出内部字段名', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)
  await openCard(container, /记过陈述的/)

  const body = text(container.querySelector('[data-sanji-detail]'))
  assert.match(body, /显式取代/, '取代要有中文标签：' + body.slice(0, 600))
  assert.match(body, /ev-old-1/, '被取代的事件 id 要留着（那是要去 status 里查的凭据）：' + body.slice(0, 600))
  assert.ok(!/supersedes/.test(body), '内部字段名 supersedes 不许上屏：' + body.slice(0, 600))
})

// 死的「最近会话」

test('⭐⭐ 排序下拉不含「最近会话」，默认是「最近活动」', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')

  const select = container.querySelector('select[aria-label="sort"]') as HTMLSelectElement
  assert.ok(select, '要有排序选择器')
  const values = Array.from(select.options).map((o) => o.value)
  assert.deepEqual(values, ['activity', 'created', 'name'], '实体不再绑会话，「最近会话」恒排不出区别：' + JSON.stringify(values))
  assert.equal(select.value, 'activity', '默认排序要是「最近活动」')
  assert.ok(!text(select).includes('最近会话'), '界面不许再出现「最近会话」')
})

test('⭐ 详情元数据不再有「最近会话」那一格', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)
  await openCard(container, /有入口的/)

  const meta = container.querySelector('[data-sanji-detail-meta]')
  assert.ok(meta, '元数据锚点要保留')
  assert.ok(!text(meta).includes('最近会话'), '那一列恒为 —，不该占位：' + text(meta))
})

// 悬停 / 焦点样式

test('⭐ 样式注入：只在注册时注入一次，且选择器全限定在 [data-sanji-*] 上', async () => {
  await openPanel(JSON.stringify(FIXTURE))
  await openPanel(JSON.stringify(FIXTURE))

  const styles = dom.window.document.querySelectorAll('#sanji-entities-style')
  assert.equal(styles.length, 1, '同 id 只注入一次，实际 ' + styles.length)

  const css = styles[0].textContent || ''
  assert.ok(css.includes('[data-sanji-card]:hover'), '卡片要有悬停态')
  assert.ok(css.includes(':focus-visible'), '焦点可见性要有（键盘可达性）')
  assert.ok(!/outline:\s*none/.test(css), '不许写 outline:none —— 焦点环交给 UA')
  // 每条规则的选择器都必须以 [data-sanji- 开头，否则会漏到宿主元素上
  const selectors = css
    .split('}')
    .map((r) => r.split('{')[0].trim())
    .filter((s) => s !== '')
  for (const s of selectors) {
    assert.ok(s.startsWith('[data-sanji-'), '选择器必须限定在面板自己的锚点上：' + s)
  }
})
