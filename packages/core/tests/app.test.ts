// tests/app.test.ts — S9–S15 验证：八个用例（用 node:fs 真落盘）
// 这里不用 fake fs：用例层的价值就在真的落盘、真的读回；CAS 冲突/重试在 cas.test.ts 用 fake fs 验过（那里能控制版本）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInContext } from '../src/infra/context.ts'
import { initCmd } from '../src/app/init.ts'
import { listCmd, countByStatus } from '../src/app/list.ts'
import { statusCmd, statusOf, humanizeSince, DECISION_TAIL, suggestEntityIds, resolveDecisionLimit, resolveDecisionSince } from '../src/app/status.ts'
import { markCmd, updateCmd } from '../src/app/mark.ts'
import { noteCmd, NOTE_KINDS } from '../src/app/note.ts'
import { scanEntities, loadEntity, serializeEntity, parseEntity } from '../src/domain/entity.ts'
import { isSanjiError } from '../src/infra/errors.ts'
import { date8Of, dayDir } from '../src/infra/paths.ts'
// P2-2 那条测试要精确控制版本冲突（让 fn 重跑并读到别的值）⇒ 必须用 fake fs
// 真 fs 的 version 令牌在同长度改写时可能不变 —— 那是 `fallback-cas.test.ts` 回归①的主题
import { makeFakeFs, FakeStaleVersionError } from './helpers/fake-fs.ts'
import { updateEntity } from '../src/infra/cas.ts'
import * as fsp from '../src/infra/fsp.ts'

/** 在临时数据根里跑一段（真 node:fs）。 */
async function withRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-app-'))
  try {
    return await runInContext(root, undefined, undefined, () => fn(root))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

/**
 * 在上游实体目录里建出真实普通文件。
 *
 * `consume` 的 append/replace 与 `init` 的 sources 都校验文件真实存在，所以交付前必须先落盘 —— 契约要求
 */
function touch(up: { dir: string }, ...files: string[]): void {
  for (const f of files) {
    const abs = path.join(up.dir, f)
    fs.mkdirSync(path.dirname(abs), { recursive: true })
    fs.writeFileSync(abs, 'x', 'utf-8')
  }
}

const code = (e: unknown) => (isSanjiError(e) ? e.code : 'NOT_SANJI')

// S9 init

test('S9 init：建实体并与 id 一致的短目录 + 一条 init 事件', async () => {
  await withRoot(async (root) => {
    const { entity, dir, entry } = await initCmd({ name: '示例商城-库存重构' })
    assert.match(entity.id, /^\d{8}-1$/, '首个实体序号应为 1（不补零，溢出自动扩位）')
    assert.equal(entity.status, 'active')
    assert.equal('relationships' in entity, false)
    assert.equal(entity.event_log.length, 1)
    assert.equal(entity.event_log[0].type, 'init')
    assert.match(entity.event_log[0].id ?? '', /^event-/, '新事件必须带 event-<UUID> 持久 id')
    assert.match(entity.event_log[0].at, /^\d{4}-\d{2}-\d{2}T/)
    // 目录 = 年/月/日分层 + `<id>`（新短目录，不再携带实体名）
    const date8 = date8Of(new Date())
    assert.equal(
      dir.replace(/\\/g, '/'),
      path.join(root, date8.slice(0, 4) + '-' + date8.slice(4, 6), date8.slice(6, 8), entity.id).replace(/\\/g, '/'),
    )
    assert.equal(fs.existsSync(path.join(dir, 'entity.yaml')), true)
    // 未指定入口 ⇒ 三项 null
    assert.deepEqual(entry, { path: null, absolutePath: null, exists: null })
  })
})

test('S9 ⭐⭐ `init` 写出的【真文件】只有四个顶层键，没有 session_id', async () => {
  // 若用 `serializeEntity(sample)` 这种自己构造的对象测落盘字段，会测不到生产者往对象里塞了什么
  // 必须读真的 `init` 写出来的那份文件
  await withRoot(async () => {
    const { dir } = await initCmd({ name: '五字段验证' })
    const text = fs.readFileSync(path.join(dir, 'entity.yaml'), 'utf-8')
    const topKeys = text
      .split('\n')
      .map((l) => l.match(/^([a-z_]+):/)?.[1])
      .filter(Boolean)
    assert.deepEqual(
      topKeys,
      ['id', 'name', 'status', 'event_log'],
      'init 的真产物必须只有四个顶层键（实际：' + topKeys.join(', ') + '）',
    )
  })
})

test('S9 ⭐ init 的 id 逐次递增，且不补零（序号位宽不写死）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'a' })
    const b = await initCmd({ name: 'b' })
    const c = await initCmd({ name: 'c' })
    const date8 = date8Of(new Date())
    assert.deepEqual([a.entity.id, b.entity.id, c.entity.id], [`${date8}-1`, `${date8}-2`, `${date8}-3`])
  })
})

test('S9 ⭐⭐ 并发 init：【真并发】不撞 id —— 这条抓出了设计文档的一个洞', async () => {
  await withRoot(async () => {
    const N = 8
    const results = await Promise.all(
      Array.from({ length: N }, (_, i) => initCmd({ name: '并发' + i })),
    )
    const ids = results.map((r) => r.entity.id)
    const uniq = new Set(ids)
    assert.equal(
      uniq.size,
      N,
      `并发 init 撞了 id：${ids.join(', ')}\n` +
        `（设计原文说"独占创建必然让第二个失败" —— 但路径含 name，不同 name 时路径不同 ⇒ 不排斥）`,
    )
    // 每个成功返回的实体都必须真的能读到，且 id 与目录一致
    const scan = await scanEntities(() => {})
    assert.equal(scan.size, N, '有实体在 scan 里丢失了（同 id 多目录会被 Map 静默吞掉一个）')
    for (const r of results) {
      assert.equal(fs.existsSync(path.join(r.dir, 'entity.yaml')), true, r.entity.id + ' 的账本没落盘')
      assert.equal(scan.get(r.entity.id)?.name, r.entity.name, r.entity.id + ' 在 scan 里对不上')
    }
    // 当天目录里不能有"同一 id 多个目录"残留
    const day = dayDir(new Date())
    const byId = new Map<string, string[]>()
    for (const dirName of fs.readdirSync(day)) {
      // 新旧两种目录形态都要认：`<id>` 与 `<name>--<id>`
      const parsed = /^(.*)--(\d{8}-\d+)$/.exec(dirName) ?? /^(\d{8}-\d+)$/.exec(dirName)
      if (!parsed) continue
      const id = parsed.length === 3 ? parsed[2] : parsed[1]
      const arr = byId.get(id) ?? []
      arr.push(dirName)
      byId.set(id, arr)
    }
    const dupes = [...byId.entries()].filter(([, dirs]) => dirs.length > 1)
    assert.deepEqual(dupes, [], '同 id 多目录残留：' + JSON.stringify(dupes))
  })
})

test('S9 ⭐ 并发 init 用同一个 name ⇒ 靠独占创建排斥（这条是设计原文论证成立的情形）', async () => {
  await withRoot(async () => {
    const results = await Promise.all(Array.from({ length: 5 }, () => initCmd({ name: '同名' })))
    const ids = results.map((r) => r.entity.id)
    assert.equal(new Set(ids).size, 5, '同 name 并发也必须拿到 5 个不同 id：' + ids.join(', '))
    const scan = await scanEntities(() => {})
    assert.equal(scan.size, 5)
  })
})

test('S9 init 非法 name ⇒ USAGE，且不产生任何落盘', async () => {
  await withRoot(async (root) => {
    await assert.rejects(() => initCmd({ name: 'a/b' }), (e) => code(e) === 'USAGE')
    await assert.rejects(() => initCmd({ name: '' }), (e) => code(e) === 'USAGE')
    assert.equal(fs.existsSync(path.join(root, '2026-01')), false, '失败时不该留下目录')
  })
})

test('S10 ⭐⭐⭐ list 在序号 ≥10 时仍按【数值】降序（最新的在前）', async () => {
  // 若 `rows.sort` 用 `b.id.localeCompare(a.id)` 字符串比较，会把 -10 排在 -2 前，最新的 12 排到第 9 位
  // `paths.ts` 的 `\d+` 与 `INIT_RETRIES = 64` 都说明"一天 ≥10 个实体"是设计预期的
  await withRoot(async () => {
    const ids: string[] = []
    for (let i = 0; i < 12; i++) ids.push((await initCmd({ name: 'e' + i })).entity.id)

    const rows = await listCmd({ all: true })
    const seqs = rows.map((r) => Number(r.id.slice(9)))
    assert.deepEqual(
      seqs,
      [12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2, 1],
      `list 应当按数值降序，实际拿到 ${seqs.join(' ')}` +
        `（字符串序会给出 9 8 7 6 5 4 3 2 12 11 10 1）`,
    )
    assert.equal(rows[0].id, ids[11], '第一条必须是最新建的那个')
  })
})

test('S14 ⭐⭐⭐ 同 id 双目录：三条路径必须落到【同一个】目录（两条规则合一）', async () => {
  // 若两条路径规则不同（findEntityFileById 取 name 最小、scanEntities 先到先得），同一实体两个工具会说两个目录
  // 同 id 双目录取 name 最小这条硬约束必须被确定性地满足
  // 真 fs 上枚举序与名字序恰好一致，改回"先到先得"也照样绿；假 fs 的 listDir 按插入顺序返回
  // ⇒ 造"枚举序第一个 ≠ 码点序最小"的情形，两条规则必然给出相反答案，测试才有能力失败
  const ROOT = '/data/.sanji'
  const fake = makeFakeFs()
  const DAY = ROOT + '/2026-10/12'
  const ID = '20261012-1'

  const ledger = (name: string) =>
    `id: ${ID}\nname: ${name}\nstatus: active\nrelationships:\n  sources: []\nevent_log: []\n`

  // 顺序在这里就是一切：先种 `乙`（码点序更大），后种 `a0`（码点序更小）
  // ⇒ 假 fs 的 listDir 会先返回 `乙`，"先到先得"选 `乙` 而"取最小"选 `a0`
  fake.seed(`${DAY}/乙--${ID}/entity.yaml`, ledger('乙'))
  fake.seed(`${DAY}/a0--${ID}/entity.yaml`, ledger('a0'))

  await runInContext(ROOT, fake, undefined, async () => {
    // 前提断言：两条规则必须给出相反的答案，否则这条测试没有能力失败
    const names = (await fsp.readDirNames(DAY)).filter((n) => n.endsWith('--' + ID))
    assert.equal(names.length, 2, '前提：应当有两个同 id 目录，实际：' + names.join(', '))
    const byEnumeration = names[0]
    const byCodePoint = [...names].sort()[0]
    assert.notEqual(
      byEnumeration,
      byCodePoint,
      `前提不成立：枚举序第一个（${byEnumeration}）与码点序最小（${byCodePoint}）是同一个 ⇒ ` +
        `这条测试区分不出两种实现`,
    )

    const viaLoad = (await loadEntity(ID))!.dir
    const viaScan = (await scanEntities(() => {})).get(ID)!.dir

    assert.equal(
      viaLoad,
      viaScan,
      `loadEntity 落到 ${path.basename(viaLoad!)}，而 scanEntities 落到 ${path.basename(viaScan!)}` +
        ` ⇒ 同一个实体、两个工具说两个目录（这正是 P5-4 要修的）`,
    )
    // 裁决策略钉住：必须取码点序最小（`a0`），而不是"枚举序第一个"（`乙`）
    assert.equal(
      path.basename(viaScan),
      'a0--' + ID,
      `同 id 双目录必须取【码点序最小】的目录名（a0），而不是"枚举序第一个"（${byEnumeration}）` +
        ` —— 后者取决于文件系统，不是一条确定的规则`,
    )

    await noteCmd({ id: ID, kind: 'decision', text: '选中字节独有标记' })
    const wroteTo = ['.', 'a0--' + ID, '乙--' + ID].find(
      (n) => n !== '.' && fake.files.get(`${DAY}/${n}/entity.yaml`)!.content.includes('选中字节独有标记'),
    )
    assert.equal(
      wroteTo,
      path.basename(viaScan),
      `note 写到了 ${wroteTo}，而 scan/list 看的是 ${path.basename(viaScan)} —— 两者必须一致`,
    )
  })
})

test('S14 ⭐⭐ 同 id 双目录（真 fs 集成）：三条路径不许各说一个目录', async () => {
  // 上一条用假 fs 精确区分两条规则；这一条在真 fs 上验集成，但不断言谁赢（真 fs 上枚举序与名字序一致，区分不出规则）
  // 两条测试分工：假 fs 管规则，真 fs 管接线
  await withRoot(async () => {
    const a = await initCmd({ name: '乙' })
    const id = a.entity.id
    const day = path.dirname(a.dir)
    const dup = path.join(day, 'a0--' + id)
    fs.mkdirSync(dup, { recursive: true })
    fs.writeFileSync(
      path.join(dup, 'entity.yaml'),
      `id: ${id}\nname: a0\nstatus: active\nrelationships:\n  sources: []\nevent_log: []\n`,
      'utf-8',
    )

    const viaLoad = (await loadEntity(id))!.dir
    const viaScan = (await scanEntities(() => {})).get(id)!.dir
    assert.equal(viaLoad, viaScan, '真 fs 上 loadEntity 与 scanEntities 也必须落到同一个目录')

    await noteCmd({ id, kind: 'decision', text: '选中字节独有标记' })
    const wroteTo = fs
      .readdirSync(day)
      .find((n) => {
        const f = path.join(day, n, 'entity.yaml')
        return fs.existsSync(f) && fs.readFileSync(f, 'utf-8').includes('选中字节独有标记')
      })
    assert.equal(path.join(day, wroteTo!), viaScan, 'note 写的目录必须与 scan 看的一致')
  })
})

// S10 list

test('S10 list：默认只列 active；all=true 含 closed；每行四段', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: '在做' })
    const b = await initCmd({ name: '已了结' })
    await markCmd({ id: b.entity.id, status: 'closed', reason: '完成了' })

    const active = await listCmd() // 自己扫描（见 list.ts 的签名说明）
    assert.equal(active.length, 1)
    assert.equal(active[0].id, a.entity.id)
    assert.deepEqual(Object.keys(active[0]).sort(), ['entry', 'id', 'name', 'status'], '每行四段（id / name / status / entry）')

    const all = await listCmd({ all: true })
    assert.equal(all.length, 2)
    const scan = await scanEntities(() => {})
    assert.deepEqual(countByStatus(scan), { total: 2, active: 1, closed: 1 })
  })
})

test('S10 空库不抛', async () => {
  await withRoot(async () => {
    assert.deepEqual(await listCmd(), [])
    assert.deepEqual(await listCmd({ all: true }), [])
    const scan = await scanEntities(() => {})
    assert.deepEqual(countByStatus(scan), { total: 0, active: 0, closed: 0 })
  })
})

// S11 status

test('S11 旧消费保留来源指针与事件，但不反推去向', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: '上游' })
    const b = await initCmd({ name: '下游' })
    const file = path.join(b.dir, 'entity.yaml')
    const initial = parseEntity(fs.readFileSync(file, 'utf8'))
    const originalRelations = { sources: [{ entity: a.entity.id, at: '2026-10-12T00:00:00Z', files: ['x.md'] }], unknown: { keep: true } }
    const originalEvent = { id: 'event-legacy-consume', type: 'consume' as const, at: '2026-10-12T00:00:00Z', by: a.entity.id, detail: { files: ['x.md'], custom: 3 } }
    fs.writeFileSync(file, serializeEntity({ ...initial, relationships: originalRelations, event_log: [...initial.event_log, originalEvent] }))
    const before = fs.readFileSync(file, 'utf8')
    const r = await statusCmd(b.entity.id)
    assert.equal(r.lastActiveAt, originalEvent.at)
    assert.deepEqual(r.eventCounts, { init: 1, consume: 1 })
    assert.deepEqual(r.sources, [{ consumer: a.entity.id, at: originalEvent.at, files: ['x.md'] }])
    assert.equal('consumers' in r, false)
    assert.equal('consumers' in await statusCmd(a.entity.id), false)
    assert.deepEqual(r.recentDecisions, [])
    assert.equal(fs.readFileSync(file, 'utf8'), before)
    await noteCmd({ id: b.entity.id, kind: 'decision', text: '新增文本' })
    await updateCmd({ id: b.entity.id, name: '新名称', reason: '改名' })
    const after = fs.readFileSync(file, 'utf8')
    const parsed = parseEntity(after)
    assert.deepEqual(parsed.relationships?.sources, originalRelations.sources)
    assert.match(after, /unknown:\s+keep: true/)
    assert.deepEqual(parsed.event_log[1], originalEvent)
  })
})

test('S11 ⭐⭐ status【不做】停滞/超期判定：结果里没有 stalled / deadline 之类的派生字段', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'x' })
    const r = await statusCmd(a.entity.id)
    const keys = Object.keys(r)
    // 这里是穷举，不是"包含"——加字段必须显式改这一行
    // `recentDecisions` / `decisionTotal` 是读取账本已有内容；`dir` 是引擎用目录名算出的事实
    // 它们不是从时间戳推出来的判定，与本条要禁的东西不是一类
    assert.deepEqual(keys.sort(), [
      'briefByKind',
      'decisionMatched',
      'decisionTotal',
      'decisionsSuperseded',
      'dir',
      'entity',
      'entry',
      'eventCounts',
      'lastActiveAt',
      'ledgerWatermark',
      'pendingCount',
      'recentDecisions',
      'sources',
    ])
    // 本条真正的判据：任何"替你下结论"的派生字段都不许有
    for (const banned of ['stalled', 'deadline', 'impossibleWait', 'staleSuspended', 'suspended', 'overdue', 'stuck']) {
      assert.equal(banned in r, false, `不该有 ${banned}`)
    }
    // 再加一层：空账本不该被渲染成"有决策"（新实体只有 init 一条）
    assert.deepEqual(r.recentDecisions, [], '只有 init 的账本不该有决策条目')
    assert.equal(r.pendingCount, 0)
    assert.equal(r.decisionTotal, 0)
  })
})

test('S11 humanizeSince 只给事实（相对时间），不判"卡住了"', () => {
  const now = new Date('2026-09-22T12:00:00.000Z')
  assert.equal(humanizeSince('2026-09-22T11:59:40.000Z', now), '刚刚')
  assert.equal(humanizeSince('2026-09-22T11:30:00.000Z', now), '30 分钟')
  assert.equal(humanizeSince('2026-09-22T07:00:00.000Z', now), '5 小时')
  assert.equal(humanizeSince('2026-09-20T12:00:00.000Z', now), '2 天')
  assert.equal(humanizeSince('', now), '（无记录）')
  assert.equal(humanizeSince('不是时间', now), '不是时间')
})

test('S11 status 对不存在的 id：调用方先用 scan 判，这里不炸', async () => {
  await withRoot(async () => {
    const scan = await scanEntities(() => {})
    assert.equal(scan.get('20990101-1'), undefined)
  })
})

// S12 consume

test('S14 mark closed：状态变 + 留痕 + 【不挪目录】', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const dirBefore = a.dir
    const r = await markCmd({ id: a.entity.id, status: 'closed', reason: '已验收' })
    assert.equal(r.previousStatus, 'active')
    assert.equal(r.entity.status, 'closed')
    assert.equal(fs.existsSync(path.join(dirBefore, 'entity.yaml')), true, '目录必须原地不动')
    // 若留一句恒真的占位断言（两个分支返回同一个值），它测不出任何东西
    assert.equal(r.entity.dir, dirBefore, '返回的实体该带着 dir（且等于事实目录）')
    assert.equal(r.dir, dirBefore, '⭐ MarkResult.dir 必须是【事实】目录（渲染层直接用它，不重算）')
    const ev = r.entity.event_log[r.entity.event_log.length - 1]
    assert.equal(ev.type, 'mark')
    assert.deepEqual(ev.detail, {
      changes: { status: { from: 'active', to: 'closed' } },
      reason: '已验收',
      status: 'closed',
    })
  })
})

test('S14 ⭐⭐⭐ mark 事件【不许有 by 键】（不许记成被写方、也不许填零信息的 null）', async () => {
  // 若 `mark` 写 `by: <被写的那个 id>`，会把调用方了结记成"被写方自己了结自己"，是假事实
  // 若写 `by: null`，零信息（恒为 null，谁读都得不到东西），所以不写这个键
  // 引擎不知道调用方是谁（mark 只收 id/status/reason），无上下文的事件与 init 同形
  // `mark` 能改任何实体，但账本里没有能标识调用方的字段，编一个也是撒谎
  await withRoot(async () => {
    const C = await initCmd({ name: 'C-调用方' })
    const D = await initCmd({ name: 'D-被写方' })
    await markCmd({ id: D.entity.id, status: 'closed', reason: '由 C 的会话了结' })

    const dAfter = await loadEntity(D.entity.id)
    const markEv = dAfter!.event_log.find((e) => e.type === 'mark')!
    // `mark` 事件不该有 by 键；用 `'by' in markEv` 而不是 `=== undefined`
    // 后者对"键不存在"与"键在但值是 undefined"都过，判据要能失败
    assert.equal(
      'by' in markEv,
      false,
      `mark 事件不该有 by 键（引擎不知道调用方是谁，而 null 零信息）。` +
        `实际 by = ${JSON.stringify((markEv as { by?: unknown }).by)} —— ` +
        `若它等于 ${D.entity.id}，那就是"别人了结的"被记成了"自己了结的"`,
    )
    // 反向：绝对不能等于被写方（那会记成"自己了结了自己"这种假事实）
    assert.notEqual((markEv as { by?: unknown }).by, D.entity.id, '不能记成被写的那一方自己干的')
    // 也不该等于调用方：引擎没有这个信息，编一个也是撒谎
    assert.notEqual((markEv as { by?: unknown }).by, C.entity.id, '引擎拿不到调用方身份，不许编一个')
    // `detail` 里的 status/reason 要照旧记全（不能因为 by 改了而丢事件内容）
    assert.deepEqual(markEv.detail, {
      changes: { status: { from: 'active', to: 'closed' } },
      reason: '由 C 的会话了结',
      status: 'closed',
    })
    // 与 `init` 形状一致：两者都是"没有实体上下文"的事件，都不该有 by 键
    const initEv = dAfter!.event_log.find((e) => e.type === 'init')!
    assert.equal('by' in initEv, false, 'init 事件本来就没有 by 键 —— mark 现在与它一致')
  })
})

test('S14 ⭐⭐ previousStatus 由 CAS 的 fn 交出 —— ⚠️ 今天的判据是【前提】，不是【行为】', async () => {
  // 若 `previousStatus` 在 fn 外面读，今天观察不到错：status 只有两个值，fn 只在 cur !== target 时继续
  // target=closed 能继续的 cur 只有 active，cur₀（fn 外读）与 cur₂（重试后 fn 读）必然都是 active
  // ⇒ 两条实现（fn 内 / fn 外读）返回的 previousStatus 一定相同
  // 但"在外面读、在里面写"违反"语义检查要与写在同一次操作里"（cas.ts 的 fn 跑在刚读到的版本上）
  // 若将来加第三个状态，{closed, active, X} \ {target} 有两个元素，cur₀ 与 cur₂ 可以不同 ⇒ 渲染出假的前值
  // ⇒ 今天的判据只能是前提：断言"status 只有两个值"，加第三个状态时这条变红，逼人回来重评
  // 不能写一条"两条实现都通过"的断言来充数 —— 那正是假绿的定义
  await withRoot(async () => {
    // 前提 1：状态值域只有两个（这是"今天不可观察"的全部依据）
    const a = await initCmd({ name: 'A' })
    const s1 = await markCmd({ id: a.entity.id, status: 'closed', reason: 'x' })
    assert.ok(
      s1.previousStatus === 'active' || s1.previousStatus === 'closed',
      'previousStatus 的值域变了？重新评估"在 fn 外读"是否还可观察',
    )

    // 前提 2：`fn` 的返回值必须就是 `updateEntity` 的返回值（前值由 CAS 内部交出）
    // 用一次会重试的调用间接验证：重试后仍拿到正确状态，说明返回值来自 fn
    const ROOT = '/data/.sanji'
    // `makeFakeFs` 的 `beforeWrite` 在创建时从 `opts` 上取（调 `opts.beforeWrite?.(...)`）
    // ⇒ 想事后换钩子，得通过一个可变的闭包变量间接调用
    const hook: { fn?: (p: string, n: number, intent: unknown) => unknown } = {}
    const fake = makeFakeFs({
      beforeWrite: (p, n, intent) => hook.fn?.(p, n, intent),
    })
    await runInContext(ROOT, fake, undefined, async () => {
      const b = await initCmd({ name: 'B' })
      const file = path.join(b.dir, 'entity.yaml')

      // 造一次版本冲突 ⇒ fn 会重跑（这验证了"fn 的返回值在重试后依然被采信"）
      let injected = false
      hook.fn = (p, _n, intent) => {
        if (!injected && (intent as { kind?: string } | undefined)?.kind === 'replaceIfVersion') {
          injected = true
          const f = fake.files.get(p.replace(/\\/g, '/'))!
          f.version = 'moved-by-someone-else' // 只推版本，不动内容
          return new FakeStaleVersionError('版本不符')
        }
        return undefined
      }

      const r = await markCmd({ id: b.entity.id, status: 'closed', reason: '并发下重试' })
      assert.equal(injected, true, '前提：这次调用确实重试过（否则这条测试没测到重试路径）')
      assert.equal(r.previousStatus, 'active', '重试后 previousStatus 仍然正确（它来自 fn 的返回值）')
      assert.equal(r.entity.status, 'closed')
    })
  })
})

test('S14 ⭐⭐ mark 的 dir 必须是【事实】目录，不许按 yaml 里的 name 重算', async () => {
  // 若手改 yaml 里的 `name`（目录名与 id 不动），事实目录与按 name 重算的路径不同
  // ⇒ 同一实体 `sanji_status` 说一个路径、`sanji_mark` 说另一个，正是 `entityFilePath` 要消除的那类问题
  await withRoot(async () => {
    const E = await initCmd({ name: 'E原名' })
    const ledger = path.join(E.dir, 'entity.yaml')
    fs.writeFileSync(
      ledger,
      fs.readFileSync(ledger, 'utf-8').replace('name: E原名', 'name: 手改的名字'),
      'utf-8',
    )
    const m = await markCmd({ id: E.entity.id, status: 'closed', reason: 'x' })
    assert.equal(m.dir, E.dir, 'mark 交出的 dir 必须是【事实】目录（由目录名算出）')
    assert.doesNotMatch(m.dir, /手改的名字/, 'dir 不许按 yaml 里的 name 重算')

    // 与 `loadEntity`/`scanEntities`（走目录名的那些）一致
    const viaLoad = (await loadEntity(E.entity.id))!.dir
    assert.equal(m.dir, viaLoad, '与 loadEntity 看到的目录必须一致（否则两个工具会各说一个路径）')
  })
})

test('S14 ⭐ 重复 closed ⇒ CONFLICT（幂等拒绝）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    await markCmd({ id: a.entity.id, status: 'closed', reason: '第一次' })
    await assert.rejects(() => markCmd({ id: a.entity.id, status: 'closed', reason: '第二次' }), (e) => code(e) === 'CONFLICT')
  })
})

test('S14 ⭐⭐ mark active 是【唯一】能改 closed 实体的操作（D5）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    await markCmd({ id: a.entity.id, status: 'closed', reason: '完成了' })

    await assert.rejects(() => noteCmd({ id: a.entity.id, kind: 'decision', text: '关闭时拒绝' }), (e) => code(e) === 'CONFLICT')

    // 但 mark active（重开）可以
    const r = await markCmd({ id: a.entity.id, status: 'active', reason: '又要做了' })
    assert.equal(r.previousStatus, 'closed')
    assert.equal(r.entity.status, 'active')

    await noteCmd({ id: a.entity.id, kind: 'decision', text: '重开后可写' })
    assert.equal((await statusCmd(a.entity.id)).recentDecisions.at(-1)?.text, '重开后可写')
  })
})

test('S14 目录【永不移动】：mark 前后路径完全一致', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const before = a.dir
    await markCmd({ id: a.entity.id, status: 'closed', reason: 'x' })
    const after = (await loadEntity(a.entity.id))!.dir
    assert.equal(after, before, '目录移动了 —— R22 明确不挪目录')
  })
})

test('S14 不存在的 id ⇒ NOT_FOUND', async () => {
  await withRoot(async () => {
    await assert.rejects(() => markCmd({ id: '20990101-1', status: 'closed', reason: 'x' }), (e) => code(e) === 'NOT_FOUND')
  })
})
// 端到端串一条链（S19a 的缩小版）

test('端到端：init → note → status → mark → 重开', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: '需求' })
    await noteCmd({ id: a.entity.id, kind: 'goal', text: '确认需求' })
    assert.equal((await statusCmd(a.entity.id)).recentDecisions.at(-1)?.text, '确认需求')
    await markCmd({ id: a.entity.id, status: 'closed', reason: '需求定稿' })
    assert.deepEqual(await listCmd(), [])
    await markCmd({ id: a.entity.id, status: 'active', reason: '改需求' })
    assert.equal((await listCmd()).length, 1)
  })
})

// S20 note（会话自己往账本里写一条陈述）
// 前三类事件（init/consume/mark）没有一类能让会话主动陈述，目标变了/取舍/在等什么原本落不到账本里
// 若把 noteCmd 里的 `log.push(...)` 删掉，前三条全红

test('S20 note：写进自己的账本，成为一条 note 事件（内容原样保留）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const r = await noteCmd({ id: a.entity.id, kind: 'decision', text: '选了方案 A：B 要求上游先动，不划算' })
    assert.equal(r.kind, 'decision')
    assert.equal(r.text, '选了方案 A：B 要求上游先动，不划算')

    const e = (await loadEntity(a.entity.id))!
    // init + note
    assert.equal(e.event_log.length, 2)
    const ev = e.event_log[1]
    assert.equal(ev.type, 'note')
    assert.deepEqual(ev.detail, { kind: 'decision', text: '选了方案 A：B 要求上游先动，不划算' })
    // 正文必须逐字落盘（不能折行、不能改标点）
    assert.match(String((ev.detail as { text: string }).text), /否|不划算/)
  })
})

test('S20 ⭐ note 不改任何字段：status / relationships / 目录 全部照旧', async () => {
  await withRoot(async (root) => {
    const a = await initCmd({ name: 'A' })
    const before = (await loadEntity(a.entity.id))!
    await noteCmd({ id: a.entity.id, kind: 'goal', text: '目标从「做完 X」改成「先做 Y」' })
    const after = (await loadEntity(a.entity.id))!

    assert.equal(after.status, before.status, 'note 不许改 status')
    assert.deepEqual(after.relationships, before.relationships, 'note 不许改 relationships')
    assert.equal(after.dir, before.dir, 'note 不许挪目录')
    assert.equal(after.name, before.name)
    // 只多了一条事件
    assert.equal(after.event_log.length, before.event_log.length + 1)
    void root
  })
})

test('S20 note 四种 kind 都收；非法 kind ⇒ USAGE 且不落盘', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    for (const k of NOTE_KINDS) {
      await noteCmd({ id: a.entity.id, kind: k, text: 'x ' + k })
    }
    const e = (await loadEntity(a.entity.id))!
    assert.equal(e.event_log.length, 1 + NOTE_KINDS.length)

    const beforeLen = e.event_log.length
    // progress 已在四种之内（见上面的循环）；这里用第四种之外的非法值守「不在枚举内必拒」
    for (const bad of ['done', 'PROGRESS', '进度', 'flow']) {
      await assert.rejects(
        () => noteCmd({ id: a.entity.id, kind: bad, text: 'x' }),
        (err: unknown) => code(err) === 'USAGE',
        '非法 kind 必须拒：' + bad,
      )
    }
    // 被拒的那次不许留下半条事件
    assert.equal((await loadEntity(a.entity.id))!.event_log.length, beforeLen)
  })
})

test('S20 ⭐⭐ progress 只收「磁盘上算不出来的事实」，能现算的量仍然不收', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    // progress 收得下验证边界与走不通的路（列目录推不出来）
    const r = await noteCmd({
      id: a.entity.id,
      kind: 'progress',
      text: '只验到单测一级，没跑真机；改 session.events 那条路走不通（宿主 Session 没有该成员）',
    })
    assert.equal(r.kind, 'progress')
    const e = (await loadEntity(a.entity.id))!
    const last = e.event_log[e.event_log.length - 1] as { type: string; detail: { kind: string } }
    assert.equal(last.type, 'note')
    assert.equal(last.detail.kind, 'progress')
    // 能现算的量不是「不许写」，而是写了也没人拦 —— 边界靠 kind 自选，不加门禁（维护者裁定）。
    // 这条只钉住「progress 是个真 kind、会被写进账本」，不替写的人判断内容。
    assert.equal((await statusCmd(a.entity.id)).decisionTotal, 1)
  })
})

test('S20 note 空正文 ⇒ USAGE（一条空 note 是纯噪音，会占着 status 一行什么也不说）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    for (const bad of ['', '   ', '\n\t ']) {
      await assert.rejects(
        () => noteCmd({ id: a.entity.id, kind: 'wait', text: bad }),
        (e: unknown) => code(e) === 'USAGE',
        '空白正文必须拒：' + JSON.stringify(bad),
      )
    }
    assert.equal((await loadEntity(a.entity.id))!.event_log.length, 1, '被拒的都不许落盘')
  })
})

test('S20 note 到 closed 实体 ⇒ CONFLICT（D5：closed 拒绝对它的写，note 也一样）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    await markCmd({ id: a.entity.id, status: 'closed', reason: 'x' })
    await assert.rejects(
      () => noteCmd({ id: a.entity.id, kind: 'wait', text: '想补一条' }),
      (e: unknown) => code(e) === 'CONFLICT',
    )
    // 重开之后可以写（重开是 mark 的能力，note 不该悄悄把 closed 变回 active）
    await markCmd({ id: a.entity.id, status: 'active', reason: '接着做' })
    await noteCmd({ id: a.entity.id, kind: 'wait', text: '在等 X' })
  })
})

test('S20 ⭐⭐ status 把 mark / note 的**内容**读出来（这才是"事件信息不是无信息"的判据）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    await noteCmd({ id: a.entity.id, kind: 'goal', text: '目标变了：先做 Y' })
    await noteCmd({ id: a.entity.id, kind: 'decision', text: '选 A 不选 B' })
    await noteCmd({ id: a.entity.id, kind: 'wait', text: '在等策划确认数值' })
    await markCmd({ id: a.entity.id, status: 'closed', reason: '整件事验收完' })

    const s = await statusCmd(a.entity.id, undefined, { limit: 4 })
    // 显式传 limit：默认只给最近 3 条（DECISION_TAIL），而本条要验的是「内容读得出来 + 账本顺序」，
    // 四条全在才能断言到 [0] 与 [3]。默认条数另有 S22 那条钉字面量的判据管。
    // 顺序：账本顺序（旧的在前）
    assert.deepEqual(
      s.recentDecisions.map((d) => [d.type, d.kind ?? d.status]),
      [
        ['note', 'goal'],
        ['note', 'decision'],
        ['note', 'wait'],
        ['mark', 'closed'],
      ],
    )
    assert.match(s.recentDecisions[0].text, /目标变了/)
    assert.match(s.recentDecisions[3].text, /整件事验收完/)
    assert.equal(s.decisionTotal, 4)
    // `init` 与 `consume` 不进这一块（它们已在 createdAt / sources 里）
    assert.equal(
      s.recentDecisions.some((d) => d.type === ('init' as never) || d.type === ('consume' as never)),
      false,
    )
  })
})

test('S20 ⭐ status 只取最近 DECISION_TAIL 条，但 decisionTotal 是全量（不许悄悄截断还不说）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const n = DECISION_TAIL + 3
    for (let i = 0; i < n; i++) {
      await noteCmd({ id: a.entity.id, kind: 'decision', text: '第 ' + i + ' 个决定' })
    }
    const s = await statusCmd(a.entity.id)
    assert.equal(s.recentDecisions.length, DECISION_TAIL, '尾部只留 DECISION_TAIL 条')
    assert.equal(s.decisionTotal, n, '总数必须是全量 —— 渲染层靠它告诉模型"还有更早的"')
    // 保留的是最新的那几条
    assert.match(s.recentDecisions[s.recentDecisions.length - 1].text, new RegExp('第 ' + (n - 1) + ' 个'))
  })
})

test('S21 ⭐⭐ mark 的非法 status ⇒ USAGE，且【不落盘】（修前会写进账本并返回相反的值）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const before = (await loadEntity(a.entity.id))!.status

    for (const bad of ['Archive', 'done', 'reopen', '', 'CLOSED']) {
      await assert.rejects(
        // @ts-expect-error 故意传非法值（类型层在外，运行时才是真判据）
        () => markCmd({ id: a.entity.id, status: bad, reason: 'x' }),
        (e: unknown) => code(e) === 'USAGE',
        '非法 status 必须被拒：' + JSON.stringify(bad),
      )
    }
    // 关键：被拒的都不许落盘（若 `status: Archive` 真写进去，账本就被污染）
    const after = (await loadEntity(a.entity.id))!
    assert.equal(after.status, before, '账本的 status 不许被非法值改掉')
    assert.equal(after.event_log.length, 1, '不许留下半条 mark 事件')
  })
})

test('S21 ⭐⭐ mark 的理由由引擎交出（不许渲染层回读 event_log 末条）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const r = await markCmd({ id: a.entity.id, status: 'closed', reason: '已验收' })
    assert.equal(r.reason, '已验收', 'MarkResult 必须交出本次的理由')
  })
})

// S22 status 查询能力（A1 模糊候选 / A2 双账本告警 / A3 limit·since·kind）

test('S22 ⭐ NOT_FOUND 时 hint 给出相近候选（人拿目录名查 id 的实测场景）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: '示例商城重构' })
    const err = await statusCmd('示例商城重构--' + a.entity.id).catch((e: unknown) => e)
    assert.equal(code(err), 'NOT_FOUND')
    const hint = (err as { hint?: string }).hint ?? ''
    assert.match(hint, /是不是要找/, '没给候选提示')
    assert.match(hint, new RegExp(a.entity.id), '候选必须给出正确 id')
    assert.match(hint, /示例商城重构/, '候选必须给出实体名')
  })
})

test('S22 ⭐ 查不到相近候选时 hint 退回原样（不编造）', async () => {
  await withRoot(async () => {
    await initCmd({ name: '甲' })
    const err = await statusCmd('完全不相干--20260101-9').catch((e: unknown) => e)
    assert.equal(code(err), 'NOT_FOUND')
    const hint = (err as { hint?: string }).hint ?? ''
    assert.doesNotMatch(hint, /是不是要找/, '没匹配上就不该列候选')
    assert.match(hint, /sanji_list/, '仍要给下一步动作')
  })
})

test('S22 ⭐ suggestEntityIds 大小写不敏感、最多 3 条', () => {
  const mk = (id: string, name: string) => ({ id, name }) as never
  const s = new Map<string, never>([
    ['20261014-1', mk('20261014-1', '示例商城重构')],
    ['20261014-2', mk('20261014-2', '示例商城重构二')],
    ['20261014-3', mk('20261014-3', '示例商城重构三')],
    ['20261014-4', mk('20261014-4', '示例商城重构四')],
    ['20261015-1', mk('20261015-1', '别的')],
  ])
  assert.equal(suggestEntityIds('重构', s).length, 3, '最多 3 条')
  assert.equal(suggestEntityIds('', s).length, 0, '空串不给候选')
  assert.deepEqual(suggestEntityIds('别的', s), ['20261015-1（别的）'])
  assert.deepEqual(suggestEntityIds('1', s), [], '单字符查询会命中一大把不相干实体 ⇒ 不给候选')
  assert.deepEqual(suggestEntityIds('-', s), [], '单字符分隔符查询同理不给候选')
})

test('S22 ⭐⭐ limit 覆盖默认尾部，且 decisionTotal 仍是全账本（不许被筛选改小）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    for (let i = 0; i < DECISION_TAIL + 3; i++) {
      await noteCmd({ id: a.entity.id, kind: 'decision', text: '第 ' + i + ' 个' })
    }
    const s = await statusCmd(a.entity.id, undefined, { limit: 2 })
    assert.equal(s.recentDecisions.length, 2, 'limit=2 只留 2 条')
    assert.equal(s.decisionTotal, DECISION_TAIL + 3, '总数必须是全账本事实，不受 limit 影响')
    assert.equal(s.decisionMatched, DECISION_TAIL + 3, '没有 since/kind 时 matched 等于全账本总数')
    assert.equal(s.decisionMatched - s.recentDecisions.length, DECISION_TAIL + 1, '被 limit 截断的条数可算')
    assert.match(s.recentDecisions[1].text, new RegExp('第 ' + (DECISION_TAIL + 2) + ' 个'), '保留的是最新的')
  })
})

test('S22 ⭐⭐ kind 只筛 note，且不把 mark 混进来（wait 单列的落点）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    await noteCmd({ id: a.entity.id, kind: 'goal', text: '目标变了' })
    await noteCmd({ id: a.entity.id, kind: 'wait', text: '在等 PIE 恢复' })
    await markCmd({ id: a.entity.id, status: 'closed', reason: '了结' })
    const s = await statusCmd(a.entity.id, undefined, { kind: 'wait' })
    assert.deepEqual(s.recentDecisions.map((d) => d.text), ['在等 PIE 恢复'], '只留下 wait 那条')
    assert.equal(s.decisionTotal, 3, '总数仍是全账本（goal/wait/mark）')
    assert.equal(s.decisionMatched, 1, 'matched 只数通过 kind 的那条')
    await assert.rejects(
      () => statusCmd(a.entity.id, undefined, { kind: 'zzz' }),
      (e: unknown) => code(e) === 'USAGE',
    )
    await assert.rejects(
      () => statusCmd(a.entity.id, undefined, { kind: 'WAIT' }),
      (e: unknown) => code(e) === 'USAGE',
    )
  })
})

test('S22 ⭐ since 只留该时刻之后的决策，非法值 USAGE 不静默忽略', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    await noteCmd({ id: a.entity.id, kind: 'goal', text: '早的' })
    // 用未来时间把全部挡掉，避开时间戳精度问题
    const s = await statusCmd(a.entity.id, undefined, { since: '2999-01-01T00:00:00Z' })
    assert.deepEqual(s.recentDecisions, [], '未来时间 ⇒ 一条都不该留')
    assert.equal(s.decisionTotal, 1, '但全账本总数仍是 1')
    await assert.rejects(
      () => statusCmd(a.entity.id, undefined, { since: '不是时间' }),
      (e: unknown) => code(e) === 'USAGE',
    )
    // Date.parse 会吞掉非 ISO 的松散写法，所以必须按形状拒绝，而不是只判能否解析
    for (const bad of ['1', '2026', 'November 19, 2026', '2026-11-19', '2026-13-45T00:00:00Z']) {
      await assert.rejects(
        () => statusCmd(a.entity.id, undefined, { since: bad }),
        (e: unknown) => code(e) === 'USAGE',
        'since 该拒绝松散/非法时间：' + bad,
      )
    }
  })
})

test('S22 ⭐ resolveDecisionSince 只收 ISO 8601 完整时间，带偏移也可', () => {
  assert.equal(resolveDecisionSince(undefined), undefined)
  assert.equal(typeof resolveDecisionSince('2026-11-19T00:00:00Z'), 'number')
  assert.equal(typeof resolveDecisionSince('2026-11-19T08:00:00+08:00'), 'number')
  assert.equal(typeof resolveDecisionSince('2026-11-19T00:00:00.123Z'), 'number')
  for (const bad of ['1', '2026', '2026-11-19', 'November 19, 2026', 123]) {
    assert.throws(() => resolveDecisionSince(bad), (e: unknown) => code(e) === 'USAGE', String(bad))
  }
})

test('S22 ⭐ limit 校验：0 / 小数 / 非数 / 超上限一律 USAGE', () => {
  assert.equal(resolveDecisionLimit(undefined), DECISION_TAIL, '缺省用默认')
  for (const bad of [0, -1, 1.5, 201, 'abc']) {
    assert.throws(() => resolveDecisionLimit(bad), (e: unknown) => code(e) === 'USAGE', String(bad))
  }
  assert.equal(resolveDecisionLimit('3'), 3, '数字字符串按值收（模型常传字符串）')
})

// ⭐⭐ 默认条数钉住字面量 3（不是从常量派生）
// 上面那几条（S20 :997/:1002、S22 :1097/:1102-1105、:1164）全部从 DECISION_TAIL 派生，
// 把常量改回 8 它们照样绿 —— 变异验证会假绿。这条写死 3，改回去就红。
// 依据：实测 note 普遍上千字符（单条最多 2757），8 条 = 7545 字符；
// `limit: 3` 在实测里被显式用过两次，对齐到已经被用过的档位。
test('S22 ⭐⭐⭐ 默认只给最近 3 条 —— 钉字面量，防止把 DECISION_TAIL 悄悄改回去', () => {
  assert.equal(DECISION_TAIL, 3, '默认条数是 3；要改先改这条判据与 status.ts 的注释理由')
})

test('S22 ⭐⭐ 同 id 两份有效账本 ⇒ 告警列完整路径，裁决仍按码点序最小', async () => {
  await withRoot(async (root) => {
    const a = await initCmd({ name: '原名' })
    const d8 = a.entity.id.slice(0, 8) // id 自带 YYYYMMDD
    const dayPath = path.join(root, d8.slice(0, 4) + '-' + d8.slice(4, 6), d8.slice(6, 8))
    // 手造第二份有效账本：目录名不同但 id 相同，且码点序更小 ⇒ 它会被选中
    const altDir = path.join(dayPath, 'A另名--' + a.entity.id)
    fs.mkdirSync(altDir, { recursive: true })
    fs.writeFileSync(
      path.join(altDir, 'entity.yaml'),
      `id: ${a.entity.id}\nname: A另名\nstatus: active\nrelationships:\n  sources: []\nevent_log:\n  - at: '2026-10-12T00:00:00.000Z'\n    type: init\n`,
      'utf8',
    )
    const warnings: string[] = []
    const s = await scanEntities((m) => warnings.push(m))
    assert.equal(s.size, 1, '同 id 仍只出一个实体（裁决策略没被改）')
    const joined = warnings.join('\n')
    assert.match(joined, new RegExp(a.entity.id + ' 有 2 份'), '必须报出冲突')
    assert.match(joined, /全部候选/, '必须列出全部候选路径')
    assert.match(joined, /选中/, '必须说出选中的是哪一份')
    assert.match(joined, new RegExp('A另名--' + a.entity.id), '候选路径要包含手造那份')
    // 光有告警措辞不够：要证明真的选中了「码点序最小」的那一份
    // 新 init 的目录名是 `<id>`（以数字开头），码点序小于 'A另名--…'
    const chosen = s.get(a.entity.id)!
    assert.equal(
      path.basename(chosen.dir),
      a.entity.id,
      '入选的必须是码点序更小的短目录（`<id>`），实际：' + chosen.dir,
    )
    assert.ok(
      joined.includes('选中：' + chosen.dir),
      '告警里说的选中路径要与实体.dir 字节一致',
    )
  })
})

// 实体责任单元变更：入口 / 来源创建 / 消费三操作 / update / 事件 id / 取代

// init：entry + sources

test('ENTRY ⭐ init 带 pending 入口：entry 事实三项齐备、exists=false', async () => {
  await withRoot(async () => {
    const r = await initCmd({ name: '带入口', entry: 'handoff.md' })
    assert.equal(r.entity.entry, 'handoff.md')
    assert.equal(r.entry.path, 'handoff.md')
    assert.equal(r.entry.absolutePath, path.join(r.dir, 'handoff.md'))
    assert.equal(r.entry.exists, false, '尚未写出的入口不能称作已具备交接材料')

    // 写出来之后 statusCmd 观察到 exists=true；同步 statusOf 仍为 null
    fs.writeFileSync(path.join(r.dir, 'handoff.md'), 'hi', 'utf-8')
    const s = await statusCmd(r.entity.id)
    assert.equal(s.entry.exists, true)
    const sync = statusOf((await loadEntity(r.entity.id))!, new Map(), {})
    assert.equal(sync.entry.exists, null, '纯同步 statusOf 不碰 fs')
  })
})

test('ENTRY ⭐ 非法 entry ⇒ VALIDATION，且不落盘', async () => {
  await withRoot(async () => {
    await assert.rejects(
      () => initCmd({ name: 'x', entry: '../escape.md' }),
      (e: unknown) => code(e) === 'VALIDATION',
    )
    await assert.rejects(
      () => initCmd({ name: 'x', entry: '/abs.md' }),
      (e: unknown) => code(e) === 'VALIDATION',
    )
  })
})

test('UPDATE ⭐ 改名/入口/状态一次改多字段，返回完整契约', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: '原名', entry: 'old.md' })
    const r = await updateCmd({ id: a.entity.id, name: '新名', entry: 'new.md', reason: '交接改名' })
    assert.equal(r.previousName, '原名')
    assert.equal(r.previousEntry, 'old.md')
    assert.equal(r.previousStatus, 'active')
    assert.deepEqual(r.changes, {
      name: { from: '原名', to: '新名' },
      entry: { from: 'old.md', to: 'new.md' },
    })
    assert.equal(r.entry.path, 'new.md')
    assert.equal(r.entry.exists, false)
    assert.match(r.eventId, /^event-/)
    assert.equal(r.reason, '交接改名')
    // 目录不挪
    assert.equal(r.dir, a.dir)
    // 账本字段已更新
    const e = (await loadEntity(a.entity.id))!
    assert.equal(e.name, '新名')
    assert.equal(e.entry, 'new.md')
  })
})

test('UPDATE ⭐ entry:null 清除入口；同值不制造空事件', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A', entry: 'x.md' })
    const r = await updateCmd({ id: a.entity.id, entry: null, reason: '不要入口了' })
    assert.deepEqual(r.changes.entry, { from: 'x.md', to: null }, '清除入口必须记录 from/to，不能是 undefined')
    assert.equal(r.entry.path, null)
    assert.equal(r.entry.exists, null, '清除入口不观察旧入口')
    assert.equal((await loadEntity(a.entity.id))!.entry, undefined)

    const b = await initCmd({ name: 'B' })
    await assert.rejects(
      () => updateCmd({ id: b.entity.id, name: 'B', reason: '同名' }),
      (e: unknown) => code(e) === 'CONFLICT',
      '没有实际变化必须拒（不写空事件）',
    )
  })
})

test('UPDATE ⭐ closed 只能明确重开；重开可同时改元数据', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    await markCmd({ id: a.entity.id, status: 'closed', reason: 'done' })
    // 不重开就改其他字段 ⇒ 拒
    await assert.rejects(
      () => updateCmd({ id: a.entity.id, name: 'X', reason: 'r' }),
      (e: unknown) => code(e) === 'CONFLICT',
    )
    // 明确重开 + 改名
    const r = await updateCmd({ id: a.entity.id, status: 'active', name: 'X', reason: '重开并改名' })
    assert.equal(r.previousStatus, 'closed')
    assert.equal(r.entity.status, 'active')
    assert.deepEqual(r.changes.status, { from: 'closed', to: 'active' })
    assert.deepEqual(r.changes.name, { from: 'A', to: 'X' })
    // 事件 detail：status 只在状态实际变化时出现
    const ev = r.entity.event_log.at(-1)!
    assert.equal(ev.detail!.status, 'active')
    assert.ok(ev.detail!.changes)
  })
})

test('UPDATE ⭐ reason 必填；非法 name/entry/status 明确拒绝', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    await assert.rejects(() => updateCmd({ id: a.entity.id, name: 'B', reason: '' }), (e: unknown) => code(e) === 'USAGE')
    await assert.rejects(() => updateCmd({ id: a.entity.id, name: 'a/b', reason: 'r' }), (e: unknown) => code(e) === 'USAGE')
    await assert.rejects(() => updateCmd({ id: a.entity.id, entry: '../x', reason: 'r' }), (e: unknown) => code(e) === 'VALIDATION')
    await assert.rejects(
      () => updateCmd({ id: a.entity.id, status: 'Archive' as never, reason: 'r' }),
      (e: unknown) => code(e) === 'USAGE',
    )
    await assert.rejects(
      () => updateCmd({ id: a.entity.id, reason: 'no fields' }),
      (e: unknown) => code(e) === 'USAGE',
    )
    // 全部被拒 ⇒ 账本不变
    const e = (await loadEntity(a.entity.id))!
    assert.equal(e.name, 'A')
    assert.equal(e.event_log.length, 1)
  })
})

test('UPDATE ⭐ mark 兼容：返回旧契约、重复状态仍拒', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const r = await markCmd({ id: a.entity.id, status: 'closed', reason: 'ok' })
    assert.deepEqual(Object.keys(r).sort(), ['dir', 'entity', 'previousStatus', 'reason'])
    assert.equal(r.previousStatus, 'active')
    await assert.rejects(
      () => markCmd({ id: a.entity.id, status: 'closed', reason: 'again' }),
      (e: unknown) => code(e) === 'CONFLICT',
    )
  })
})

// list query / 短目录兼容 / 旧账本可读

test('LIST ⭐ query 按名称/ID 不区分大小写子串匹配；未命中返回空', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'Alpha 需求' })
    await initCmd({ name: 'beta 实现' })
    const byName = await listCmd({ query: 'alpha' })
    assert.deepEqual(byName.map((r) => r.id), [a.entity.id])
    const byId = await listCmd({ query: a.entity.id.slice(0, 4) })
    assert.equal(byId.length, 2, '日期前缀命中两个')
    assert.deepEqual(await listCmd({ query: '不存在的东西' }), [])
    // entry 在每行里
    assert.ok('entry' in byName[0])
  })
})

test('COMPAT ⭐ 旧 `<name>--<id>` 目录继续可读，不迁移', async () => {
  await withRoot(async (root) => {
    const d8 = date8Of(new Date())
    const day = path.join(root, d8.slice(0, 4) + '-' + d8.slice(4, 6), d8.slice(6, 8))
    const legacyId = d8 + '-99'
    const legacyDir = path.join(day, `旧名--${legacyId}`)
    fs.mkdirSync(legacyDir, { recursive: true })
    fs.writeFileSync(
      path.join(legacyDir, 'entity.yaml'),
      `id: ${legacyId}\nname: 旧名\nstatus: active\nrelationships:\n  sources: []\nevent_log:\n  - at: '2026-01-01T00:00:00.000Z'\n    type: init\n`,
      'utf-8',
    )
    const e = await loadEntity(legacyId)
    assert.equal(e?.name, '旧名')
    assert.equal(e?.dir, legacyDir, '旧目录必须原地可读，不迁移')
    const rows = await listCmd({ all: true })
    assert.ok(rows.some((r) => r.id === legacyId))
    const s = await statusCmd(legacyId)
    assert.equal(s.entry.path, null)
    // 旧无 id 事件按原数组位置派生 legacy-1（不迁移）
    assert.equal(s.recentDecisions.length, 0, 'init 不算决策')
  })
})

// 事件 id 与取代

test('EVENT ⭐ 新事件 event-<UUID>；旧无 id 事件读侧派生 legacy-<原位置>', async () => {
  await withRoot(async (root) => {
    const a = await initCmd({ name: 'A' })
    await noteCmd({ id: a.entity.id, kind: 'decision', text: 'x' })
    const e = (await loadEntity(a.entity.id))!
    for (const ev of e.event_log) assert.match(ev.id ?? '', /^event-/)

    // 手写一份无 id 的旧账本，验证派生基于原数组位置（含坏 null 之前的位置）
    const d8 = date8Of(new Date())
    const day = path.join(root, d8.slice(0, 4) + '-' + d8.slice(4, 6), d8.slice(6, 8))
    const id = d8 + '-50'
    const dir = path.join(day, id)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(
      path.join(dir, 'entity.yaml'),
      [
        `id: ${id}`,
        'name: 旧',
        'status: active',
        'relationships: { sources: [] }',
        'event_log:',
        "  - { at: '2026-01-01T00:00:00Z', type: init }",
        '  -',
        "  - { at: '2026-01-02T00:00:00Z', type: note, detail: { kind: decision, text: hi } }",
      ].join('\n'),
      'utf-8',
    )
    const s = await statusCmd(id)
    // 第一条 init=legacy-1，null 占 legacy-2，note 是 legacy-3（位置在过滤前定）
    assert.equal(s.recentDecisions[0].eventId, 'legacy-3')
  })
})

test('EVENT ⭐ 写入时把派生 legacy id 持久化（只读不迁移）', async () => {
  await withRoot(async (root) => {
    const d8 = date8Of(new Date())
    const day = path.join(root, d8.slice(0, 4) + '-' + d8.slice(4, 6), d8.slice(6, 8))
    const id = d8 + '-51'
    const dir = path.join(day, id)
    fs.mkdirSync(dir, { recursive: true })
    const file = path.join(dir, 'entity.yaml')
    fs.writeFileSync(
      file,
      `id: ${id}\nname: 旧\nstatus: active\nrelationships: { sources: [] }\nevent_log:\n  - { at: '2026-01-01T00:00:00Z', type: init }\n`,
      'utf-8',
    )
    // 只读：文件不变
    await statusCmd(id)
    assert.doesNotMatch(fs.readFileSync(file, 'utf-8'), /legacy-/, '只读不该迁移')
    // 写入：追加 note 时把旧的 legacy-1 持久化
    await noteCmd({ id, kind: 'decision', text: 'x' })
    assert.match(fs.readFileSync(file, 'utf-8'), /legacy-1/, '追加写入时持久化派生 id')
  })
})

test('SUPERSEDE ⭐ note supersedes 只能引用更早同实体 note，去重；无效拒绝无写入', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const n1 = await noteCmd({ id: a.entity.id, kind: 'decision', text: '选 A' })
    const n2 = await noteCmd({ id: a.entity.id, kind: 'decision', text: '改选 B', supersedes: [n1.eventId] })
    assert.deepEqual(n2.supersedes, [n1.eventId])
    assert.match(n2.eventId, /^event-/)

    // status 默认排除被取代的 n1，单独计数
    const s = await statusCmd(a.entity.id)
    assert.deepEqual(s.recentDecisions.map((d) => d.eventId), [n2.eventId], '被取代的 note 默认不出现')
    assert.equal(s.decisionsSuperseded, 1)
    assert.equal(s.decisionTotal, 2, '总数仍是全部 mark+note')
    assert.deepEqual(s.recentDecisions[0].supersedes, [n1.eventId])

    // 无效引用：不存在的 id / 非 note（init 事件）⇒ VALIDATION 且无写入
    await assert.rejects(
      () => noteCmd({ id: a.entity.id, kind: 'wait', text: 'y', supersedes: ['event-nope'] }),
      (e: unknown) => code(e) === 'VALIDATION',
    )
    const before = (await loadEntity(a.entity.id))!.event_log.length
    const initEventId = (await loadEntity(a.entity.id))!.event_log[0].id!
    await assert.rejects(
      () => noteCmd({ id: a.entity.id, kind: 'wait', text: 'y', supersedes: [initEventId] }),
      (e: unknown) => code(e) === 'VALIDATION',
      '只能取代更早的 note —— 不能引用 init 等非 note 事件',
    )
    assert.equal((await loadEntity(a.entity.id))!.event_log.length, before, '被拒的无写入')
  })
})

test('SUPERSEDE ⭐ 取代链不自动恢复：C 取代 B，不恢复被 B 取代的 A', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const A = await noteCmd({ id: a.entity.id, kind: 'decision', text: 'A' })
    const B = await noteCmd({ id: a.entity.id, kind: 'decision', text: 'B', supersedes: [A.eventId] })
    const C = await noteCmd({ id: a.entity.id, kind: 'decision', text: 'C', supersedes: [B.eventId] })
    const s = await statusCmd(a.entity.id)
    assert.deepEqual(s.recentDecisions.map((d) => d.eventId), [C.eventId], 'A 仍被取代，不自动恢复')
    assert.equal(s.decisionsSuperseded, 2)
  })
})

test('SUPERSEDE ⭐ 取代计算在 since/kind/limit 之前：坏手改引用不隐藏不相干事件', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const goal = await noteCmd({ id: a.entity.id, kind: 'goal', text: 'goal' })
    await noteCmd({ id: a.entity.id, kind: 'decision', text: 'dec' })
    // 手改：追加一条指向不存在 id 的 supersedes —— 不应隐藏 goal
    const e = (await loadEntity(a.entity.id))!
    e.event_log.push({
      id: 'event-bad',
      at: new Date().toISOString(),
      type: 'note',
      detail: { kind: 'wait', text: 'w', supersedes: ['legacy-999'] },
    })
    fs.writeFileSync(path.join(a.dir, 'entity.yaml'), serializeEntity(e), 'utf-8')
    const s = await statusCmd(a.entity.id, undefined, { kind: 'goal' })
    assert.deepEqual(s.recentDecisions.map((x) => x.eventId), [goal.eventId], 'goal 不在坏引用范围内，必须仍可见')
    assert.equal(s.decisionsSuperseded, 0, '不存在的引用不算取代')
  })
})

// 责任单元修复：入口发布前校验 / 输入形状 / 取代顺序 / 目录裁决 / 并发返回

test('INIT ⭐ 已退役 sources ⇒ USAGE，且不建任何账本', async () => {
  await withRoot(async () => {
    for (const bad of ['x', null, {}, [null], [{ entity: 123, files: ['a.md'] }], [{ entity: 'x', files: 'a.md' }]]) {
      await assert.rejects(
        () => initCmd({ name: 'x', sources: bad } as never),
        (e: unknown) => code(e) === 'USAGE' || code(e) === 'VALIDATION',
        '非法 sources 形状必须被边界拒绝：' + JSON.stringify(bad),
      )
    }
    assert.equal((await scanEntities(() => {})).size, 0, '失败的 init 不许留下实体')
  })
})

test('INIT ⭐ 入口边界校验失败（宿主缺 contains）⇒ 不写账本', async () => {
  const ROOT = '/data/.sanji'
  const fake = makeFakeFs()
  delete (fake as { contains?: unknown }).contains
  await runInContext(ROOT, fake, undefined, async () => {
    await assert.rejects(
      () => initCmd({ name: 'A', entry: 'handoff.md' }),
      (e: unknown) => code(e) === 'IO',
      '宿主缺少 contains 时必须在发布前明确失败，而不是先写账本',
    )
    assert.equal(
      [...fake.files.keys()].some((k) => k.endsWith('/entity.yaml')),
      false,
      '入口校验失败不得留下任何 entity.yaml',
    )
  })
})

test('UPDATE ⭐ 目标入口是目录 ⇒ VALIDATION，账本不变（发布前校验本次新 entry）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    fs.mkdirSync(path.join(a.dir, 'adir'))
    const before = (await loadEntity(a.entity.id))!
    await assert.rejects(
      () => updateCmd({ id: a.entity.id, entry: 'adir', reason: '换入口' }),
      (e: unknown) => code(e) === 'VALIDATION',
      '目录不是普通文件，不能作为入口',
    )
    const after = (await loadEntity(a.entity.id))!
    assert.equal(after.entry, undefined, '账本 entry 不该被写成一个目录')
    assert.deepEqual(after.event_log, before.event_log, '校验失败不得追加 mark 事件')
  })
})

test('ENTRY ⭐ 手改非法 entry（数字）⇒ 读取明确 VALIDATION，不得静默当未设', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A', entry: 'x.md' })
    const file = path.join(a.dir, 'entity.yaml')
    fs.writeFileSync(
      file,
      fs.readFileSync(file, 'utf-8').replace(/^entry: x\.md$/m, 'entry: 123'),
      'utf-8',
    )
    await assert.rejects(
      () => loadEntity(a.entity.id),
      (e: unknown) => code(e) === 'VALIDATION',
      '数字入口必须明确拒绝，不能当作没有入口',
    )
    await assert.rejects(
      () => updateCmd({ id: a.entity.id, status: 'closed', reason: 'x' }),
      (e: unknown) => code(e) === 'VALIDATION',
    )
    const err = await statusCmd(a.entity.id).then(() => null, (e: unknown) => e)
    assert.ok(isSanjiError(err), 'status 不得返回一个 entry.path=null 的成功结果')
  })
})

test('SUPERSEDE ⭐ 非 note / 自身 / 未来引用都不隐藏陈述', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const at = '2026-11-27T00:00:00.000Z'
    const ledger = {
      id: a.entity.id,
      name: 'A',
      status: 'active' as const,
      relationships: { sources: [] },
      event_log: [
        // 非 note 事件带 supersedes，指向后面的 note ⇒ 不该隐藏它
        { id: 'event-1', at, type: 'init' as const, detail: { supersedes: ['event-2'] } },
        // note 引用自身 ⇒ 不隐藏自己
        { id: 'event-2', at, type: 'note' as const, detail: { kind: 'decision', text: 'n2', supersedes: ['event-2'] } },
        // note 引用未来 note ⇒ 不隐藏
        { id: 'event-3', at, type: 'note' as const, detail: { kind: 'decision', text: 'n3', supersedes: ['event-4'] } },
        { id: 'event-4', at, type: 'note' as const, detail: { kind: 'decision', text: 'n4' } },
      ],
    }
    fs.writeFileSync(path.join(a.dir, 'entity.yaml'), serializeEntity(ledger), 'utf-8')
    const s = await statusCmd(a.entity.id)
    assert.deepEqual(
      s.recentDecisions.map((d) => d.eventId),
      ['event-2', 'event-3', 'event-4'],
      '坏引用不得隐藏任何陈述',
    )
    assert.equal(s.decisionsSuperseded, 0)
  })
})

test('S14 ⭐ 数字名称旧目录与短目录同 id：两路都选短目录', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const id = a.entity.id
    const day = path.dirname(a.dir)
    const numericOld = path.join(day, `0--${id}`)
    fs.mkdirSync(numericOld, { recursive: true })
    fs.writeFileSync(
      path.join(numericOld, 'entity.yaml'),
      `id: ${id}\nname: '0'\nstatus: active\nrelationships:\n  sources: []\nevent_log: []\n`,
      'utf-8',
    )
    const viaLoad = (await loadEntity(id))!.dir
    const viaScan = (await scanEntities(() => {})).get(id)!.dir
    const viaFile = await (await import('../src/domain/entity.ts')).findEntityFileById(id)
    assert.equal(path.basename(viaLoad), id, 'loadEntity 必须选 parsed.name 为空的短目录')
    assert.equal(path.basename(viaScan), id, 'scanEntities 必须用同一规则选短目录')
    assert.equal(path.dirname(viaFile!), a.dir, 'findEntityFileById 也必须落到短目录')
    assert.equal(viaLoad, viaScan)
  })
})

test('EVENT ⭐ CAS 重试事件 ID 固定；返回实体来自本次提交而非写后回读', async () => {
  const ROOT = '/data/.sanji'
  let injected = false
  const fake = makeFakeFs({
    beforeWrite: (p, _n, intent) => {
      const key = p.replace(/\\/g, '/')
      if (
        !injected &&
        key.endsWith('/entity.yaml') &&
        (intent as { kind?: string } | undefined)?.kind === 'replaceIfVersion'
      ) {
        injected = true
        const f = fake.files.get(key)!
        f.version = 'moved-by-someone-else'
        return new FakeStaleVersionError('版本不符')
      }
      return undefined
    },
  })
  await runInContext(ROOT, fake, undefined, async () => {
    const a = await initCmd({ name: 'A' })
    // 提交成功后立刻有另一个写入者改动账本（模拟并发），返回结果仍必须是本次提交
    const orig = fake.writeText.bind(fake)
    let overwritten = false
    fake.writeText = async (p, content, expected) => {
      const r = await orig(p, content, expected)
      const key = p.replace(/\\/g, '/')
      if (
        !overwritten &&
        key.endsWith('/entity.yaml') &&
        (expected as { kind?: string } | undefined)?.kind === 'replaceIfVersion'
      ) {
        overwritten = true
        const f = fake.files.get(key)!
        f.content = f.content.replace('name: mine', 'name: concurrent')
        f.version = 'written-by-someone-else'
      }
      return r
    }

    const r = await updateCmd({ id: a.entity.id, name: 'mine', reason: '并发改名' })
    assert.equal(injected, true, '前提：这次更新确实重试过')
    assert.equal(overwritten, true, '前提：提交后确有另一个写入者改动账本')
    assert.equal(r.entity.name, 'mine', '返回的实体必须来自本次成功提交，不是写后回读')
    assert.deepEqual(
      r.entity.event_log.filter((e) => e.type === 'mark').map((e) => e.id),
      [r.eventId],
      '重试不得改变事件 ID，也不得多写一条 mark',
    )
    // 回读才看得到并发值 —— 证明我们没有拿它当本次结果
    assert.equal((await loadEntity(a.entity.id))!.name, 'concurrent')
  })
})

test('VIEW ⭐ 快照保留 entry（scalar 相对路径）与事件 id（与直接读取一致）', async () => {
  await withRoot(async (root) => {
    const a = await initCmd({ name: 'A', entry: 'handoff.md' })
    await noteCmd({ id: a.entity.id, kind: 'decision', text: 'x' })
    const scan = await scanEntities(() => {})
    const { buildViewModel, writeViewModel, VIEW_FILE_NAME } = await import('../src/app/view.ts')
    assert.equal(await writeViewModel(scan), true)
    const model = JSON.parse(fs.readFileSync(path.join(root, VIEW_FILE_NAME), 'utf-8'))
    const ve = model.entities.find((e: { id: string }) => e.id === a.entity.id)
    assert.equal(ve.entry, 'handoff.md', '快照的 entry 必须是 scalar 相对路径')
    assert.equal(typeof ve.entry, 'string')
    assert.equal(JSON.stringify(model).includes(a.dir), false, '快照不得包含机器绝对路径')
    assert.match(ve.events[0].id, /^event-/)
    // buildViewModel 的 entry 与 status 的实时 EntryInfo.path 一致
    const built = buildViewModel(scan, new Date(), root).entities.find((e) => e.id === a.entity.id)!
    assert.equal(built.entry, (await statusCmd(a.entity.id)).entry.path)
  })
})

test('UPDATE CAS 重试后观察提交版本的入口，而不是最初读取的旧入口', async () => {
  await withRoot(async (root) => {
    const id = '20261013-1'
    const dir = path.join(root, '2026-10', '13', id)
    const file = path.join(dir, 'entity.yaml')
    const key = file.replace(/\\/g, '/')
    const text = `id: ${id}\nname: A\nstatus: active\nentry: old.md\nrelationships:\n  sources: []\nevent_log: []\n`
    let injected = false
    const fake = makeFakeFs({ beforeWrite(p, _attempt, intent) {
      if (!injected && p.replace(/\\/g, '/') === key && intent?.kind === 'replaceIfVersion') {
        injected = true
        fake.seed(file, text.replace('entry: old.md', 'entry: new.md'))
        return new FakeStaleVersionError('Injected concurrent entry update')
      }
    } })
    fake.seed(file, text)
    fake.seed(path.join(dir, 'new.md'), 'new entry content')
    const ids: string[] = []
    const publish = fake.writeText.bind(fake)
    fake.writeText = async (target, content, intent, signal, policy) => {
      if (String(target).replace(/\\/g, '/') === key && intent?.kind === 'replaceIfVersion') {
        ids.push(parseEntity(content).event_log.at(-1)!.id ?? '')
      }
      return publish(target, content, intent, signal, policy)
    }
    const r = await runInContext(root, fake, undefined, () => updateCmd({ id, name: 'B', reason: 'rename' }))
    assert.equal(r.entity.entry, 'new.md')
    assert.equal(r.entry.path, r.entity.entry, 'Entry facts must describe the successful CAS version')
    assert.equal(r.entry.exists, true, 'The new entry exists; the missing old entry must not leak into the result')
    assert.equal(ids.length, 2, 'The injected conflict must cause exactly one retry')
    assert.equal(ids[0], ids[1], 'A retry must preserve the call event identity')
  })
})

test('NOTE CAS 重读到坏入口时发布前失败，不先写入再报解析失败', async () => {
  await withRoot(async (root) => {
    const id = '20261013-1'
    const file = path.join(root, '2026-10', '13', id, 'entity.yaml')
    const key = file.replace(/\\/g, '/')
    const text = `id: ${id}\nname: A\nstatus: active\nrelationships:\n  sources: []\nevent_log: []\n`
    const bad = text + 'entry: 42\n'
    let injected = false
    const fake = makeFakeFs({ beforeWrite(p, _attempt, intent) {
      if (!injected && p.replace(/\\/g, '/') === key && intent?.kind === 'replaceIfVersion') {
        injected = true
        fake.seed(file, bad)
        return new FakeStaleVersionError('Injected malformed external metadata')
      }
    } })
    fake.seed(file, text)
    await assert.rejects(
      () => runInContext(root, fake, undefined, () => noteCmd({ id, kind: 'decision', text: 'choose A' })),
      (e: unknown) => code(e) === 'VALIDATION',
    )
    assert.equal(fake.files.get(key)!.content, bad, 'The rejected operation must not append an event to the external version')
    assert.equal(fake.writeAttempts.length, 1, 'Malformed metadata must fail before another publication attempt')
  })
})

test('LIST 非字符串 query 被拒绝，不静默变成全量列表', async () => {
  for (const query of [null, 0, {}, []]) {
    await assert.rejects(
      () => listCmd({ query: query as never }, new Map()),
      (error: unknown) => code(error) === 'USAGE',
    )
  }
})

test('WATERMARK ⭐ 归一化账本事实的 SHA-256：同事实同水位，事件变化水位变', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const w1 = (await statusCmd(a.entity.id)).ledgerWatermark
    assert.match(w1, /^[0-9a-f]{64}$/)
    const w1b = (await statusCmd(a.entity.id)).ledgerWatermark
    assert.equal(w1, w1b, '同一事实水位稳定')
    await noteCmd({ id: a.entity.id, kind: 'decision', text: 'x' })
    const w2 = (await statusCmd(a.entity.id)).ledgerWatermark
    assert.notEqual(w1, w2, '事件变化必须改变水位')
    // 仅产物（实体目录里其它文件）修改不改变水位
    fs.writeFileSync(path.join(a.dir, 'artifact.txt'), 'hi', 'utf-8')
    assert.equal((await statusCmd(a.entity.id)).ledgerWatermark, w2, '不观察任意产物')
  })
})
