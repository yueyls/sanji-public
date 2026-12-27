import { useProjection } from './workspace.ts'
import { test, type TestContext } from 'node:test'
import assert from 'node:assert/strict'
import { JSDOM } from 'jsdom'

const { window } = new JSDOM('<!doctype html><body></body>', { pretendToBeVisual: true })
const { document } = window
Object.assign(globalThis, { window, document, HTMLElement: window.HTMLElement, IS_REACT_ACT_ENVIRONMENT: true })
const React = await import('react')
const { act } = React
const { createRoot } = await import('react-dom/client')
let plugin: any
;(window as any).__ModuleLoader__ = { load(def: any) { plugin = def } }
await import('../client.js')

const entities = [
  { id: '20261101-1', name: 'Quartz', project: 'Demo', scope: 'Jewel: documents and tools maintained for 藏品', entry: 'docs/guide.md', active: '2026-11-01' },
  { id: '20261101-10', name: 'Quartz Blue', project: 'Demo Lab', active: '2026-11-02' },
  { id: '20261102-1', name: 'Rose Quartz', project: 'Demo', active: '2026-11-03' },
  { id: '20260403-1', name: 'Archive', scope: 'Quartz', active: '2026-11-04' },
  { id: '20261103-1', name: 'Quartz', project: 'Demo', active: '2026-11-05', status: 'closed' },
].map(({ active, ...e }) => ({
  status: 'active', ...e, lastActiveAt: active, createdAt: e.id.slice(0, 8).replace(/(\d{4})(\d\d)(\d\d)/, '$1-$2-$3'),
  events: [{ at: active, type: 'init' }],
}))
const [exact, prefix, part, other, closed] = entities.map(e => e.id)

async function mount(ctx: TestContext, wide = false) {
  const target = wide ? 'conversation.view' : 'sidebar.right.pane.tab'
  const text = JSON.stringify({ entities, counts: { active: 4, closed: 1, total: 5 } })
  let slot: string, component: any, props: any, english: Record<string, string>
  plugin.factory(() => React).apply({
    locale: { register(_: string, messages: any) { english = messages.en } },
    remote: { workspaceFiles: { read: async () => ({ ok: true, value: { text, offset: 1, lines: 1, eof: true } }) } },
    effect: (fn: any) => fn(),
    sidebarRightTabs: { register() {} },
    slots: {
      inject(key: string, fn: () => void) { slot = key; fn() },
      register(options: any, comp: any) {
        if (slot !== target) return
        component = comp
        props = wide ? { sessionId: 's', dataSource: 'snapshot', t: (key: string) => english[key] }
          : options.inject('s', { dataSource: 'snapshot' })
      },
    },
  })
  const container = document.body.appendChild(document.createElement('div'))
  const root = createRoot(container)
  ctx.after(async () => { await act(() => root.unmount()); container.remove() })
  await act(async () => { root.render(React.createElement(component, { ...props, useProjection })) })
  const search = container.querySelector<HTMLInputElement>('input[type=search]')!
  const sort = container.querySelector<HTMLSelectElement>('select[aria-label=sort]')!
  const project = container.querySelector<HTMLSelectElement>('select:not([aria-label=sort])')!
  const ids = () => Array.from(container.querySelectorAll('[data-sanji-card]'), el => el.getAttribute('data-sanji-card'))
  async function query(text: string) {
    const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value')!.set!
    await act(() => {
      setter.call(search, text)
      search.dispatchEvent(new window.Event('input', { bubbles: true }))
    })
  }
  return { container, search, sort, project, ids, query }
}

async function choose(select: HTMLSelectElement, value: string) {
  await act(() => {
    select.value = value
    select.dispatchEvent(new window.Event('change', { bubbles: true }))
  })
}

test('长范围将匹配词带到卡片可见段，悬停仍可核对原文', async ctx => {
  const { container, query } = await mount(ctx)
  await query('藏品')
  const card = container.querySelector(`[data-sanji-card="${exact}"]`)!
  assert.match(card.textContent!, /…for 藏品/)
  assert.ok([...card.querySelectorAll<HTMLElement>('[title]')].some(el => el.title === entities[0].scope))
})

test('右栏：最近活动跨月平铺，按创建排序独立；日期模式在项目清除后恢复', async ctx => {
  const { container, project, ids, sort } = await mount(ctx)
  assert.deepEqual(ids(), [other, part, prefix, exact])
  await choose(sort, 'created')
  assert.deepEqual(ids(), [part, prefix, exact, other])
  await act(() => container.querySelector<HTMLInputElement>('[data-sanji-by-date]')!.click())
  assert.deepEqual(ids(), [part])
  await choose(project, 'Demo')
  assert.deepEqual(ids(), [part, exact], '不含同前缀的 Demo Lab 和已了结实体')
  assert.match(container.querySelector('[role=status]')!.textContent!, /2 个实体/)
  await choose(project, Array.from(project.options).find(o => o.text === '未指定项目')!.value)
  assert.deepEqual(ids(), [other])
  await choose(project, '')
  assert.deepEqual(ids(), [part])
})

test('主区：完整名称和 ID 优先，多词可跨字段、忽略大小写与全半角，Esc 返回搜索前排序', async ctx => {
  const { search, project, sort, ids, query } = await mount(ctx, true)
  assert.equal(project.options[0].text, 'All projects')
  await query('  ＱuArTz  ')
  assert.equal(sort.selectedOptions[0].text, 'Relevance')
  assert.deepEqual(ids(), [exact, prefix, part, other])
  await query(exact)
  assert.deepEqual(ids(), [exact, prefix])
  await query('  藏品   ２０２６１１０１   DEMO  GUIDE.md  quartz  ')
  assert.deepEqual(ids(), [exact])
  await query('藏品 blue')
  assert.deepEqual(ids(), [])
  await query('Quartz')
  await choose(sort, 'created')
  assert.deepEqual(ids(), [part, prefix, exact, other])
  await act(() => {
    search.focus()
    search.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
  })
  assert.equal(search.value, '')
  assert.equal(document.activeElement, search)
  assert.equal(sort.value, 'activity')
  assert.deepEqual(ids(), [other, part, prefix, exact])
  await query('Quartz')
  assert.equal(sort.value, 'relevance')
})

test('项目和关键词共同限制时间线，空态可清除所有筛选', async ctx => {
  const { container, search, project, ids, query } = await mount(ctx)
  await choose(project, 'Demo')
  await query('quartz 20261101')
  await act(() => container.querySelector<HTMLButtonElement>('[data-sanji-screen=timeline]')!.click())
  const feed = container.querySelector('[data-sanji-feed]')!
  assert.equal(feed.getAttribute('data-sanji-feed'), '1')
  assert.match(feed.textContent!, /Quartz/)
  await act(() => container.querySelector<HTMLButtonElement>('[data-sanji-screen=board]')!.click())
  assert.deepEqual(ids(), [exact])
  await query('blue')
  assert.deepEqual(ids(), [])
  const reset = Array.from(container.querySelectorAll('button')).find(b => b.textContent === '清除筛选')!
  await act(() => reset.click())
  assert.equal(search.value, '')
  assert.equal(project.value, '')
  assert.deepEqual(ids(), [closed, other, part, prefix, exact])
})
