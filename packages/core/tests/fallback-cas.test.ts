// tests/fallback-cas.test.ts — 回退路径的 CAS 回归测试
//
// `cas.test.ts` 用 fake fs，其 fake 抛宿主真码 `FS_STALE_VERSION`，会掩盖
// 「回退路径抛的是 `SanjiError('CONFLICT')`、cas 不认」这个 bug
// 其余测试跑回退路径但只做顺序调用，没覆盖并发，check-then-write 窗口测不出
//
// 本文件纪律：不用 fake fs（走 `node:fs` 回退）、必须有并发、断言守卫真的拦住而不只是没抛异常
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInContext } from '../src/infra/context.ts'
import { makeFakeFs } from './helpers/fake-fs.ts'
import { initCmd } from '../src/app/init.ts'
import { noteCmd } from '../src/app/note.ts'
import { markCmd } from '../src/app/mark.ts'
import { loadEntity, scanEntities } from '../src/domain/entity.ts'
import { isSanjiError } from '../src/infra/errors.ts'
import { isStaleVersionError, updateEntity } from '../src/infra/cas.ts'
import * as fsp from '../src/infra/fsp.ts'

/** 真回退路径：`fs` 传 undefined ⇒ 全走 node:fs。 */
async function withRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-fb-'))
  try {
    return await runInContext(root, undefined, undefined, () => fn(root))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

test('回归① ⭐⭐ 令牌必须【测得出来】内容变化 —— 用就地改写 + mtime 钉死，确定性复现', async () => {
  // 若用 `fsp.writeText` 连写同长度内容，它走 tmp + rename 每次都换 inode
  // ⇒ `ino` 变了令牌就变，与内容哈希无关 ⇒ 令牌不含内容信息也照样变，这条测试测不到东西
  // 若用 `fs.writeFileSync` 就地改写（不换 inode）并把 mtime 钉死，dev/ino/size/mtimeMs 四项全同、只有内容不同
  // ⇒ 若令牌不含内容信息，必然相同，这条测试必然变红
  // 真正会触发的是"外人就地改账本"（编辑器保存、别的工具直接写、另一个进程用不同实现写）
  // ⇒ 那时 inode 不变、size 与 mtimeMs 都可能不变，令牌一字不差会静默丢写
  await withRoot(async (root) => {
    const p = path.join(root, 'x.txt')
    const fixedTime = new Date('2026-01-01T00:00:00.000Z')

    // 先建出文件（这一步用 fsp，模拟 sanji 自己写的初始状态）
    await fsp.writeText(p, 'AAAA')
    fs.utimesSync(p, fixedTime, fixedTime)
    const before = fs.statSync(p)
    const v1 = (await fsp.stat(p))!.version

    // 就地改写：不换 inode，只换内容
    fs.writeFileSync(p, 'BBBB')
    fs.utimesSync(p, fixedTime, fixedTime) // 再把 mtime 钉回去
    const after = fs.statSync(p)
    const v2 = (await fsp.stat(p))!.version

    // 前置条件自检（三条都成立，这条测试才真的在测它想测的东西）
    assert.equal(before.ino, after.ino, '前置条件：就地改写必须保持 inode 不变')
    assert.equal(before.size, after.size, '前置条件：两次内容必须等长')
    assert.equal(before.mtimeMs, after.mtimeMs, '前置条件：mtime 必须被钉成同值')
    assert.notEqual(fs.readFileSync(p, 'utf-8'), 'AAAA', '前置条件：内容必须真的变了')

    assert.notEqual(
      v1,
      v2,
      '⚠️ dev/ino/size/mtimeMs 四项全同、**只有内容不同**，而令牌没变 ⇒\n' +
        '   replaceIfVersion 会把"别人已经改过"当成"没变"而放行 ⇒ **静默丢写**。\n' +
        '   ⇒ 令牌必须包含**内容**信息（当前实现是内容哈希）。',
    )
  })
})

test('回归② ⭐ 回退路径的"版本不符"必须被 cas 认出为【可重试】', async () => {
  await withRoot(async (root) => {
    const p = path.join(root, 'x.txt')
    await fsp.writeText(p, 'v1')
    const stale = (await fsp.stat(p))!.version
    await fsp.writeText(p, 'v2-length-differs')

    let thrown: unknown
    try {
      await fsp.writeText(p, 'v3', { kind: 'replaceIfVersion', version: stale })
    } catch (e) {
      thrown = e
    }
    assert.ok(thrown, '用过期 version 写入竟然成功了 ⇒ 守卫没响')
    assert.equal(
      isStaleVersionError(thrown),
      true,
      'cas 认不出 ⇒ updateEntity 会直接 throw、永不重试 ⇒ 回退路径上的重试循环是死代码',
    )
  })
})

test('回归③ ⭐⭐ 回退路径上 updateEntity 真的会【重试】并最终成功', async () => {
  await withRoot(async (root) => {
    const a = await initCmd({ name: '重试验证' })
    const file = path.join(a.dir, 'entity.yaml')

    // 造一次"别人抢先改了"：在 fn 第一次跑完后直接改盘，模拟真正的并发写入者
    let fnCalls = 0
    await updateEntity(file, (e) => {
      fnCalls++
      if (fnCalls === 1) {
        // 模拟"另一个写入者"在本次 CAS 的读与写之间改了文件
        const cur = JSON.parse(JSON.stringify(e))
        cur.name = '被别人改过'
        fs.writeFileSync(file, (await0)(cur), 'utf-8')
      }
      // 标记要能被持久化、能读回来比对，用 name
      e.name = '重试成功'
    })

    assert.equal(fnCalls, 2, '发生版本冲突后必须【重读重试】一次（回退路径上这条路径曾经不存在）')
    const after = await loadEntity(a.entity.id)
    assert.equal(after?.name, '重试成功', '重试后应写入成功')
  })
})

// `dumpYaml` 是同步纯函数，必须用模块级静态 import
// 若用惰性 `let yamlDump = () => ''` 并在后面的 test 里赋值，node:test 按声明顺序跑
// ⇒ 回归③ 执行时 `yamlDump` 仍是返回空串，它写的账本是 0 字节，断言的重试路径碰巧仍绿
// ⇒ 测试自己破坏账本且不报错；`updateEntity` 的"缺 id/name 就拒绝"守卫会报 VALIDATION 才暴露
import { dumpYaml } from '../src/infra/yaml.ts'

function await0(o: unknown): string {
  return dumpYaml(o)
}

// 回退路径上「并发写不静默丢」同时验证重试和一条不漏的陈述写入。

test('回归⑤ ⭐⭐ 并发记 note 不会丢掉已确认写入的事件（回退路径）', async () => {
  await withRoot(async () => {
    const target = await initCmd({ name: '共享计划' })
    const N = 8
    const results = await Promise.allSettled(
      Array.from({ length: N }, (_, i) => noteCmd({ id: target.entity.id, kind: 'decision', text: `独立决定 ${i}` })),
    )

    const scan = await scanEntities(() => {})
    const down = scan.get(target.entity.id)!
    const expected = results.flatMap((r) => r.status === 'fulfilled' ? [r.value.eventId] : []).sort()
    assert.ok(expected.length > 1, '夹具须有多个并发写者成功才具有判别力')
    assert.deepEqual(down.event_log.filter((e) => e.type === 'note').map((e) => e.id).sort(), expected)
  })
})

test('回归⑥ ⭐⭐ init 不留任何需要删除的东西（计数器方案的核心好处）', async () => {
  // 预留方案依赖 unlink 删除，非本地盘时会滞留、违反 V1；计数器（`.seq`，单调自增 + CAS）全程不删除
  // ⇒ 判据不是"没残留 .reserve-*"，而是"从来没建过需要删的东西"
  await withRoot(async (root) => {
    const a = await initCmd({ name: '计数器检查' })
    const day = path.dirname(a.dir)
    for (let i = 0; i < 8; i++) await initCmd({ name: '计数器' + i })

    const entries = fs.readdirSync(day)
    // ① 旧方案的痕迹必须一个都没有
    assert.deepEqual(
      entries.filter((n) => n.startsWith('.reserve-')),
      [],
      '不该再有预留文件（那条路已废弃）',
    )
    // ② 当天目录里只有实体目录 + 一个 `.seq`，实体目录有短目录 `<id>` 与旧 `<name>--<id>` 两种形态
    const nonEntity = entries.filter((n) => !/^(?:.*--)?\d{8}-\d+$/.test(n))
    assert.deepEqual(nonEntity, ['.seq'], '当天目录里的非实体项应只有计数器：' + nonEntity.join(', '))
    // ③ 计数器只有一个（不随实体数增长，数据根不会被撑大）
    assert.equal(entries.filter((n) => n === '.seq').length, 1)
  })
})

test('回归⑦ ⭐⭐ 计数器单调：删掉实体后【不复用】它的序号（设计规则 4）', async () => {
  // 序号删除后不复用（`max+1` 语义，避免 id 撞历史）：纯"扫目录取 max"做不到，删掉最大的后会重新用上它
  // 计数器只增不减，天然满足
  await withRoot(async () => {
    const a = await initCmd({ name: '甲' })
    const b = await initCmd({ name: '乙' })
    const c = await initCmd({ name: '丙' })

    // 删掉最大的那个实体目录
    // 不能用 `fs.rmSync`：目录名含中文（`丙--20261010-3`），`rmSync` 会让进程崩掉
    const maxDir = path.dirname(c.dir)
    await fsp.remove(maxDir) // 走被测的安全递归（顺带又验了它一次）

    const d = await initCmd({ name: '丁' })
    assert.notEqual(
      d.entity.id,
      c.entity.id,
      `删掉的序号被复用了（${c.entity.id}）⇒ 可能撞历史`,
    )
    void a
    void b
  })
})

test('回归⑧ ⭐ 计数器能吸收"人手建的目录"（扫目录取 max 仍必须在）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: '正常' })
    const day = path.dirname(a.dir)

    // 有人手工建了一个远大的序号
    const hand = path.join(day, '手工--' + a.entity.id.slice(0, 9) + '100')
    fs.mkdirSync(hand, { recursive: true })
    fs.writeFileSync(path.join(hand, 'entity.yaml'), 'id: hand\n', 'utf-8')

    const next = await initCmd({ name: '之后' })
    const seq = Number.parseInt(next.entity.id.slice(9), 10)
    assert.ok(seq > 100, `应跳过手工占用的 100，实际拿到 ${seq}`)
  })
})

// 回归⑨/⑩/⑪ —— id 分配撞号 / 畸形序号 / 账本缺字段
// 这一组必须构造异常：若只测正常路径，"12 个并发不撞号"在修复前也是绿的，缺陷在 `fromDirs` 滞后那条路上

test('回归⑨ ⭐⭐⭐ 不变量：`.seq` 里写的数 == 返回 id 里的序号（两支都要满足）', async () => {
  // 若只断言"并发不撞号"：createIfAbsent 只有一个赢家，真 fs 下每次 await 让出事件循环使 init 近乎串行
  // 第 2 个已能扫到第 1 个新目录 ⇒ fromDirs 不滞后 ⇒ max() 退化为恒等
  // 改回「写 '1'、返回 max(1, fromDirs + 1)」也照样绿，抓不到 defect
  // 缺陷本质是写进 `.seq` 的数与返回的数不是同一个：createIfAbsent 支写 '1' 返回 fromDirs + 1，
  // replaceIfVersion 支写 next 返回 max(next, fromDirs + 1)，而 `.seq` 是下一个人读的数，两者不等会把号折回去
  // 判据：每次 init 之后，`.seq` 内容必须等于刚返回 id 的序号，单线程、确定性
  // 造"手写的远大序号"目录让 fromDirs 远大于计数器，两支都能走到
  await withRoot(async () => {
    const a = await initCmd({ name: '已有' })
    const day = path.dirname(a.dir)
    const seqFile = path.join(day, '.seq')
    const seqOf = (id: string) => id.slice(9)

    // 有人手写了一个远大的序号，这是 max() 存在的理由，也是缺陷被放大的地方
    const hand = path.join(day, '手工--' + a.entity.id.slice(0, 9) + '100')
    fs.mkdirSync(hand, { recursive: true })
    fs.writeFileSync(path.join(hand, 'entity.yaml'), 'id: hand\nname: hand\n', 'utf-8')

    // 情形 1（走 replaceIfVersion 支）：`.seq` 存在，但远落后于目录
    assert.equal(fs.readFileSync(seqFile, 'utf-8').trim(), '1', '前提：`.seq` 应当是 1')
    const b = await initCmd({ name: 'B' })
    assert.equal(
      fs.readFileSync(seqFile, 'utf-8').trim(),
      seqOf(b.entity.id),
      `【不变量破了 · replaceIfVersion 支】写进 .seq 的是 ` +
        `"${fs.readFileSync(seqFile, 'utf-8').trim()}"，而返回的 id 是 ${b.entity.id} ` +
        `⇒ 下一个人读 .seq 会算出一个【已经用过】的号 ⇒ 撞号、实体静默消失`,
    )

    // 情形 2（走 createIfAbsent 支）：把 `.seq` 删掉（模拟"备份只恢复了实体目录"）
    fs.unlinkSync(seqFile)
    assert.equal(fs.existsSync(seqFile), false, '前提：`.seq` 已删')
    const c = await initCmd({ name: 'C' })
    assert.equal(
      fs.readFileSync(seqFile, 'utf-8').trim(),
      seqOf(c.entity.id),
      `【不变量破了 · createIfAbsent 支】`.replace('`', '') +
        `写进 .seq 的是 "${fs.readFileSync(seqFile, 'utf-8').trim()}"，` +
        `而返回的 id 是 ${c.entity.id} —— 这一支先前写的是字面量 '1'`,
    )

    // 结论性断言：序号必须是单调上升的（不是"折回去"）
    assert.ok(
      Number(seqOf(c.entity.id)) > Number(seqOf(b.entity.id)),
      `序号没单调上升：B=${b.entity.id} C=${c.entity.id}（说明有一支把号折回去了）`,
    )
  })
})

test('回归⑨b ⭐⭐ 目录枚举滞后时也不许撞号（把 `fromDirs` 冻住，确定性复现）', async () => {
  // 复现后果必须让 `fromDirs` 滞后于现实（扫描看不到别人刚建的目录）
  // 真 fs 下这是窄窗口，自然并发打不中，所以用假 fs 把 `listDir` 冻住：第一次之后一直返回同一份快照
  // 模拟的是"目录枚举慢/被缓存"，不是 sanji 在乱来
  const fake = makeFakeFs()
  let frozen: Awaited<ReturnType<typeof fake.listDir>> | null = null
  const realListDir = fake.listDir.bind(fake)
  fake.listDir = async (p: string) => {
    const now = await realListDir(p)
    if (frozen === null) frozen = now // 只冻结一次，之后永远看到"最初那一刻"的目录
    return frozen
  }

  const ROOT = '/data/.sanji'
  await runInContext(ROOT, fake, undefined, async () => {
    // 先有一个实体（⇒ 目录里非空、fromDirs 起始为 1），再并发 8 个
    const first = await initCmd({ name: 'A' })
    void first

    const N = 8
    const settled = await Promise.allSettled(
      Array.from({ length: N }, (_, i) => initCmd({ name: 'c' + i })),
    )
    const ids = settled.map((r) =>
      r.status === 'fulfilled' ? (r.value as { entity: { id: string } }).entity.id : 'ERR:' + String(r.reason).slice(0, 60),
    )
    const ok = ids.filter((x) => !x.startsWith('ERR'))

    assert.equal(ok.length, N, '全部 init 都该成功，实际：' + ids.join(', '))
    assert.equal(
      new Set(ok).size,
      N,
      `目录枚举滞后时撞号了：${N} 个并发只拿到 ${new Set(ok).size} 个唯一 id ⇒ ${ok.join(', ')}` +
        ' —— 会建出同 id 双目录，而 scanEntities 只留得下其中一个（其余静默消失）',
    )
  })
})

test('回归⑩ ⭐⭐ 畸形序号（21 位以上）不许毒害后续 id —— `.seq` 与目录两处都要挡住', async () => {
  // 三种畸形来源结论不同：目录名带 21 位序号会持续把每个新实体的号抬成 1e+21（不自愈）
  // `.seq` 写成 21 位数只中第一个、靠下一轮写回健康值自愈；`.seq` 写成 '1e+21' 则没事
  // `parseInt('1e+21')` 遇到 `e` 就停只给出 1，这是 parseInt 与 Number 不等价那处陷阱
  // 两种来源都要挡，最重的是目录名那种
  await withRoot(async () => {
    const a = await initCmd({ name: 'A' })
    const day = path.dirname(a.dir)

    // 情形 1：目录名带 21 位序号，会持续中毒
    const hand = path.join(day, '手工--' + a.entity.id.slice(0, 9) + '999999999999999999999')
    fs.mkdirSync(hand, { recursive: true })
    fs.writeFileSync(path.join(hand, 'entity.yaml'), 'id: hand\nname: hand\n', 'utf-8')

    const made: string[] = []
    for (const n of ['B', 'C', 'D']) made.push((await initCmd({ name: n })).entity.id)

    for (const id of made) {
      assert.match(
        id,
        /^\d{8}-\d+$/,
        `id 形状非法：${id}（目录名会因此解析不出 ⇒ 实体对所有工具不可见）` +
          '—— 21 位以上的序号经 parseInt+isFinite 【挡不住】',
      )
    }
    assert.equal(new Set(made).size, made.length, '三次 init 拿了重复的 id：' + made.join(', '))

    // 情形 2：`.seq` 内容本身是 21 位数
    fs.writeFileSync(path.join(day, '.seq'), '999999999999999999999\n', 'utf-8')
    const afterSeqPoison = (await initCmd({ name: 'E' })).entity.id
    assert.match(
      afterSeqPoison,
      /^\d{8}-\d+$/,
      '`.seq` 里的畸形值也要挡住（先前它只中第一个，靠的是"下一轮写回健康值"的自愈）',
    )

    // 情形 3：`.seq` 写成科学计数法（`parseInt` 只读到 1 的那个陷阱形状）
    fs.writeFileSync(path.join(day, '.seq'), '1e+21\n', 'utf-8')
    const afterSci = (await initCmd({ name: 'F' })).entity.id
    assert.match(afterSci, /^\d{8}-\d+$/, '`.seq` = "1e+21" 也要挡住')

    // 所有建出来的实体都必须扫得到，不能有"磁盘上有、工具里没有"的
    const scan = await scanEntities(() => {})
    for (const id of made) {
      assert.equal(scan.has(id), true, `实体 ${id} 建出来了但扫描不到 ⇒ 它已经"静默消失"`)
    }
  })
})

test('回归⑩b ⭐⭐ "目录名解析不出"必须【告警】，不能静默跳过', async () => {
  // 若 `scanEntities` 在 `if (!parsed) continue` 那支不告警，目录名不符 `name--<id>` 的实体
  // 在 list / status / trace / GUI 快照里全部不存在，而目录与账本还在磁盘上，用户只会以为数据丢了
  // 判据是"看起来像实体目录"（含 `--`），不是"解析不出就报"：否则 .seq / view.json / 用户自己的东西都会被报，噪音淹掉真问题
  await withRoot(async () => {
    const a = await initCmd({ name: '正常' })
    const day = path.dirname(a.dir)

    // 造一个"看起来是实体目录但名字解析不出"的目录（这正是畸形序号造出来的形状）
    const broken = path.join(day, '坏名字--' + a.entity.id.slice(0, 9) + '1e+21')
    fs.mkdirSync(broken, { recursive: true })
    fs.writeFileSync(path.join(broken, 'entity.yaml'), 'id: x\nname: x\n', 'utf-8')

    const warns: string[] = []
    const scan = await scanEntities((m) => warns.push(m))

    assert.equal(scan.has(a.entity.id), true, '正常实体不受影响')
    assert.equal(
      warns.some((w) => w.includes('坏名字--')),
      true,
      '解析不出的【实体形状】目录必须告警 —— 否则它会静默消失（磁盘上还在，工具里看不到）',
    )
  })
})

test('回归⑩c ⭐ 非实体项（`.seq` / `view.json`）不许被告警（否则噪音淹掉真问题）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: '正常' })
    const root = path.dirname(path.dirname(path.dirname(a.dir)))
    // 当天目录必须从 `a.dir` 反推，不许写死日期：init 建的是今天的目录，写死日期跨过那天会 ENOENT，测试与代码无关地变红
    const day = path.dirname(a.dir)

    // 数据根下的非实体项（与生产一致：`.seq` 在当天目录，`view.json` 在数据根）
    fs.writeFileSync(path.join(root, 'view.json'), '{}\n', 'utf-8')
    // 用户随手放的东西（既不是实体、也不含 `--`）
    fs.writeFileSync(path.join(day, '笔记.txt'), 'hi', 'utf-8')

    const warns: string[] = []
    await scanEntities((m) => warns.push(m))

    assert.deepEqual(
      warns.filter((w) => /\.seq|view\.json|笔记\.txt/.test(w)),
      [],
      '非实体项不该被告警 —— 告警只该给"看起来是实体但解析不出"的目录',
    )
  })
})

test('回归⑪ ⭐⭐⭐ 账本缺 id/name ⇒ 拒绝改写（不许把"缺失"固化成"永久缺失"）', async () => {
  // 账本被破坏成 0 字节 / 截断丢 name 值 / 只剩 id 一行 / 截断丢 id 行时
  // 若 mark 不拒绝改写，会把破坏固化下来：id/name 全丢或写下 name: null，且静默无警告
  // 半截写的来源在 sanji 之外：`entity.yaml` 是普通文本文件，会被同步工具 / 备份 / 编辑器碰到
  // 判据落在 `parseEntity` 的产出上（唯一账本解析入口），不是每个消费点各自防御
  await withRoot(async () => {
    const shapes: { label: string; damage: (full: string) => string }[] = [
      { label: '0 字节', damage: () => '' },
      { label: '截断丢 name 值（静默的那种）', damage: (f) => f.slice(0, f.indexOf('name:') + 6) },
      { label: '只剩 id 一行（静默的那种）', damage: () => 'id: PLACEHOLDER\n' },
      { label: '截断丢 id 行', damage: (f) => f.slice(f.indexOf('\n') + 1) },
    ]

    for (const { label, damage } of shapes) {
      const a = await initCmd({ name: '被破坏' })
      const file = path.join(a.dir, 'entity.yaml')
      const full = fs.readFileSync(file, 'utf-8')
      const broken = damage(full).replace('PLACEHOLDER', a.entity.id)
      fs.writeFileSync(file, broken, 'utf-8')

      await assert.rejects(
        () => markCmd({ id: a.entity.id, status: 'closed', reason: 'x' }),
        (e: unknown) => {
          assert.ok(isSanjiError(e), `${label}：该抛 SanjiError`)
          assert.equal(
            (e as { code: string }).code,
            'VALIDATION',
            `${label}：码该是 VALIDATION（NOT_FOUND 会被读成"实体不存在"，而它在磁盘上）`,
          )
          return true
        },
        `${label}：破坏的账本必须被【拒绝改写】，不许静默把它固化下来`,
      )

      // 最硬的一条：账本一个字节都没被改写
      assert.equal(
        fs.readFileSync(file, 'utf-8'),
        broken,
        `${label}：被拒之后账本不该有任何变化（否则"拒绝"是假的）`,
      )
    }
  })
})

test('回归⑫ ⭐ 守卫不拦正常运行 —— 完整账本照旧能改', async () => {
  // 反向守卫：防止"加守卫"变成"把正常路径也挡了"。
  await withRoot(async () => {
    const a = await initCmd({ name: '正常' })
    const r = await markCmd({ id: a.entity.id, status: 'closed', reason: '正常收工' })
    assert.equal(r.entity.status, 'closed')
    assert.equal(r.entity.id, a.entity.id, 'id 必须还在（守卫不该动它）')
    assert.equal(r.entity.name, '正常', 'name 必须还在')
  })
})
