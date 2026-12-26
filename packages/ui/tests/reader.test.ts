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
  const opened: string[] = []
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
    async list(sid: string, path: string) {
      listed.push(path)
      return tree[path] ? ok({ entries: tree[path], path: path === '.' ? '' : path, truncated: path.endsWith('/nested') }) : failure('not-found')
    },
    async stat(sid: string, path: string) {
      return failure('not-regular-file', path.endsWith('/link') ? 'symlink' : 'directory')
    },
    async read(sid: string, path: string, range: { offset: number, limit: number }, signal: AbortSignal) {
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
  const slots = new Map()
  definition.factory(() => React).apply({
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
  const session = async (sessionId: string) => act(async () => {
    root.render(React.createElement(slot.component, wide ? { sessionId } : slot.opts.inject(sessionId)))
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
  await session('s1')
  await card()
  return { area, select, click, button, reads, listed, opened, delayed, card, session }
}

test('右栏提供自己的滚动层和客户端版本', async t => {
  const { area } = await render(t)
  assert.equal((area.firstElementChild as HTMLElement).style.overflow, 'auto')
  assert.equal(area.querySelector('[data-sanji-version]')?.textContent, 'Sanji 0.2.0-dev')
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
  assert.deepEqual(opened, ['dsh-resource://file/session/s1/' + base + '/HANDOFF.md'])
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
  assert.deepEqual(opened, ['dsh-resource://file/session/s1/' + base + '/scripts/nested/' + encodeURIComponent(doc)])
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
