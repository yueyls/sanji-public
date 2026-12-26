// tests/view.test.ts —— 视图模型（派生快照）的纯函数测试
//
// 这份快照是给 GUI 面板看的唯一数据源，面板字段错了会静默空白（Console 里才看得到）
// ⇒ 模型形状必须在这里被钉住
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { buildViewModel, VIEW_FILE_NAME } from '../src/app/view.ts'
import type { SanjiEntity } from '../src/domain/entity.ts'

/** 造一个实体（只填模型关心的字段）。 */
function ent(
  id: string,
  name: string,
  status: 'active' | 'closed',
  opts: {
    sources?: { entity: string; at: string; files: string[] }[]
    events?: { at: string; type: string; by?: string }[]
  } = {},
): SanjiEntity {
  return {
    id,
    name,
    status,
    relationships: { sources: opts.sources ?? [] },
    event_log: (opts.events ?? [{ at: '2026-10-11T00:00:00.000Z', type: 'init' }]) as SanjiEntity['event_log'],
  }
}

test('view 文件名是常量（面板与引擎必须用同一个名字）', () => {
  assert.equal(VIEW_FILE_NAME, 'view.json')
})

test('view 保留项目和维护范围，未填写的字段不进快照', () => {
  const old = ent('20261011-1', '旧成果', 'active')
  const current = { ...ent('20261011-2', '新成果', 'active'), project: '定位面板', scope: '成果检索' }
  const [oldView, currentView] = buildViewModel(new Map([[old.id, old], [current.id, current]])).entities
  assert.equal(currentView.project, '定位面板')
  assert.equal(currentView.scope, '成果检索')
  assert.equal('project' in oldView, false)
  assert.equal('scope' in oldView, false)
})

test('view ⭐⭐⭐ 实体顺序在序号 ≥10 时仍按【数值】升序（不是字符串序）', () => {
  // 若 id 全用个位数序号，字符串序与数值序恰好一致，把实现改回字符串比较它照样绿
  // `a.id < b.id` 会把 `-10` 排在 `-2` 前，快照里的实体顺序就乱了（快照是 GUI 面板唯一数据源）
  const scan = new Map<string, SanjiEntity>(
    Array.from({ length: 12 }, (_, i) => {
      const n = i + 1
      return [String(n), ent(`20261011-${n}`, 'e' + n, 'active')] as const
    }),
  )
  const m = buildViewModel(scan)
  assert.deepEqual(
    m.entities.map((e) => e.id),
    Array.from({ length: 12 }, (_, i) => `20261011-${i + 1}`),
    '快照里实体必须按数值升序（字符串序会给出 1,10,11,12,2,3,…）',
  )
  // 跨天也要对
  const mixed = new Map<string, SanjiEntity>([
    ['a', ent('20261012-1', '十二号', 'active')],
    ['b', ent('20261011-10', '十一号第10', 'active')],
    ['c', ent('20261011-9', '十一号第9', 'active')],
  ])
  assert.deepEqual(
    buildViewModel(mixed).entities.map((e) => e.id),
    ['20261011-9', '20261011-10', '20261012-1'],
    '先比日期、再比序号（数值）',
  )
})

test('view 统计：仅统计实体，不再派生消费关系', () => {
  const scan = new Map<string, SanjiEntity>([
    ['1', ent('20261011-1', '需求', 'active')],
    ['2', ent('20261011-2', '实现', 'closed', { sources: [{ entity: '20261011-1', at: 'T2', files: ['a.md'] }] })],
    ['3', ent('20261011-3', '审查', 'active', { sources: [{ entity: '20261011-2', at: 'T3', files: ['b.md'] }] })],
  ])
  const m = buildViewModel(scan, new Date('2026-10-11T12:00:00.000Z'))
  assert.equal(m.generatedAt, '2026-10-11T12:00:00.000Z')
  assert.deepEqual(m.counts, { total: 3, active: 2, closed: 1 })
  assert.equal('edges' in m, false)
  assert.equal('sources' in m.entities[1], false)
  assert.equal('delivers' in m.entities[0], false)
  assert.equal('sessionId' in m.entities[1], false)
})

test('view 的「最后活动」= event_log 末条 at；按类型计数', () => {
  const scan = new Map<string, SanjiEntity>([
    [
      '1',
      ent('20261011-1', 'a', 'active', {
        events: [
          { at: 'T1', type: 'init' },
          { at: 'T2', type: 'consume', by: '20261011-0' },
          { at: 'T3', type: 'consume', by: '20261011-0' },
          { at: 'T4', type: 'mark', by: '20261011-1' },
        ],
      }),
    ],
  ])
  const m = buildViewModel(scan)
  const e = m.entities[0]
  assert.equal(e.lastActiveAt, 'T4')
  assert.deepEqual(e.eventCounts, { init: 1, consume: 2, mark: 1 })
})

test('view 空库不抛（面板必须能显示"暂无实体"而不是崩）', () => {
  const m = buildViewModel(new Map())
  assert.deepEqual(m.counts, { total: 0, active: 0, closed: 0 })
  assert.deepEqual(m.entities, [])
})

// 三个字段（GUI 要用；字段名错了 = 面板空白，且是静默的）

test('view ⭐ 每个实体带 createdAt = type:"init" 那条的 at（认类型，不认位置）', () => {
  const scan = new Map<string, SanjiEntity>([
    [
      '1',
      ent('20261011-1', 'a', 'active', {
        // 刻意把 init 放在中间：若实现"取第一条"，手改 yaml 后顺序不保证会选错
        events: [
          { at: 'T-手改', type: 'mark', by: '20261011-1' },
          { at: 'T-init', type: 'init' },
          { at: 'T-consume', type: 'consume', by: '20261011-0' },
        ],
      }),
    ],
  ])
  const e = buildViewModel(scan).entities[0]
  assert.equal(e.createdAt, 'T-init', 'createdAt 必须取 init 那条，不是第一条')
  assert.equal(e.lastActiveAt, 'T-consume', '最后活动仍是末条')
})

test('view ⭐ 每个实体带全量 events（用户裁定不截断）', () => {
  const many = Array.from({ length: 120 }, (_, i) => ({ at: 'T' + i, type: 'consume', by: 'x' }))
  const scan = new Map<string, SanjiEntity>([
    ['1', ent('20261011-1', 'a', 'active', { events: [{ at: 'T0', type: 'init' }, ...many] })],
  ])
  const e = buildViewModel(scan).entities[0]
  assert.equal(e.events.length, 121, '事件必须全量（121 条全在），不许截断')
  // 事件 id 保留：旧无 id 事件按原数组位置派生 legacy-<n>
  assert.deepEqual(e.events[0], { id: 'legacy-1', at: 'T0', type: 'init' }, '事件形状：id + at + type')
  assert.deepEqual(e.events[1], { id: 'legacy-2', at: 'T0', type: 'consume', by: 'x' })
})
