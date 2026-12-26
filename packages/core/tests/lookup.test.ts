// tests/lookup.test.ts — 独立只读定位器验收：五组、字面 CI、排序/分页、文件候选范围、共享四层、旧 Pipeline 不合入现行、安全 no-links/边界/预算/partial
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInContext } from '../src/infra/context.ts'
import { lookupCmd } from '../src/app/lookup.ts'
import { initCmd } from '../src/app/init.ts'
import { noteCmd } from '../src/app/note.ts'
import { markCmd } from '../src/app/mark.ts'
import { scanEntities, serializeEntity } from '../src/domain/entity.ts'
import { isSanjiError } from '../src/infra/errors.ts'
import type { FsLike } from '../src/infra/context.ts'
import { makeFakeFs } from './helpers/fake-fs.ts'

async function withRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-lookup-'))
  try {
    return await runInContext(root, undefined, undefined, () => fn(root))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

const code = (e: unknown) => (isSanjiError(e) ? e.code : 'NOT_SANJI')

/**
 * 手工写一个现行实体：日期分层、目录用短 <id> 或旧 <name>--<id>。
 * 返回实体目录。只为定位器测试准备确定性账本，不经过写用例。
 */
function seedEntity(
  root: string,
  id: string,
  name: string,
  opts: {
    status?: 'active' | 'closed'
    entry?: string
    dirName?: string
    events?: { at: string; type: string; detail?: Record<string, unknown>; id?: string }[]
    legacyRel?: boolean
  } = {},
): string {
  const date = id.slice(0, 8)
  const dir = path.join(root, `${date.slice(0, 4)}-${date.slice(4, 6)}`, date.slice(6, 8), opts.dirName ?? id)
  fs.mkdirSync(dir, { recursive: true })
  const yaml = [
    `id: ${id}`,
    `name: ${name}`,
    `status: ${opts.status ?? 'active'}`,
    ...(opts.entry ? [`entry: ${opts.entry}`] : []),
    'event_log:',
    ...(opts.events && opts.events.length > 0
      ? opts.events.flatMap((ev) => [
          `  - at: '${ev.at}'`,
          ...(ev.id ? [`    id: ${ev.id}`] : []),
          `    type: ${ev.type}`,
          ...(ev.detail ? ['    detail:', ...Object.entries(ev.detail).flatMap(([k, v]) => Array.isArray(v) ? [`      ${k}:`, ...v.map((x) => `        - ${x}`)] : [`      ${k}: ${JSON.stringify(v)}`])] : []),
        ])
      : ["  - at: '2026-01-01T00:00:00.000Z'", '    type: init']),
  ].join('\n') + '\n'
  fs.writeFileSync(path.join(dir, 'entity.yaml'), yaml, 'utf-8')
  return dir
}

function put(dir: string, rel: string, content = 'x'): string {
  const abs = path.join(dir, ...rel.split('/'))
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  fs.writeFileSync(abs, content, 'utf-8')
  return abs
}

/** 无词工作清单 fixture：3 个实体，1 个 closed，最后活动时间不同 */
async function worklistFixture(fn: (root: string, dirs: { a: string; b: string; c: string }) => Promise<void>): Promise<void> {
  await withRoot(async (root) => {
    const a = seedEntity(root, '20260101-1', 'Alpha 商城', {
      entry: 'docs/start.md',
      events: [{ at: '2026-01-02T00:00:00Z', type: 'note', detail: { kind: 'goal', text: '目标：第一句。\n第二句细节' } }],
    })
    const b = seedEntity(root, '20260102-1', 'Beta 货币', {
      status: 'closed',
      events: [{ at: '2026-01-03T00:00:00Z', type: 'note', detail: { kind: 'decision', text: '决定：B' } }],
    })
    const c = seedEntity(root, '20260103-1', 'Gamma', {
      events: [{ at: '2026-01-05T00:00:00Z', type: 'mark', detail: { status: 'closed', reason: '收尾' } }],
    })
    await fn(root, { a, b, c })
  })
}

test('LOOKUP 无词工作清单：仅 entity 组、默认 active 最多20、不含 closed；不枚举文件；briefs 每类最新未取代1条;按最后账本活动倒序', async () => {
  await worklistFixture(async (root, { a, b, c }) => {
    // 放很多文件也不能进无词工作清单
    put(a, 'docs/目标.md')
    const r = await lookupCmd({})
    assert.equal(r.root, root)
    assert.equal(r.query, '')
    assert.equal(r.partial, false)
    assert.deepEqual(r.groups.map((g) => g.scope), ['entity'])
    const g = r.groups[0]
    assert.equal(g.matched, 2)
    assert.deepEqual(g.hits.map((h) => h.entityId), ['20260103-1', '20260101-1'], '按最后账本活动倒序：c 01-05 在 a 01-02 前；b closed 不在')
    assert.equal(g.nextOffset, null)
    // briefs：a 有 goal；c 仅 mark 所以无 briefs；原声明 entry 保留但不观察存在性
    const ha = g.hits.find((h) => h.entityId === '20260101-1')!
    assert.deepEqual(ha.briefs?.map((d) => d.kind), ['goal'])
    assert.match(ha.briefs![0].text, /第一句/)
    assert.equal(ha.entry, 'docs/start.md')
    assert.equal('entryExists' in ha, false)
    assert.equal('fallbackEntry' in ha, false)
    assert.equal(ha.path, '2026-01/01/20260101-1')
    assert.equal(ha.absolutePath, a)
    assert.equal(ha.status, 'active')
    assert.deepEqual(g.hits.find((h) => h.entityId === '20260103-1')!.briefs, [])
    // status:'all' / all:true 含 closed，按活动时间仍倒序
    const all = await lookupCmd({ status: 'all' })
    assert.deepEqual(all.groups[0].hits.map((h) => h.entityId), ['20260103-1', '20260102-1', '20260101-1'])
    const legacyAll = await lookupCmd({ all: true })
    assert.deepEqual(legacyAll.groups[0].hits.map((h) => h.entityId), ['20260103-1', '20260102-1', '20260101-1'])
    // 显式 status closed 只 closed
    assert.deepEqual((await lookupCmd({ status: 'closed' })).groups[0].hits.map((h) => h.entityId), ['20260102-1'])
    // 空白 query 等同无词（仅 entity、只 active）
    const blank = await lookupCmd({ query: '   ' })
    assert.equal(blank.query, '')
    assert.deepEqual(blank.groups.map((g) => g.scope), ['entity'])
    assert.equal(blank.groups[0].hits.some((h) => h.status === 'closed'), false)
    // 无词带非 entity scope → USAGE；旧 all:false 只 active
    await assert.rejects(() => lookupCmd({ scope: 'file' }), (e: unknown) => code(e) === 'USAGE')
    await assert.rejects(() => lookupCmd({ scope: 'shared', query: '  ' }), (e: unknown) => code(e) === 'USAGE')
    assert.equal((await lookupCmd({ all: false })).groups[0].matched, 2)
  })
})

test('LOOKUP 无词工作清单默认20、上限20、排序/分页/越界offset行为', async () => {
  await withRoot(async (root) => {
    // 25 个 active 实体，活动时间依次递增
    for (let i = 1; i <= 25; i++) {
      const id = `202601${String((i % 27) + 1).padStart(2, '0')}-${i}`
      seedEntity(root, id, `E${i}`, { events: [{ at: `2026-01-01T00:${String(i).padStart(2, '0')}:00Z`, type: 'note', detail: { kind: 'goal', text: `goal ${i}` } }] })
    }
    const r = await lookupCmd({})
    assert.equal(r.groups[0].matched, 25)
    assert.equal(r.groups[0].hits.length, 20)
    assert.equal(r.groups[0].nextOffset, 20)
    assert.equal(r.groups[0].offset, 0)
    const p2 = await lookupCmd({ offset: 20 })
    assert.equal(p2.groups[0].hits.length, 5)
    assert.equal(p2.groups[0].nextOffset, null)
    assert.equal(p2.groups[0].offset, 20)
    // 无重复且是活动倒序：第 1 条是 01-25 的 E25
    assert.equal(r.groups[0].hits[0].entityId.endsWith('-25'), true)
    assert.equal(new Set([...r.groups[0].hits, ...p2.groups[0].hits].map((h) => h.entityId)).size, 25)
    // offset 越界：有命中但窗口为空，nextOffset null，不伪装成 0 命中
    const far = await lookupCmd({ offset: 99 })
    assert.equal(far.groups[0].matched, 25)
    assert.equal(far.groups[0].hits.length, 0)
    assert.equal(far.groups[0].nextOffset, null)
    // limit 上限 20；>20/0/小数/字符串 → USAGE
    assert.equal((await lookupCmd({ limit: 5 })).groups[0].hits.length, 5)
    for (const bad of [21, 0, -1, 1.5, '5']) {
      await assert.rejects(() => lookupCmd({ limit: bad as never }), (e: unknown) => code(e) === 'USAGE', '坏 limit ' + String(bad))
    }
    await assert.rejects(() => lookupCmd({ offset: -1 }), (e: unknown) => code(e) === 'USAGE')
  })
})

test('LOOKUP 有词默认 all：固定五组顺序 entity/file/event/shared/legacy，每组最多3，不收 limit/offset；默认 status=all 含 closed', async () => {
  await withRoot(async (root) => {
    const a = seedEntity(root, '20260101-1', 'Alpha 货币', {
      entry: 'docs/货币.md',
      events: [
        { at: '2026-01-01T00:00:01Z', type: 'note', detail: { kind: 'goal', text: 'goal 货币' } },
        { at: '2026-01-01T00:00:02Z', type: 'note', detail: { kind: 'decision', text: 'dec 货币' } },
        { at: '2026-01-01T00:00:03Z', type: 'note', detail: { kind: 'wait', text: 'wait 货币' } },
        { at: '2026-01-01T00:00:04Z', type: 'note', detail: { kind: 'progress', text: 'prog 货币' } },
      ],
    })
    put(a, 'docs/货币.md', '正文内容不参与搜索 货币')
    const b = seedEntity(root, '20260102-1', 'Beta 货币2', { status: 'closed', events: [{ at: '2026-01-02T00:00:00Z', type: 'note', detail: { kind: 'goal', text: '货币 closed' } }] })
    put(b, 'research/货币笔记.md')
    put(b, 'docs/货币第二篇.md')
    put(b, 'scripts/货币脚本.md')
    for (let i = 1; i <= 6; i++) seedEntity(root, `2026020${i}-1`, `货币数据-${i}`)
    put(root, 'specs/demo/货币规范.md', 'spec')
    for (let i = 1; i <= 5; i++) put(root, `domain-models/g$${i}/货币-${i}.md`, 'dm')
    const r = await lookupCmd({ query: '  货币  ' })
    assert.equal(r.query, '货币', 'query 去首尾空白')
    assert.deepEqual(r.groups.map((g) => g.scope), ['entity', 'file', 'event', 'shared', 'legacy'])
    for (const g of r.groups) {
      assert.equal(g.hits.length <= 3, true, g.scope + ' 每组最多 3')
      if (g.scope !== 'file' && g.scope !== 'legacy') assert.equal(g.hits.length, 3, g.scope + ' fixture 应至少3条')
      assert.equal(g.nextOffset, null, g.scope + ' 非分页组 nextOffset 恒 null')
      assert.equal(g.offset, 0)
      // 已删除重复 old 断言
      assert.equal(g.nextOffset, null)
      if (g.scope !== 'legacy') assert.equal(g.matched >= 3, true, g.scope + ' matched 是真实命中数')
      else assert.equal(g.matched, 0, '此 fixture 无旧档，legacy 组空')
    }
    assert.equal(r.groups[0].hits.length, 3)
    assert.equal(r.groups[0].hits.some((h) => h.status === 'closed'), true, '有词默认 status=all 含 closed')
    for (const bad of [{ query: '货币', limit: 2 }, { query: '货币', offset: 1 }, { query: '货币', scope: 'all', limit: 3 }, { query: '货币', scope: 'all', offset: 0 }]) {
      await assert.rejects(() => lookupCmd(bad), (e: unknown) => code(e) === 'USAGE', 'all 不接受分页: ' + JSON.stringify(bad))
    }
    // status:active 过滤现行 entity/file/event，不约束 shared/legacy
    const act = await lookupCmd({ query: '货币', status: 'active' })
    assert.equal(act.groups[0].matched, 7)
    assert.equal(act.groups[0].hits.some((h) => h.status === 'closed'), false)
    assert.equal(act.groups[3].hits.length, 3, 'shared 不受 status 过滤')
    await assert.rejects(() => lookupCmd({ query: '货币', scope: 'nope' as never }), (e: unknown) => code(e) === 'USAGE')
    await assert.rejects(() => lookupCmd({ query: '货币', status: 'nope' as never }), (e: unknown) => code(e) === 'USAGE')
    await assert.rejects(() => lookupCmd({ query: 1 as never }), (e: unknown) => code(e) === 'USAGE')
  })
})

test('LOOKUP entity 有词字面 CI 子串：只匹配 id/name/entry（不搜 briefs 正文）；精确名/ID 先、再活动倒序、数值 ID 倒序兜底', async () => {
  await withRoot(async (root) => {
    seedEntity(root, '20260101-1', 'Alpha', { events: [{ at: '2026-01-09T00:00:00Z', type: 'note', detail: { kind: 'goal', text: '命中词只在正文' } }] })
    seedEntity(root, '20260101-2', 'xAlphaY', { events: [{ at: '2026-01-01T00:00:00Z', type: 'init' }] })
    seedEntity(root, '20260101-3', '其他', { entry: 'docs/Alpha.md', events: [{ at: '2026-01-01T00:00:00Z', type: 'init' }] })
    seedEntity(root, '20260101-10', 'alpha', { events: [{ at: '2026-01-01T00:00:00Z', type: 'init' }] })
    seedEntity(root, '20260101-9', '同名末尾', { events: [{ at: '2026-01-01T00:00:00Z', type: 'init' }] })
    seedEntity(root, '20260101-11', 'another ALPHA', { events: [{ at: '2026-01-20T00:00:00Z', type: 'init' }] })
    const r = await lookupCmd({ query: 'alpha', scope: 'entity', status: 'all' })
    const hits = r.groups[0].hits
    // 精确名/ID先：alpha（同档按活动降序无差，再数值 ID 降序）
    assert.equal(hits[0].entityId, '20260101-1', 'Alpha 比 alpha 最后活动更晚，同档按活动优先')
    // 次档 entry 精确 'docs/Alpha.md'? 只是包含；其余同档按活动：-11(01-20) → -1(01-09) → -3/-2/-9(01-01 按数值 ID 倒序 -9,-3,-2)
    assert.deepEqual(hits.map((h) => h.entityId), ['20260101-1', '20260101-10', '20260101-11', '20260101-3', '20260101-2'])
    assert.equal(hits.some((h) => h.entityId === '20260101-1' && h.name === 'Alpha'), true)
    // 只在 briefs 正文里的词不会命中实体组
    const none = await lookupCmd({ query: '只在正文', scope: 'entity' })
    assert.equal(none.groups[0].matched, 0)
    assert.equal(none.groups[0].nextOffset, null)
    // 默认 limit10 单组可显式 1..20 与分页
    const page = await lookupCmd({ query: 'alpha', scope: 'entity', limit: 2, offset: 1, status: 'all' })
    assert.equal(page.groups[0].hits.length, 2)
    assert.equal(page.groups[0].nextOffset, 3)
    assert.equal(page.groups[0].offset, 1)
    assert.equal(page.groups[0].hits[0].entityId, hits[1].entityId)
  })
})

test('LOOKUP event：只查 note 原文 / mark 理由与精确 eventId；不按 kind/状态/实体名搜；未取代在前，时间倒序，ID/原位置稳定；excerpt 保留命中上下文', async () => {
  await withRoot(async (root) => {
    const deep = '甲'.repeat(180) + '关键命中词' + '乙'.repeat(35) + '尾'
    const a = seedEntity(root, '20260101-1', 'Alpha', {
      events: [
        { at: '2026-01-01T00:00:01Z', type: 'note', detail: { kind: 'goal', text: '旧决策含命中词' } },
        { at: '2026-01-01T00:00:02Z', type: 'note', detail: { kind: 'decision', text: deep } },
        { at: '2026-01-01T00:00:03Z', type: 'note', detail: { kind: 'wait', text: '新陈述含命中词', supersedes: ['legacy-2'] } },
        { at: '2026-01-01T00:00:04Z', type: 'mark', detail: { status: 'closed', reason: '结束含命中词' } },
        { at: '2026-01-01T00:00:05Z', type: 'mark', detail: { status: 'active', reason: '无关' } },
      ],
    })
    const b = seedEntity(root, '20260101-2', 'Alpha2', {
      events: [
        { id: 'event-exact-xyz', at: '2026-01-01T00:00:06Z', type: 'note', detail: { kind: 'wait', text: '另一陈述' } },
        { at: '2026-01-01T00:00:07Z', type: 'note', detail: { kind: '命中词', text: 'kind 不算命中' } },
      ],
    })
    const r = await lookupCmd({ query: '命中词', scope: 'event' })
    // 未取代在前：a 的 mark(legacy-5, 00:04) → b? none；同时间的 wait(legacy-4, 00:03) → decision(legacy-3,00:02) → 已取代 goal(legacy-2, 00:01) 最后
    assert.deepEqual(r.groups[0].hits.map((h) => [h.entityId, h.eventId]), [
      ['20260101-1', 'legacy-4'],
      ['20260101-1', 'legacy-3'],
      ['20260101-1', 'legacy-1'],
      ['20260101-1', 'legacy-2'],
    ])
    const byId = new Map(r.groups[0].hits.map((h) => [h.eventId, h]))
    assert.equal(byId.get('legacy-2')!.superseded, true, '被 wait 的 supersedes 取代')
    assert.equal(byId.get('legacy-4')!.superseded, false)
    assert.equal(byId.get('legacy-1')!.superseded, false)
    assert.equal(byId.get('legacy-4')!.kind, 'mark')
    assert.equal(byId.get('legacy-3')!.kind, 'wait')
    assert.equal(byId.get('legacy-4')!.excerpt, '结束含命中词')
    // 深文本：excerpt 以命中词为中心，命中词必须出现在前 100 字符内，前面加省略标记
    const deepHit = byId.get('legacy-2')!
    const at = deepHit.excerpt!.indexOf('命中词')
    assert.equal(at >= 0 && at < 100, true, '命中词在前 100 字符内: ' + at)
    assert.equal(deepHit.excerpt!.length < deep.length, true)
    // 精确 eventId 只中该条；不因为 kind 等于查询词而命中
    const ex = await lookupCmd({ query: 'event-exact-xyz', scope: 'event' })
    assert.deepEqual(ex.groups[0].hits.map((h) => h.eventId), ['event-exact-xyz'])
    assert.equal(ex.groups[0].hits[0].excerpt, '另一陈述', 'id 精确命中时 excerpt 取开头')
    const kind = await lookupCmd({ query: '命中词', scope: 'event' })
    assert.equal(kind.groups[0].hits.some((h) => h.excerpt === 'kind 不算命中'), false)
    // 用实体名/ id 去 event 组搜不应命中所有事件
    const evName = await lookupCmd({ query: 'Alpha2', scope: 'event' })
    assert.equal(evName.groups[0].matched, 0)
    // 用完整 eventId 不会因子串误命中
    assert.equal((await lookupCmd({ query: 'event-exact', scope: 'event' })).groups[0].matched, 0)
    // 未取代固定前置：即便已取代的 note 更晚也比未取代的早的优先？先造同状态差距
    const c = seedEntity(root, '20260301-1', 'C', {
      events: [
        { at: '2026-03-01T00:00:01Z', type: 'note', detail: { kind: 'goal', text: '旧命中词' } },
        { at: '2026-03-01T00:00:10Z', type: 'note', detail: { kind: 'goal', text: '新命中词', supersedes: ['legacy-1'] } },
      ],
    })
    const rr = await lookupCmd({ query: '命中词', scope: 'event', status: 'all', limit: 20 })
    const idxNew = rr.groups[0].hits.findIndex((h) => h.entityId === '20260301-1' && h.superseded === false)
    const idxOld = rr.groups[0].hits.findIndex((h) => h.entityId === '20260301-1' && h.superseded === true)
    assert.equal(idxNew >= 0 && idxOld > idxNew, true, '未取代始终排在已取代之前')
    void c
  })
})

test('LOOKUP file：根级+五层候选（本层与一个子目录层，更深不收），黑名单不进；优先档位 exact→name→path，同档有效 entry 优先→稳定路径；不搜正文', async () => {
  await withRoot(async (root) => {
    const a = seedEntity(root, '20260101-1', 'A', { entry: 'docs/guide.md' })
    put(a, 'README.md', '公开文档')
    put(a, 'root-script.py', 'print(1)')
    put(a, 'docs/笔记.md', 'docs 词')
    put(a, 'docs/guide.md', 'entry 正文 命中词')
    put(a, 'docs/sub/指南.md', 'sub')
    put(a, 'docs/sub/deeper/太深.md', 'deeper 不查')
    put(a, 'research/指南-raw.md', 'research')
    put(a, 'research/raw/排除.md')
    put(a, 'research/_old/排除2.md')
    put(a, 'scripts/run.ts', 'script')
    put(a, 'src/main.ts', 'src')
    put(a, 'package/pkg.json', '{}')
    put(a, 'other/other.md', 'other not in candidate tops')
    put(a, '.hidden/secret.md', '点目录')
    put(a, 'docs/.dot.md', '点文件')
    put(a, 'docs/_draft.md', '下划线')
    put(a, 'docs/logs/a.md', 'logs 黑名单目录')
    put(a, 'docs/node_modules/pkg/a.md', '依赖目录')
    put(a, 'docs/entity.yaml', '不应出现(除非顶层目录实体根)')
    put(a, 'docs/app.log', 'log file')
    // 未命中的正文不应搜到（关键词只在 entry 正文）
    const body = await lookupCmd({ query: 'entry 正文', scope: 'file' })
    assert.equal(body.groups[0].matched, 0)
    // 覆盖实体根的真实账本应在最后写，避免被 fixture 文本覆盖
    put(a, 'entity.yaml', ["id: 20260101-1", "name: A", "status: active", "entry: docs/guide.md", "event_log: []", ""].join("\n"))
    // 文件名精确（支持 stem）：guide 命中 docs/guide.md
    const guide = await lookupCmd({ query: 'guide', scope: 'file' })
    assert.deepEqual(guide.groups[0].hits.map((h) => h.path), ['docs/guide.md'])
    assert.equal(guide.groups[0].hits[0].entityId, '20260101-1')
    assert.equal(guide.groups[0].hits[0].role, 'doc')
    assert.equal(guide.groups[0].hits[0].absolutePath, path.join(a, 'docs', 'guide.md'))
    // exact stem 大小写不敏感
    assert.deepEqual((await lookupCmd({ query: 'GUIDE', scope: 'file' })).groups[0].hits.map((h) => h.path), ['docs/guide.md'])
    // 根级 README 与深层 sub 收录，deeper 不收，other/.hidden/logs/node_modules/raw/_old 都不收
    const all = await lookupCmd({ query: 'md', scope: 'file', limit: 20 })
    const got = all.groups[0].hits.map((h) => h.path)
    for (const p of ['README.md', 'docs/笔记.md', 'docs/guide.md', 'docs/sub/指南.md', 'research/指南-raw.md']) assert.equal(got.includes(p), true, '应包含 ' + p)
    for (const p of ['docs/sub/deeper/太深.md', 'research/raw/排除.md', 'research/_old/排除2.md', 'other/other.md', '.hidden/secret.md', 'docs/.dot.md', 'docs/_draft.md', 'docs/logs/a.md', 'docs/node_modules/pkg/a.md']) {
      assert.equal(got.includes(p), false, '不该包含 ' + p)
    }
    assert.equal(all.groups[0].matched, got.length)
    // 角色映射
    const script = await lookupCmd({ query: 'run', scope: 'file' })
    assert.equal(script.groups[0].hits[0].role, 'script')
    assert.equal((await lookupCmd({ query: 'root-script', scope: 'file' })).groups[0].hits[0].role, 'script')
    assert.equal((await lookupCmd({ query: 'main.ts', scope: 'file' })).groups[0].hits[0].role, 'other')
    assert.equal((await lookupCmd({ query: 'pkg.json', scope: 'file' })).groups[0].hits[0].role, 'other')
    assert.equal((await lookupCmd({ query: '笔记', scope: 'file' })).groups[0].hits[0].role, 'doc')
    assert.equal((await lookupCmd({ query: '指南-raw', scope: 'file' })).groups[0].hits[0].role, 'research')
    assert.equal((await lookupCmd({ query: 'README', scope: 'file' })).groups[0].hits[0].role, 'doc')
    assert.equal((await lookupCmd({ query: '根脚本字段', scope: 'file' })).groups[0].matched, 0)
    // 日志/构建文件黑名单
    assert.equal((await lookupCmd({ query: 'app.log', scope: 'file' })).groups[0].matched, 0)
  })
})

test('LOOKUP file：显式 entry 在候选范围更深时安全验证后纳入；不存在/越界/链接 entry 不纳入；同档有效登记入口优先', async () => {
  await withRoot(async (root) => {
    const target = seedEntity(root, '20260101-2', 'Target', { entry: 'deep/a/b/needle-entry.md' })
    put(target, 'deep/a/b/needle-entry.md', 'real')
    put(target, 'docs/needle-entry-old.md', 'old')
    // 显式 entry 命中真实存在 → 纳入，同档排第一（优先已登记入口）
    const r = await lookupCmd({ query: 'needle-entry', scope: 'file' })
    assert.deepEqual(r.groups[0].hits.map((h) => h.path).slice(0, 2), ['deep/a/b/needle-entry.md', 'docs/needle-entry-old.md'])
    assert.equal(r.groups[0].hits[0].entry, 'deep/a/b/needle-entry.md')
    // 不存在 entry：不纳入
    const ghost = seedEntity(root, '20260101-3', 'Ghost', { entry: 'deep/missing-ghost.md' })
    void ghost
    assert.equal((await lookupCmd({ query: 'missing-ghost', scope: 'file' })).groups[0].matched, 0)
    // 越界 entry：不纳入（同时普通 file 查询不报错）
    seedEntity(root, '20260101-4', 'Escape', { entry: '../../outside-needle.md' })
    assert.equal((await lookupCmd({ query: 'outside-needle', scope: 'file' })).groups[0].matched, 0)
    // 同档两个实体同名文件：有效登记 entry 的实体排前
    const e1 = seedEntity(root, '20260101-5', 'First', { entry: 'docs/same.md' })
    put(e1, 'docs/same.md')
    const e2 = seedEntity(root, '20260101-6', 'Second')
    put(e2, 'docs/same.md')
    const same = await lookupCmd({ query: 'same.md', scope: 'file' })
    assert.deepEqual(same.groups[0].hits.map((h) => h.entityId), ['20260101-5', '20260101-6'])
    // 显式 entry 存在但正文与 entry 不符仍是同路径候选；绝对/含 .. 不纳入
    const e3 = seedEntity(root, '20260101-7', 'Weird', { entry: 'C:/Windows/win.ini' })
    void e3
    assert.equal((await lookupCmd({ query: 'win.ini', scope: 'file' })).groups[0].matched, 0)
  })
})

test('LOOKUP shared：specs/ 与 domain-models/ 两共享根、最多四层（文件计一段）、文件名档优先路径档；隐藏/下划线目录与依赖日志原始缓存构建不遍历不收录', async () => {
  await withRoot(async (root) => {
    put(root, 'specs/demo/order-flow.md', 'spec')
    put(root, 'specs/demo/a/order-flow.md', '四层? specs/demo/a/order-flow.md 相对根三段，应含')
    put(root, 'specs/a/b/c/orders-deep.md', '四段含')
    put(root, 'specs/a/b/c/d/too-deep-order.md', '五段不含')
    put(root, 'specs/node_modules/pkg/order-dep.md', '黑名单')
    put(root, 'specs/_private/order-private.md', '下划线')
    put(root, 'specs/.hidden/order-hidden.md', '点目录')
    put(root, 'specs/raw/order-raw.md', 'raw')
    put(root, 'specs/logs/order-log.md', 'logs')
    put(root, 'specs/cache/order-cache.md', 'cache')
    put(root, 'specs/dist/order-dist.md', 'build')
    put(root, 'specs/demo/spec.md', '同名')
    put(root, 'domain-models/demo/model.md', 'domain')
    put(root, 'domain-models/demo/asset.bin', '扩展名不在文档集合')
    const all = await lookupCmd({ query: 'order-fl', scope: 'shared', limit: 20 })
    const paths = all.groups[0].hits.map((h) => h.path)
    // exact 文件名含 stem：order-flow.md 与带目录的同名，同一文件名词干精确；路径档
    // 同为文件名精确档；按相对路径码点序稳定：'specs/demo/a/…' < 'specs/demo/order-flow.md'
    assert.deepEqual(paths, ['specs/demo/a/order-flow.md', 'specs/demo/order-flow.md'])
    for (const p of ['specs/a/b/c/orders-deep.md']) {
      assert.equal((await lookupCmd({ query: 'orders-deep', scope: 'shared' })).groups[0].hits.some((h) => h.path === p), true, '四段应收录 ' + p)
    }
    assert.equal((await lookupCmd({ query: 'too-deep-order', scope: 'shared' })).groups[0].matched, 0, '第五段不收')
    for (const word of ['order-dep', 'order-private', 'order-hidden', 'order-raw', 'order-log', 'order-cache', 'order-dist']) {
      assert.equal((await lookupCmd({ query: word, scope: 'shared' })).groups[0].matched, 0, '不该收录 ' + word)
    }
    // 文件名精确 spec.md 同 stem：两个共享根的 spec.md？只建了 specs/demo；label 用根内相对路径不全是 spec.md
    const spec = await lookupCmd({ query: 'spec.md', scope: 'shared' })
    assert.deepEqual(spec.groups[0].hits.map((h) => h.path), ['specs/demo/spec.md'])
    assert.equal(spec.groups[0].hits[0].label, 'demo/spec.md')
    assert.equal(spec.groups[0].hits[0].absolutePath, path.join(root, 'specs', 'demo', 'spec.md'))
    assert.equal(spec.groups[0].hits[0].role, 'shared')
    // domain-models 路径可被搜到；非文档扩展不收录
    const dm = await lookupCmd({ query: 'model', scope: 'shared' })
    assert.deepEqual(dm.groups[0].hits.map((h) => h.path), ['domain-models/demo/model.md'])
    assert.equal((await lookupCmd({ query: 'asset.bin', scope: 'shared' })).groups[0].matched, 0)
    // 同名 spec.md 在不同根下 label 不同
    put(root, 'domain-models/demo/spec.md', 'dm spec')
    const both = await lookupCmd({ query: 'spec.md', scope: 'shared' })
    assert.deepEqual(both.groups[0].hits.map((h) => h.label), ['demo/spec.md', 'demo/spec.md'])
    assert.equal(new Set(both.groups[0].hits.map((h) => h.path)).size, 2)
    // 无共享根时是正常空（非 partial）
    const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-lookup-empty-'))
    try {
      await runInContext(emptyRoot, undefined, undefined, async () => {
        const r = await lookupCmd({ query: 'x', scope: 'shared' })
        assert.equal(r.groups[0].matched, 0)
        assert.equal(r.partial, false)
        assert.equal(r.partial, false)
        assert.equal(r.warnings.length, 0)
      })
    } finally {
      fs.rmSync(emptyRoot, { recursive: true, force: true })
    }
  })
})

/** 写旧 Pipeline 账本。kind:'direct' → Pipeline/<dir>/entity.yaml；'archive' → Pipeline/_archive/<dir>/entity.yaml */
function seedLegacy(
  root: string,
  dirName: string,
  data: { id?: string; name?: string; created_at?: string; archived?: boolean; produced?: unknown[] },
  kind: 'direct' | 'archive' = 'direct',
): string {
  const dir = kind === 'archive' ? path.join(root, 'Pipeline', '_archive', dirName) : path.join(root, 'Pipeline', dirName)
  fs.mkdirSync(dir, { recursive: true })
  const yaml = [
    ...(data.id !== undefined ? [`id: '${data.id}'`] : []),
    ...(data.name !== undefined ? [`name: ${data.name}`] : []),
    `created_at: '${data.created_at ?? '2026-08-20T00:00:00.000Z'}'`,
    ...(data.archived !== undefined ? [`archived: ${data.archived}`] : []),
    'produced:',
    ...(data.produced ?? []).map((p) => JSON.stringify(p)).map((s) => '  - ' + s),
  ].join('\n') + '\n'
  fs.writeFileSync(path.join(dir, 'entity.yaml'), yaml, 'utf-8')
  return dir
}

test('LOOKUP legacy：只读 Pipeline 直属与 _archive/<name>--<id>/entity.yaml；无年月层；不并入现行实体；命中名/ID/产物；files 仅安全存在产物，unavailable 计无效；archived 标记', async () => {
  await withRoot(async (root) => {
    const d1 = seedLegacy(root, '旧商城模型--20260818-003', {
      id: '20260818-003', name: '旧商城模型', created_at: '2026-08-18T00:00:00.000Z',
      produced: [
        'NEEDLE-STRING', // 非对象非法
        { path: 'design/tdd.md', stage: 'design', product: 'tdd' },
        { path: '../escape.md' },
        { path: 'C:/Windows/win.ini' },
        { path: 'design/missing.md' },
        { path: 'design\\tdd.md' }, // 归一后与第一条重复，去重不加 unavailable
        { path: 'design/link.md' },
        { path: 'design/deep/map.md' },
      ],
    })
    put(d1, 'design/tdd.md', 'tdd')
    put(d1, 'design/deep/map.md', 'map')
    // 链接/联接产物：用符号链接测试，Windows 无权限则跳过（仅普通文件测试不依赖）
    let linkMade = false
    try { fs.symlinkSync(path.join(d1, 'design', 'tdd.md'), path.join(d1, 'design', 'link.md'), 'file'); linkMade = true } catch { /* 无权限则跳过 */ }
    const d2 = seedLegacy(root, '旧库存--20260922-005', {
      id: '20260922-005', name: '旧库存', created_at: '2026-09-22T00:00:00.000Z', produced: [{ path: 'design/map.md', stage: 'design' }],
    }, 'archive')
    // 同样日期短目录下建现行实体：不得并入 legacy；管线放到年份/月份中间也不认
    seedEntity(root, '20260818-003', '现行同名', { events: [{ at: '2027-01-01T00:00:00Z', type: 'init' }] })
    fs.mkdirSync(path.join(root, 'Pipeline', '2026', '08', '18'), { recursive: true })
    put(root, 'Pipeline/2026/08/18/年月层旧账--20260818-099/entity.yaml', 'id: 20260818-099\nname: 年月层旧账\n')
    // 姓名/ID 精确命中：files 保留全部安全存在产物（tdd.md 与 deep/map.md），unavailable 计非法/缺失/链接
    const r = await lookupCmd({ query: '20260818-003', scope: 'legacy' })
    assert.equal(r.groups[0].matched, 1)
    const h = r.groups[0].hits[0]
    assert.equal(h.legacyId, '20260818-003')
    assert.equal(h.label, '旧商城模型（20260818-003）')
    assert.equal('entityId' in h, false, 'legacy 不填现行 entityId')
    assert.equal(h.archived, false)
    assert.equal(h.path, 'Pipeline/旧商城模型--20260818-003/entity.yaml')
    assert.equal(h.absolutePath, path.join(root, 'Pipeline', '旧商城模型--20260818-003', 'entity.yaml'))
    assert.equal(h.at, '2026-08-18T00:00:00.000Z')
    assert.deepEqual(h.files?.map((f) => f.path), ['design/tdd.md', 'design/deep/map.md'])
    assert.equal(h.unavailable, 5, '非法字符串(1)+越界(1)+盘符绝对(1)+缺失(1)+(链接或不存在)(1)；重复合法不算坏')
    assert.equal((await lookupCmd({ query: '20260818-099', scope: 'legacy' })).groups[0].matched, 0, '年月层旧目录不认')
    // 归档标记：只列 _archive 的，且与现行同 ID 实体分属两组
    const arch = await lookupCmd({ query: '20260922-005', scope: 'legacy' })
    assert.equal(arch.groups[0].hits[0].archived, true)
    assert.equal(arch.groups[0].hits[0].path, 'Pipeline/_archive/旧库存--20260922-005/entity.yaml')
    const all = await lookupCmd({ query: '20260818-003' })
    const ent = all.groups.find((g) => g.scope === 'entity')!
    const leg = all.groups.find((g) => g.scope === 'legacy')!
    assert.equal(ent.matched >= 1, true)
    assert.equal(ent.hits.some((x) => x.entityId === '20260818-003' && x.status === 'active'), true)
    // all 每组最多3；matched 能大于3
    for (let i = 0; i < 5; i++) seedLegacy(root, `旧批量-${i}--20260818-20${i}`, { id: `20260818-20${i}`, name: `旧批量-${i}`, created_at: `2026-08-1${i}T00:00:00Z`, produced: [] })
    const batch = await lookupCmd({ query: '旧批量' })
    const lg = batch.groups.find((g) => g.scope === 'legacy')!
    assert.equal(lg.matched, 5)
    assert.equal(lg.hits.length, 3)
  })
})

test('LOOKUP legacy：产物词命中只留相关且排在实体名子串之前；精确文件名（支持 stem）最高；同档创建时间倒序→路径稳定', async () => {
  await withRoot(async (root) => {
    const a = seedLegacy(root, '无关名A--20260810-001', { id: '20260810-001', name: '无关名A', created_at: '2026-08-10T00:00:00Z', produced: [{ path: 'design/Report.md' }, { path: 'notes/other.md' }] })
    put(a, 'design/Report.md'); put(a, 'notes/other.md')
    const b = seedLegacy(root, '报告项目--20260812-001', { id: '20260812-001', name: '报告项目', created_at: '2026-08-12T00:00:00Z', produced: [{ path: 'design/other.md' }] }, 'archive')
    put(b, 'design/other.md')
    const c = seedLegacy(root, '含报告路径--20260810-002', { id: '20260810-002', name: '含报告路径', created_at: '2026-08-15T00:00:00Z', produced: [] })
    void c
    const r = await lookupCmd({ query: 'report', scope: 'legacy' })
    // 精确 stem report.md 的账本排最前，且 files 只留 Report.md（不含 other.md）
    assert.equal(r.groups[0].matched, 1)
    assert.equal(r.groups[0].hits[0].legacyId, '20260810-001')
    assert.deepEqual(r.groups[0].hits[0].files?.map((f) => f.path), ['design/Report.md'])
    // 路径词命中（report 在相对路径里仅此一个）不命中名为报告的中文；改用 '报告' 查名称子串，两账本按创建时间倒序
    const cn = await lookupCmd({ query: '报告', scope: 'legacy' })
    assert.deepEqual(cn.groups[0].hits.map((h) => h.legacyId).sort(), ['20260810-002', '20260812-001'].sort())
    // 名称子串命中保留全部安全存在产物（而产物词命中只留匹配产物）
    const named = await lookupCmd({ query: '无关名', scope: 'legacy' })
    assert.deepEqual(named.groups[0].hits[0].files?.map((f) => f.path), ['design/Report.md', 'notes/other.md'])
    void b
  })
})

test('LOOKUP 非法参数与空根：空根不是 partial，各单组正常空；坏 query/scope/status/limit/offset USAGE；注入 scan 只用于测试', async () => {
  const emptyRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-lookup-empty2-'))
  try {
    await runInContext(emptyRoot, undefined, undefined, async () => {
      for (const opts of [{}, { query: 'x' }, { query: 'x', scope: 'legacy' }, { query: 'x', scope: 'file' }, { query: 'x', scope: 'event' }, { query: 'x', scope: 'entity' }]) {
        const r = await lookupCmd(opts)
        assert.equal(r.partial, false, '空根非 partial: ' + JSON.stringify(opts))
        assert.equal(r.groups.every((g) => g.matched === 0 && g.hits.length === 0), true)
      }
      // 根存在但为空目录也 false partial
      const emptyExisting = await lookupCmd({})
      assert.equal(emptyExisting.partial, false)
      assert.equal(emptyExisting.warnings.length, 0)
      await assert.rejects(() => lookupCmd(null as never), (e: unknown) => code(e) === 'USAGE')
      await assert.rejects(() => lookupCmd({ all: 'yes' as never }), (e: unknown) => code(e) === 'USAGE')
      await assert.rejects(() => lookupCmd({ limit: null as never }), (e: unknown) => code(e) === 'USAGE')
      await assert.rejects(() => lookupCmd({ offset: null as never }), (e: unknown) => code(e) === 'USAGE')
      await assert.rejects(() => lookupCmd({ scope: null as never }), (e: unknown) => code(e) === 'USAGE')
    })
  } finally {
    fs.rmSync(emptyRoot, { recursive: true, force: true })
  }
  // 注入 scan（生产路径不走它）：只作用于 entity/file/event
  await withRoot(async (root) => {
    const real = await initCmd({ name: '真实' })
    void real
    const injected = seedEntity(root, '20260101-77', 'Injected 注入实体测试')
    void injected
    const r = await lookupCmd({ query: '注入' })
    assert.equal(r.groups[0].matched, 1)
    const injectedScan = new Map([[ '99999999-1', { id: '20260101-88', name: '注入别名', status: 'active' as const, dir: injected, event_log: [] } ]]) as never
    const viaScan = await lookupCmd({ query: '注入别名', scope: 'entity' }, injectedScan as never)
    assert.equal(viaScan.groups[0].matched, 1)
  })
})

test('LOOKUP 安全：默认扫描不跟随实体目录/账本/文件链接或联接；缺宿主 lstat/contains 降级告警 partial，不乐观放行', async () => {
  await withRoot(async (root) => {
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-outside-'))
    try {
      put(outside, 'leak-unique.md', '外部内容 leak-unique')
      // 外部写一份真账本
      seedEntity(outside, '20260101-1', 'LeakEntityUnique')
      let canLink = true
      try {
        fs.symlinkSync(outside, path.join(root, '2026-01', '01'), 'junction')
      } catch {
        try { fs.symlinkSync(path.join(outside, '20260101-1'), path.join(root, 'leak-file'), 'junction') } catch { canLink = false }
      }
      if (canLink) {
        // 根内存在 junction/符号链接：不得跟随进入外部读账本，也不得从中命中外部分享/旧账
        // 在外部放 specs 目录后通过根内 specs 符号链接诱导共享扫描
        try { fs.symlinkSync(path.join(outside, 'specs'), path.join(root, 'specs'), 'junction') } catch { /* ignore */ }
        const r = await lookupCmd({ query: 'LeakEntityUnique', scope: 'entity' })
        assert.equal(r.groups[0].matched, 0, '不得跟随链接扫描外部实体')
        assert.equal(r.partial, false, '非链接路径的跳过不应把缺失当 partial')
        const ev = await lookupCmd({ query: 'leak-unique', scope: 'shared' })
        assert.equal(ev.groups[0].matched, 0, '不得跟随链接共享根')
        assert.equal(ev.partial, true, '链接共享根被跳过要 partial+warning')
        assert.equal(ev.warnings.some((w) => w.includes('符号链接') || w.includes('链接')), true)
      }
      // 坏 YAML 实体：其余健康实体仍可查，partial + warning
      const badDir = path.join(root, '2026-02', '01', '20260201-1')
      fs.mkdirSync(badDir, { recursive: true })
      fs.writeFileSync(path.join(badDir, 'entity.yaml'), 'id: [bad\nyaml:', 'utf-8')
      const good = seedEntity(root, '20260202-1', 'GoodAfterBad')
      put(good, 'docs/ok.md')
      const rr = await lookupCmd({ query: 'GoodAfterBad', scope: 'entity' })
      assert.equal(rr.groups[0].matched, 1)
      assert.equal(rr.partial, true)
      assert.equal(rr.warnings.length > 0, true)
      // 不读非 no-links：注入 lstat-only 必须给出 warning+partial，而不是返回空且 partial:false
      const noLstatFs: FsLike = {
        async resolve(p) { return p },
        async stat(p) { try { const s = fs.statSync(String(p)); return { type: s.isDirectory() ? 'directory' : 'file', size: s.size } } catch { return undefined } },
        async listDir(p) { try { return fs.readdirSync(String(p), { withFileTypes: true }).map((d) => ({ name: d.name, type: d.isDirectory() ? 'directory' : 'file' })) } catch { return [] } },
        async readText(p) { return fs.readFileSync(String(p), 'utf-8') },
        async writeText() { throw new Error('readonly') },
      }
      await runInContext(root, noLstatFs, undefined, async () => {
        const r = await lookupCmd({ query: 'GoodAfterBad' })
        assert.equal(r.partial, true)
        assert.equal(r.warnings.some((w) => w.includes('lstat')), true)
        assert.equal(r.groups.find((g) => g.scope === 'entity')!.matched, 0)
      })
      // 有 lstat 无 contains 的宿主：fsp.containsPath 抛错被捕获为 warning+partial，绝不返回成功当作完整结果
      const base = makeFakeFs()
      base.seed(path.join(root, 'specs', 'a', 'x.md'), 'x')
      const noContainsFs: FsLike = { ...base, lstat: async (p) => ({ type: 'directory' }) }
      delete (noContainsFs as { contains?: unknown }).contains
      await runInContext(root, noContainsFs, undefined, async () => {
        const r = await lookupCmd({ query: 'x', scope: 'shared' })
        assert.equal(r.partial, true)
        assert.equal(r.warnings.some((w) => w.includes('contains')), true)
      })
    } finally {
      fs.rmSync(outside, { recursive: true, force: true })
    }
  })
})

test('LOOKUP 只读：查询不写账本（对比查询前后实体目录文件内容哈希与列表），不缓存（新增文件下次可见）', async () => {
  await withRoot(async (root) => {
    const a = seedEntity(root, '20260101-1', 'ReadOnlyAlpha', { events: [{ at: '2026-01-01T00:00:00Z', type: 'note', detail: { kind: 'goal', text: '只读目标' } }] })
    put(a, 'docs/只读.md', 'content')
    const snap = (): string[] => {
      const out: string[] = []
      const walk = (d: string): void => {
        for (const e of fs.readdirSync(d, { withFileTypes: true }).sort((x, y) => x.name.localeCompare(y.name))) {
          const abs = path.join(d, e.name)
          if (e.isDirectory()) walk(abs)
          else out.push(path.relative(root, abs) + ':' + fs.statSync(abs).mtimeMs + ':' + fs.statSync(abs).size)
        }
      }
      walk(root)
      return out
    }
    const before = snap()
    await lookupCmd({})
    await lookupCmd({ query: '只读' })
    assert.deepEqual(snap(), before, 'lookup 不得新建/改动文件（无缓存/索引）')
    put(a, 'docs/新建可见.md', 'new')
    const after = await lookupCmd({ query: '新建可见', scope: 'file' })
    assert.equal(after.groups[0].matched, 1, '不缓存，新增文件下一次查询可见')
    // 注入 scan 的旧 Map 不应限制文件扫描：目录仍是实时读取
    const s = await scanEntities(() => {})
    assert.equal((await lookupCmd({ query: '新建可见', scope: 'file' }, s)).groups[0].matched, 1)
  })
})
