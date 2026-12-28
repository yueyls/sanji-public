// tests/status-brief.test.ts — 独立只读测试：默认交接摘要 briefByKind、eventId 精确事件（含已取代/legacy-N）、入口回退
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInContext } from '../src/infra/context.ts'
import { initCmd } from '../src/app/init.ts'
import { statusCmd, statusOf } from '../src/app/status.ts'
import { noteCmd } from '../src/app/note.ts'
import { markCmd } from '../src/app/mark.ts'
import { loadEntity, parseEntity, serializeEntity, scanEntities } from '../src/domain/entity.ts'
import { isSanjiError } from '../src/infra/errors.ts'

async function withRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-status-'))
  try {
    return await runInContext(root, undefined, undefined, () => fn(root))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

const code = (e: unknown) => (isSanjiError(e) ? e.code : 'NOT_SANJI')

/** 真 node:fs 写实体手工账本（id 必须在时间目录的形状下；用独立日期避开 init 的当天计数） */
function seedLedger(root: string, id: string, text: string): string {
  const date = id.slice(0, 8)
  const dir = path.join(root, `${date.slice(0, 4)}-${date.slice(4, 6)}`, date.slice(6, 8), id)
  fs.mkdirSync(dir, { recursive: true })
  fs.writeFileSync(path.join(dir, 'entity.yaml'), text, 'utf-8')
  return dir
}

test('STATUS 默认摘要：每类最新未取代 note 各1，顺序 goal/decision/wait/progress，旧 recentDecisions 仍是尾部3全文', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const g1 = await noteCmd({ id: a.entity.id, kind: 'goal', text: '旧目标 OLD' })
    const g2 = await noteCmd({ id: a.entity.id, kind: 'goal', text: '新目标 NEW', supersedes: [g1.eventId] })
    const d1 = await noteCmd({ id: a.entity.id, kind: 'decision', text: '决定一' })
    const d2 = await noteCmd({ id: a.entity.id, kind: 'decision', text: '决定二', supersedes: [d1.eventId] })
    const w1 = await noteCmd({ id: a.entity.id, kind: 'wait', text: '在等 W' })
    const p1 = await noteCmd({ id: a.entity.id, kind: 'progress', text: '进度 P' })
    const r = await statusCmd(a.entity.id)
    // 4 类各 1 条，最新未取代；固定顺序 goal/decision/wait/progress
    assert.deepEqual(r.briefByKind?.map((x) => x.kind), ['goal', 'decision', 'wait', 'progress'])
    assert.deepEqual(r.briefByKind?.map((x) => x.eventId), [g2.eventId, d2.eventId, w1.eventId, p1.eventId])
    assert.equal(r.briefByKind?.[0].text, '新目标 NEW')
    // 旧字段语义保持不变：recentDecisions 仍是尾部 DECISION_TAIL 全文（旧在前），默认过滤取代
    assert.equal(r.recentDecisions.length, 3)
    assert.deepEqual(r.recentDecisions.map((x) => x.eventId), [d2.eventId, w1.eventId, p1.eventId])
    assert.equal(r.decisionTotal, 6)
    assert.equal(r.decisionsSuperseded, 2)
    assert.equal(r.briefByKind?.length, 4)
    // 默认摘要不把全量正文塞进结果之外的结构之外的东西：返回的是完整事件对象（渲染层截断）
    for (const b of r.briefByKind ?? []) assert.equal(typeof b.text, 'string')
  })
})

test('STATUS 默认摘要不吃过滤：显式 limit/since/kind 不填 briefByKind；显式 limit 输出旧口径', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const g = await noteCmd({ id: a.entity.id, kind: 'goal', text: '目标' })
    const d = await noteCmd({ id: a.entity.id, kind: 'decision', text: '决定' })
    for (const opts of [{ limit: 1 }, { kind: 'decision' }, { since: '2000-01-01T00:00:00Z' }]) {
      const r = await statusCmd(a.entity.id, undefined, opts)
      assert.equal('briefByKind' in r, false, '有过滤不填 briefByKind: ' + JSON.stringify(opts))
      assert.equal(r.recentDecisions.length > 0, true)
      assert.equal(r.decisionMatched >= r.recentDecisions.length, true)
    }
    const since = await statusCmd(a.entity.id, undefined, { since: '2000-01-01T00:00:00.000Z' })
    assert.equal(since.briefByKind, undefined)
    assert.equal(since.recentDecisions[0].eventId, g.eventId)
    assert.equal(since.recentDecisions[1].eventId, d.eventId)
    const k = await statusCmd(a.entity.id, undefined, { kind: 'goal' })
    assert.deepEqual(k.recentDecisions.map((x) => x.kind), ['goal'])
  })
})

test('STATUS 无 note 时 briefByKind=[]；mark 不进摘要只进决策历史', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const empty = await statusCmd(a.entity.id)
    assert.deepEqual(empty.briefByKind, [])
    assert.deepEqual(empty.recentDecisions, [])
    const m = await markCmd({ id: a.entity.id, status: 'closed', reason: '完成' })
    const r = await statusCmd(a.entity.id)
    assert.deepEqual(r.briefByKind, [])
    const mkId = r.entity.event_log.at(-1)!.id!
    assert.deepEqual(r.recentDecisions.map((x) => x.eventId), [mkId])
    assert.equal(r.recentDecisions[0].type, 'mark')
    assert.equal(r.recentDecisions[0].text, '完成')
    assert.equal('superseded' in r.recentDecisions[0], false)
  })
})

test('STATUS eventId 精确读取：mark/note（含已取代与普通旧 recent 之外的历史）都取到，标 superseded', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const g1 = await noteCmd({ id: a.entity.id, kind: 'goal', text: '旧目标 OLD' })
    const g2 = await noteCmd({ id: a.entity.id, kind: 'goal', text: '新目标', supersedes: [g1.eventId] })
    const m = await markCmd({ id: a.entity.id, status: 'closed', reason: '收尾' })
    const old = await statusCmd(a.entity.id, undefined, { eventId: g1.eventId })
    assert.equal(old.event?.eventId, g1.eventId)
    assert.equal(old.event?.kind, 'goal')
    assert.equal(old.event?.text, '旧目标 OLD')
    assert.equal(old.event?.superseded, true)
    assert.deepEqual(old.recentDecisions, [])
    assert.deepEqual(old.briefByKind, undefined)
    assert.deepEqual(old.entry, { path: null, absolutePath: null, exists: null })
    assert.equal('fallbackEntry' in old, false)
    const cur = await statusCmd(a.entity.id, undefined, { eventId: g2.eventId })
    assert.equal(cur.event?.superseded, false)
    const mkId = m.entity.event_log.at(-1)!.id!
    const mk = await statusCmd(a.entity.id, undefined, { eventId: mkId })
    assert.equal(mk.event?.type, 'mark')
    assert.equal(mk.event?.status, 'closed')
    assert.equal(mk.event?.superseded, false)
    assert.equal(mk.event?.text, '收尾')
    // 与普通 status 的默认摘要互不影响；event 分支仍保留旧 envelope 关键字段
    assert.equal(old.decisionTotal, 3)
    assert.equal(old.decisionsSuperseded, 1)
    assert.equal(typeof old.ledgerWatermark, 'string')
    assert.deepEqual(old.eventCounts, { init: 1, note: 2, mark: 1 })
  })
})

test('STATUS eventId 精确读取：legacy-N 派生 id 命中且不写回派生 id 到磁盘', async () => {
  await withRoot(async (root) => {
    const id = '20260101-91'
    const dir = seedLedger(
      root,
      id,
      `id: ${id}\nname: 旧账本\nstatus: active\nevent_log:\n  - at: '2026-01-01T00:00:00Z'\n    type: init\n  - at: '2026-01-01T00:00:01Z'\n    type: note\n    detail:\n      kind: decision\n      text: 旧决议\n  - at: '2026-01-01T00:00:02Z'\n    type: note\n    detail:\n      kind: wait\n      text: 等结果\n`,
    )
    const before = fs.readFileSync(path.join(dir, 'entity.yaml'), 'utf-8')
    const r = await statusCmd(id, undefined, { eventId: 'legacy-3' })
    assert.equal(r.event?.eventId, 'legacy-3')
    assert.equal(r.event?.kind, 'wait')
    assert.equal(r.event?.text, '等结果')
    assert.equal(fs.readFileSync(path.join(dir, 'entity.yaml'), 'utf-8'), before, '只读不得把 legacy id 持久化')
    assert.equal(code(await statusCmd(id, undefined, { eventId: 'legacy-1' }).catch((e) => e)), 'NOT_FOUND', 'init 不是 mark/note')
    assert.equal(code(await statusCmd(id, undefined, { eventId: 'legacy-9' }).catch((e) => e)), 'NOT_FOUND')
  })
})

test('STATUS eventId 非法/混用 → USAGE；不存在 → NOT_FOUND', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const n = await noteCmd({ id: a.entity.id, kind: 'goal', text: '目标' })
    for (const bad of ['', '   ', 123, true, {}, []]) {
      await assert.rejects(() => statusCmd(a.entity.id, undefined, { eventId: bad as never }), (e: unknown) => code(e) === 'USAGE', '坏 eventId: ' + String(bad))
    }
    await assert.rejects(() => statusCmd(a.entity.id, undefined, { eventId: null as never }), (e: unknown) => code(e) === 'USAGE', 'null eventId 必须拒绝')
    for (const mix of [{ limit: 1 }, { limit: null }, { kind: 'goal' }, { since: '2026-01-01T00:00:00Z' }, { limit: '' }] as never[]) {
      await assert.rejects(() => statusCmd(a.entity.id, undefined, { eventId: n.eventId, ...mix }), (e: unknown) => code(e) === 'USAGE', '混用必须 USAGE: ' + JSON.stringify(mix))
    }
    await assert.rejects(() => statusCmd(a.entity.id, undefined, { eventId: 'no-such' }), (e: unknown) => code(e) === 'NOT_FOUND')
  })
})

test('STATUS eventId 精确分支不观察/不校验 entry：实际路径失效或越界不阻断读历史', async () => {
  await withRoot(async (root) => {
    const id = '20260101-92'
    // entry 指向不存在的文件；若调用 observeEntry 不会抛（不存在只是 false），仍验证精确分支不产生 fallback
    const dir = seedLedger(
      root,
      id,
      `id: ${id}\nname: 坏入口\nstatus: active\nentry: deeply/missing.md\nevent_log:\n  - at: '2026-01-01T00:00:00Z'\n    type: note\n    detail:\n      kind: decision\n      text: 历史可读\n`,
    )
    fs.writeFileSync(path.join(dir, 'INDEX.md'), '# 候选\n', 'utf-8')
    const r = await statusCmd(id, undefined, { eventId: 'legacy-1' })
    assert.equal(r.event?.text, '历史可读')
    assert.deepEqual(r.entry, { path: null, absolutePath: null, exists: null })
    assert.equal('fallbackEntry' in r, false)
    assert.equal(r.event?.superseded, false)
    // 纯同步 statusOf 也不碰 fs，且精确分支不校验 entry 路径
    const r2 = statusOf((await loadEntity(id))!, new Map(), { eventId: 'legacy-1' })
    assert.equal(r2.event?.text, '历史可读')
  })
})

test('STATUS fallbackEntry：仅当 entry 未设/不存在且根 INDEX.md 先于 docs/INDEX.md 时给，entry 原声明不改', async () => {
  await withRoot(async (root) => {
    const a = await initCmd({ name: 'A' })
    fs.writeFileSync(path.join(a.dir, 'INDEX.md'), '# root\n', 'utf-8')
    fs.mkdirSync(path.join(a.dir, 'docs'), { recursive: true })
    fs.writeFileSync(path.join(a.dir, 'docs', 'INDEX.md'), '# docs\n', 'utf-8')
    const r = await statusCmd(a.entity.id)
    assert.deepEqual(r.entry, { path: null, absolutePath: null, exists: null })
    assert.equal(r.fallbackEntry?.path, 'INDEX.md')
    assert.equal(r.fallbackEntry?.absolutePath, path.join(a.dir, 'INDEX.md'))
    assert.equal(r.fallbackEntry?.exists, true)
    // entry 仍保留原声明（未设即空），不被回退替换
    // 删除根候选，只剩 docs/INDEX.md 时给 docs
    fs.unlinkSync(path.join(a.dir, 'INDEX.md'))
    const r2 = await statusCmd(a.entity.id)
    assert.equal(r2.fallbackEntry?.path, 'docs/INDEX.md')
    assert.equal(r2.fallbackEntry?.exists, true)
    // 声明了但不存在的 entry：entry 原样给 path（exists:false），fallbackEntry 独立给真实候选
    const u = await initCmd({ name: 'B', entry: 'handoff.md' })
    fs.mkdirSync(path.join(u.dir, 'docs'), { recursive: true })
    fs.writeFileSync(path.join(u.dir, 'docs', 'INDEX.md'), '# docs\n', 'utf-8')
    const r3 = await statusCmd(u.entity.id)
    assert.deepEqual(r3.entry, { path: 'handoff.md', absolutePath: path.join(u.dir, 'handoff.md'), exists: false })
    assert.equal(r3.fallbackEntry?.path, 'docs/INDEX.md')
    assert.equal(r3.fallbackEntry?.exists, true)
    // 声明的入口真实存在：不给 fallback，即使有 INDEX.md
    fs.writeFileSync(path.join(u.dir, 'handoff.md'), '# handoff\n', 'utf-8')
    const r4 = await statusCmd(u.entity.id)
    assert.equal(r4.entry.exists, true)
    assert.equal('fallbackEntry' in r4, false)
  })
})

test('STATUS fallbackEntry：无候选时不给；入口为目录/符号链接候选不冒充真实入口', async () => {
  await withRoot(async (root) => {
    const a = await initCmd({ name: 'A' })
    const none = await statusCmd(a.entity.id)
    assert.equal('fallbackEntry' in none, false)
    // docs 是目录时不给 fallback
    fs.mkdirSync(path.join(a.dir, 'docs'), { recursive: true })
    assert.equal('fallbackEntry' in (await statusCmd(a.entity.id)), false)
    // INDEX.md 是目录不算普通文件
    fs.mkdirSync(path.join(a.dir, 'INDEX.md'))
    assert.equal('fallbackEntry' in (await statusCmd(a.entity.id)), false)
    // 非链接的普通 docs/INDEX.md 仍可用
    fs.writeFileSync(path.join(a.dir, 'docs', 'INDEX.md'), '# docs\n', 'utf-8')
    assert.equal((await statusCmd(a.entity.id)).fallbackEntry?.path, 'docs/INDEX.md')
    // 声明入口是带未设的坏字符串（越界）时普通 status 保持既有 VALIDATION
    const id = '20260101-93'
    seedLedger(root, id, `id: ${id}\nname: 坏\nstatus: active\nentry: ../escape.md\nevent_log:\n  - at: '2026-01-01T00:00:00Z'\n    type: note\n    detail:\n      kind: goal\n      text: x\n`)
    assert.equal(code(await statusCmd(id).catch((e) => e)), 'VALIDATION')
  })
})

test('STATUS parseEntity 缺省不补 relationships；旧账本带 relationships 时仍规范保留（只读兼容）', () => {
  const noRel = parseEntity("id: '20260101-1'\nname: A\nstatus: active\nevent_log: []\n")
  assert.equal('relationships' in noRel, false)
  assert.equal(serializeEntity(noRel).includes('relationships'), false)
  const withRel = parseEntity("id: '20260101-1'\nname: A\nstatus: active\nrelationships:\n  sources:\n    - entity: '20260101-2'\n      at: '2026-01-01T00:00:00Z'\n      files: [a.md]\nevent_log: []\n")
  assert.deepEqual(withRel.relationships, { sources: [{ entity: '20260101-2', at: '2026-01-01T00:00:00Z', files: ['a.md'] }] })
})

test('STATUS 旧 recentDecisions/过滤行为保持不变：多类尾部、since/kind/limit 分别计数', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    for (let i = 0; i < 6; i++) await noteCmd({ id: a.entity.id, kind: i % 2 ? 'progress' : 'goal', text: '第' + i })
    const r = await statusCmd(a.entity.id, await scanEntities(() => {}), { limit: 2 })
    assert.equal(r.recentDecisions.length, 2)
    assert.equal(r.decisionTotal, 6)
    assert.equal(r.decisionMatched, 6)
    assert.match(r.recentDecisions[1].text, /第5/)
    const k = await statusCmd(a.entity.id, undefined, { kind: 'progress' })
    assert.equal(k.decisionMatched, 3)
    assert.equal(k.recentDecisions.length, 3)
    assert.equal(k.recentDecisions.every((x) => x.kind === 'progress'), true)
    const s = await statusCmd(a.entity.id)
    assert.deepEqual(s.briefByKind?.map((x) => x.text), ['第4', '第5'])
  })
})

test('独立摘要保留最新未取代的进展、意见和假设，决定仍按一种归类', async () => {
  await withRoot(async () => {
    const { entity: { id } } = await initCmd({ name: '接手' })
    await noteCmd({ id, kind: 'decision', origin: 'ai', text: '早期选择' })
    await noteCmd({ id, kind: 'progress', origin: 'feedback', text: '最初意见' })
    await noteCmd({ id, kind: 'progress', origin: 'feedback', text: '保留编辑' })
    const newer = await noteCmd({ id, kind: 'progress', origin: 'feedback', text: '讨论图片' })
    await noteCmd({ id, kind: 'progress', origin: 'assumption', text: '暂按排序' })
    await noteCmd({ id, kind: 'progress', text: '已验真机' })
    await noteCmd({ id, kind: 'decision', origin: 'user', text: '图片内嵌', supersedes: [newer.eventId] })
    const briefs = (await statusCmd(id)).briefByKind!
    assert.deepEqual(briefs.map(b => [b.kind, b.origin, b.text]), [
      ['decision', 'user', '图片内嵌'],
      ['progress', undefined, '已验真机'],
      ['progress', 'feedback', '保留编辑'],
      ['progress', 'assumption', '暂按排序'],
    ])
  })
})
