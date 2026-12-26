// tests/entity.test.ts — S6 验证：name 校验 / 路径安全 / 序列化往返 / 扫描分层 / 坏数据处理
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInContext } from '../src/infra/context.ts'
import { makeFakeFs } from './helpers/fake-fs.ts'
import {
  assertEntityName,
  isSafeRelPath,
  normalizeRelPath,
  parseEntity,
  serializeEntity,
  scanEntities,
  loadEntity,
  findEntityFileById,
  scanLeafDirs,
} from '../src/domain/entity.ts'
import type { SanjiEntity } from '../src/domain/entity.ts'
import { isSanjiError } from '../src/infra/errors.ts'

const ROOT = '/data/.sanji'
const inRoot = <T>(fn: () => T): T => runInContext(ROOT, undefined, undefined, fn)

// name 校验（D4）

test('S6 assertEntityName：合法名通过（含中文/双横线/点/空格）', () => {
  for (const ok of ['需求', '示例商城-库存重构', 'a--b', 'v1.0', '有 空格', 'a_b-c.d']) {
    assert.equal(assertEntityName(ok), ok)
  }
})

test('S6 assertEntityName：拦空 / 非法字符 / 尾随点空格 / 控制字符', () => {
  const bad: [unknown, string][] = [
    ['', '空'],
    [undefined, 'undefined'],
    [null, 'null'],
    ['a/b', '斜杠 —— 会逃出时间目录'],
    ['a\\b', '反斜杠'],
    ['a:b', '冒号'],
    ['a*b', '星号'],
    ['a?b', '问号'],
    ['a"b', '引号'],
    ['a<b', '小于'],
    ['a>b', '大于'],
    ['a|b', '竖线'],
    ['a.', '尾随点'],
    ['a ', '尾随空格'],
    ['a\nb', '换行（控制字符）'],
    ['a\tb', '制表符'],
    ['a\x7fb', 'DEL'],
  ]
  for (const [v, why] of bad) {
    assert.throws(() => assertEntityName(v), (e: unknown) => isSanjiError(e) && (e as { code: string }).code === 'USAGE', `应拒：${why}`)
  }
})

test('S6 ⭐ assertEntityName 的实际反例：sanji_init "a/b" 会逃出时间目录', () => {
  // 这是 D4 的立论本身
  assert.throws(() => assertEntityName('a/b'), /含非法字符/)
  inRoot(() => {
    // 若不做校验，path.join 会把 "a" 当成多出来的一层目录，
    // 实体目录不再是 <Y>/<M>/<D>/<leaf> 的叶子，而是更深一层
    const dayBase = '/data/.sanji/2026-09/22'
    const good = path.join(dayBase, '需求--20260922-001')
    const escaped = path.join(dayBase, 'a/b--20260922-001')
    assert.equal(path.dirname(good).replace(/\\/g, '/'), dayBase)
    assert.equal(
      path.dirname(escaped).replace(/\\/g, '/'),
      dayBase + '/a',
      '逃逸后父目录多了一层 ⇒ 目录不在当天的日期目录下（这正是 D4 要拦的）',
    )
  })
})

// 路径安全（从 file-changes.ts 搬来的防线）

test('S6 isSafeRelPath：拒绝对路径 / 盘符 / .. / 空 / NUL', () => {
  assert.equal(isSafeRelPath('requirement_snapshot.md'), true)
  assert.equal(isSafeRelPath('notes/调研.md'), true)
  assert.equal(isSafeRelPath('a/b/c.txt'), true)

  assert.equal(isSafeRelPath('/etc/passwd'), false, '绝对路径')
  assert.equal(isSafeRelPath('C:/x'), false, '盘符')
  assert.equal(isSafeRelPath('C:\\x'), false, '盘符反斜杠')
  assert.equal(isSafeRelPath('../x'), false, '穿越')
  assert.equal(isSafeRelPath('a/../../b'), false, '穿越')
  assert.equal(isSafeRelPath(''), false, '空')
  assert.equal(isSafeRelPath('   '), false, '纯空白')
  assert.equal(isSafeRelPath('a\0b'), false, 'NUL')
  assert.equal(isSafeRelPath(undefined), false)
  assert.equal(isSafeRelPath(123), false)
})

test('S6 ⭐ normalizeRelPath：反斜杠归一后【接受】，穿越靠归一后再判', () => {
  assert.equal(normalizeRelPath('  a\\b.md  '), 'a/b.md')
  // 关键：Windows 路径不该被静默丢弃
  assert.equal(isSafeRelPath('notes\\调研.md'), true, '反斜杠路径必须接受（否则 AI 填 Windows 路径会被静默丢）')
  // 但穿越挡得住
  assert.equal(isSafeRelPath('src\\..\\..'), false, '归一后含 .. ⇒ 拒')
})

// 序列化

const sample: SanjiEntity = {
  id: '20260922-005',
  name: '示例商城-库存重构',
  status: 'active',
  relationships: {
    sources: [{ entity: '20260920-001', at: '2026-09-22T10:00:00.000Z', files: ['requirement_snapshot.md'] }],
  },
  event_log: [
    { id: 'event-1', at: '2026-09-22T10:00:00.000Z', type: 'init' },
    // `by` 只有 `consume` 有；`detail` 里也不再有 `from`（P2-3）
    { id: 'event-2', at: '2026-09-22T11:00:00.000Z', type: 'consume', by: '20260920-001', detail: { to: '20260922-005', files: ['requirement_snapshot.md'] } },
    { id: 'event-3', at: '2026-09-22T18:00:00.000Z', type: 'mark', detail: { status: 'closed', reason: '已验收' } },
  ],
}

test('S6 序列化往返无损（含中文 / 时间戳 / null）', () => {
  const back = parseEntity(serializeEntity(sample))
  assert.deepEqual(back, sample)
})

test('S6 顶层字段顺序稳定（便于 diff 与人工读）', () => {
  inRoot(() => {
    const text = serializeEntity(sample)
    const order = text.split('\n')
      .map((l) => l.match(/^([a-z_]+):/)?.[1])
      .filter((x): x is string => Boolean(x))
    assert.deepEqual(order, ['id', 'name', 'status', 'relationships', 'event_log'])
  })
})

test('S6 ⭐⭐ 序列化时【不再写】session_id（账本五字段）', () => {
  // 若把 `session_id` 加回 `TOP_LEVEL_ORDER`，会重新拾起"实体绑会话"机制，这条必须红
  const text = serializeEntity(sample)
  assert.doesNotMatch(text, /^session_id:/m, 'session_id 不该再落盘')
})

test('S6 ⭐ dir 是派生字段，绝不落盘', () => {
  const text = serializeEntity({ ...sample, dir: '/some/dir' })
  assert.doesNotMatch(text, /^dir:/m, 'dir 落盘了 —— 它必须只存在于内存')
  assert.doesNotMatch(text, /some\/dir/)
})

test('S6 ⭐ 实体上没有已取消机制的字段', () => {
  const text = serializeEntity(sample)
  for (const banned of ['flow', 'current_step', 'archived', 'produced', 'suspended_on', 'contexts', 'refs', 'created_at', 'deadline', 'stalled']) {
    assert.doesNotMatch(text, new RegExp('^' + banned + ':', 'm'), `不该出现 ${banned}`)
  }
})

test('S6 宽松读取不补已退役的关系字段', () => {
  const e = parseEntity('id: x\nname: y\n')
  assert.equal(e.status, 'active', '缺 status ⇒ active')
  assert.equal('relationships' in e, false)
  assert.deepEqual(e.event_log, [])
  assert.equal(e.id, 'x')
})

test('S6 ⭐ entry 往返：有值落盘读回，缺省不出现 entry 键', () => {
  const withEntry = parseEntity(serializeEntity({ ...sample, entry: 'handoff.md' }))
  assert.equal(withEntry.entry, 'handoff.md')
  assert.match(serializeEntity({ ...sample, entry: 'handoff.md' }), /^entry: handoff\.md$/m)
  // 缺省：不写空 entry，解析结果里也没有这个键
  assert.equal('entry' in parseEntity(serializeEntity(sample)), false)
  assert.doesNotMatch(serializeEntity(sample), /^entry:/m)
})

test('S6 ⭐⭐ 旧账本还带 session_id ⇒ 读到就忽略，不报错（不迁移已有数据）', () => {
  // 磁盘上还有旧账本写着 `session_id`（按当时的契约写的），判据是读得出来、不抛、那个字段不出现在结果里
  const e = parseEntity('id: x\nname: y\nsession_id: session-abc\n')
  assert.equal(e.id, 'x')
  assert.equal(e.name, 'y')
  assert.equal('session_id' in e, false, '旧账本的 session_id 不该出现在解析结果里')
  // 空串 / null 两种旧写法同样不报错
  assert.equal(parseEntity('id: x\nname: y\nsession_id: ""\n').id, 'x')
  assert.equal(parseEntity('id: x\nname: y\nsession_id: null\n').id, 'x')
})

test('S6 ⭐⭐ `by` 只由 `consume` 写（用户裁定：无实体上下文的事件不写这个键）', () => {
  // 这条守的是一个字段的生命周期：`by` 的规则分散在 init / consume / mark 三个用例里
  // 规则：init 没有这个键（没有实体上下文）；mark 没有这个键；consume 必填 = from
  // 若给无上下文事件填 `by`（被写方 id = 假事实，或 null = 零信息），下游账本会显示"自己了结了自己"
  // 判据用 `'by' in ev`（不是 `ev.by === undefined`）：后者对"键不存在"与"键在但值是 undefined"都给 true
  // ⇒ 区分不出，没有能力失败
  const 无上下文的 = ['init', 'mark'] as const
  const 有上下文的 = 'consume'

  // ① 序列化出去的形状（parseEntity 回来仍不许带键）
  const roundTrip = parseEntity(serializeEntity(sample))
  for (const t of 无上下文的) {
    const ev = roundTrip.event_log.find((e) => e.type === t)
    if (!ev) continue
    assert.equal('by' in ev, false, `${t} 事件往返后不该有 by 键（它没有实体上下文）`)
  }
  const consumeEv = roundTrip.event_log.find((e) => e.type === 有上下文的)!
  assert.equal(consumeEv.by, '20260920-001', 'consume 的 by 必须留着（它是那条事件里唯一的上游身份）')

  // ② 反向：手改数据里带 `null` 时读得回来（读侧容忍，不是还有一个写者）
  const legacy = parseEntity(
    'id: x\nname: y\nevent_log:\n  - { at: \'2026-01-01T00:00:00Z\', type: mark, by: null }\n',
  )
  assert.equal(legacy.event_log[0].by, null, '旧数据里的 by: null 要能读回来（宽松解析）')
  assert.equal('by' in legacy.event_log[0], true, '它确实带着这个键 —— 与"新写的不带键"是两件事')
})

// 扫描（时间分层）

/** 用 fake fs 铺一棵时间分层的小库。 */
async function seedLibrary(fake: ReturnType<typeof makeFakeFs>) {
  const mk = (day: string, leaf: string, body: Partial<SanjiEntity>) => {
    const e: SanjiEntity = {
      id: leaf.split('--').pop()!,
      name: leaf.split('--')[0],
      status: 'active',
      relationships: { sources: [] },
      event_log: [],
      ...body,
    }
    fake.seed(`${ROOT}/${day}/${leaf}/entity.yaml`, serializeEntity(e))
  }
  mk('2026-09/22', '需求--20260922-001', {})
  mk('2026-09/22', '设计--20260922-002', {})
  mk('2026-09/20', '旧需求--20260920-001', { status: 'closed' })
  mk('2025-12/31', '去年的--20251231-001', {})
  fake.seed(`${ROOT}/2026-09/22/噪音目录/random.txt`, 'not an entity')
  fake.seed(`${ROOT}/2026-09/22/坏实体--20260922-003/entity.yaml`, '{{{ not: yaml: at all')
  fake.seed(`${ROOT}/2026-09/22/错id--20260922-004/entity.yaml`, serializeEntity({ ...sample, id: '20260922-999', name: '错id' }))
  // 只收 `<YYYY>-<MM>` 形状，`2026/09`（斜杠）与 `2026-9`（月份一位）这两种错形状都要被跳过
  fake.seed(`${ROOT}/2026/09/22/x--20260922-005/entity.yaml`, 'id: 20260922-005')
  fake.seed(`${ROOT}/2026-9/22/y--20260922-006/entity.yaml`, 'id: 20260922-006')
  fake.seed(`${ROOT}/not-a-year/x/z/entity.yaml`, 'id: z')
}

test('S6 ⭐ scanEntities：扫时间分层，只收合法实体', async () => {
  const fake = makeFakeFs()
  await seedLibrary(fake)
  const warnings: string[] = []
  await runInContext(ROOT, fake, undefined, async () => {
    const scan = await scanEntities((m) => warnings.push(m))
    const ids = [...scan.keys()].sort()
    assert.deepEqual(ids, ['20251231-001', '20260920-001', '20260922-001', '20260922-002'])
    // 噪音目录（无 entity.yaml 或名字不合规）与非年份目录都不进
    assert.equal(scan.has('20260922-003'), false, '坏 YAML 不该进')
    assert.equal(scan.has('20260922-004'), false, 'id 与目录名不符不该进')
    assert.equal(scan.has('20260922-999'), false)
  })
})

test('S6 ⭐ 坏数据【不静默】：坏 YAML 与 id 不符都要告警', async () => {
  const fake = makeFakeFs()
  await seedLibrary(fake)
  const warnings: string[] = []
  await runInContext(ROOT, fake, undefined, async () => {
    await scanEntities((m) => warnings.push(m))
  })
  assert.equal(warnings.length, 2, '应有两条告警，实际：' + JSON.stringify(warnings))
  assert.ok(warnings.some((w) => /解析失败/.test(w)), '缺"解析失败"告警')
  assert.ok(warnings.some((w) => /与目录名不一致/.test(w)), '缺"id 不一致"告警')
})

test('S6 scanLeafDirs / findEntityFileById / loadEntity', async () => {
  const fake = makeFakeFs()
  await seedLibrary(fake)
  await runInContext(ROOT, fake, undefined, async () => {    const leaves = await scanLeafDirs()
    // 叶子目录含噪音目录与坏实体（scanEntities 才过滤它们）；非年份路径不进
    assert.deepEqual(
      leaves.map((l) => l.name).sort(),
      ['坏实体--20260922-003', '噪音目录', '旧需求--20260920-001', '去年的--20251231-001', '设计--20260922-002', '错id--20260922-004', '需求--20260922-001'].sort(),
    )
    assert.ok(!leaves.some((l) => /not-a-year/.test(l.dir)), '非年份目录不该被扫')
    const file = await findEntityFileById('20260922-001')
    assert.match(file!.replace(/\\/g, '/'), /2026-09\/22\/需求--20260922-001\/entity\.yaml$/)
    const e = await loadEntity('20260922-001')
    assert.equal(e?.name, '需求')
    assert.equal(e?.dir?.replace(/\\/g, '/'), `${ROOT}/2026-09/22/需求--20260922-001`)
    assert.equal(await loadEntity('20990101-001'), null)
  })
})

test('S6 ⭐ 新短目录 `<id>` 与旧 `<name>--<id>` 同库共存，scan/load 都能读', async () => {
  const fake = makeFakeFs()
  const ledger = (id: string, name: string) =>
    serializeEntity({ id, name, status: 'active', relationships: { sources: [] }, event_log: [] })
  // 新形态：目录名就是 id
  fake.seed(`${ROOT}/2026-10/12/20261012-1/entity.yaml`, ledger('20261012-1', '新'))
  // 旧形态：name--id 仍可读
  fake.seed(`${ROOT}/2026-10/12/旧名--20261012-2/entity.yaml`, ledger('20261012-2', '旧'))
  await runInContext(ROOT, fake, undefined, async () => {
    const scan = await scanEntities(() => {})
    assert.deepEqual([...scan.keys()].sort(), ['20261012-1', '20261012-2'])
    assert.equal((await loadEntity('20261012-1'))?.name, '新')
    assert.equal((await loadEntity('20261012-2'))?.name, '旧')
    // 定位到正确的目录形态
    assert.match((await findEntityFileById('20261012-1'))!.replace(/\\/g, '/'), /\/20261012-1\/entity\.yaml$/)
    assert.match((await findEntityFileById('20261012-2'))!.replace(/\\/g, '/'), /\/旧名--20261012-2\/entity\.yaml$/)
  })
})

test('S6 ⭐ 读路径以【目录名】为准，不信 entity.yaml 里的 name', async () => {
  const fake = makeFakeFs()
  // yaml 里的 name 与目录名不同（模拟手改）
  fake.seed(
    `${ROOT}/2026-09/22/真名--20260922-001/entity.yaml`,
    serializeEntity({ ...sample, id: '20260922-001', name: '手改的名字' }),
  )
  await runInContext(ROOT, fake, undefined, async () => {
    const file = await findEntityFileById('20260922-001')
    assert.ok(file, '找不到 —— 说明定位用了 yaml 里的 name 而不是目录名')
    assert.match(file.replace(/\\/g, '/'), /真名--20260922-001/, '定位必须用目录名 —— 手改 name 不能影响定位')
    assert.equal(path.dirname(file).replace(/\\/g, '/'), `${ROOT}/2026-09/22/真名--20260922-001`)
  })
})

// node:fs 真路径（验证分层目录真的建得出来）

test('S6 node:fs 真跑：时间分层落盘 + 扫描 + 中文', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-ent-'))
  try {
    await runInContext(root, undefined, undefined, async () => {
      const e: SanjiEntity = { ...sample, id: '20260922-001', name: '示例商城' }
      const file = `${root}/2026-09/22/示例商城--20260922-001/entity.yaml`
      await (await import('../src/infra/fsp.ts')).writeText(file, serializeEntity(e))
      assert.equal(fs.existsSync(file), true, '分层目录没建出来')
      const scan = await scanEntities()
      assert.deepEqual([...scan.keys()], ['20260922-001'])
      assert.equal(scan.get('20260922-001')?.name, '示例商城')
    })
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})

test('S4 ⭐⭐⭐ 手改账本的元素级形状：sources 里 null / files 是标量 / event_log 里有 null', () => {
  // 这三条形状会让全库崩：`consumersOf` 是全量扫描，任意一份坏账本会让别的健康实体的
  // status / trace 一起抛；`writeViewModel` 吞异常 ⇒ 面板永远"一个实体都没有"，两侧都没有提示
  // 判据落在 `parseEntity` 的产出上（它是唯一的账本解析入口），不是每个消费点各自防御

  // ① sources: [null]
  const a = parseEntity(
    ['id: 20261113-1', 'name: x', 'status: active', 'relationships:', '  sources:', '    -', 'event_log: []'].join('\n'),
  )
  assert.deepEqual(a.relationships?.sources, [], 'null 元素要被滤掉，不能留在 sources 里')

  // ② files 是标量字符串（不是数组）
  const b = parseEntity(
    [
      'id: 20261113-2',
      'name: y',
      'status: active',
      'relationships:',
      '  sources:',
      '    - entity: 20261113-1',
      '      at: "2026-11-13T01:00:00Z"',
      '      files: design.md',
      'event_log: []',
    ].join('\n'),
  )
  assert.deepEqual(
    b.relationships?.sources[0].files,
    [],
    'files 非数组必须给 []，不能留着字符串（否则 [...str] 会把文件名按字符展开）',
  )

  // ③ event_log 里有 null
  const c = parseEntity(
    [
      'id: 20261113-3',
      'name: z',
      'status: active',
      'relationships: { sources: [] }',
      'event_log:',
      '  -',
      '  - { at: "2026-11-13T01:00:00Z", type: init }',
    ].join('\n'),
  )
  assert.equal(c.event_log.length, 1, 'null 元素要被滤掉')
  assert.equal(c.event_log[0].type, 'init', '健康的那条要留着')
})
