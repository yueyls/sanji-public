import { workspace } from './workspace.ts'
// tests/contract.test.ts —— Remote 调用的实参契约测试
//
// 面板调 remote.workspaceFiles 时，第一实参必须是 sessionId 字符串而非对象
// 若传对象，宿主侧解析不出会话会报 gateway/lookup-not-found，面板一个实体都读不到
// 调用点把失败兜底吞掉，表现是面板空了不是报错，所以必须单独断言 violations，不靠异常传递
//
// 夹具签名若写成 list(_scope, p) 忽略第一参，传字符串还是对象测试一律绿
// 宿主面的 ctx.workspaceFiles 收的是对象，把宿主面形状抄到客户端调用上会解析不出会话
import { test } from 'node:test'
import assert from 'node:assert/strict'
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
await import('../client.js?contract')
assert.ok(captured, 'client.js 没有调用 window.__ModuleLoader__.load')
const def: Loaded = captured

const SID = 'session-contract'

/**
 * 照真契约校验实参的假 remote，不读文件系统
 * 第一参不写成 _scope，否则夹具会忽略它、失去判据
 */
function strictRemote() {
  const violations: string[] = []
  /** [方法名, 收到的第一参类型, 收到的第一参值]，用来做没空跑的元断言 */
  const seen: [string, string, unknown][] = []

  function checkFirst(label: string, scope: unknown) {
    seen.push([label, typeof scope, scope])
    // 真契约：wire 类型是 `SessionId` ⇒ 必须是非空字符串
    if (typeof scope !== 'string' || scope === '') {
      violations.push(
        label + ' 的第 1 个实参必须是 SessionId 字符串，收到 ' +
          (scope === null ? 'null' : typeof scope) + '：' + JSON.stringify(scope),
      )
      throw new Error('workspace-file/lookup-failed: ' + label + ' bad scope')
    }
  }

  return {
    violations,
    seen,
    workspaceFiles: {
      async list(scope: unknown, p: { path: string }) {
        checkFirst('workspaceFiles.list', scope)
        return { ok: true, value: { path: p.path, entries: [], truncated: false } }
      },
      async read(scope: unknown, p: { path: string }) {
        checkFirst('workspaceFiles.read', scope)
        // 给一份最小但合法的快照，让快照那条路也能走完，否则它只报快照是空的
        const text = JSON.stringify({ entities: [], edges: [], counts: { total: 0, active: 0, closed: 0, edges: 0 } })
        return { ok: true, value: { offset: 1, lines: 1, eof: true, text: text } }
      },
      changes(scope: unknown) {
        checkFirst('workspaceFiles.changes', scope)
        return (async function* () {
          /* 空流：本文件只校验调用形状，不校验刷新 */
        })()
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
  const tab = regs.find((r) => r.key === 'sidebar.right.pane.tab')
  assert.ok(tab, '缺 tab 正文注册')
  return (tab.opts.inject as (s?: string, a?: unknown) => Record<string, any>)(SID, {})
}

// 元断言先行：假实现必须有牙
// 若假实现永远不记录 violation，下面那些 violations.length === 0 会全过，成了假绿

test('⭐ 元断言：校验器**真的会咬** —— 传对象必须被记下来', async () => {
  const r = strictRemote()
  const bad = { sessionId: SID }
  await assert.rejects(
    () => (r.workspaceFiles.list as any)(bad, '.'),
    /lookup-failed/,
    '传对象必须失败（照真契约：查不到会话）',
  )
  assert.equal(r.violations.length, 1, '必须记下 1 条 violation')
  assert.match(r.violations[0], /必须是 SessionId 字符串/, 'violation 要说清期望：' + r.violations[0])
})

test('⭐⭐ 契约：读快照那条路 —— `read` 的第 1 参必须是 SessionId 字符串', async () => {
  const r = strictRemote()
  const face = wire(r)
  await face.readView('snapshot', workspace)
  assert.deepEqual(r.violations, [], '⚠️ 实参形状违约（详见文件头三份取证）：\n  ' + r.violations.join('\n  '))
  // 元断言：真的调到了，否则上面那条是空跑
  assert.ok(
    r.seen.some((s) => s[0] === 'workspaceFiles.read' && s[1] === 'string'),
    '要真的用字符串会话 id 调过 read，实测：' + JSON.stringify(r.seen),
  )
})

test('⭐⭐ 契约：直读账本那条路 —— `list` 的每一层都要 SessionId 字符串', async () => {
  const r = strictRemote()
  const face = wire(r)
  await face.readView('ledger', workspace)
  assert.deepEqual(r.violations, [], '⚠️ 实参形状违约：\n  ' + r.violations.join('\n  '))
  // 元断言：账本那条路必然要列目录扫年月/日/实体三层，没调过就说明路没走
  const lists = r.seen.filter((s) => s[0] === 'workspaceFiles.list')
  assert.ok(lists.length >= 1, '直读账本要列目录，实测只调了 ' + lists.length + ' 次')
})

test('⭐⭐ 契约：`changes`（自动刷新）—— 第 1 参也必须是 SessionId 字符串', async () => {
  const r = strictRemote()
  const face = wire(r)
  const dispose = face.watch(() => {}, '.sanji', workspace)
  dispose()
  assert.deepEqual(r.violations, [], '⚠️ 实参形状违约：\n  ' + r.violations.join('\n  '))
  // 元断言：订阅真的发出去了，watch 尽力而为、静默 no-op 也是合法结果
  // 不查这一下，violations 空就什么也证明不了
  assert.ok(
    r.seen.some((s) => s[0] === 'workspaceFiles.changes' && s[1] === 'string'),
    '要真的用字符串会话 id 订阅过 changes，实测：' + JSON.stringify(r.seen),
  )
})

// 缺 sessionId 的守卫要从真正可达的那条路验
// 若调 face.readView() 再断言正常路径不抛，什么都没验：
// readView 开头就 if (!sessionId) return {error}，scopedWf 的守卫在这条路上永远不可达
// 可达的是 watchView，它没有 sessionId 早退、整段只包在 try/catch 里
// 若用它来验抛了会扑空，因为它吞掉异常，判据只能是没把空串发出去


test('⭐⭐ 契约：`watch`（自动刷新）缺会话时**不发空串**给宿主 —— 守卫真的可达', async () => {
  const r = strictRemote()
  const regs: any[] = []
  const ctx: any = {
    get: () => undefined,
    effect: (cb: any) => {
      cb()
      return () => {}
    },
    locale: { register: () => () => {} },
    remote: r,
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
  const tab = regs.find((x) => x.key === 'sidebar.right.pane.tab')
  // 给一个空会话，模拟正文渲染了但没带上会话的降级路径
  const face = (tab.opts.inject as (s?: string, a?: unknown) => Record<string, any>)('', {})

  // watch 的契约是绝不抛，拿不到流就退回手点，这里不该抛
  assert.doesNotThrow(
    () => face.watch(() => {}, '.sanji', workspace),
    'watch 不许把守卫的抛漏出去（它的契约是绝不抛）',
  )

  // 本体：远端一次都没被调用
  // 若守卫失效，第 1 参会是空串，真宿主下查不到会话报 lookup-not-found
  // 而表现又是自动刷新没反应，是静默失败
  assert.deepEqual(
    r.seen,
    [],
    '⚠️ 缺会话时**不许**向远端发调用（否则发出去的是空串会话）：' + JSON.stringify(r.seen),
  )
  assert.deepEqual(r.violations, [], '也不该有违约：' + r.violations.join(' / '))
})

test('宿主不支持远程监听时轮询，取消后不再触发', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let changes = 0
  const face = wire({
    workspaceFiles: {
      read() { throw Error('unexpected read') },
      async *changes() { throw Error('workspace-file/watch-unsupported') },
    },
  })
  const dispose = face.watch(() => { changes++ }, '.sanji', { cwd: '/srv/build', hostId: 'build' })
  await new Promise(resolve => setImmediate(resolve))
  t.mock.timers.tick(15000)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(changes, 1)
  dispose()
  t.mock.timers.tick(30000)
  assert.equal(changes, 1)
})

test('缺少变更流时仍能轮询，卸载后清理计时器', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const face = wire({ workspaceFiles: { read() { throw Error('unexpected read') } } })
  let count = 0
  const stop = face.watch(() => { count++ }, '.sanji', workspace)
  t.mock.timers.tick(15000)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(count, 1)
  stop()
  t.mock.timers.tick(30000)
  assert.equal(count, 1)
})
