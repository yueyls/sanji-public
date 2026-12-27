import { useProjection } from './workspace.ts'
// tests/effects.test.ts —— 渲染期副作用的稳定性
//
// 别的测试只断言渲染出了什么，看不见 effect 被跑了几次
// 宿主的 slots.register(..., Body) 里 inject 是个工厂，渲染器每次渲染重新调用它
// 拿到的 props 每次都是新对象
// 若 effect 依赖数组里写了 props 或依赖 [props] 的 run
// 每次渲染都会退订再重订，连渲染 5 次会订阅 6 次、退订 5 次
// watchView 里的 changes 流每次都被 abort，自动刷新很难活到收到第一帧
// 判据是计数，不是渲染出什么，所以必须让同一条树经历多次渲染
import { test } from 'node:test'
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

let captured: any
;(dom.window as any).__ModuleLoader__ = { load: (d: any) => (captured = d) }
await import('../client.js')

const VIEW = JSON.stringify({
  generatedAt: '2026-10-13T12:00:00.000Z',
  entities: [
    {
      id: '20261013-1',
      name: 'A',
      status: 'active',
      sessionId: null,
      createdAt: '2026-10-13T01:00:00.000Z',
      lastActiveAt: '2026-10-13T02:00:00.000Z',
      sources: [],
      delivers: [],
      events: [],
    },
  ],
  edges: [],
  counts: { total: 1, active: 1, closed: 0, edges: 0 },
})

/**
 * 挂一条正文，并每次都新建 inject 面，模拟宿主每渲染调一次工厂
 * 返回各种计数
 */
async function mountWithCounts() {
  const regs: any[] = []
  const counts = { watch: 0, watchDispose: 0, read: 0, sessionTimes: 0 }

  const ctx: any = {
    get: () => undefined,
    effect: (cb: any) => {
      cb()
      return () => {}
    },
    locale: { register: () => () => {} },
    remote: {
      workspaceFiles: {
        read: async () => {
          counts.read++
          return { ok: true, value: { offset: 1, lines: 1, eof: true, text: VIEW } }
        },
        // 永不结束的流，模拟真的 changes
        changes: async function* () {
          await new Promise(() => {})
        },
      },
      session: { list: async () => ({ ok: true, value: [] }) },
    },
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
  captured.factory(() => React).apply(ctx)
  const tab = regs.find((r) => r.key === 'sidebar.right.pane.tab')!

  /** 每次调用都新建一个面，这正是宿主的行为，也是缺陷的触发条件 */
  const makeFace = () => {
    // 声明 'snapshot'，默认数据源是 'ledger' 直读账本，而这里只提供 view.json
    const f = tab.opts.inject('s1', { dataSource: 'snapshot' })
    const origWatch = f.watch
    const origSt = f.sessionTimes
    f.watch = (...args: any[]) => {
      counts.watch++
      const d = origWatch(...args)
      return () => {
        counts.watchDispose++
        if (typeof d === 'function') d()
      }
    }
    f.sessionTimes = (ids: any) => {
      counts.sessionTimes++
      return origSt(ids)
    }
    return { ...f, useProjection }
  }

  const c = dom.window.document.createElement('div')
  dom.window.document.body.appendChild(c)
  const root = createRoot(c)
  const errors: any[] = []
  class B extends React.Component {
    state = { e: null as any }
    static getDerivedStateFromError(e: any) {
      return { e }
    }
    componentDidCatch(e: any) {
      errors.push(e)
    }
    render() {
      return this.state.e ? React.createElement('pre', null, 'CRASH') : (this.props as any).children
    }
  }

  const render = async () => {
    await act(async () => {
      root.render(React.createElement(B, null, React.createElement(tab.comp, makeFace())))
    })
    await act(async () => {
      await new Promise((r) => setTimeout(r, 60))
    })
  }

  await render()
  return { c, counts, render, errors }
}

test('⭐⭐ 反复渲染**不许**反复订阅 changes 流（审查时抓到的真缺陷）', async () => {
  const { counts, render, errors } = await mountWithCounts()
  assert.deepEqual(errors, [], '不该抛')
  assert.equal(counts.watch, 1, '首次挂载应订阅 1 次，实际 ' + counts.watch)

  // 再渲染 5 次，每次都传新的 inject 面，宿主就是这么做的
  for (let i = 0; i < 5; i++) await render()

  assert.equal(
    counts.watch,
    1,
    '⚠️ watch 被调了 ' + counts.watch + ' 次 —— 每次渲染都重新订阅，' +
      '而 `watchView` 每次都会 abort 旧流 ⇒ **changes 流被反复掐断**，自动刷新形同虚设。' +
      '修法：把 inject 面放进 ref，effect 依赖数组里**不要**出现 `props`。',
  )
  assert.equal(counts.watchDispose, 0, '订阅不该被退掉（' + counts.watchDispose + ' 次）')
})

test('⭐ 反复渲染不许反复读快照（读快照只该在挂载/换会话时发生）', async () => {
  const { counts, render, errors } = await mountWithCounts()
  assert.deepEqual(errors, [], '不该抛')
  const afterMount = counts.read
  assert.ok(afterMount >= 1, '挂载时至少要读一次')

  for (let i = 0; i < 5; i++) await render()

  // 判据用不随渲染次数增长，而不是恰好等于 1
  // 首次读 + 会话时间查询可能合法地多跑一次，StrictMode 或挂载顺序
  // 但绝不该跟着渲染次数线性增长
  assert.ok(
    counts.read <= afterMount + 1,
    '读了 ' + counts.read + ' 次（挂载时 ' + afterMount + '）—— 不该随渲染次数增长',
  )
  assert.ok(
    counts.sessionTimes <= afterMount + 1,
    '会话时间查了 ' + counts.sessionTimes + ' 次（挂载时 ' + afterMount + '）—— 同上',
  )
})

test('⭐ 手动「刷新」仍然能工作（别为了"不重复"把该做的也省掉）', async () => {
  // 这条是上一条的反面守卫：把依赖收紧之后
  // 很容易顺手把用户点刷新要真的重读也一起弄坏，依赖空数组的经典误伤
  const { c, counts, errors } = await mountWithCounts()
  assert.deepEqual(errors, [], '不该抛')
  const before = counts.read

  const refresh = Array.from(c.querySelectorAll('button')).find((b) => /^刷新$/.test((b.textContent || '').trim()))
  assert.ok(refresh, '要有「刷新」按钮')
  await act(async () => {
    refresh!.dispatchEvent(new dom.window.MouseEvent('click', { bubbles: true }))
  })
  await act(async () => {
    await new Promise((r) => setTimeout(r, 60))
  })

  assert.ok(counts.read > before, '点「刷新」必须**真的重读**（先前 ' + before + '，现在 ' + counts.read + '）')
})
