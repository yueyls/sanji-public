import { relative, useProjection, withWorkspace } from './workspace.ts'
// tests/features.test.ts —— 面板各屏的形状与语义测试，屏模型 / 时间线 / 详情卡 / 地址
//
// 若这些功能落地后原有的测试全绿，而它们一条都没碰过这两个新功能
// 那种绿证明不了任何事
// 本文件给各屏各自的形状与语义写会红的判据
import { after, test } from 'node:test'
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
const { createRoot } = await import('react-dom/client')
const { act } = await import('react')

interface Loaded {
  id: string
  factory: (req: (name: string) => unknown) => { apply: (ctx: unknown) => void }
}
let captured: Loaded | undefined
;(dom.window as unknown as Record<string, unknown>).__ModuleLoader__ = {
  load(def: Loaded) {
    captured = def
  },
}
// 查询串让 ESM 缓存把这份 client.js 与别的测试文件区分开
await import('../client.js?features')
assert.ok(captured, 'client.js 没有调用 window.__ModuleLoader__.load')
const def: Loaded = captured

const TAB_SLOT = 'sidebar.right.pane.tab'

/**
 * 夹具：故意造成各条判据可判的形状。
 *
 * | 造了什么 | 为了判哪条 |
 * |---|---|
 * | 一条有方向的链 A→B→C（旧数据仍带 sources / delivers / edges） | 退役：旧关系字段可读入但不再展示、不再推导；详情只留入口与决策历史 |
 * | 一个两边都空的实体孤岛 | 退役：无论有没有关系数据，详情都不渲染关系区 |
 * | 两个不同天、多个 init/consume/mark 的事件 | B7：决策历史与活动流按天分组 + 倒序 + 人话，旧 consume 不展示；全量数据仍在模型里 |
 */
const FIXTURE = {
  generatedAt: '2026-10-13T12:00:00.000Z',
  entities: [
    // A：链头（只有下游）
    {
      id: '20261011-1',
      name: 'AAA-链头',
      status: 'active',
      sessionId: null,
      createdAt: '2026-10-11T01:00:00.000Z',
      lastActiveAt: '2026-10-11T01:00:00.000Z',
      sources: [],
      delivers: [{ entity: '20261012-1', at: '2026-10-12T01:00:00.000Z', files: ['a.md'] }],
      events: [{ at: '2026-10-11T01:00:00.000Z', type: 'init' }],
    },
    // B：中间（两边都有）—— 判"方向"的关键：它必须同时出现在两列
    {
      id: '20261012-1',
      name: 'BBB-中间',
      // dir 是这个实体自己的目录，与 sources[].dir 上游的目录不是一回事
      dir: '2026-10/12/BBB--20261012-1',
      status: 'active',
      sessionId: null,
      createdAt: '2026-10-12T01:00:00.000Z',
      lastActiveAt: '2026-10-12T02:00:00.000Z',
      sources: [{ entity: '20261011-1', at: '2026-10-12T01:00:00.000Z', files: ['a.md'] }],
      delivers: [{ entity: '20261013-1', at: '2026-10-13T01:00:00.000Z', files: ['b.md'] }],
      events: [
        { at: '2026-10-12T01:00:00.000Z', type: 'init' },
        // to 等于自身是零信息，必须略过，判复用了 detailPairs
        { at: '2026-10-12T02:00:00.000Z', type: 'consume', by: '20261011-1', detail: { to: '20261012-1', files: ['a.md'] } },
      ],
    },
    // C：链尾（只有上游）+ 一个 mark 事件
    {
      id: '20261013-1',
      name: 'CCC-链尾',
      status: 'closed',
      sessionId: null,
      createdAt: '2026-10-13T01:00:00.000Z',
      lastActiveAt: '2026-10-13T03:00:00.000Z',
      sources: [{ entity: '20261012-1', at: '2026-10-13T01:00:00.000Z', files: ['b.md'] }],
      delivers: [],
      events: [
        { at: '2026-10-13T01:00:00.000Z', type: 'init' },
        { at: '2026-10-13T03:00:00.000Z', type: 'mark', detail: { status: 'closed', reason: '做完了' } },
      ],
    },
    // D：孤岛（两边都空）—— 判"空列显示（无）而不是整列消失"
    {
      id: '20261013-9',
      name: 'DDD-孤岛',
      status: 'active',
      sessionId: null,
      createdAt: '2026-10-13T05:00:00.000Z',
      lastActiveAt: '2026-10-13T05:00:00.000Z',
      sources: [],
      delivers: [],
      events: [{ at: '2026-10-13T05:00:00.000Z', type: 'init' }],
    },
  ],
  edges: [
    { from: '20261011-1', to: '20261012-1', at: '2026-10-12T01:00:00.000Z', files: ['a.md'] },
    { from: '20261012-1', to: '20261013-1', at: '2026-10-13T01:00:00.000Z', files: ['b.md'] },
  ],
  counts: { total: 4, active: 3, closed: 1, edges: 2 },
}

async function flush(ms = 40) {
  await act(async () => {
    await new Promise((r) => setTimeout(r, ms))
  })
}

async function openPanel(viewText: string, opts: { wide?: boolean; dataRoot?: string; ledger?: boolean; read?: (sid: string, path: string) => Promise<unknown>; list?: (sid: string, path: string) => Promise<unknown>; open?: (address: string) => unknown } = {}) {
  const container = dom.window.document.createElement('div')
  dom.window.document.body.appendChild(container)
  const root = createRoot(container)
  const close = async () => {
    if (!container.isConnected) return
    await act(async () => root.unmount())
    container.remove()
  }
  after(close)
  const regs: any[] = []
  const emitted: string[] = []
  const ctx: any = {
    get: () => undefined,
    effect: (cb: any) => {
      cb()
      return () => {}
    },
    locale: { register: () => () => {} },
    remote: { workspaceFiles: { list: opts.list && ((sid, loc) => opts.list!(sid, relative(loc))), read: opts.read ? ((sid, loc) => opts.read!(sid, relative(loc))) : (async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: viewText } })) } },
    sidebarRight: {
      openTab: () => undefined,
      openResource: (addr: unknown) => {
        emitted.push(String(addr))
        return opts.open?.(String(addr))
      },
    },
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
    // 声明 'snapshot'，默认数据源是 'ledger' 直读账本，而这里只提供 view.json
    const project = (key: string) => key === 'sanjiDataRoot' ? opts.dataRoot : useProjection(key)
    const dataSource = opts.ledger ? 'ledger' : 'snapshot'
    const face = tab.opts.inject('s1', { dataSource })
    const view = regs.find(r => r.key === 'conversation.view')!
    root.render(React.createElement(Boundary, null, opts.wide ? React.createElement(view.comp, { useProjection: project, sessionId: 's1', dataSource }) : React.createElement(tab.comp, { ...face, useProjection: project })))
  })
  await flush(80)
  return { container, errors, emitted, close }
}

const text = (el: Element | null) => (el ? el.textContent || '' : '')

async function click(el: Element) {
  await act(async () => {
    el.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await flush()
}

/** 展开所有折叠，两级分组都要 */
async function expandAll(container: Element) {
  for (let pass = 0; pass < 12; pass++) {
    const shut = Array.from(container.querySelectorAll('[aria-expanded="false"]')).filter(
      (el) => !el.hasAttribute('data-sanji-card') && !el.closest('[role="group"]'),
    )
    if (!shut.length) return
    for (const el of shut) await click(el)
  }
  assert.fail('expandAll 点了 12 轮还有收起的组')
}

/**
 * 取详情里某一节的容器（按 `data-sanji-section` 找标题，再走到包住"标题 + 正文"的那层）。
 *
 *  不能只拿标题节点、也不能只拿它的父节点（我为这一条红过两次）：
 *    `field()` 会把每个没带 key 的孩子各自再包一层 div，而段标题正是没带 key 的
 *    ⇒ `title.parentElement` 是只装标题的那层壳：
 *      读它的 `textContent` 只会得到「决策历史（2 条事件）」这几个字，
 *      正文一个字都读不到 ⇒ 断言"要有建立"必然失败，
 *      而失败的原因是我的取法错了，不是实现没渲染。
 *    ⇒ 判据：一路向上，停在第一个装了不止一个孩子的祖先（= `field()` 那个容器）。
 */
function sectionOf(detail: Element, name: string): Element | null {
  const title = Array.from(detail.querySelectorAll('[data-sanji-section]')).find(
    (n) => n.getAttribute('data-sanji-section') === name,
  )
  if (!title) return null
  let el: Element | null = title.parentElement
  while (el && el !== detail) {
    if (el.children.length > 1) return el
    el = el.parentElement
  }
  return title.parentElement
}

/**
 * 切到某个屏
 *
 *  认机器可读锚点 [data-sanji-screen]，不猜按钮文本、也不数第几个
 *  屏的个数不由这条辅助函数断言，按 id 选即可；写死按钮数会在屏数量变化时
 *  因期望过期而判红，即使实现是对的
 */
async function setScreen(container: Element, which: 'board' | 'lineage' | 'files' | 'timeline') {
  const btn = container.querySelector('[data-sanji-screen="' + which + '"]')
  assert.ok(btn, '要有屏切换按钮 [data-sanji-screen="' + which + '"]')
  await click(btn!)
}

/** 切到「全部」过滤
 *
 *  几乎每条测试都要先调它：夹具里 CCC-链尾 是 closed，默认筛选是「在做」，
 *  CCC 不在列表里，它的 2 条事件也就不会出现在全局流里
 *  不先切「全部」时，按实体总数或事件总数写的断言会判红，且失败信息分不清
 *  是筛选生效还是被测行为出错；量到的其实是筛选，不是被测的那件事
 */
async function showAll(container: Element) {
  const group = container.querySelector('[role="group"][aria-label="status filter"]')!
  const allBtn = Array.from(group.querySelectorAll('button')).find((b) => /全部/.test(text(b)))!
  await click(allBtn)
}

for (const wide of [false, true]) test('接手资料：两端按需核实、去重、打开与反馈 / ' + wide, async () => {
  const entry = 'docs/INDEX.md'
  const model = { ...FIXTURE, entities: [{ ...FIXTURE.entities[0], name: '选中的成果', entry }] }
  const paths: string[] = []
  const dir = '.archive/2026-10/11/20261011-1'
  const files = (type: string, ...names: string[]) => names.map(name => ({ name, type }))
  const lists: Record<string, any[]> = { '.sanji': [], '.': files('directory', '.archive'), '.archive': [...files('file', 'view.json'), ...files('directory', '2026-10')],
    '.archive/2026-10': files('directory', '11'), '.archive/2026-10/11': files('directory', '20261011-1'),
    [dir]: [...files('file', 'HANDOFF.md'), ...files('directory', 'docs', 'research')], [dir + '/docs']: files('file', 'INDEX.md') }
  const result = await openPanel(JSON.stringify(model), { wide, dataRoot: '.archive', list: async (sid, path) => {
    assert.equal(sid, 's1'); paths.push(path)
    if (!(path in lists)) throw Error('unavailable')
    return { ok: true, value: { entries: lists[path] } }
  }, open: () => Promise.reject(Error('preview unavailable')) })
  try {
    assert.ok(!paths.includes(dir), '卡片不预读资料')
    await openCard(result.container, /选中的成果/)
    const detail = result.container.querySelector('[data-sanji-detail]')!
    assert.deepEqual(result.emitted, [], '点卡片不自动打开原文')
    const links = [...detail.querySelectorAll<HTMLButtonElement>('button[data-sanji-material]')]
    assert.deepEqual(links.map(b => b.getAttribute('data-sanji-material')), ['HANDOFF.md', entry])
    assert.match(text(detail), /部分资料未能核对/)
    await click(links[1]); assert.deepEqual(result.emitted, ['dsh-resource://file/session/s1/C:/project/' + dir + '/' + entry])
    assert.match(text(detail), /打不开/)
    assert.deepEqual(result.errors, [])
  } finally { await result.close() }
})

test('接手资料：不探测越界入口，区分空目录与不可读取', async () => {
  const model = { ...FIXTURE, entities: [{ ...FIXTURE.entities[0], entry: '../outside.md' }] }
  const paths: string[] = []
  const result = await openPanel(JSON.stringify(model), { list: async (_, path) => {
    paths.push(path); return { entries: path === '.sanji' ? [{ name: 'view.json', type: 'file' }] : [] }
  } })
  try {
    await openCard(result.container, /AAA/)
    const detail = result.container.querySelector('[data-sanji-detail]')!
    assert.match(text(detail), /入口路径无法安全打开/)
    assert.match(text(detail), /未找到接手资料/)
    assert.equal(detail.querySelectorAll('[data-sanji-material]').length, 0)
    assert.ok(paths.every(path => !path.includes('..')))
  } finally { await result.close() }
})

test('接手资料：遇到非目录的祖先不会尝试进入', async () => {
  const calls: string[] = []
  const result = await openPanel(JSON.stringify(FIXTURE), { list: async (_, p) => {
    calls.push(p)
    return { entries: p === '.' ? [{ type: 'directory', name: '.sanji' }] : p === '.sanji' ? [{ type: 'file', name: 'view.json' }, { type: 'symlink', name: '2026-10' }] : [] }
  } })
  try {
    await expandAll(result.container); await openCard(result.container, /AAA/)
    assert.ok(!calls.some(p => p.startsWith('.sanji/2026-10')), '不跟随非目录祖先')
  } finally { await result.close() }
})

test('接手资料：真目录中同 ID 的现行与旧资料完全隔离，预览落在对应原文', async () => {
  const owned = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-panel-handoff-'))
  const entity = FIXTURE.entities[0]
  const current = '.archive/2026-10/11/' + entity.id
  const old = '.archive/2026-10/11/前身--' + entity.id
  const candidate = '成果 说明.md'
  let close: undefined | (() => Promise<unknown>)
  const openedText: string[] = []
  try {
    for (const [dir, label] of [[current, '现行'], [old, '历史']]) {
      const base = path.join(owned, dir)
      fs.mkdirSync(path.join(base, 'research'), { recursive: true })
      fs.writeFileSync(path.join(base, 'entity.yaml'), JSON.stringify({ ...entity, name: label, entry: candidate, event_log: [] }))
      for (const f of ['HANDOFF.md', candidate, 'research/INDEX.md']) fs.writeFileSync(path.join(base, f), label + '/' + f)
    }
    const r = await openPanel('', { dataRoot: '.archive', ledger: true, list: async (_, p) => ({ entries: fs.readdirSync(path.join(owned, p), { withFileTypes: true }).map(e => ({ name: e.name, type: e.isDirectory() ? 'directory' : 'file' })) }),
      read: async (_, p) => ({ ok: true, value: { offset: 1, eof: true, text: fs.readFileSync(path.join(owned, p), 'utf8') } }),
      open: addr => { openedText.push(fs.readFileSync(path.join(owned, decodeURIComponent(addr.split('/s1/C:/project/')[1])), 'utf8')) },
    })
    close = r.close
    for (const label of ['现行', '历史']) {
      if (label === '历史') await click([...r.container.querySelectorAll('button')].find(b => b.textContent === '旧目录')!)
      await openCard(r.container, new RegExp(label))
      const links = [...r.container.querySelectorAll<HTMLButtonElement>('[data-sanji-material]')]
      assert.deepEqual(links.map(b => b.dataset.sanjiMaterial), ['HANDOFF.md', candidate, 'research/INDEX.md'])
      await click(links[1]); assert.equal(openedText.at(-1), label + '/' + candidate)
    }
    assert.deepEqual(r.errors, [])
  } finally { if (close) await close(); fs.rmSync(owned, { recursive: true, force: true }) }
})

test('接手资料：目录被截断时不宣称缺文件，且详情可核对完整范围', async () => {
  const scope = '调研与长期维护范围'.repeat(12) + '末尾'
  const model = { ...FIXTURE, entities: [{ ...FIXTURE.entities[0], scope, entry: 'docs/target.md' }] }
  const tree: Record<string, string[]> = { '.': ['.sanji/'], '.sanji': ['view.json', '2026-10/'], '.sanji/2026-10': ['11/'], '.sanji/2026-10/11': ['20261011-1/'], '.sanji/2026-10/11/20261011-1': ['HANDOFF.md', 'docs/'] }
  const result = await openPanel(JSON.stringify(model), { list: async (_, p) => ({ ok: true, value: { entries: (tree[p] || []).map(s => ({ name: s.replace(/\/$/, ''), type: s.endsWith('/') ? 'directory' : 'file' })), truncated: p.endsWith('/docs') } }) })
  try {
    await openCard(result.container, /AAA/)
    const detail = result.container.querySelector('[data-sanji-detail]')!
    assert.deepEqual([...detail.querySelectorAll('[data-sanji-material]')].map(b => b.getAttribute('data-sanji-material')), ['HANDOFF.md'])
    assert.match(text(detail), /部分资料未能核对/); assert.doesNotMatch(text(detail), /指定的入口文件未找到/)
    assert.ok(text(detail).includes(scope))
  } finally { await result.close() }
})

/** 点开某张卡片（按名字找）。 */
async function openCard(container: Element, nameRe: RegExp) {
  const card = Array.from(container.querySelectorAll('[data-sanji-card]')).find((c) => nameRe.test(text(c)))
  assert.ok(card, '找不到卡片：' + nameRe)
  await click(card!)
  return card!
}

// 展开资料不自动打开文件，历史消费关系也不会生成文件动作。

test('⭐⭐ B5 退役守卫：旧快照带 sources/delivers/edges 仍可打开详情，但不渲染关系区、不发打开动作', async () => {
  // 旧快照里带丰富关系字段（含目录/文件），验证「可忽略但可读」的兼容语义
  const legacy = JSON.parse(JSON.stringify(FIXTURE))
  for (const e of legacy.entities) {
    e.entry = e.id === '20261012-1' ? 'docs/START.md' : null
  }
  const { container, errors, emitted } = await openPanel(JSON.stringify(legacy))
  assert.deepEqual(errors, [], '旧快照不该让渲染抛')
  await showAll(container)
  await expandAll(container)
  const card = Array.from(container.querySelectorAll('[data-sanji-card]')).find((c) => /BBB-中间/.test(text(c)))!
  await click(card)
  const det = container.querySelector('[data-sanji-detail]')!
  assert.ok(det, '旧快照的实体仍能展开详情')
  assert.ok(det.querySelector('[data-sanji-entry="20261012-1"]'), '入口仍显示')
  assert.match(text(det.querySelector('[data-sanji-entry]')), /docs\/START\.md/, '入口路径上屏')
  const sections = Array.from(det.querySelectorAll('[data-sanji-section]')).map((n) => n.getAttribute('data-sanji-section'))
  assert.deepEqual(sections, ['决策历史'], '只渲染决策历史，不渲染来源/去向/谱系：' + JSON.stringify(sections))
  const body = text(container)
  for (const banned of ['消费来源', '消费去向', '消费边', 'a.md', 'b.md', '给到：', '来自', '在侧栏打开']) {
    assert.ok(!body.includes(banned), '旧关系字段与关联文件名都不许上屏「' + banned + '」：' + body.slice(0, 300))
  }
  assert.equal(det.querySelectorAll('button:not([data-sanji-materials],[data-sanji-plans],[data-sanji-pending])').length, 0, '无可用资料时只允许详情导航按钮')
  assert.deepEqual(emitted, [], '不得调用 openResource')
})

//  屏模型（两屏 · 切换条独占一行）
//
//  只有看板与时间线两屏，详情里的「消费来源 / 消费去向」两张表已回答上下游是谁

test('⭐⭐ 屏切换：恰好两个屏按钮（看板 / 时间线）', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')

  const btns = Array.from(container.querySelectorAll('[data-sanji-screen]'))
  assert.deepEqual(
    btns.map((b) => b.getAttribute('data-sanji-screen')),
    ['board', 'timeline'],
    '两个屏、顺序固定（顺序即界面上从左到右）',
  )
  //  元断言：每个屏按钮都有可见文案（否则"有两个按钮"可能只是两个空壳）
  for (const b of btns) {
    assert.ok(text(b).trim().length > 0, '屏按钮要有文案：' + b.getAttribute('data-sanji-screen'))
  }
  //  反向：删掉的那两个屏不许留下按钮（留着会是点了没内容的屏）
  const gone = ['lineage', 'files'].filter((x) => container.querySelector('[data-sanji-screen="' + x + '"]'))
  assert.deepEqual(gone, [], '已删的屏不该还有入口：' + JSON.stringify(gone))
})

test('⭐⭐ 屏切换条**独占一行**：它不在装搜索/状态/排序的那一行里', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')

  const group = container.querySelector('[data-sanji-screens]')
  assert.ok(group, '切换条要有机器可读锚点 data-sanji-screens')

  //  本体：切换条里不许出现搜索框 / 状态筛选 / 排序 / 日历
  //
  //  这条守的是 spec 的 "switch occupies its own row"：把屏按钮挤进排序/日历那一行时，
  //  某个屏会被挤到第二行且与排序同层，看不出那是换屏
  //
  //  判据用结构包含关系（那些控件不在这个容器里），不是"量它的宽度" ——
  //    jsdom 不做布局（`getBoundingClientRect()` 恒为 0）⇒ 在这里判"有没有折行"
  //    是恒真的假断言。折行那件事交给真引擎（见 `cssvalid.test.ts`）。
  assert.equal(group!.querySelectorAll('input').length, 0, '切换条里不许有输入框（搜索框不该在这一行）')
  assert.equal(
    group!.querySelectorAll('[role="group"]').length,
    0,
    '切换条里不许嵌别的控件组（状态筛选/日历不该在这一行）',
  )
  assert.equal(group!.querySelectorAll('select').length, 0, '切换条里不许有下拉（排序不该在这一行）')
  //  日历开关是 `<button aria-expanded>`；切换条的按钮不带这个属性
  assert.equal(
    Array.from(group!.querySelectorAll('button')).filter((b) => b.hasAttribute('aria-expanded')).length,
    0,
    '切换条里不许有折叠类按钮（日历开关不该在这一行）',
  )

  //  反向断言：那些控件确实在页面上（只是不在这一行）——
  //    否则"切换条里没有它们"可以靠"整页都没有"来作弊
  assert.ok(container.querySelector('input[type="search"]'), '搜索框要在页面上（只是不在切换条那一行）')
  assert.ok(container.querySelector('[aria-label="status filter"]'), '状态筛选要在页面上')
  assert.ok(container.querySelector('select'), '排序要在页面上')
})

//  详情卡（退役后：只留入口 / 决策历史 / 元数据 · 不再有来源、去向、谱系）

test('⭐⭐ 详情卡：只呈现入口与决策历史，消费关系文案与谱系都不再渲染', async () => {
  const { container, errors, emitted } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)
  await openCard(container, /BBB-中间/)

  const det = container.querySelector('[data-sanji-detail]')
  assert.ok(det, '详情要展开')
  const body = text(det)
  assert.ok(body.includes('决策历史'), '详情要有「决策历史」：' + body.slice(0, 300))
  assert.ok(body.includes('入口'), '详情要有入口指针')
  for (const title of ['消费来源', '消费去向', '交付', '消费边', '在侧栏打开']) {
    assert.ok(!body.includes(title), '退役的关系 UI 不许渲染「' + title + '」：' + body.slice(0, 300))
  }
  assert.deepEqual(
    Array.from(det!.querySelectorAll('[data-sanji-section]')).map((n) => n.getAttribute('data-sanji-section')),
    ['决策历史'],
    '唯一的 section 锚点是决策历史',
  )
  assert.equal(det!.querySelector('[data-sanji-lineage-screen]'), null, '详情里不许有谱系图')
  assert.equal(det!.querySelector('[data-sanji-lin-side], [data-sanji-lin-self]'), null, '详情的三列也一并移走')
  assert.deepEqual(emitted, [], '详情渲染/点开不触发 openResource')
})

test('⭐⭐ 详情卡：旧关系字段无论有无数据都不渲染关系区、不反推出接收方', async () => {
  const { container, errors, emitted } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await showAll(container)
  await expandAll(container)

  // ① 旧数据里没有任何关系的孤岛：不能多出空关系节
  await openCard(container, /DDD-孤岛/)
  let det = container.querySelector('[data-sanji-detail]')!
  let sections = Array.from(det.querySelectorAll('[data-sanji-section]')).map((n) => n.getAttribute('data-sanji-section'))
  assert.ok(!sections.includes('消费去向') && !sections.includes('消费来源'), '不渲染空关系节：' + JSON.stringify(sections))
  assert.ok(!text(det).includes('（无）'), '没有关系区就不该有只为空关系准备的「（无）」占位')

  // ② 旧数据里既有 sources 又有 delivers 的 BBB：不能把对方 id / 文件名渲染出来
  await openCard(container, /DDD-孤岛/)
  await openCard(container, /BBB-中间/)
  det = container.querySelector('[data-sanji-detail]')!
  sections = Array.from(det.querySelectorAll('[data-sanji-section]')).map((n) => n.getAttribute('data-sanji-section'))
  assert.deepEqual(sections, ['决策历史'], '有/无旧关系数据都只有决策历史一节')
  const body = text(det)
  for (const leaked of ['消费来源', '消费去向', 'a.md', 'b.md', '← ', '→ ']) {
    assert.ok(!body.includes(leaked), '旧关系数据不许上屏「' + leaked + '」：' + body.slice(0, 300))
  }
  assert.deepEqual(emitted, [], '旧的 sources/delivers 不得产生打开动作')
})

test('⭐⭐ 详情卡：决策历史只留决策，旧 consume 事件全量仍在模型数据中', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)
  // BBB 的事件是 init + consume 两条 ⇒ 正好判"交付出局、建立留下"
  await openCard(container, /BBB-中间/)

  const det = container.querySelector('[data-sanji-detail]')!
  const tlText = text(sectionOf(det, '决策历史'))
  assert.match(tlText, /建立/, '建立（init）要留着：' + tlText.slice(0, 200))
  for (const banned of ['交付', '给到', '文件：', '操作', '20261011-1', 'a.md']) {
    assert.ok(!tlText.includes(banned), '⚠️ 旧 consume 的内容「' + banned + '」不该出现在决策历史里：' + tlText.slice(0, 200))
  }
  // 元断言：标题计数按决策集合（只有 init 一条），不是全量 events 的 2 条
  assert.match(text(det), /决策历史（1 条事件）/, '计数应按决策集合而非全量事件：' + text(det).slice(0, 200))
})

// B7 全局时间线（退役后：只聚合决策类事件，旧 consume 的全量数据仍保留在模型里）

test('⭐⭐ B7：视图切换是**互斥**的 —— 切到时间线后看板卡片必须消失', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)

  // 前置：看板视图下确实有卡片（否则"切走之后没有"是恒真的）
  const before = container.querySelectorAll('[data-sanji-card]').length
  assert.ok(before > 0, '前置：看板视图下应有卡片，实际 ' + before)

  await setScreen(container, 'timeline')

  //  本体：切到时间线后卡片必须从 DOM 里消失（不是"藏起来"）
  assert.equal(
    container.querySelectorAll('[data-sanji-card]').length,
    0,
    '⚠️ 时间线视图下不许还留着看板卡片',
  )
  assert.ok(container.querySelector('[data-sanji-feed]'), '时间线视图下要有活动流')

  //  不许有解释性文字/内部字段名
  const tl = container.textContent || ''
  for (const banned of ['三季人', 'event_log', '谁给了我', '谁拿走了', '反推', 'workspaceFiles', 'previousFiles', 'supersedes', 'changes', '消费来源', '消费去向', '消费边', '交付']) {
    assert.ok(
      !tl.includes(banned),
      '⚠️ 时间线这一屏也不许出现「' + banned + '」（内部黑话/字段名/退役的关系文案）：' + tl.slice(0, 300),
    )
  }

  // 切回看板：卡片要回来（证明切换是双向的，不是单向的门）
  await setScreen(container, 'board')
  assert.equal(
    container.querySelectorAll('[data-sanji-card]').length,
    before,
    '切回看板后卡片数要恢复原样',
  )
  assert.equal(container.querySelector('[data-sanji-feed]'), null, '看板视图下不该有活动流')
})

test('⭐⭐ B7：全局流把所有实体的**决策**事件拉平，旧 consume 不再进入活动流', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  //  先切「全部」：CCC 是 closed，默认「在做」下它的事件正确地不出现
  await showAll(container)
  await setScreen(container, 'timeline')

  const feed = container.querySelector('[data-sanji-feed]')
  assert.ok(feed, '要有活动流')

  // 夹具里全量共 6 条事件（含 BBB 的 1 条旧 consume）；决策集合 = 1(AAA init) + 1(BBB init) + 2(CCC init+mark) + 1(DDD init) = 5
  assert.equal(feed!.getAttribute('data-sanji-feed'), '5', '全局流只拉平 4 个实体的 5 条决策事件，旧 consume 不计入/不展示')
  const t = text(container)
  assert.match(t, /5 条事件/, '头部计数也只算决策集合：' + t.slice(0, 200))

  //  每条都要带着"是哪个实体" —— 全局流与单实体时间线的关键差别
  for (const name of ['AAA-链头', 'BBB-中间', 'CCC-链尾', 'DDD-孤岛']) {
    assert.ok(t.includes(name), '全局流里要看得出事件属于哪个实体：缺 ' + name)
  }

  // 事件类型走人话（P-2 那一套），不是裸 init/mark/consume
  assert.match(t, /建立/, '要有人话「建立」')
  assert.match(t, /更新/, '要有人话「更新」')
  assert.ok(!/\binit\b/.test(t), '不许把裸 init 上屏：' + t.slice(0, 300))
  assert.ok(!/\bconsume\b/.test(t), '不许把裸 consume 上屏：' + t.slice(0, 300))
  // 旧 consume 的内容（来自 20261011-1、文件 a.md、交付/给到）整条不得出现
  for (const leaked of ['交付', '给到', '文件：', 'a.md', '20261011-1']) {
    assert.ok(!t.includes(leaked), '旧 consume 的「' + leaked + '」不许进入活动流：' + t.slice(0, 400))
  }
})

test('⭐⭐ B7：按【天】分组，且组按日期**倒序**（最近的在最前）', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await showAll(container)
  await setScreen(container, 'timeline')

  const days = Array.from(container.querySelectorAll('[data-sanji-feed-day]')).map((el) =>
    el.getAttribute('data-sanji-feed-day'),
  )
  // 决策事件落在 10-11 / 10-12 / 10-13 三天（旧 consume 的 10-12 02:00 不再参与）
  assert.deepEqual(days, ['2026-10-13', '2026-10-12', '2026-10-11'], '天要按日期倒序：' + JSON.stringify(days))

  //  每一天里再按时刻倒序 —— 判"同一天内最近的在最前"
  const last = container.querySelector('[data-sanji-feed-day="2026-10-13"]')!
  const times = Array.from(last.querySelectorAll('span'))
    .map((s) => s.textContent || '')
    .filter((s) => /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s))
  // 13 号有三条决策事件：CCC 的 init + mark、DDD 的 init；旧 consume 的 10-13 01:30 不在其中
  assert.equal(times.length, 3, '13 号只有三条决策事件（旧 consume 不占位）：' + JSON.stringify(times))
  const sorted = times.slice().sort().reverse()
  assert.deepEqual(times, sorted, '同一天内也要按时刻倒序：' + JSON.stringify(times))
})

test('⭐⭐ B7：活动流复用 `detailPairs` —— 非 consume 的 detail 仍是人话，旧消费字段不出现', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await showAll(container)
  await setScreen(container, 'timeline')

  const t = text(container)
  // 旧的 consume 不论 to 是否等于自身都不再展示：不渲染「给到」「文件：」
  assert.ok(!/给到/.test(t), '旧 consume 的 to 不再渲染：' + t.slice(0, 500))
  assert.ok(!/文件：/.test(t), '旧 consume 的 files 不再渲染：' + t.slice(0, 500))
  assert.ok(!/操作：|操作前：/.test(t), '旧 consume 的 operation/previousFiles 不再渲染：' + t.slice(0, 500))
  // 决策事件的 detail 仍走 detailPairs 的人话映射
  assert.match(t, /状态：已了结/, 'mark 的 status 要与 chip 同一套词')
  assert.match(t, /理由：做完了/, 'mark 的 reason 要摊出来')
  assert.ok(!/\{"status"/.test(t), '不许把 mark 的 detail 以裸 JSON 上屏：' + t.slice(0, 500))
  assert.ok(!/changes/.test(t), '不许露出内部字段名 changes：' + t.slice(0, 500))
})

// 旧 consume 数据仍可被更新的事件/模型读取：这里验证一个只有 legacy consume 事件的实体
// 决策历史仍显示空态而不是把 consume 改名显示；全局流也不显示它
test('⭐⭐ 退役：只有旧 consume 事件的实体，决策历史与活动流都不展示交付', async () => {
  const legacyOnly = {
    generatedAt: '2026-10-13T12:00:00.000Z',
    entities: [
      {
        id: '20261013-1', name: '只有旧消费的实体', status: 'active', entry: null,
        createdAt: '2026-10-13T01:00:00.000Z', lastActiveAt: '2026-10-13T02:00:00.000Z',
        eventCounts: { init: 1, consume: 1 },
        events: [
          { id: 'e1', at: '2026-10-13T01:00:00.000Z', type: 'init' },
          { id: 'e2', at: '2026-10-13T02:00:00.000Z', type: 'consume', by: '20261012-1', detail: { to: '20261013-1', files: ['x.md'], operation: 'append', previousFiles: ['x.md'], note: 'custom' } },
        ],
      },
    ],
    counts: { total: 1, active: 1, closed: 0 },
  }
  const { container, errors } = await openPanel(JSON.stringify(legacyOnly))
  assert.deepEqual(errors, [], '不该抛')
  await openCard(container, /只有旧消费的实体/)
  const det = container.querySelector('[data-sanji-detail]')!
  assert.match(text(sectionOf(det, '决策历史')), /建立/, 'init 仍要显示')
  for (const leaked of ['交付', '文件：', '操作：', '操作前：', '给到：', 'x.md', '20261012-1', 'custom', 'previousFiles']) {
    assert.ok(!text(det).includes(leaked), '旧 consume 整条不展示，也不能借兜底把 detail 字段显示出来：' + leaked)
  }
  await setScreen(container, 'timeline')
  const feed = container.querySelector('[data-sanji-feed]')!
  assert.equal(feed.getAttribute('data-sanji-feed'), '1', '活动流只算 init 一条决策事件')
  assert.ok(!text(feed).includes('交付'), '活动流无交付')
})

test('⭐ B7：没有事件时给人话，不是空白', async () => {
  const empty = JSON.parse(JSON.stringify(FIXTURE))
  for (const e of empty.entities) e.events = []
  const { container, errors } = await openPanel(JSON.stringify(empty))
  assert.deepEqual(errors, [], '不该抛')
  await setScreen(container, 'timeline')
  assert.match(text(container), /还没有任何事件/, '空态要给一句人话：' + text(container).slice(0, 200))
})

test('⭐ B7：切换视图**不动筛选**（搜索/状态沿用）', async () => {
  const { container, errors } = await openPanel(JSON.stringify(FIXTURE))
  assert.deepEqual(errors, [], '不该抛')
  await expandAll(container)

  // 切到「已了结」⇒ 只剩 CCC 那张卡
  const group = container.querySelector('[role="group"][aria-label="status filter"]')!
  const closedBtn = Array.from(group.querySelectorAll('button')).find((b) => /已了结/.test(text(b)))!
  await click(closedBtn)
  assert.equal(container.querySelectorAll('[data-sanji-card]').length, 1, '前置：只剩 1 张卡（CCC）')

  await setScreen(container, 'timeline')
  //  筛选继续生效：全局流里只该有 CCC 的事件（2 条），别的实体的事件不该出现
  const feed = container.querySelector('[data-sanji-feed]')!
  assert.equal(feed.getAttribute('data-sanji-feed'), '2', '筛选要跨视图生效（只剩 CCC 的 2 条事件）')
  const t = text(container)
  assert.ok(!/AAA-链头/.test(t), '被筛掉的实体的事件不许出现：' + t.slice(0, 300))
  assert.ok(!/BBB-中间/.test(t), '被筛掉的实体的事件不许出现')
  //  不许断言"要用文字明说时间线受筛选影响"：筛选控件就在正上方且选中态亮着，
  //  再写一句提示是复述眼前的东西，并把实现绑死在措辞上
  //  真正要守的是上面两条行为（被筛掉的事件不许出现），不是有没有那句说明文字
})

//  B5：宿主对地址 throw 时 —— 要给人话、面板要还能用、不许冒到 window
//
//  为什么这条要单独写（而不是复用 `client.test.ts` 里那条同型的）：
//   那条只断言了 `openFile` 返回值的形状（是个非空字符串），它没测：
//     ① 这个失败在真渲染里会呈现成什么样（是不是真的出现在屏幕上）
//     ② 面板还活着吗（点了坏文件之后还能不能继续用）
//     ③ 有没有未捕获的错误冒到 `window`
// B5 数据层：宿主对地址 throw 时 openInSidebar 仍要返回人话、不把异常漏到 window
//
// 退役后详情里不再有「在侧栏打开」按钮，因此不能靠真面板点击渲染出该动作；
// 但 tab 注入面仍保留通用 openFile(relPath) 数据能力，因此直接经该面验证失败语义。
// 真面板渲染路径的回归由上方「退役守卫」覆盖：任何详情点击都不得调用 openResource，更不得抛出。
test('⭐⭐ B5：宿主对地址 throw 时 openFile 返回人话且不向 window 漏异常；真面板点击不触发它', async () => {
  const opened: string[] = []
  const regs = captureRegistrationsForThrow(opened)
  const tab = regs.find((r) => r.key === TAB_SLOT)!
  const face = withWorkspace(tab.opts.inject('session-throw', { dataSource: 'snapshot' }))

  let thrown: string | null = null
  let err: unknown
  try {
    err = face.openFile('2026-10/12/上游--20261012-1/a.md')
  } catch (e: any) {
    thrown = String((e && e.message) || e)
  }
  assert.equal(thrown, null, 'openInSidebar 必须接住宿主的 throw：' + thrown)
  assert.equal(typeof err, 'string', '失败时应返回人话字符串：' + String(err))
  assert.match(err as string, /打不开/, '提示要走翻译键 detail.openFail：' + String(err))
  // 宿主收到地址后抛了：异常被接住，但地址确实已发出（所以这里记到的是那一次尝试，不是"成功打开"）
  assert.equal(opened.length, 1, 'openInSidebar 先调宿主再捕获它的 throw，只发一次地址')

  // 同一只假宿主里真渲染面板：点开详情不许调用已会 throw 的 openResource，也不许有错冒到 window
  const winErrors: string[] = []
  const onErr = (e: any) => winErrors.push(String((e && (e.message || (e.error && e.error.message))) || e))
  dom.window.addEventListener('error', onErr)
  const holder = dom.window.document.createElement('div')
  dom.window.document.body.appendChild(holder)
  const r = createRoot(holder)
  const boundaryErrors: unknown[] = []
  class B extends React.Component {
    state: { error: Error | null } = { error: null }
    static getDerivedStateFromError(error: Error) {
      return { error }
    }
    componentDidCatch(error: Error) {
      boundaryErrors.push(error)
    }
    render() {
      return this.state.error ? React.createElement('pre', null, 'CRASH') : (this.props as any).children
    }
  }
  try {
    await act(async () => {
      r.render(React.createElement(B, null, React.createElement(tab.comp, { ...face, useProjection, sessionId: 'session-throw' })))
    })
    await flush(80)
    const card = holder.querySelector('[data-sanji-card]')!
    assert.ok(card, '要有卡片')
    await click(card)
    assert.ok(holder.querySelector('[data-sanji-detail]'), '详情仍要能展开')
    assert.match(text(holder.querySelector('[data-sanji-detail]')), /决策历史/, '详情内容仍正常')
  } finally {
    dom.window.removeEventListener('error', onErr)
    await act(async () => { r.unmount() })
    holder.remove()
  }
  assert.deepEqual(winErrors, [], '⚠️ 不许有未捕获错误冒到 window：' + JSON.stringify(winErrors))
  assert.deepEqual(boundaryErrors, [], '错误边界不该收到错')
  assert.equal(opened.length, 1, '只有显式调用过数据层 openFile 的那一次，真面板渲染/点详情不调用 openResource')
})

/** 给 throw 测试用：假 ctx 的 openResource 会 throw，并登记调用 */
function captureRegistrationsForThrow(opened: string[]) {
  const regs: any[] = []
  const ctx: any = {
    get: () => undefined,
    effect: (cb: any) => {
      cb()
      return () => {}
    },
    locale: { register: () => () => {} },
    remote: {
      workspaceFiles: {
        read: async () => ({ ok: true, value: { offset: 1, lines: 1, eof: true, text: THROW_FIXTURE } }),
      },
    },
    sidebarRight: {
      openResource: (a: unknown) => {
        opened.push(String(a))
        throw new Error('no handler for this address')
      },
      openTab: () => undefined,
    },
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
  return regs
}
const THROW_FIXTURE = JSON.stringify({
  generatedAt: '2026-10-13T12:00:00.000Z',
  entities: [
    {
      id: '20261013-1', name: '抛错样本', status: 'active', entry: 'docs/START.md',
      createdAt: '2026-10-13T01:00:00.000Z', lastActiveAt: '2026-10-13T02:00:00.000Z',
      sources: [{ entity: '20261012-1', dir: '2026-10/12/上游--20261012-1', at: '2026-10-13T01:00:00.000Z', files: ['a.md'] }],
      delivers: [],
      events: [{ at: '2026-10-13T01:00:00.000Z', type: 'init' }, { at: '2026-10-13T01:30:00.000Z', type: 'consume', by: '20261012-1', detail: { to: '20261013-1', files: ['a.md'] } }],
    },
  ],
  edges: [],
  counts: { total: 1, active: 1, closed: 0, edges: 1 },
})
test('⭐⭐ note 事件在面板上走人话，kind 不许以裸枚举上屏（P-2 同一条）', async () => {
  const FIX = {
    generatedAt: '2026-11-13T12:00:00.000Z',
    entities: [
      {
        id: '20261113-1',
        name: '一个实体',
        status: 'active',
        sessionId: null,
        createdAt: '2026-11-13T01:00:00.000Z',
        lastActiveAt: '2026-11-13T05:00:00.000Z',
        sources: [],
        delivers: [],
        events: [
          { at: '2026-11-13T01:00:00.000Z', type: 'init' },
          {
            at: '2026-11-13T03:00:00.000Z',
            type: 'note',
            detail: { kind: 'decision', text: '选 A 不选 B：B 要求上游先动' },
          },
          {
            at: '2026-11-13T04:00:00.000Z',
            type: 'note',
            detail: { kind: 'wait', text: '在等策划确认额度' },
          },
          {
            at: '2026-11-13T05:00:00.000Z',
            type: 'note',
            detail: { kind: 'goal', text: '目标改成先做 Y' },
          },
          {
            at: '2026-11-13T05:30:00.000Z',
            type: 'note',
            detail: { kind: 'progress', text: '只验到单测一级，没跑真机' },
          },
        ],
      },
    ],
    edges: [],
    counts: { total: 1, active: 1, closed: 0, edges: 0 },
  }
  const { container, errors } = await openPanel(JSON.stringify(FIX))
  assert.deepEqual(errors, [], '不该抛')
  //  事件时间线在详情里 ⇒ 必须先点开卡片（不点的话正文里根本没有事件）
  await openCard(container, /一个实体/)

  const t = text(container)

  // ① 事件名有人话
  assert.match(t, /记录/, 'note 要有人话「记录」，不能是裸的 note')
  // ② 四种 kind 都翻成人话
  assert.match(t, /决定/, 'decision 要翻成「决定」')
  assert.match(t, /在等/, 'wait 要翻成「在等」')
  assert.match(t, /目标变了/, 'goal 要翻成「目标变了」')
  assert.match(t, /验证边界/, 'progress 要翻成「验证边界」')
  // ③ 正文上屏
  assert.match(t, /选 A 不选 B/, 'note 的正文必须显示')
  // ④  反向：内部枚举不许上屏
  for (const banned of ['decision', 'wait', 'goal', 'progress']) {
    assert.ok(
      !new RegExp('\\b' + banned + '\\b').test(t),
      '不许把裸 kind「' + banned + '」放上屏：' + t.slice(0, 400),
    )
  }
  assert.ok(!/\bnote\b/.test(t), '不许把裸 type「note」放上屏：' + t.slice(0, 400))
})

test('⭐ note 认不出的 kind 照原样显示（账本可能被手改，不许静默丢）', async () => {
  const FIX = {
    generatedAt: '2026-11-13T12:00:00.000Z',
    entities: [
      {
        id: '20261113-2',
        name: '手改过的实体',
        status: 'active',
        sessionId: null,
        createdAt: '2026-11-13T01:00:00.000Z',
        lastActiveAt: '2026-11-13T02:00:00.000Z',
        sources: [],
        delivers: [],
        events: [
          { at: '2026-11-13T01:00:00.000Z', type: 'init' },
          {
            at: '2026-11-13T02:00:00.000Z',
            type: 'note',
            detail: { kind: 'unknown-kind', text: '这行要看得见' },
          },
        ],
      },
    ],
    edges: [],
    counts: { total: 1, active: 1, closed: 0, edges: 0 },
  }
  const { container, errors } = await openPanel(JSON.stringify(FIX))
  assert.deepEqual(errors, [], '不该抛')
  await openCard(container, /手改过的实体/)
  const t = text(container)
  assert.match(t, /unknown-kind/, '认不出的 kind 要原样显示，不能变成空白')
  assert.match(t, /这行要看得见/, '正文仍然要显示')
})
