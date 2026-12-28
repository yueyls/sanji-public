import { test } from 'node:test'
import assert from 'node:assert/strict'
import type { LookupResult } from '@sanji/core'
import { formatLookup } from '../lib/format.ts'

const root = 'D:/project/.sanji'
const result: LookupResult = {
  root, query: '配色', warnings: [], partial: false,
  groups: [
    { scope: 'entity', matched: 2, offset: 0, nextOffset: null, hits: [
      { label: '生成器', entityId: '20260101-1', status: 'active', project: '主题', scope: '配色', lastActiveAt: '2026-01-01T00:00:00Z' },
    ] },
    { scope: 'file', matched: 1, offset: 0, nextOffset: null, hits: [
      { label: '配色.md', entityId: '20260101-1', path: 'docs/配色.md', absolutePath: root + '/2026-01/01/20260101-1/docs/配色.md' },
    ] },
    { scope: 'event', matched: 1, offset: 0, nextOffset: null, hits: [
      { label: '备注', kind: 'progress', origin: 'assumption', eventId: 'event-b', superseded: true, excerpt: '旧方案' },
    ] },
  ],
}

test('compact 保留项目范围、相对路径、历史标记与分组续查条件', () => {
  const text = formatLookup(result, {}, { compact: true, surface: 'cli' })
  assert.match(text, /20260101-1.*active.*生成器.*主题.*配色/)
  assert.match(text, /--scope entity --offset 1/)
  assert.match(text, /docs\/配色.md/)
  assert.match(text, /已取代.*progress.*assumption.*event-b.*旧方案/)
  assert.doesNotMatch(text, /D:|00:00|接手用/)
  const brief = formatLookup(result, {}, { brief: true })
  assert.match(brief, /项目：主题.*维护范围：配色/)
})

test('compact 区分空、越界、部分与缺根，保留工具分页和告警', () => {
  const group = { ...result.groups[0], nextOffset: 1 }
  const render = (fields: Partial<LookupResult>) => formatLookup({ ...result, ...fields }, {}, { compact: true })
  assert.match(render({ groups: [group] }), /scope="entity", offset=1/)
  const overflow = { ...group, hits: [], nextOffset: null, offset: 10 }
  assert.match(render({ groups: [overflow] }), /越过命中总数/)
  const groups = [{ ...overflow, matched: 0 }]
  const partial = render({ groups, partial: true, warnings: ['目录缺失'] })
  assert.match(partial, /partial/)
  assert.match(partial, /已查范围内没有匹配/)
  assert.match(partial, /目录缺失/)
  const missing = render({ groups, warnings: ['数据根不存在 ' + root] })
  assert.match(missing, /数据根不存在/)
  assert.doesNotMatch(missing, /没有匹配|扫描告警/)
})
