// tests/format.test.ts — 渲染函数的直接单测（P4-2）
// 8 个渲染函数只经由 tool.ts 的 RUNNERS 被间接调用，端到端测试 match 少量短词，改坏了抓不住
// 工具返回给模型看的主要产出就是这段文本，而账本 = 事实来源 ⇒ 一段与账本不符的返回文本会让模型相信一个不存在的事实
// format.ts 是纯函数（字符串进、字符串出），本文件不连真 fs、不连宿主，断言可以逐分支写死
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  formatInit,
  formatList,
  formatStatus,
  formatMark,
  formatNote,
  formatUpdate,
  formatOneDecision,
  formatWarnings,
  describeEntry,
  noteKindLabel,
  formatLookup,
  formatEventExact,
  clipBrief,
  EVENT_EXCERPT_MAX,
} from '../lib/format.ts'
import type { ConsumerInfo, SanjiEntity, LookupResult, LookupHit } from '@sanji/core'

/** 造一个够用的实体（只有渲染真正读的字段是准的，其余填空）。 */
function ent(over: Partial<SanjiEntity> = {}): SanjiEntity {
  return {
    id: '20261012-1',
    name: '示例商城-库存重构',
    status: 'active',
    relationships: { sources: [] },
    event_log: [{ at: '2026-10-12T10:00:00.000Z', type: 'init' }],
    ...over,
  }
}
const ci = (consumer: string, files: string[], at = '2026-10-12T10:00:00.000Z'): ConsumerInfo => ({
  consumer,
  files,
  at,
})

// ── formatInit ──

test('formatInit：五段齐全（id / 名称 / 目录 / 入口 / 下一步）', () => {
  const out = formatInit({
    entity: ent(),
    dir: '/data/.sanji/2026-10/12/x--20261012-1',
    entry: { path: 'docs/handoff.md', exists: false },
  })
  assert.match(out, /^已建实体 20261012-1/)
  assert.match(out, /名称：示例商城-库存重构/)
  assert.match(out, /目录：\/data\/\.sanji\/2026-10\/12\/x--20261012-1/)
  assert.match(out, /入口：docs\/handoff\.md（待写入/, '未写入的入口要明确是待写入，不能说成已具备交接材料')
  assert.doesNotMatch(out, /已验证/, '入口存在与否不是有效性认证')
  assert.match(out, /下一步：在里面写产物/, '开完实体后要告诉人下一步做什么')
  assert.equal(out.split('\n').length, 5)
})

test('formatInit：未指定入口 ⇒ 入口行写（未指定），不编造路径', () => {
  const out = formatInit({ entity: ent(), dir: '/d', entry: { path: null, exists: null } })
  assert.match(out, /入口：（未指定）/)
})

test('describeEntry ⭐ 三种事实分开说：存在 / 待写入 / 未观察', () => {
  assert.equal(describeEntry({ path: 'a.md', exists: true }), 'a.md（存在）')
  assert.match(describeEntry({ path: 'a.md', exists: false }), /待写入/)
  assert.doesNotMatch(describeEntry({ path: 'a.md', exists: false }), /（存在）|已验证/)
  assert.match(describeEntry({ path: 'a.md', exists: null }), /未观察/)
  assert.equal(describeEntry({ path: 'a.md' }), 'a.md（存在性未观察）', '只给 path 时明确没有观察存在性，不编造状态')
  assert.equal(describeEntry({ path: null }), '（未指定）')
  assert.equal(describeEntry(null), '（未指定）')
})

// ── formatList ──

test('formatList：空库 ⇒ 只说"共 0 个实体"（不带表头/表体）', () => {
  assert.equal(formatList([], { total: 0, active: 0, closed: 0 }), '共 0 个实体')
})

test('formatList：空结果只报告本次条件，不把查询零匹配说成全库无 active', () => {
  const out = formatList([], { total: 3, active: 2, closed: 1 })
  assert.match(out, /共 3 个实体（active 2 \/ closed 1）/)
  assert.match(out, /本次条件下没有匹配的实体/)
  assert.doesNotMatch(out, /没有在做|没有活跃/, '库里有 active，查询零匹配不能改写这个事实')
})

test('formatList：有行时每行带 id / name / status 与入口事实', () => {
  // session_id 从账本里删了 ⇒ 列表每行没有会话列
  // 现在每行是 id / name / status + 入口事实；断言 status 之后紧跟入口，第四段要是会话 id 回来了（比如谁把会话加回来），这条会红
  const out = formatList(
    [
      { id: '20261012-1', name: '甲', status: 'active', entry: { path: 'a.md', exists: true } },
      { id: '20261012-2', name: '乙', status: 'closed', entry: { path: null, exists: null } },
    ],
    { total: 2, active: 1, closed: 1 },
  )
  const lines = out.split('\n')
  assert.match(lines[0], /共 2 个实体（active 1 \/ closed 1）/)
  assert.match(lines[1], /^\s+20261012-1\s+甲\s+active\t入口：a\.md（存在）$/)
  assert.match(lines[2], /^\s+20261012-2\s+乙\s+closed\t入口：（未指定）$/)
})

// ── formatStatus ──

test('formatStatus：新实体无旧来源 ⇒ 不显示消费段', () => {
  const out = formatStatus({
    entity: ent(),
    dir: '/data/.sanji/2026-10/12/x--20261012-1',
    sources: [],
    eventCounts: { init: 1 },
    lastActiveAt: '2026-10-12T10:00:00.000Z',
    lastActiveHuman: '2 小时',
  })
  assert.match(out, /实体 示例商城-库存重构（20261012-1）/)
  assert.match(out, /^目录：\/data\/\.sanji\/2026-10\/12\/x--20261012-1$/m, '目录要作为一整行给出（接手时直接拿去列目录）')
  // 用 m 标志：不加它 $ 锚的是整个字符串末尾，这条断言就永远红
  assert.match(out, /status：active$/m, '状态行只说状态（会话那半已删）')
  assert.match(out, /最后活动：2026-10-12T10:00:00\.000Z（距今 2 小时）/)
  assert.doesNotMatch(out, /消费|sources/)
  assert.match(out, /event_log：1 条（init 1）/)
})

test('formatStatus：仅非空旧 sources 作为历史留痕显示，不显示消费方、不宣称现行义务', () => {
  const out = formatStatus({
    entity: ent({ status: 'closed' }),
    sources: [ci('20261012-9', ['req.md', 'design.md'])],
    eventCounts: { init: 1, consume: 2, mark: 1 },
    lastActiveAt: '2026-10-12T11:00:00.000Z',
    lastActiveHuman: '刚刚',
  })
  assert.match(out, /旧账本登记（历史留痕，非现行义务或访问授权）：20261012-9\[req\.md, design\.md\]/, '旧 sources 仅历史展示、多个文件逗号连')
  assert.doesNotMatch(out, /消费来源：|消费方：|消费方|20261012-8|20261012-7/, '不再显示消费方，也不标成现行消费段')
  assert.match(out, /event_log：4 条/, '总数要等于各类之和')
})

test('formatStatus：lastActiveAt 为空 ⇒ 显示（无记录）；lastActiveHuman 为空 ⇒ 不带括号', () => {
  // 这两个分支对应账本被手改 / 空账本的情形（只读工具不该炸）
  const out = formatStatus({
    entity: ent(),
    sources: [],
    eventCounts: {},
    lastActiveAt: '',
    lastActiveHuman: '',
  })
  assert.match(out, /最后活动：（无记录）/)
  assert.doesNotMatch(out, /距今/, '没有相对时间时不该打印空括号')
  assert.match(out, /event_log：0 条/)
  assert.doesNotMatch(out, /^目录：/m, 'dir 为空（脏数据/手造对象）时不要编一个不存在的路径')
})

test('formatStatus：目录行是事实路径，不按 name 重算', () => {
  // 与 mark 的 P2-4 同一条纪律：status 拿到的 dir 必须是引擎交出的那份
  // 这里验渲染层不会自己按 entity.name 另拼一行（那会在手改 name 后指向空目录）
  const out = formatStatus({
    entity: ent({ name: '手改的名字' }),
    dir: '/data/.sanji/2026-10/12/E原名--20261012-1',
    sources: [],
    eventCounts: { init: 1 },
    lastActiveAt: '2026-10-12T10:00:00.000Z',
    lastActiveHuman: '',
  })
  assert.match(out, /^目录：\/data\/\.sanji\/2026-10\/12\/E原名--20261012-1$/m)
  assert.doesNotMatch(out, /手改的名字.*--20261012-1/, '目录行不许出现按 yaml name 拼出的路径')
})

// ── formatMark ──

test('formatMark：closed ⇒ 已了结 + 提示怎么重开 + 带理由', () => {
  const e = ent({
    status: 'closed',
    event_log: [
      { at: '2026-10-12T10:00:00.000Z', type: 'init' },
      { at: '2026-10-12T11:00:00.000Z', type: 'mark', detail: { status: 'closed', reason: '已验收' } },
    ],
  })
  // 理由由调用方传（引擎交出来的 MarkResult.reason），不再从 event_log 回读
  const out = formatMark({
    entity: e,
    previousStatus: 'active',
    reason: '已验收',
    dir: '/d/x--20261012-1',
  })
  assert.match(out, /^已了结：20261012-1（示例商城-库存重构）/)
  assert.match(out, /status：active → closed/)
  assert.match(out, /理由：已验收/)
  assert.match(out, /目录未动：\/d\/x--20261012-1/)
  assert.match(out, /想接着做：sanji_mark \{ id: '20261012-1', status: 'active', reason: '\.\.\.' \}/)
  // 提示里的调用必须能调出来（reason 是必填 —— 这是 P1-7 的同款要求）
  assert.match(out, /status: 'active', reason:/, '提示里的 mark 调用必须带 reason（它是必填）')
})

test('formatMark ⭐⭐ 理由只能来自参数，不许回读 event_log 末条（并发下那是别人的）', () => {
  // 这条守的是一个并发缺陷：event_log 的末条未必是本次 mark 写的那条
  // CAS 写成功之后、回读之前，别的会话可能又追加了一条（consume / note / 另一次 mark）
  // 若渲染层取 event_log[末条].detail.reason ⇒ 印出别人的理由；末条若是 consume（detail 没有 reason）⇒ 本次理由整行消失
  const e = ent({
    status: 'closed',
    event_log: [
      { at: '2026-10-12T11:00:00.000Z', type: 'mark', detail: { status: 'closed', reason: '本次的理由' } },
      // 别人在回读之前追加的一条 —— 它才是末条
      { at: '2026-10-12T11:00:01.000Z', type: 'consume', by: '20261012-9', detail: { to: '20261012-1', files: ['x.md'] } },
    ],
  })
  const out = formatMark({ entity: e, previousStatus: 'active', reason: '本次的理由', dir: '/d/x' })
  assert.match(out, /理由：本次的理由/, '要印的是【本次】的理由')
  assert.doesNotMatch(out, /别人的理由/, '不许印末条的理由（那是别人的）')

  // 反向：末条是 consume 时，理由也不能消失
  const out2 = formatMark({ entity: e, previousStatus: 'active', reason: '本次的理由', dir: '/d/x' })
  assert.match(out2, /理由：/, '末条没有 reason 时，本次的理由也不许消失')

  // 不传 reason ⇒ 不打印那一行（新实体 / 空理由的正常情形）
  const out3 = formatMark({ entity: ent({ status: 'closed' }), previousStatus: 'active', dir: '/d/x' })
  assert.doesNotMatch(out3, /理由：/)
})

test('formatMark：active ⇒ 已重开 + 提示怎么了结；无理由 ⇒ 不打印理由行', () => {
  const e = ent({ status: 'active', event_log: [{ at: '2026-10-12T11:00:00.000Z', type: 'mark' }] })
  const out = formatMark({ entity: e, previousStatus: 'closed', dir: '/d/x' })
  assert.match(out, /^已重开：/)
  assert.match(out, /status：closed → active/)
  assert.doesNotMatch(out, /理由：/, '没有 reason 时不该打印理由行')
  assert.match(out, /了结它：sanji_mark \{ id: '20261012-1', status: 'closed', reason: '\.\.\.' \}/)
})

test('formatMark：空 event_log ⇒ 不炸（取末条时不能假定非空）', () => {
  const out = formatMark({ entity: ent({ status: 'closed', event_log: [] }), previousStatus: 'active', dir: '/d' })
  assert.match(out, /^已了结：/)
  assert.doesNotMatch(out, /理由：/)
})
//
// formatFallback 全仓零消费者（工具返回的是已渲染的字符串，数据结构没配渲染函数这个前提在本仓库不成立）⇒ 按 J6/J7 删掉了函数本身
// 测试不能给函数当消费者（那条测试不构成保留理由）
// fsp.remove 是零消费者但刻意保留：它是中文路径安全删除的唯一封装
// 决策历史 / 扫描告警 / note 返回文本

test('formatStatus ⭐⭐ 决策历史要印出**原文**，不是条数（这是"事件信息等于无信息"的判据）', () => {
  const out = formatStatus({
    entity: ent(),
    sources: [],
    eventCounts: { init: 1, note: 2, mark: 1 },
    lastActiveAt: '2026-10-12T18:00:00.000Z',
    lastActiveHuman: '刚刚',
    recentDecisions: [
      { at: '2026-10-12T12:00:00.000Z', type: 'note', kind: 'decision', text: '选 A 不选 B' },
      { at: '2026-10-12T18:00:00.000Z', type: 'mark', status: 'closed', text: '验收完' },
    ],
    decisionsOmitted: 0,
  })
  assert.match(out, /决策历史/)
  // 必须有内容 —— 只说 note 2 就等于什么也没说
  assert.match(out, /选 A 不选 B/, 'note 的正文必须上屏')
  assert.match(out, /决定：/, 'note 的 kind 要翻成人话')
  assert.match(out, /验收完/, 'mark 的 reason 必须上屏')
  assert.match(out, /状态 → 已了结/, 'mark 要显示状态变更的方向')
  // 不该出现"还有更早的"（没被截断）
  assert.doesNotMatch(out, /还有更早的/)
})

test('formatStatus ⭐ 被截断时要明说"还有更早的几条"（不许悄悄截断）', () => {
  const out = formatStatus({
    entity: ent(),
    sources: [],
    eventCounts: { init: 1, note: 12 },
    lastActiveAt: '2026-10-12T18:00:00.000Z',
    lastActiveHuman: '刚刚',
    recentDecisions: [{ at: '2026-10-12T12:00:00.000Z', type: 'note', kind: 'wait', text: '在等 X' }],
    decisionsOmitted: 11,
  })
  assert.match(out, /还有更早的 11 条/, '截断必须说出来 —— 否则读者以为那就是全部')
})

test('formatStatus 没有决策时【不打印】决策历史那一块（省的是每次接手的上下文）', () => {
  const out = formatStatus({
    entity: ent(),
    sources: [],
    eventCounts: { init: 1 },
    lastActiveAt: '2026-10-12T10:00:00.000Z',
    lastActiveHuman: '刚刚',
    recentDecisions: [],
    decisionsOmitted: 0,
  })
  assert.doesNotMatch(out, /决策历史/, '一条都没有时不该冒出一个空标题')
})

test('formatStatus note 的 kind 认不出时**照原样显示**（账本可能被手改，不许静默丢）', () => {
  const out = formatStatus({
    entity: ent(),
    sources: [],
    eventCounts: { init: 1, note: 1 },
    lastActiveAt: '2026-10-12T12:00:00.000Z',
    lastActiveHuman: '刚刚',
    recentDecisions: [{ at: '2026-10-12T12:00:00.000Z', type: 'note', kind: 'unknown-kind', text: 'x' }],
    decisionsOmitted: 0,
  })
  assert.match(out, /unknown-kind/, '认不出的 kind 要原样显示')
  assert.match(out, /x/)
})

test('formatWarnings ⭐⭐ 空数组 ⇒ 空串（无告警时一个字节都不多）', () => {
  assert.equal(formatWarnings([]), '')
  assert.equal(formatWarnings([]) + 'body', 'body')
})

test('formatWarnings ⭐⭐ 有告警时逐条印出来，且说清"工具里看不到、磁盘上还在"', () => {
  // 这条守的是一个真缺陷的修复：scanEntities 的告警以前全落进宿主日志，会话一个字都看不到 ⇒ 我建了实体却看不到永远查不出原因
  const out = formatWarnings(['[sanji] 目录 X 的名字像个实体目录，但里面没有 entity.yaml'])
  assert.match(out, /扫描告警（1 条/)
  assert.match(out, /工具里看不到/, '必须说清后果，否则读者不知道要不要管它')
  assert.match(out, /它们在磁盘上/, '要说清它还在磁盘上 —— 那是"数据没丢"的唯一提示')
  assert.match(out, /X/)
})

test('formatNote ⭐ 有 eventId / supersedes 时印出来；没有时不编造', () => {
  const base = { id: 'A', name: '甲', kind: 'decision', text: '正文', at: '2026-11-27T10:00:00.000Z', dir: '/x' }
  const plain = formatNote(base)
  assert.doesNotMatch(plain, /事件|显式取代/, '没给 id 时不该冒出事件行')

  const withId = formatNote({ ...base, eventId: 'event-1', supersedes: ['event-0'] })
  assert.match(withId, /事件 event-1/, '事件 id 要上屏（后续显式取代要用）')
  assert.match(withId, /已显式取代：event-0/, '取代关系要上屏')
  assert.match(withId, /不代表其余陈述已被验证/, '取代是事实，不是认证')
})

test('formatNote：四种 kind 都翻成人话，正文与控制台一致', () => {
  const base = { id: '20261012-1', name: 'A', at: '2026-10-12T12:00:00.000Z', dir: '/x' }
  assert.match(formatNote({ ...base, kind: 'goal', text: '目标变了' }), /目标变了/)
  assert.match(formatNote({ ...base, kind: 'decision', text: '选 A' }), /决定/)
  assert.match(formatNote({ ...base, kind: 'wait', text: '等 X' }), /在等/)
  assert.match(formatNote({ ...base, kind: 'progress', text: '只验到单测' }), /验证边界/)
  for (const k of ['goal', 'decision', 'wait', 'progress']) {
    const out = formatNote({ ...base, kind: k, text: '正文' })
    assert.match(out, /正文/, '正文必须上屏')
    assert.match(out, /status \/ 目录 \/ 关系都照旧/, '要说清它没改别的字段')
  }
})

test('⭐⭐ note 的 kind → 人话只有一处（三处渲染不许各写一份三目链）', () => {
  // 这条守的是一个加第四种 kind 时必然漏一处的形状：
  // formatOneDecision（决策历史）与 formatNote（工具返回）都要把 kind 翻成人话，各写一份三目链的话，改了一处忘了另一处 → 那一处显示裸枚举
  // ⇒ 正本是 noteKindLabel，两处都必须走它
  // 判据：两处对同一种 kind 给出同一个词；且认不出的 kind 两处都原样显示
  for (const kind of ['goal', 'decision', 'wait', 'progress']) {
    const inHistory = formatOneDecision({ at: 'T', type: 'note', kind, text: 'x' })
    const inNote = formatNote({ id: 'i', name: 'n', kind, text: 'x', at: 'T', dir: '/d' })
    const word = noteKindLabel(kind)
    assert.ok(word.length > 0, `kind ${kind} 没有对应的人话`)
    assert.ok(inHistory.includes(word), `决策历史里 ${kind} 没走同一张表：${inHistory}`)
    assert.ok(inNote.includes(word), `note 返回里 ${kind} 没走同一张表：${inNote}`)
  }
  // 认不出的：两处都原样显示
  assert.match(formatOneDecision({ at: 'T', type: 'note', kind: 'zzz', text: 'x' }), /zzz/)
  assert.match(formatNote({ id: 'i', name: 'n', kind: 'zzz', text: 'x', at: 'T', dir: '/d' }), /zzz/)
})

test('formatStatus ⭐⭐ 筛选生效时必须明说这是筛选后的结果', () => {
  const base = {
    entity: ent(),
    sources: [],
    eventCounts: { init: 1, note: 12 },
    lastActiveAt: '2026-10-12T18:00:00.000Z',
    lastActiveHuman: '刚刚',
    recentDecisions: [{ at: '2026-10-12T12:00:00.000Z', type: 'note' as const, kind: 'wait', text: '在等 X' }],
    decisionsOmitted: 11,
  }
  const out = formatStatus({ ...base, decisionFilterNote: 'kind=wait / limit=1' })
  assert.match(out, /按 kind=wait \/ limit=1 筛选/, '要说清本次用了什么条件')
  assert.match(out, /面板里能看到全量/, '要指出全量在哪看')
  // 反向：没传筛选时不许冒出这一行（省每次接手的上下文）
  const plain = formatStatus(base)
  assert.doesNotMatch(plain, /按 .* 筛选/, '没筛选时不该多一行')
  assert.match(plain, /还有更早的 11 条/, '原有的截断提示不许被改掉')
})

test('formatStatus ⭐⭐ 零结果时也要说清「筛过了」与全量在哪（不许静默像没查过）', () => {
  const base = {
    entity: ent(),
    sources: [],
    eventCounts: { init: 1, note: 4 },
    lastActiveAt: '2026-10-12T18:00:00.000Z',
    lastActiveHuman: '刚刚',
    recentDecisions: [],
    decisionsOmitted: 0,
    decisionsFiltered: 4,
  }
  const out = formatStatus({ ...base, decisionFilterNote: 'since=2999-01-01T00:00:00Z' })
  assert.match(out, /本次按 since=2999-01-01T00:00:00Z 筛选/, '零结果也要说用了什么条件')
  assert.match(out, /面板里能看到全量/, '零结果也要指出全量在哪')
  assert.match(out, /有 4 条决策被条件挡掉/, '被挡掉的条数要说出来')
})

test('formatStatus ⭐⭐ 「截断」与「筛选挡掉」分开说，不混成"还有更早的"', () => {
  const out = formatStatus({
    entity: ent(),
    sources: [],
    eventCounts: { init: 1, note: 12 },
    lastActiveAt: '2026-10-12T18:00:00.000Z',
    lastActiveHuman: '刚刚',
    recentDecisions: [{ at: '2026-10-12T12:00:00.000Z', type: 'note', kind: 'wait', text: '在等 X' }],
    decisionsOmitted: 2,
    decisionsFiltered: 9,
    decisionFilterNote: 'kind=wait / limit=1',
  })
  assert.match(out, /还有更早的 2 条/, '只有 limit 截断算"更早的"')
  assert.match(out, /另有 9 条不匹配本次条件/, '被条件挡掉的要单独说，不塞进"更早的"')
})

// ── 定位器 / 摘要 / 精确事件（preset 渲染层） ──

const ROOT = 'D:/fixture-root/.sanji'
const longDecision = '命名与去重已统一：' + '先看原文再决定'.repeat(15) + '——这里是超过一百字之后的结尾，绝不应出现在摘要里。'
const briefOfKind = (kind: string, text: string, at = '2026-12-15T10:00:00.000Z') => ({
  eventId: 'ev-' + kind,
  at,
  type: 'note' as const,
  kind,
  text,
})
function lookup(over: Partial<LookupResult> = {}): LookupResult {
  return { root: ROOT, query: '', groups: [], warnings: [], partial: false, ...over }
}
function group(scope: LookupResult['groups'][number]['scope'], hits: LookupHit[], over: Partial<LookupResult['groups'][number]> = {}) {
  return {
    scope,
    matched: hits.length,
    offset: 0,
    nextOffset: null,
    hits,
    ...over,
  }
}
const entityHit = (over: Partial<LookupHit> = {}): LookupHit => ({
  label: '库存重构',
  entityId: '20261215-1',
  status: 'active',
  path: '2026-12/15/库存重构--20261215-1',
  absolutePath: ROOT + '/2026-12/15/库存重构--20261215-1',
  entry: 'docs/交接--20261215.md',
  lastActiveAt: '2026-12-15T10:00:00.000Z',
  ...over,
})

test('clipBrief：按字符截到 100 字，压平换行，超长才带省略号', () => {
  assert.equal(clipBrief('a\n  b'), 'a b')
  assert.equal(Array.from(clipBrief('字'.repeat(101))).length, 101)
  assert.equal(clipBrief('字'.repeat(100)), '字'.repeat(100))
  assert.match(clipBrief('字'.repeat(100) + '尾巴'), /…$/)
  assert.equal(clipBrief(undefined), '')
})

test('formatLookup：无词工作清单带根/范围/真实目录与入口仅声明的说明', () => {
  const hit = entityHit()
  const out = formatLookup(lookup({ groups: [group('entity', [hit])] }), { hasQuery: false })
  assert.match(out, /^数据根：D:\/fixture-root\/\.sanji/)
  assert.match(out, /工作清单（未带关键词）.*status=active/)
  assert.match(out, /【实体 entity】命中 1 条/)
  assert.match(out, /20261215-1\s+库存重构\s+\[active\]/)
  assert.match(out, new RegExp('目录：' + hit.absolutePath))
  assert.match(out, /入口：docs\/交接--20261215\.md（仅声明入口；存在性未观察/)
  assert.doesNotMatch(out, /已验证有效(?!）)|交接材料已具备/)
  assert.doesNotMatch(out, /下一页/, '无词工作清单不出现分页调用')
})

test('formatLookup：实体摘要按类至多各一条、每条 ≤100 字，不重复全文', () => {
  const hit = entityHit({
    briefs: [
      briefOfKind('goal', '目标改为真实货币接入。\n第二行不该直接全印'),
      briefOfKind('decision', longDecision),
      briefOfKind('wait', '等确认额度。'),
      briefOfKind('progress', '只验到单测。'),
      { ...briefOfKind('progress', '改进导出'), origin: 'feedback' },
      { ...briefOfKind('progress', '暂定两列'), origin: 'assumption' },
      briefOfKind('decision', '不该出现的第二条 decision'),
    ],
  })
  const out = formatLookup(lookup({ groups: [group('entity', [hit])] }), { hasQuery: false })
  assert.match(out, /goal（目标变了）/)
  assert.match(out, /decision（决定）/)
  assert.match(out, /wait（等待记录）/)
  assert.doesNotMatch(out, /wait（在等）/, '摘要只说等待记录，不推断现在仍在等')
  assert.match(out, /progress（验证边界）/)
  assert.match(out, /progress（用户意见）.*改进导出/)
  assert.match(out, /progress（暂定假设）.*暂定两列/)
  assert.equal((out.match(/decision（决定）/g) ?? []).length, 1, '同一种 kind 只展示第一条')
  assert.doesNotMatch(out, /不该出现的第二条/)
  assert.ok(!out.includes('绝不应出现在摘要里'), '摘要不是全文：超过 100 字的尾部不能印出来')
  assert.ok(!out.includes(longDecision), '摘要不能是完整原文')
  const clipped = clipBrief(longDecision)
  assert.ok(out.includes(clipped), '展示的是 ≤100 字摘要')
  assert.match(out, /摘要 100 字，原文 \d+ 字/)
  assert.match(out, /不是全文/)
})

test('formatLookup：入口存在≠已验证；候选入口只标候选；无摘要明说无未取代 note', () => {
  const out = formatLookup(
    lookup({
      groups: [
        group('entity', [
          entityHit({
            entryExists: false,
            fallbackEntry: { path: 'docs/INDEX.md', absolutePath: ROOT + '/2026-12/15/库存重构--20261215-1/docs/INDEX.md', exists: true },
            briefs: [],
          }),
        ]),
      ],
    }),
    { hasQuery: false },
  )
  assert.match(out, /入口：docs\/交接--20261215\.md（待写入/)
  assert.match(out, new RegExp('候选入口（真实存在，但尚未设为 entry；只是候选，不是已登记的入口）：' + ROOT + '/2026-12/15/[^\\n]+/docs/INDEX\\.md'))
  assert.match(out, /摘要：（没有未显式取代的 note/)
  assert.match(out, /不代表已验证有效/)
})

test('formatLookup：有词 scope:all 五组全显示（含 0 条组），不印分页；空与部分分开', () => {
  const out = formatLookup(
    lookup({
      query: '货币',
      groups: [
        group('entity', [entityHit()]),
        group('file', [{ label: 'docs/货币.md', path: 'docs/货币.md', absolutePath: ROOT + '/2026-12/15/x/docs/货币.md', role: 'doc', entityId: '20261215-1' }]),
        group('event', [{ label: '旧结论', eventId: 'legacy-2', kind: 'decision', at: '2026-11-01T00:00:00Z', excerpt: '旧结论：统一走货币链。', entityId: '20261215-1', superseded: true }]),
        group('shared', []),
        group('legacy', []),
      ],
    }),
    { hasQuery: true },
  )
  for (const s of ['entity', 'file', 'event', 'shared', 'legacy']) assert.match(out, new RegExp(`【[^】]+ ${s}】命中 `))
  assert.match(out, /五组，每组最多 3 条，不接受分页/)
  assert.doesNotMatch(out, /下一页/, 'scope:all 不给分页调用')
  assert.match(out, /【共享文档 shared】命中 0 条/)
  assert.match(out, /本组没有匹配/)
  assert.doesNotMatch(out, /部分可用|扫描不完整/, '完整扫描不标 partial')
  assert.match(out, new RegExp(ROOT + '/2026-12/15/x/docs/货币\\.md'))
  assert.match(out, /事件 legacy-2/)
  assert.match(out, /已被显式取代：这是历史陈述，不代表现行结论/)
  assert.match(out, /事件摘录最多 120 字，不是原文全文/)
})

test('formatLookup：零命中说明没匹配 + 可不搜直建；partial 时零命中不宣称全域没有', () => {
  const groups = ['entity', 'file', 'event', 'shared', 'legacy'].map((s) => group(s as never, []))
  const zero = formatLookup(lookup({ query: '不存在', groups }), { hasQuery: true })
  assert.match(zero, /本次范围内没有匹配/)
  assert.match(zero, /可直接 sanji_init \{ name \} 新建，不必先搜索或确认/)

  const partial = formatLookup(lookup({ query: '不存在', groups, partial: true, warnings: ['[sanji] 读取 X 失败'] }), { hasQuery: true })
  assert.match(partial, /部分可用（partial）/)
  assert.match(partial, /不能把空结果当作全域不存在/)
  assert.doesNotMatch(partial, /本次范围内没有匹配；可换个关键词/) // partial 不落到全量空结论
  assert.match(partial, /扫描告警（1 条/)
})

test('formatLookup：单组分页显示范围、matched/offset/nextOffset 与下一页参数', () => {
  const hits = Array.from({ length: 3 }, (_, i) => entityHit({ entityId: '20261215-' + (i + 1), label: '实体' + (i + 1), absolutePath: ROOT + '/2026-12/15/e' + i }))
  const out = formatLookup(lookup({ query: '货币', groups: [group('entity', hits, { matched: 13, offset: 3, nextOffset: 6 })] }), {
    hasQuery: true,
    scope: 'entity',
    status: 'all',
    limit: 3,
  })
  assert.match(out, /命中 13 条/)
  assert.match(out, /本次显示第 4–6 条，后面还有（下一个 offset=6）/)
  assert.match(out, /"scope":"entity"/)
  assert.match(out, /"status":"all"/)
  assert.match(out, /"limit":3/)
  assert.match(out, /"offset":6/)
  assert.match(out, /单组分页默认 10 条/)
})

test('formatLookup：offset 越过命中数 ≠ 本组没有匹配', () => {
  const out = formatLookup(lookup({ query: 'x', groups: [group('event', [], { matched: 17, offset: 50 })] }), { hasQuery: true, scope: 'event' })
  assert.match(out, /命中 17 条/)
  assert.match(out, /已越过命中总数 17/)
  assert.match(out, /不是没有匹配/)
  assert.doesNotMatch(out, /本组没有匹配/)
})

test('formatLookup：旧档标历史而非正本，产物最多列 3 条并提示更多，坏指针标注', () => {
  const files = Array.from({ length: 5 }, (_, i) => ({
    path: 'docs/a' + i + '.md',
    absolutePath: ROOT + '/Pipeline/旧成果--20250101-1/docs/a' + i + '.md',
  }))
  const out = formatLookup(
    lookup({
      query: '旧',
      groups: [
        group('legacy', [
          { label: '旧成果', path: 'Pipeline/_archive/旧成果--20250101-1/entity.yaml', absolutePath: ROOT + '/Pipeline/_archive/旧成果--20250101-1/entity.yaml', archived: true, files, unavailable: 2 },
        ]),
      ],
    }),
    { hasQuery: true, scope: 'legacy' },
  )
  assert.match(out, /【历史旧档，不是现行正本】/)
  assert.match(out, /（已归档）/)
  assert.match(out, new RegExp(ROOT + '/Pipeline/_archive/旧成果--20250101-1/entity\\.yaml'))
  const productLines = out.split('\n').filter((l) => l.includes('产物：'))
  assert.equal(productLines.length, 3, '产物最多只打印 3 条')
  assert.match(out, /另有 2 个产物未列出（共 5 个/)
  assert.match(out, /有 2 个线索不可用或越界/)
})

test('formatStatus：默认按类摘要，不重复旧全文段；显式 limit 才用旧格式', () => {
  const base = {
    entity: ent(),
    dir: '/d/x',
    sources: [],
    eventCounts: { init: 1, note: 4 },
    lastActiveAt: '2026-12-15T10:00:00.000Z',
    lastActiveHuman: '刚刚',
    recentDecisions: [
      { eventId: 'ev-old', at: '2026-12-14T10:00:00.000Z', type: 'note' as const, kind: 'decision', text: '旧的决策全文不该在默认摘要里重复' },
      { eventId: 'ev-new', at: '2026-12-15T10:00:00.000Z', type: 'note' as const, kind: 'goal', text: longDecision },
    ],
  }
  const summary = formatStatus({
    ...base,
    briefByKind: [briefOfKind('goal', longDecision), briefOfKind('decision', '现行决策摘要')],
  })
  assert.match(summary, /交接摘要（每类最新一条未显式取代的 note，只印摘要最多 100 字，不是全文）/)
  assert.match(summary, /goal（目标变了）/)
  assert.match(summary, /decision（决定）.*现行决策摘要/)
  assert.doesNotMatch(summary, /旧的决策全文不该在默认摘要里重复/)
  assert.doesNotMatch(summary, /决策历史（最近的在后）/, '默认摘要不重复印旧全文段')
  assert.match(summary, /最后活动：2026-12-15T10:00:00\.000Z/)

  const explicit = formatStatus({
    ...base,
    recentDecisions: [base.recentDecisions[0]],
    decisionFilterNote: 'limit=1',
    decisionsOmitted: 1,
  })
  assert.match(explicit, /决策历史（最近的在后）：/)
  assert.match(explicit, /旧的决策全文不该在默认摘要里重复/)
  assert.match(explicit, /还有更早的 1 条/)
  assert.doesNotMatch(explicit, /交接摘要/)
})

test('formatStatus：候选入口只是候选，不把待写入说成具备', () => {
  const out = formatStatus({
    entity: ent(),
    dir: '/d/x',
    entry: { path: 'docs/entry.md', absolutePath: '/d/x/docs/entry.md', exists: false },
    fallbackEntry: { path: 'docs/INDEX.md', absolutePath: '/d/x/docs/INDEX.md', exists: true },
    sources: [],
    eventCounts: { init: 1 },
    lastActiveAt: '',
    lastActiveHuman: '',
    briefByKind: [],
  })
  assert.match(out, /入口：docs\/entry\.md（待写入/)
  assert.match(out, /候选入口（真实存在，但尚未设为 entry；只是候选，不是已登记的入口）：\/d\/x\/docs\/INDEX\.md/)
  assert.match(out, /没有未被显式取代的 note/)
})

test('formatEventExact：单条给完整原文与取代状态，不带旧全文段/默认摘要', () => {
  const text = '这是完整原文。\n第二行也保留。'
  const out = formatEventExact({
    entity: ent(),
    dir: '/d/x',
    entry: { path: 'docs/entry.md', exists: true },
    event: { eventId: 'legacy-1', at: '2026-11-01T00:00:00Z', type: 'note', kind: 'decision', text, superseded: true },
  })
  assert.match(out, /事件 legacy-1（陈述 note · decision（决定））/)
  assert.match(out, /这是完整原文。\n    第二行也保留。/)
  assert.match(out, /取代状态：已被显式取代（这是历史陈述/)
  assert.doesNotMatch(out, /决策历史|交接摘要|已显式取代 \d+ 条/)

  const mark = formatEventExact({
    entity: ent({ status: 'closed' }),
    event: { eventId: 'ev-m', at: 'T', type: 'mark', status: 'closed', text: '验收通过', superseded: false },
  })
  assert.match(mark, /事件 ev-m（状态\/元数据更新）/)
  assert.match(mark, /状态：→ 已了结/)
  assert.match(mark, /验收通过/)
  assert.match(mark, /未被显式取代（只表示没有显式取代记录，不代表已验证有效）/)
})

test('formatLookup：分组模式有更多命中给可复制单组调用，不再给 scope:all+offset', () => {
  const hit = entityHit()
  const out = formatLookup(
    lookup({ query: '货币', groups: [group('entity', [hit], { matched: 7, nextOffset: null }), group('file', [{ label: 'a.md', absolutePath: ROOT + '/x/a.md' }], { matched: 4, nextOffset: null }), group('shared', [{ label: 'specs/s.md', absolutePath: ROOT + '/specs/s.md' }], { matched: 1, nextOffset: null })] }),
    { hasQuery: true, scope: 'all', status: 'active' },
  )
  assert.match(out, /还有未显示命中（共 7 条）/)
  assert.match(out, /要看更多请改用单组：sanji_list \{"query":"货币","scope":"entity","status":"active"\}/)
  assert.match(out, /sanji_list \{"query":"货币","scope":"file","status":"active"\}/)
  assert.doesNotMatch(out, /"scope":"all"/, '不该给出带 offset 的 scope:all 调用')
  assert.doesNotMatch(out, /下一页：/, '分组模式不印分页调用')
  assert.match(out, /status=active 只筛选现行 entity \/ file \/ event；不筛选 shared \/ legacy/)
})

test('formatLookup：单组分页保留显式 all:false/true（有词时也不丢）；缺省按有词 all、无词 active', () => {
  const hit = entityHit({ status: 'active' })
  const outFalse = formatLookup(lookup({ query: '货币', groups: [group('entity', [hit], { matched: 20, nextOffset: 10 })] }), {
    hasQuery: true, scope: 'entity', status: undefined, all: false, limit: 10,
  })
  assert.match(outFalse, /status=active（约束现行实体）/)
  assert.match(outFalse, /"scope":"entity","all":false,"limit":10,"offset":10/)
  assert.doesNotMatch(outFalse, /"status":"all"/, '显式 all:false 不能被改写成 status:all')
  const outTrue = formatLookup(lookup({ query: '货币', groups: [group('entity', [hit], { matched: 20, nextOffset: 10 })] }), {
    hasQuery: true, scope: 'entity', all: true, limit: 10,
  })
  assert.match(outTrue, /status=all（约束现行实体）/)
  assert.match(outTrue, /"scope":"entity","all":true,"limit":10,"offset":10/)
  const explicitStatus = formatLookup(lookup({ query: '货币', groups: [group('entity', [hit], { matched: 12, nextOffset: 2 })] }), {
    hasQuery: true, scope: 'entity', status: 'closed', limit: 2, all: true,
  })
  assert.match(explicitStatus, /status=closed（约束现行实体）/)
  assert.match(explicitStatus, /"status":"closed","limit":2,"offset":2/)
  assert.doesNotMatch(explicitStatus, /"all":true/, '显式 status 优先于旧 all')
  const work = formatLookup(lookup({ groups: [group('entity', [hit], { matched: 3, nextOffset: 2 })] }), { hasQuery: false, all: undefined })
  assert.match(work, /status=active/)
  assert.match(work, /"scope":"entity","offset":2/)
})

test('formatLookup：status 只筛选 entity/file/event；shared/legacy 组说明不受 status 约束', () => {
  const shared = formatLookup(lookup({ query: '规格', groups: [group('shared', [{ label: 'specs/a.md', absolutePath: ROOT + '/specs/a.md', role: 'shared' }])] }), { hasQuery: true, scope: 'shared', status: 'active' })
  assert.match(shared, /不受 status 筛选；status 只筛选现行 entity \/ file \/ event/)
  assert.match(shared, new RegExp(ROOT + '/specs/a\\.md'))
  const legacy = formatLookup(lookup({ query: '旧', groups: [group('legacy', [{ label: '旧成果', archived: true, absolutePath: ROOT + '/Pipeline/x/entity.yaml' }])] }), { hasQuery: true, scope: 'legacy', status: 'active' })
  assert.match(legacy, /不受 status 筛选/)
  assert.match(legacy, /【历史旧档，不是现行正本】/)
  const ev = formatLookup(lookup({ query: '决策', groups: [group('event', [{ label: 'x', eventId: 'legacy-3', kind: 'decision', excerpt: '旧决策', entityId: '20261215-1' }])] }), { hasQuery: true, scope: 'event', status: 'active' })
  assert.match(ev, /本组受 status=active 筛选/)
})

test('formatLookup：事件摘录用 120 字上限（不是 status 的 100 字），超出截断并说明', () => {
  assert.equal(EVENT_EXCERPT_MAX, 120)
  const excerpt = '开头' + '证'.repeat(130) + '尾巴不该出现'
  const out = formatLookup(lookup({ query: '证据', scope: undefined, groups: [group('event', [{ label: '证据', eventId: 'ev-1', kind: 'decision', excerpt, entityId: '20261215-1' }])] }), { hasQuery: true, scope: 'event', status: 'active' })
  assert.ok(!out.includes('尾巴不该出现'))
  assert.ok(out.includes('开头' + '证'.repeat(118) + '…'))
  assert.match(out, /事件摘录最多 120 字，不是原文全文/)
  assert.match(out, /截断|120 字/)
})

test('formatStatus ⭐⭐ 入口事实与账本水位都要上屏，且取代/筛选/截断/总数分开说', () => {
  const out = formatStatus({
    entity: ent(),
    dir: '/d',
    entry: { path: 'docs/entry.md', exists: false },
    ledgerWatermark: 'sha256-abc',
    sources: [],
    eventCounts: { init: 1, note: 5 },
    lastActiveAt: '2026-11-27T10:00:00.000Z',
    lastActiveHuman: '刚刚',
    recentDecisions: [{ at: '2026-11-27T09:00:00.000Z', type: 'note', kind: 'wait', text: '在等 X' }],
    decisionTotal: 5,
    decisionsSuperseded: 2,
    decisionsOmitted: 1,
    decisionsFiltered: 1,
    decisionFilterNote: 'kind=wait',
  })
  assert.match(out, /入口：docs\/entry\.md（待写入/, '入口事实要上屏，未写入明确是待写入')
  assert.match(out, /账本水位：sha256-abc/, '归一化账本水位要交出来')
  assert.match(out, /决策事件：共 5 条（未显式取代 3 \/ 已显式取代 2/, '总数与取代数分开报')
  assert.doesNotMatch(out, /未显式取代[^；]*已验证有效/, '未取代不等于认证有效')
  assert.match(out, /另有 2 条已被显式取代/, '取代的条数要单独说，别塞进"更早的"')
  assert.match(out, /还有更早的 1 条/)
  assert.match(out, /另有 1 条不匹配本次条件/)
})

test('formatStatus ⭐ 只有被取代的条数时也要说清"默认不显示、不代表已验证"', () => {
  const out = formatStatus({
    entity: ent(),
    sources: [],
    eventCounts: { init: 1, note: 2 },
    lastActiveAt: '',
    lastActiveHuman: '',
    recentDecisions: [],
    decisionTotal: 2,
    decisionsSuperseded: 2,
  })
  assert.match(out, /决策历史：本次没有可显示的条目/)
  assert.match(out, /另有 2 条已被显式取代/)
  assert.match(out, /不代表剩下的已验证有效/)
})

test('formatStatus ⭐ eventId / supersedes 出现时印在决策行里，不出现时不编造', () => {
  const out = formatStatus({
    entity: ent(),
    sources: [],
    eventCounts: { init: 1, note: 2 },
    lastActiveAt: '',
    lastActiveHuman: '',
    recentDecisions: [
      { at: 'T1', type: 'note', kind: 'decision', text: '旧', eventId: 'event-old' },
      { at: 'T2', type: 'note', kind: 'decision', text: '新', eventId: 'event-new', supersedes: ['event-old'] },
    ],
  })
  assert.match(out, /\[event-old\]/, '事件的持久 id 要上屏')
  assert.match(out, /显式取代：event-old/, '取代关系要上屏')
})

test('formatUpdate：名称/状态/入口的前后值与理由都上屏，目录未动', () => {
  const out = formatUpdate({
    entity: ent({ name: '新名' }),
    dir: '/d/E--20261012-1',
    previousName: '旧名',
    previousStatus: 'closed',
    reason: '重开并改名',
    changes: {
      name: { from: '旧名', to: '新名' },
      status: { from: 'closed', to: 'active' },
      entry: { from: null, to: 'docs/a.md' },
    },
    entry: { path: 'docs/a.md', exists: true },
    eventId: 'event-up',
    at: '2026-11-27T10:00:00.000Z',
  })
  assert.match(out, /^已更新：20261012-1（新名）/)
  assert.match(out, /名称：旧名 → 新名/)
  assert.match(out, /status：closed → active/)
  assert.match(out, /入口：（未指定） → docs\/a\.md（存在）/, '入口前值是"未指定"，后值带上存在观察')
  assert.match(out, /理由：重开并改名/)
  assert.match(out, /目录未动：\/d\/E--20261012-1/)
  assert.match(out, /记在 2026-11-27T10:00:00\.000Z（事件 event-up）/)
})

test('formatUpdate：没有 changes 时退回打印当前入口（不编造 from/to）', () => {
  const out = formatUpdate({
    entity: ent(),
    dir: '/d',
    entry: { path: 'a.md', exists: true },
    reason: '只写理由',
  })
  assert.match(out, /入口：a\.md（存在）/)
  assert.doesNotMatch(out, /→/, '没有实际变化就不该编一个前后对照')
})

test('formatOneDecision：只改入口或名称的 mark 不是状态变更', () => {
  const out = formatOneDecision({ at: 'T', type: 'mark', eventId: 'event-meta', text: '更换入口' })
  assert.match(out, /元数据更新：更换入口/)
  assert.doesNotMatch(out, /状态\s*→/, '没有 status 的元数据事件不能伪造状态箭头')
})

test('formatUpdate：新入口待写入时保留实际观察，不降级为未观察', () => {
  const out = formatUpdate({
    entity: ent(), dir: '/d', previousEntry: 'old.md', reason: '换入口',
    changes: { entry: { from: 'old.md', to: 'new.md' } },
    entry: { path: 'new.md', exists: false },
  })
  assert.match(out, /new\.md（待写入/)
  assert.doesNotMatch(out, /new\.md（存在性未观察）/)
})

test('formatLookup：scope:all 按核心形状 nextOffset 恒 null，仍按 matched 与窗口条数判断未显示命中并给单组引导', () => {
  const hit = entityHit()
  // 核心 all 组：nextOffset 永远是 null（不是可分页窗口）；matched > hits.length 表示该组还有命中未展示。
  const more = formatLookup(
    lookup({ query: '货币', groups: [group('entity', [hit], { matched: 7, nextOffset: null }), group('file', [{ label: 'a.md', absolutePath: ROOT + '/x/a.md' }], { matched: 4, nextOffset: null }), group('shared', [{ label: 's.md', absolutePath: ROOT + '/s.md' }], { matched: 1, nextOffset: null })] }),
    { hasQuery: true, scope: 'all', status: 'active' },
  )
  assert.match(more, /本次显示第 1–1 条，还有未显示命中（共 7 条）/)
  assert.match(more, /本组还有 6 条未显示；要看更多请改用单组：sanji_list \{"query":"货币","scope":"entity","status":"active"\}/)
  assert.match(more, /本次显示第 1–1 条，还有未显示命中（共 4 条）/)
  assert.match(more, /"scope":"file","status":"active"/)
  assert.doesNotMatch(more, /"scope":"all"/)
  assert.match(more, /【共享文档 shared】命中 1 条\n  本次显示第 1–1 条，本组已到末页/, '恰好 3 条以内不误报还有更多')
  assert.doesNotMatch(more, /"scope":"shared"/, '无更多命中的组不给「要看更多」引导')
  // 满 3 条恰好等于命中数 ⇒ 已全部显示，不误报还有更多
  const exact = formatLookup(
    lookup({ query: '货币', groups: [group('entity', [hit, hit, hit], { matched: 3, nextOffset: null })] }),
    { hasQuery: true, scope: 'all' },
  )
  assert.doesNotMatch(exact, /还有未显示命中|要看更多/)
  assert.match(exact, /本组已到末页/)
})

test('formatLookup：legacy 旧档含 legacyId/name/archived 也只标历史，不冒充现行实体 id', () => {
  const out = formatLookup(
    lookup({ query: '旧', groups: [group('legacy', [{ label: '旧样本（20260818-3）', name: '旧样本', legacyId: '20260818-3', archived: true, path: 'Pipeline/_archive/旧样本--20260818-3/entity.yaml', absolutePath: ROOT + '/Pipeline/_archive/旧样本--20260818-3/entity.yaml', files: [{ path: 'docs/a.md', absolutePath: ROOT + '/Pipeline/_archive/旧样本--20260818-3/docs/a.md' }], unavailable: 0 }])] }),
    { hasQuery: true, scope: 'legacy' },
  )
  assert.match(out, /【历史旧档，不是现行正本】旧样本（20260818-3）（已归档）/)
  assert.match(out, /旧账本：D:\/fixture-root\/\.sanji\/Pipeline\/_archive\/旧样本--20260818-3\/entity\.yaml/)
  assert.match(out, /产物：D:\/fixture-root\/\.sanji\/Pipeline\/_archive\/旧样本--20260818-3\/docs\/a\.md/)
  assert.doesNotMatch(out, /属于实体|现行实体 20260818|不可用|越界/)
})
