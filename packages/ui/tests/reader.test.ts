import { relative, useProjection } from './workspace.ts'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

const { window } = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true })
Object.assign(globalThis, { window, document: window.document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
const React = (await import('react')).default
const { act } = React
const { createRoot } = await import('react-dom/client')
let definition: any
;(window as any).__ModuleLoader__ = { load(d: any) { definition = d } }
await import('../client.js?reader')

const id = '20261205-1'
const month = '.sanji/2026-12'
const day = month + '/05'
const base = day + '/' + id
const legacy = day + '/旧名--' + id
const doc = '草案 #1.md'
const file = (name: string) => ({ type: 'file', name })
const dir = (name: string) => ({ type: 'directory', name })
const ok = (value: unknown) => ({ ok: true, value })
const failure = (code: string, kind?: string) => ({ ok: false, error: { code: 'workspace-file/' + code, details: { kind } } })

async function render(t: TestContext, wide = false) {
  const listed: string[] = []
  const reads: { path: string, sid: string, signal: AbortSignal, offset: number, limit: number }[] = []
  const tree: Record<string, ReturnType<typeof file>[]> = {
    '.': [dir('.sanji')], '.sanji': [dir('2026-12')], [month]: [dir('05')], [day]: [dir(id), dir('20261205-2'), dir('旧名--' + id)],
  }
  for (const path of [base, legacy]) {
    tree[path] = [file('HANDOFF.md'), dir('docs'), dir('scripts'), dir('link'), file('empty'), file('large'), file('图片.png'), file('late')]
    tree[path + '/docs'] = [file('INDEX.md')]
    tree[path + '/scripts'] = [dir('nested'), file('script.js')]
    tree[path + '/scripts/nested'] = [file(doc), file('../bad'), file('a/b'), file('C:drive'), file('a\\b'), file('NUL'), file('.'), dir('..')]
  }
  const delayed = Promise.withResolvers<unknown>()
  const workspaceFiles = {
    async list(sid: string, location: { path: string }) {
      const path = relative(location)
      listed.push(path)
      return tree[path] ? ok({ entries: tree[path], path: path === '.' ? '' : path, truncated: path.endsWith('/nested') }) : failure('not-found')
    },
    async stat(sid: string, location: { path: string }) {
      const path = relative(location)
      return failure('not-regular-file', path.endsWith('/link') ? 'symlink' : 'directory')
    },
    async read(sid: string, location: { path: string }, range: { offset: number, limit: number }, signal: AbortSignal) {
      const path = relative(location)
      if (path.endsWith('/20261205-2/entity.yaml')) return ok({ text: JSON.stringify({ id: '20261205-2', name: '样例乙' }), eof: true })
      if (path.endsWith('/entity.yaml')) return ok({ text: JSON.stringify({ id, name: '样例', entry: 'docs/INDEX.md' }), eof: true })
      reads.push({ sid, path, ...range, signal })
      if (path.endsWith('/late')) return delayed.promise
      if (path.endsWith('/large')) return failure('too-large')
      if (path.endsWith('.png')) return failure('not-text')
      if (path.endsWith('/empty')) return ok({ text: '', lines: 0, eof: true })
      if (path.endsWith(doc) && range.offset === 1) return ok({ text: Array(range.limit).fill('<img src=x>').join('\n'), lines: range.limit, eof: false })
      if (path.endsWith(doc) && range.offset === range.limit + 1) return ok({ text: '短页\n第二行', lines: 2, eof: false })
      return ok({ offset: range.offset, text: sid + ' · ' + path, lines: 1, eof: true })
    },
  }
  const panel = mount(t, wide, workspaceFiles)
  await panel.session('s1')
  await panel.card()
  return { ...panel, reads, listed, delayed }
}

function mount(t: TestContext, wide: boolean, workspaceFiles: unknown, services = {}, primitives = {}) {
  const opened: string[] = []
  const slots = new Map()
  definition.factory((id: string) => id === 'react' ? React : primitives).apply({
    ...services,
    effect: (cb: any) => cb(), remote: { workspaceFiles },
    sidebarRight: { openResource: (address: string) => opened.push(address) },
    sidebarRightTabs: { register: () => () => {} },
    slots: {
      inject: (_key: string, cb: any) => cb(),
      register: (opts: any, component: any) => slots.set(opts.name, { opts, component }),
    },
  })
  const slot = slots.get(wide ? 'conversation.view' : 'sidebar.right.pane.tab')
  const area = document.body.appendChild(document.createElement('div'))
  const root = createRoot(area)
  t.after(async () => { await act(async () => root.unmount()); area.remove() })
  const session = async (sessionId: string, project: (key: string) => unknown = useProjection) => act(async () => {
    root.render(React.createElement(slot.component, { useProjection: project, sessionId, ...(wide ? {} : slot.opts.inject(sessionId)) }))
  })
  const click = async (selector: string) => {
    const el = area.querySelector<HTMLElement>(selector)
    assert.ok(el, selector + area.textContent)
    await act(async () => el.click())
  }
  const button = async (label: string) => {
    const button = [...area.querySelectorAll('button')].find(b => b.textContent === label)
    assert.ok(button, label + area.textContent)
    await act(async () => button.click())
  }
  const select = (path: string) => click('[data-sanji-file="' + path + '"]')
  const card = () => click('[data-sanji-card="' + id + '"]')
  return { area, select, click, button, opened, card, session }
}

test('右栏提供自己的滚动层和客户端版本', async t => {
  const { area } = await render(t)
  assert.equal((area.firstElementChild as HTMLElement).style.overflow, 'auto')
  assert.equal(area.querySelector('[data-sanji-version]')?.textContent, 'Sanji 0.2.2-dev')
  const shortcut = area.querySelector('[data-sanji-material="HANDOFF.md"]')!
  assert.match(shortcut.textContent!, /↗/)
  assert.match(shortcut.getAttribute('aria-label')!, /在宿主中打开.*HANDOFF/)
})

test('重排后仍在原实体的原文件和页码', async t => {
  const { area, select, button, reads } = await render(t)
  const first = () => area.querySelector<HTMLElement>('[data-sanji-card]')!.dataset.sanjiCard
  assert.equal(first(), '20261205-2')
  await select('scripts')
  await select('scripts/nested')
  await select('scripts/nested/' + doc)
  await button('下一页')
  const sort = area.querySelector<HTMLSelectElement>('select[aria-label=sort]')!
  await act(async () => {
    sort.value = 'name'
    sort.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  assert.equal(first(), id)
  assert.equal(area.querySelector('pre')?.textContent, '短页\n第二行')
  assert.equal(reads.length, 2)
})

test('窄栏：按需逐层浏览；不跟随目录链接，不把不安全条目拼进地址', async t => {
  const { area, select, listed, reads, button, click, opened } = await render(t)
  assert.ok(!listed.includes(base + '/scripts'))
  assert.equal(reads.length, 0)
  await click('[data-sanji-material="HANDOFF.md"]')
  assert.deepEqual(opened, ['dsh-resource://file/session/s1/C:/project/' + base + '/HANDOFF.md'])
  await select('link')
  assert.match(area.textContent!, /无法读取此目录/)
  assert.ok(!listed.includes(base + '/link'))
  await button('上一级')
  await select('scripts')
  assert.ok(!listed.includes(base + '/scripts/nested'))
  await select('scripts/nested')
  assert.deepEqual([...area.querySelectorAll<HTMLElement>('[data-sanji-file]')].map(b => b.dataset.sanjiFile), ['scripts/nested/' + doc])
  assert.match(area.textContent!, /仅显示部分文件/)
  await button('根目录')
  assert.ok(area.querySelector('[data-sanji-files=""]'))
})

test('主区：全实体按路径查找，不读正文；分页纯文本、宿主打开、返回保留查询', async t => {
  const { area, select, button, listed, reads, opened } = await render(t, true)
  const input = () => area.querySelector<HTMLInputElement>('[data-sanji-files] input')!
  const query = 'NESTED/草案'
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(input(), query)
    input().dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  await act(async () => { await new Promise(resolve => setTimeout(resolve, 210)) })
  assert.ok(!listed.includes(base + '/link'))
  assert.equal(reads.length, 0)
  assert.equal(area.querySelectorAll('[data-sanji-file]').length, 1)
  const path = 'scripts/nested/' + doc
  area.querySelector<HTMLElement>('[data-sanji-file]')!.parentElement!.scrollTop = 40
  await select(path)
  assert.equal(document.activeElement?.textContent, '返回列表')
  assert.equal(reads[0].offset, 1)
  assert.ok(reads[0].limit > 0 && reads[0].limit <= 200)
  assert.match(area.querySelector('pre')!.textContent!, /<img src=x>/)
  assert.ok(!area.querySelector('pre img'))
  await button('下一页')
  assert.equal(reads[1].offset, reads[0].limit + 1)
  await button('下一页')
  assert.equal(reads[2].offset, reads[1].offset + 2)
  assert.equal(area.querySelector('pre')!.textContent, 's1 · ' + base + '/' + path)
  await button('上一页')
  assert.equal(reads[3].offset, reads[1].offset)
  await button('上一页')
  assert.equal(reads[4].offset, 1)
  await button('打开原文')
  assert.deepEqual(opened, ['dsh-resource://file/session/s1/C:/project/' + base + '/scripts/nested/' + encodeURIComponent(doc)])
  await button('返回列表')
  assert.equal(input().value, query)
  assert.equal(document.activeElement, area.querySelector('[data-sanji-file]'))
  assert.equal(document.activeElement?.parentElement?.scrollTop, 40)
  await button('清空')
  await select('HANDOFF.md')
  assert.equal(reads.at(-1)!.path, base + '/HANDOFF.md')
})

test('非文本、空文件和大页都有明确反馈，仍可返回或打开原文', async t => {
  const { area, select, button } = await render(t)
  for (const [path, message] of [['large', /文本页过大/], ['图片.png', /非 UTF-8/], ['empty', /空文件/]] as const) {
    await select(path)
    assert.match(area.querySelector('[data-sanji-reader]')!.textContent!, message)
    assert.ok(!area.querySelector('pre'))
    await button('打开原文')
    await button('返回列表')
  }
})

test('同一 ID 的新旧目录及两个会话隔离；迟到的正文不覆盖新选择', async t => {
  const { area, select, button, reads, delayed, card, session } = await render(t)
  await select('late')
  await session('s2')
  assert.ok(reads[0].signal.aborted)
  assert.ok(!area.querySelector('[data-sanji-reader]'))
  await card()
  await select('HANDOFF.md')
  await act(async () => delayed.resolve(ok({ text: '迟到', lines: 1, eof: true })))
  assert.equal(area.querySelector('pre')!.textContent, 's2 · ' + base + '/HANDOFF.md')
  await button('旧目录')
  await card()
  await select('HANDOFF.md')
  assert.equal(area.querySelector('pre')!.textContent, 's2 · ' + legacy + '/HANDOFF.md')
})

type Location = { path: string, hostId?: string }

for (const wide of [false, true]) test((wide ? '主区' : '侧栏') + '同一会话切换 checkout 后只显示新根，取消旧账本、预览和监听', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const a = 'C:/repo/checkout A'
  const b = 'D:/work/checkout B'
  const watches: { location: Location, signal: AbortSignal, change: () => void }[] = []
  const lateLedger = Promise.withResolvers<unknown>()
  const latePage = Promise.withResolvers<unknown>()
  const calls: { op: string, sid: string, location: Location, signal: AbortSignal }[] = []
  const tree: Record<string, ReturnType<typeof file>[]> = {
    '.': [dir('.sanji')], '.sanji': [dir('2026-12')], [month]: [dir('05')], [day]: [dir(id)], [base]: [file('HANDOFF.md')],
  }
  let delayed = false
  let version = 1
  const workspaceFiles = {
    list(sid: string, location: Location, signal: AbortSignal) {
      calls.push({ op: 'list', sid, location, signal })
      const root = location.path.startsWith(a) ? a : b
      const p = location.path.slice(root.length + 1) || '.'
      const path = root.slice(root.lastIndexOf('/') + 1) + (p === '.' ? '' : '/' + p)
      return tree[p] ? ok({ entries: tree[p], path, truncated: false }) : failure('not-found')
    },
    stat(sid: string, location: Location, signal: AbortSignal) {
      calls.push({ op: 'stat', sid, location, signal })
      return failure('not-regular-file', 'directory')
    },
    read(sid: string, location: Location, _: unknown, signal: AbortSignal) {
      calls.push({ op: 'read', sid, location, signal })
      const fromA = location.path.startsWith(a)
      if (location.path.endsWith('/entity.yaml')) {
        if (fromA && delayed) return lateLedger.promise
        const name = fromA ? '项目甲' : '项目乙' + version
        return ok({ text: JSON.stringify({ id, name }), eof: true })
      }
      return fromA ? latePage.promise : ok({ text: '乙的交接', lines: 1, eof: true })
    },
    async *changes(sid: string, location: Location, signal: AbortSignal) {
      calls.push({ op: 'changes', sid, location, signal })
      const next = Promise.withResolvers<void>()
      watches.push({ location, signal, change: next.resolve })
      await next.promise
      yield { kind: 'change' }
      await new Promise<void>(resolve => signal.addEventListener('abort', () => resolve(), { once: true }))
    },
  }
  const { area, card, session, select, click, opened } = mount(t, wide, workspaceFiles)
  let projection: Record<string, unknown> = { workingDirectory: 'C:\\repo\\checkout A\\', workingDirectoryHost: null }
  const listeners = new Set<() => void>()
  const subscribe = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn) } }
  const project = (key: string) => React.useSyncExternalStore(subscribe, () => projection[key])
  const switchTo = async (next: Record<string, unknown>) => act(async () => {
    projection = next
    for (const listener of listeners) listener()
  })
  await session('fixed', project)
  const banner = () => area.querySelector<HTMLElement>('[data-sanji-workspace]')!
  assert.match(banner().textContent!, /checkout A/)
  assert.equal(banner().title, a + '/.sanji')
  assert.match(area.textContent!, /项目甲/)
  await card()
  await select('HANDOFF.md')
  delayed = true
  await act(async () => watches[0].change())
  await act(async () => t.mock.timers.tick(400))
  const pending = calls.filter(c => c.op === 'read').slice(-2)
  assert.deepEqual(pending.map(c => c.location.path), [a + '/' + base + '/HANDOFF.md', a + '/' + base + '/entity.yaml'])
  const before = calls.length
  await switchTo({ workingDirectory: b, workingDirectoryHost: null })
  assert.ok(watches[0].signal.aborted)
  assert.ok(pending.every(c => c.signal.aborted))
  assert.deepEqual(watches.map(w => w.location), [{ path: a + '/.sanji/view.json' }, { path: b + '/.sanji/view.json' }])
  assert.match(banner().textContent!, /checkout B/)
  assert.equal(banner().title, b + '/.sanji')
  assert.match(area.textContent!, /项目乙1/)
  await card()
  await select('HANDOFF.md')
  await click('[data-sanji-material="HANDOFF.md"]')
  assert.deepEqual(opened, ['dsh-resource://file/session/fixed/D:/work/checkout%20B/' + base + '/HANDOFF.md'])
  await act(async () => {
    lateLedger.resolve(ok({ text: JSON.stringify({ id, name: '过时账本' }), eof: true }))
    latePage.resolve(ok({ text: '过时交接', lines: 1, eof: true }))
  })
  assert.doesNotMatch(area.textContent!, /项目甲|过时/)
  assert.equal(area.querySelector('pre')?.textContent, '乙的交接')
  version++
  await act(async () => watches[1].change())
  await act(async () => t.mock.timers.tick(400))
  assert.match(area.textContent!, /项目乙2/)
  assert.deepEqual(new Set(calls.slice(before).map(c => c.op)), new Set(['list', 'read', 'stat', 'changes']))
  assert.ok(calls.slice(before).every(c => c.sid === 'fixed' && !c.location.hostId && c.location.path.startsWith(b)))

  const start = calls.length
  await switchTo({ workingDirectory: b, workingDirectoryHost: { id: 'build 1', cwd: b } })
  assert.ok(watches[1].signal.aborted)
  assert.match(banner().textContent!, /build 1.*checkout B/)
  await card()
  await select('HANDOFF.md')
  await click('[data-sanji-material="HANDOFF.md"]')
  assert.equal(opened[1], opened[0] + '?host=build%201')
  assert.deepEqual(new Set(calls.slice(start).map(c => c.op)), new Set(['list', 'read', 'stat', 'changes']))
  assert.ok(calls.slice(start).every(c => c.location.hostId === 'build 1' && c.location.path.startsWith(b)))

  const count = calls.length
  for (const unresolved of [
    { workingDirectory: b },
    { workingDirectory: 'relative', workingDirectoryHost: null },
    { workingDirectory: b, workingDirectoryHost: { id: 'build 1' } },
    { workingDirectory: b, workingDirectoryHost: null, sanjiDataRoot: '../other' },
  ]) {
    await switchTo(unresolved)
    assert.equal(calls.length, count)
    assert.equal(banner(), null)
    assert.match(area.textContent!, /工作目录尚未解析/)
  }
  assert.ok(watches[2].signal.aborted)
})

test('盘符根、UNC 和远程根保留绝对路径，切换数据根时读和监听同步', async t => {
  const calls: Location[] = []
  const { session } = mount(t, false, {
    list(_: string, location: Location) {
      calls.push(location)
      return ok({ entries: [] })
    },
    read() { throw Error('unexpected read') },
    async *changes(_: string, location: Location) {
      calls.push(location)
      await new Promise(() => {})
    },
  })
  const project = (cwd: string, dataRoot: string, hostId?: string) => (key: string) => {
    if (key === 'workingDirectoryHost') return hostId ? { id: hostId, cwd } : null
    if (key === 'sanjiDataRoot') return dataRoot
    if (key === 'workingDirectory') return hostId ? 'C:\\unused' : cwd
  }
  await session('s', project('E:\\', '.custom'))
  await session('s', project('E:\\', 'records'))
  await session('s', project('\\\\fileserver\\资料\\测试', '.sanji'))
  await session('s', project('/', '.sanji', 'build'))
  assert.deepEqual(calls, [
    { path: 'E:/.custom' }, { path: 'E:/.custom/view.json' },
    { path: 'E:/records' }, { path: 'E:/records/view.json' },
    { path: '//fileserver/资料/测试/.sanji' }, { path: '//fileserver/资料/测试/.sanji/view.json' },
    { path: '/.sanji', hostId: 'build' }, { path: '/.sanji/view.json', hostId: 'build' },
  ])
})

for (const wide of [false, true]) test((wide ? '主区' : '侧栏') + '空库标识和订阅就绪前首次写入', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  let version: string | null = null
  let lists = 0
  const ready = Promise.withResolvers<void>()
  const { area, session } = mount(t, wide, {
    stat: () => version ? ok({ version }) : failure('not-found'),
    list: () => { lists++; return version ? ok({ entries: [] }) : failure('not-found') },
    read() { throw Error('unexpected read') },
    async *changes() {
      await ready.promise
      yield ok({ kind: 'ready' })
      await new Promise(() => {})
    },
  })
  await session('s')
  assert.match(area.textContent!, /当前工作区暂无实体/)
  assert.equal(area.querySelector<HTMLElement>('[data-sanji-workspace]')?.title, 'C:/project/.sanji')
  assert.equal(lists, 1)
  version = 'created'
  await act(async () => ready.resolve())
  await act(async () => t.mock.timers.tick(400))
  assert.equal(lists, 2)
})

test('ready 不重复读取，合并连续变化与忙时重扫，手动刷新和切换取消队列', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const requests: { signal: AbortSignal, finish: () => void }[] = []
  let emit: (frame: unknown) => void
  const { session, button } = mount(t, false, {
    stat: () => ok({ version: 'current' }),
    async list(_: string, _location: Location, signal: AbortSignal) {
      const next = Promise.withResolvers<void>()
      requests.push({ signal, finish: next.resolve })
      if (requests.length > 1) await next.promise
      return ok({ entries: [] })
    },
    read() { throw Error('unexpected read') },
    async *changes() {
      yield { kind: 'ready' }
      for (;;) {
        const next = Promise.withResolvers<unknown>()
        emit = next.resolve
        yield await next.promise
      }
    },
  })
  const tick = (ms: number) => act(async () => t.mock.timers.tick(ms))
  const changed = () => act(async () => emit(ok({ kind: 'change' })))
  const finish = (i: number) => act(async () => requests[i].finish())
  await session('initial')
  await tick(800)
  assert.equal(requests.length, 1)
  await changed()
  await tick(300)
  await changed()
  await tick(399)
  assert.equal(requests.length, 1)
  await tick(1)
  assert.equal(requests.length, 2)
  for (let i = 0; i < 3; i++) {
    await changed()
    await tick(450)
  }
  assert.equal(requests.length, 2)
  assert.equal(requests[1].signal.aborted, false)
  await finish(1)
  assert.equal(requests.length, 3)
  await changed()
  await button('刷新')
  assert.ok(requests[2].signal.aborted)
  assert.equal(requests.length, 4)
  await finish(2)
  await finish(3)
  await tick(800)
  assert.equal(requests.length, 4)
  await changed()
  await button('自动刷新：开')
  await tick(800)
  assert.equal(requests.length, 4)
  await button('自动刷新：关')
  await changed()
  await session('next')
  await tick(800)
  assert.equal(requests.length, 5)
  await finish(4)
  await tick(800)
  assert.equal(requests.length, 5)
})

function decisionFixture(t: TestContext, wide: boolean) {
  const note = (id: string, kind: string, text: string, origin?: string, supersedes?: string[]) =>
    ({ id, at: '2026-12-06T12:00:00Z', type: 'note', detail: { kind, text, origin, supersedes } })
  const ledger = { id, name: '导出格式', event_log: [
    note('old', 'decision', '用户确认过吗？'),
    note('previous', 'progress', '旧阈值', 'assumption'),
    note('ignored', 'progress', '只是进展'),
    note('resolved', 'wait', '等待测试结果'),
    note('update', 'progress', '测试结束', undefined, ['resolved']),
    note('unresolved', 'wait', '等待设计评审'),
    note('assume', 'progress', '暂定保留空行', 'assumption'),
    note('feedback', 'progress', '大文件的导出速度有待提升', 'feedback'),
    note('rule', 'decision', '保留现有编码', 'project'),
    note('confirmed', 'decision', '新阈值', 'user', ['previous']),
    note('choice', 'decision', '采用缓冲区，见 `docs/方案.md`，跳过 `docs/../外部.md`', 'ai'),
  ] }
  const tree: Record<string, ReturnType<typeof dir>[]> = {
    '.': [dir('.sanji')], '.sanji': [dir('2026-12')], [month]: [dir('05')], [day]: [dir(id), dir('旧名--' + id)],
    [base]: [dir('docs')], [base + '/docs']: [file('方案.md')], [legacy]: [file('旧.md')],
  }
  const markdown = [
    '| 方案 | 准确性 |', '| --- | --- |', '| A | 高 |', '',
    '![外链](https://example.invalid/x.png)', '<script>test</script>', '',
    '```js', 'if (![1, 2].includes(k)) return;', '```', '',
    '行内 `![示例](url)`', '~~~~md', '![原文](https://example.invalid/a)', '~~~', '~~~~',
    '![引用][图]', '[图]: https://example.invalid/y.png',
  ].join('\n')
  const pages: string[] = []
  let fail = false
  const files = {
    list: async (_: unknown, loc: Location) => tree[relative(loc)] ? ok({ entries: tree[relative(loc)] }) : failure('not-found'),
    stat: () => failure('not-regular-file', 'directory'),
    read: (_: unknown, loc: Location) => {
      const path = relative(loc)
      if (path.endsWith('/entity.yaml')) return ok({ text: JSON.stringify(ledger), eof: true })
      pages.push(path)
      return fail ? failure('not-found') : ok({ text: markdown, offset: 1, eof: true })
    },
  }
  let editable = true
  const draft = ['原有草稿']
  let sent = 0
  const input = {
    canInsertReferences: () => editable,
    insertQuote: (text: string) => { draft.push(text); return true },
    submit: () => { sent++ },
  }
  const projection: Record<string, unknown> = { workingDirectory: 'C:\\project', workingDirectoryHost: null }
  const session = { projections: { faceOf: (key: string) => ({ getSnapshot: () => projection[key] }) } }
  let binding = { session, ctx: {} }
  const services = {
    sessions: { binding: (sid: string) => sid === 's1' ? binding : undefined },
    conversation: { input: { for: (scope: unknown) => { assert.equal(scope, binding.ctx); return input } } },
  }
  const primitives = {
    MarkdownText: ({ text, omitHtml }: { text: string, omitHtml: boolean }) => {
      assert.ok(omitHtml)
      assert.doesNotMatch(text, /!\[(外链|引用)\]/)
      return React.createElement('div', { 'data-rendered': '' }, text)
    },
  }
  const panel = mount(t, wide, files, services, primitives)
  const find = (q: string) => panel.area.querySelector<HTMLElement>(q)
  const listed = () => [...panel.area.querySelectorAll<HTMLElement>('[data-sanji-note]')].map(x => x.dataset.sanjiNote)
  const choose = async (value: string) => act(async () => {
    const select = find('[data-sanji-review] select') as HTMLSelectElement
    select.value = value
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
  const search = async (value: string) => act(async () => {
    const field = find('[data-sanji-review] input')!
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!.call(field, value)
    field.dispatchEvent(new window.Event('input', { bubbles: true }))
  })
  return { ...panel, find, listed, choose, search, tree, ledger, files, draft, pages, projection, markdown, sent: () => sent,
    lock(value: boolean) { editable = !value }, changeBinding() { binding = { ...binding } }, failRead() { fail = true } }
}

for (const wide of [false, true]) {
  const label = wide ? '主区' : '右栏'
  test(label + '方案按来源、关键词和完整取代关系筛选，未标来源的旧决定不算确认', async t => {
    const ui = decisionFixture(t, wide)
    await ui.session('s1')
    assert.match(ui.find('[data-sanji-card]')!.textContent!, /待核实 · 2/)
    await ui.card()
    await ui.click('[data-sanji-pending]')
    assert.deepEqual(ui.listed(), ['assume', 'unresolved'])
    await ui.choose('user')
    assert.deepEqual(ui.listed(), ['confirmed'])
    assert.match(ui.find('[data-sanji-note] details')!.textContent!, /旧阈值/)
    await ui.choose('replaced')
    assert.deepEqual(ui.listed(), ['resolved', 'previous'])
    assert.match(ui.find('[data-sanji-note=resolved] details')!.textContent!, /测试结束/)
    await ui.choose('unknown')
    assert.deepEqual(ui.listed(), ['old'])
    await ui.choose('decision')
    assert.deepEqual(ui.listed(), ['choice', 'confirmed', 'rule', 'old'])
    await ui.choose('all')
    assert.equal(ui.listed().length, 9)
    await ui.search('速度 大文件')
    assert.deepEqual(ui.listed(), ['feedback'])
    assert.match(ui.find('[data-sanji-note] strong')!.textContent!, /用户意见/)
    assert.equal(ui.pages.length, 0)
    await ui.choose('user')
    assert.deepEqual(ui.listed(), [])
    await ui.click('[data-sanji-pending]')
    assert.deepEqual(ui.listed(), ['assume', 'unresolved'])
  })

  test(label + '从预览直接查待核实会重置检索词和分页', async t => {
    const ui = decisionFixture(t, wide)
    const wait = ui.ledger.event_log.find(e => e.id === 'unresolved')!
    for (let i = 0; i < 20; i++) ui.ledger.event_log.push({ ...wait, id: 'wait-' + i })
    await ui.session('s1')
    await ui.card()
    await ui.click('[data-sanji-plans]')
    await ui.search('缓冲区')
    await ui.button('预览方案 · docs/方案.md')
    await ui.click('[data-sanji-pending]')
    assert.equal(ui.listed().length, 20)
    await ui.button('查看更多记录')
    assert.equal(ui.listed().length, 22)
    await ui.click('[data-sanji-pending]')
    assert.equal(ui.listed().length, 20)
  })

  test(label + '刷新方案时跟随最新事件，原事件或引用失效时关闭预览', async t => {
    const ui = decisionFixture(t, wide)
    await ui.session('s1')
    await ui.card()
    await ui.click('[data-sanji-plans]')
    const view = () => ui.button('预览方案 · docs/方案.md')
    await view()
    const event = ui.ledger.event_log.at(-1)!
    event.detail.text = '修订版 `docs/方案.md`'
    const ready = Promise.withResolvers<void>()
    const list = ui.files.list
    ui.files.list = async (sid, loc) => {
      if (relative(loc) === base) await ready.promise
      return list(sid, loc)
    }
    await ui.button('刷新')
    assert.ok(!ui.find('[data-sanji-reader] [data-sanji-quote]'))
    await act(async () => ready.resolve())
    await ui.click('[data-sanji-reader] [data-sanji-quote]')
    assert.match(ui.draft[1], /修订版/)
    event.detail.text = '改用 `docs/其他.md`'
    await ui.button('刷新')
    assert.ok(!ui.find('[data-sanji-reader]'))
    event.detail.text = '再看 `docs/方案.md`'
    await ui.button('刷新')
    assert.ok(!ui.find('[data-sanji-reader]'))
    await view()
    event.id = 'other'
    await ui.button('刷新')
    assert.ok(!ui.find('[data-sanji-reader]'))
  })

  test(label + '同 ID 的旧目录换了实际路径，刷新不会继承方案预览', async t => {
    const ui = decisionFixture(t, wide)
    const other = '另一份--' + id
    for (const path of [legacy, day + '/' + other]) {
      ui.tree[path] = [dir('docs')]
      ui.tree[path + '/docs'] = [file('方案.md')]
    }
    await ui.session('s1')
    await ui.button('旧目录')
    await ui.card()
    await ui.click('[data-sanji-plans]')
    await ui.button('预览方案 · docs/方案.md')
    assert.deepEqual(ui.pages, [legacy + '/docs/方案.md'])
    ui.tree[day] = [dir(other)]
    await ui.button('刷新')
    assert.ok(!ui.find('[data-sanji-reader]'))
    assert.equal(ui.pages.length, 1)
    await ui.click('[data-sanji-plans]')
    await ui.click('[data-sanji-note=choice] [data-sanji-quote]')
    assert.ok(ui.draft[1].includes(other))
  })

  test(label + '按需对比 Markdown、返回、重新选待核实，不能引用缺失文件', async t => {
    const ui = decisionFixture(t, wide)
    await ui.session('s1')
    await ui.card()
    await ui.click('[data-sanji-plans]')
    assert.ok(![...ui.area.querySelectorAll('button')].some(b => b.textContent!.startsWith('预览方案 · docs/../')))
    const view = () => ui.button('预览方案 · docs/方案.md')
    await view()
    const preview = ui.find('[data-sanji-preview]')!
    const rendered = [...preview.querySelectorAll('[data-rendered]')].map(node => node.textContent!).join('\n')
    assert.ok(rendered.includes('| 方案 | 准确性 |\n| --- | --- |\n| A | 高 |'))
    assert.ok(rendered.includes('```js\nif (![1, 2].includes(k)) return;\n```'))
    assert.ok(rendered.includes('~~~~md\n![原文](https://example.invalid/a)\n~~~\n~~~~'))
    assert.ok(preview.textContent!.includes('![示例](url)'))
    await ui.button('显示原文')
    assert.equal(ui.find('pre')!.textContent, ui.markdown)
    await ui.button('预览排版')
    assert.deepEqual(ui.pages, [base + '/docs/方案.md'])
    await ui.click('[data-sanji-reader] [data-sanji-quote]')
    assert.ok(ui.draft[1].includes('docs/方案.md:1') && ui.draft[1].includes('choice'))
    await ui.click('[data-sanji-pending]')
    assert.ok(!ui.find('[data-sanji-reader]'))
    assert.deepEqual(ui.listed(), ['assume', 'unresolved'])
    await ui.click('[data-sanji-plans]')
    ui.failRead()
    await view()
    assert.match(ui.find('[data-sanji-reader]')!.textContent!, /无法读取/)
    assert.ok(!ui.find('[data-sanji-reader] [data-sanji-quote]'))
  })

  test(label + '引用只追加到当前可编辑草稿，绑定、工作目录、主机或数据根变化时拒绝，允许单独复制旧记录', async t => {
    const ui = decisionFixture(t, wide)
    await ui.session('s1')
    await ui.card()
    await ui.click('[data-sanji-plans]')
    const insert = () => ui.click('[data-sanji-note=confirmed] [data-sanji-quote]')
    await insert()
    assert.equal(ui.draft[0], '原有草稿')
    for (const value of [id, 'C:/project/.sanji', 'confirmed', '新阈值']) assert.ok(ui.draft[1].includes(value))
    ui.lock(true)
    await insert()
    assert.match(ui.area.textContent!, /无法插入引用/)
    ui.lock(false)
    for (const [key, value] of Object.entries({
      workingDirectory: 'C:/other', workingDirectoryHost: { id: 'remote', cwd: 'C:/project' }, sanjiDataRoot: 'other',
    })) {
      const before = ui.projection[key]
      ui.projection[key] = value
      await insert()
      ui.projection[key] = before
    }
    ui.changeBinding()
    await insert()
    assert.equal(ui.draft.length, 2)
    assert.equal(ui.sent(), 0)
    await ui.button('旧目录')
    await ui.card()
    await ui.click('[data-sanji-plans]')
    const copy = () => ui.click('[data-sanji-note=old] [data-sanji-copy]')
    await copy()
    const manual = ui.find('[data-sanji-note=old] textarea') as HTMLTextAreaElement
    assert.match(manual.value, /旧名--20261205-1.*--named/)
    let copied = ''
    Object.defineProperty(window.navigator, 'clipboard', { configurable: true, value: { writeText: (v: string) => { copied = v } } })
    try {
      await copy()
      assert.equal(copied, manual.value)
    } finally { Reflect.deleteProperty(window.navigator, 'clipboard') }
  })
}
