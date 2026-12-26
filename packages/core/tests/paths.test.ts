// tests/paths.test.ts — S5 验证：parseDirName / 时间分层 / 溢出扩位 / 路径格式
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInContext } from '../src/infra/context.ts'
import {
  DATA_ROOT_DIR,
  DATA_ROOT_DIR_RE,
  dataRoot,
  entityDir,
  entityFile,
  dayDir,
  parseDirName,
  splitDate,
  date8Of,
  yearMonth,
  isYearMonthDir,
  isDayDir,
  compareEntityId,
  compareDirName,
} from '../src/infra/paths.ts'
import { isSanjiError } from '../src/infra/errors.ts'

// `path.join` 用平台原生分隔符（Windows 是 `\`），若断言不先归一成正斜杠，测试只在 Linux 上绿
import path from 'node:path'

/** 归一成正斜杠，供断言比较（只用于测试，不改变生产行为）。 */
const norm = (p: string): string => p.replace(/\\/g, '/')

const ROOT = '/data/.sanji'
const inRoot = <T>(fn: () => T): T => runInContext(ROOT, undefined, undefined, fn)

test('S5 DATA_ROOT_DIR = .sanji（单一正本）', () => {
  assert.equal(DATA_ROOT_DIR, '.sanji')
})

test('S5 数据根卫生：点前缀合法，精确 . / .. 与分隔符/盘符非法', () => {
  assert.equal(DATA_ROOT_DIR_RE.test('.sanji'), true)
  assert.equal(DATA_ROOT_DIR_RE.test('.myroot'), true)
  assert.equal(DATA_ROOT_DIR_RE.test('sanji'), true)
  assert.equal(DATA_ROOT_DIR_RE.test('.'), false)
  assert.equal(DATA_ROOT_DIR_RE.test('..'), false)
  assert.equal(DATA_ROOT_DIR_RE.test('a/b'), false)
  assert.equal(DATA_ROOT_DIR_RE.test('a\\b'), false)
  assert.equal(DATA_ROOT_DIR_RE.test('C:'), false)
  assert.equal(DATA_ROOT_DIR_RE.test('C:\\x'), false)
})

test('S5 未注入数据根 ⇒ USAGE，且 hint 说清怎么修', () => {
  assert.throws(
    () => dataRoot(),
    (e: unknown) => {
      assert.ok(isSanjiError(e))
      assert.equal((e as { code: string }).code, 'USAGE')
      assert.match((e as { hint: string }).hint, /runInContext/)
      return true
    },
  )
})

test('S5 parseDirName：旧形态 <name>--<id>', () => {
  assert.deepEqual(parseDirName('需求--20260922-001'), {
    name: '需求',
    id: '20260922-001',
    date: '20260922',
    legacy: true,
  })
  assert.deepEqual(parseDirName('示例商城-库存重构--20260922-005'), {
    name: '示例商城-库存重构',
    id: '20260922-005',
    date: '20260922',
    legacy: true,
  })
})

test('S5 parseDirName：新形态短目录 <id>', () => {
  assert.deepEqual(parseDirName('20261127-1'), {
    name: '',
    id: '20261127-1',
    date: '20261127',
    legacy: false,
  })
  // 短目录与旧目录都能解析出同一个 id 形状
  assert.equal(parseDirName('20261127-1')?.id, parseDirName('x--20261127-1')?.id)
})

test('S5 parseDirName：name 含 -- 时从尾部匹配', () => {
  assert.deepEqual(parseDirName('a--b--20260922-001'), {
    name: 'a--b',
    id: '20260922-001',
    date: '20260922',
    legacy: true,
  })
})

test('S5 ⭐ parseDirName：序号溢出自动扩位（4 位、5 位都能解析）', () => {
  assert.equal(parseDirName('x--20260922-1000')?.id, '20260922-1000')
  assert.equal(parseDirName('x--20260922-99999')?.id, '20260922-99999')
  // 序号超过 3 位时若仍按 \d{3} 解析会全部失败，parseDirName 要支持 4 位、5 位
})

test('S5 parseDirName：畸形/噪音返回 null', () => {
  assert.equal(parseDirName('--20260922-001'), null, '空 name 必须拒（防畸形目录）')
  assert.equal(parseDirName('no-id-here'), null)
  assert.equal(parseDirName('x--2026092-001'), null, '日期不是 8 位')
  assert.equal(parseDirName('x--20260922'), null, '缺序号')
  assert.equal(parseDirName('x--20260922-abc'), null, '序号非数字')
  assert.equal(parseDirName('20260922'), null, '短目录缺序号')
  assert.equal(parseDirName('20260922-'), null, '短目录缺序号值')
  assert.equal(parseDirName('_archive'), null)
  assert.equal(parseDirName(''), null)
})

test('S5 splitDate / date8Of / 目录名判定', () => {
  assert.deepEqual(splitDate('20260922'), { y: '2026', m: '09', d: '22' })
  assert.equal(date8Of(new Date('2026-09-22T10:00:00.000Z')), '20260922')
  assert.equal(isYearMonthDir('2026-09'), true)
  assert.equal(isYearMonthDir('2026-1'), false, '月份必须两位 —— 否则 2026-1 与 2026-10 会撞排序')
  assert.equal(isYearMonthDir('2026'), false, '光有年不算（年月合并成一层）')
  assert.equal(isYearMonthDir('09'), false)
  assert.equal(isYearMonthDir('2026/09'), false)
  assert.equal(isYearMonthDir('2026-09-22'), false, '日不在这一层')
  assert.equal(isDayDir('22'), true)
  assert.equal(isDayDir('2'), false)
  assert.equal(isDayDir('2026-09'), false)
})

test('S5 ⭐ yearMonth：年月拼成一层，月份【保持两位】', () => {
  assert.equal(yearMonth('2026', '09'), '2026-09')
  assert.equal(yearMonth('2026', '10'), '2026-10')
  // 若把 '09' 拼成 '9'，2026-1 与 2026-10 在字典序下相邻，而目录名是扫描排序键 ⇒ 顺序会乱
  assert.notEqual(yearMonth('2026', '01'), yearMonth('2026', '1'))
  assert.equal(yearMonth('2026', '01').length, 7)
})

test('S5 ⭐ entityDir 按 年-月 / 日 分层（本轮：去掉 Pipeline + 年月合并）', () => {
  inRoot(() => {
    const dir = entityDir('20260922-005', '示例商城-库存重构')
    assert.equal(norm(dir), '/data/.sanji/2026-09/22/示例商城-库存重构--20260922-005')
    assert.equal(
      norm(entityFile('20260922-005', '示例商城-库存重构')),
      '/data/.sanji/2026-09/22/示例商城-库存重构--20260922-005/entity.yaml',
    )
    // 分层是真的两层目录（不是文件名里的斜杠）
    assert.equal(path.basename(dir), '示例商城-库存重构--20260922-005')
    assert.equal(path.basename(path.dirname(dir)), '22')
    assert.equal(path.basename(path.dirname(path.dirname(dir))), '2026-09')
    // 数据根直接就是年月目录的父级，中间没有 Pipeline 这一层
    // 两侧都归一：`path.dirname` 在 Windows 上给反斜杠，而 `ROOT` 是正斜杠
    assert.equal(norm(path.dirname(path.dirname(path.dirname(dir)))), norm(ROOT))
    assert.doesNotMatch(norm(dir), /Pipeline/, 'Pipeline 这一层必须没有（本轮改版）')
  })
})

test('S5 ⭐ entityDir：一月的月份是 01 而不是 1（防拼错）', () => {
  inRoot(() => {
    // id 自带 YYYYMMDD ⇒ 目录由 id 算出，不靠传参
    assert.equal(
      norm(entityDir('20260105-1', 'x')),
      '/data/.sanji/2026-01/05/x--20260105-1',
    )
  })
})

test('S5 entityDir 的日期以 id 为准（不是传入的 date 参数）', () => {
  inRoot(() => {
    // 故意传一个不同日期：id 里的 20260922 必须赢
    const dir = entityDir('20260922-005', 'x', new Date('2030-01-01T00:00:00.000Z'))
    assert.match(norm(dir), /\/2026-09\/22\//)
  })
})

test('S5 dayDir（当天时间目录，id 分配时扫它）', () => {
  inRoot(() => {
    assert.equal(norm(dayDir(new Date('2026-09-22T23:59:00.000Z'))), '/data/.sanji/2026-09/22')
    assert.equal(norm(dayDir(new Date('2026-01-05T00:00:00.000Z'))), '/data/.sanji/2026-01/05')
  })
})

test('S5 溢出序号的目录也在正确的时间目录里', () => {
  inRoot(() => {
    const dir = entityDir('20260922-1000', 'x')
    assert.equal(norm(dir), '/data/.sanji/2026-09/22/x--20260922-1000')
  })
})

// P5-1 / P5-4：排序判据（三处共用一个函数，所以在这里直接测它）

test('⭐⭐ compareEntityId：序号 ≥10 时按【数值】排，不是按字符串', () => {
  // 若三处用字符串比较（list.ts / view.ts / relations.ts），字符串序会把 `-9` 排在 `-12` 前
  // 而 `paths.ts` 的 `\d+` 与 `INIT_RETRIES = 64` 都说明"一天 ≥10 个实体"是设计预期的
  const ids = Array.from({ length: 12 }, (_, i) => `20261012-${i + 1}`)
  const sorted = [...ids].sort(compareEntityId)
  assert.deepEqual(
    sorted.map((x) => Number(x.slice(9))),
    [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12],
    '升序必须是 1..12（字符串序会给出 1,10,11,12,2,3,…）',
  )
  // 反向（list.ts 用的是降序）
  const desc = [...ids].sort((a, b) => compareEntityId(b, a))
  assert.equal(desc[0], '20261012-12', '降序的第一个必须是最新的 12')
  assert.equal(desc[11], '20261012-1', '降序的最后一个必须是 1')
})

test('⭐⭐ compareEntityId：先比日期，再比序号（跨天也正确）', () => {
  const ids = ['20261012-1', '20261011-9', '20261012-10', '20261011-10', '20261013-1']
  assert.deepEqual([...ids].sort(compareEntityId), [
    '20261011-9', // 同一天：9 < 10（数值）
    '20261011-10',
    '20261012-1',
    '20261012-10',
    '20261013-1',
  ])
})

test('compareEntityId：畸形 id 排在最后，且仍然确定（两个都畸形时退回码点序）', () => {
  // 若测试自己又 `sort()` 一遍（两边都 sort），生产代码的顺序会被抹掉
  // ⇒ 把"两个都畸形"分支改成 `return 0`（放弃码点序），结果仍逐字相同，断言恒绿
  // 所以要断言绝对顺序、不排序，且输入的畸形项顺序要与码点序相反，这样 `return 0` 会给出不同结果
  // 码点序期望       = `20261012-1e+21`, `no-date`, `zzz`（'2' < 'n' < 'z'）
  // `return 0` 期望  = `no-date`, `20261012-1e+21`, `zzz`（稳定排序保持输入序）
  const withBad = ['20261012-2', 'no-date', '20261012-1', '20261012-1e+21', 'zzz']
  const sorted = [...withBad].sort(compareEntityId)
  assert.deepEqual(sorted.slice(0, 2), ['20261012-1', '20261012-2'], '合法的两个在前')
  assert.deepEqual(
    sorted.slice(2),
    ['20261012-1e+21', 'no-date', 'zzz'],
    '畸形的三个在最后，且按【码点序】（不是输入序 —— 那样会掩盖"退回码点序"这个实现）',
  )
})

test('⭐⭐ compareEntityId 的结果【不依赖 locale】—— 这一点与 localeCompare 相反', () => {
  // 若用 `localeCompare`，本机（zh-CN）`['乙','e0']` 会排成 `['乙','e0']`，而码点序是 `['e0','乙']`
  // 两种序给出相反答案，输出会随机器 locale 变
  // 本函数没调 localeCompare，用一对"locale 序与码点序相反"的 id 断言结果符合码点序
  const a = 'e0' // 码点：'e' (0x65) < '乙' (0x4E59) ⇒ 码点序 a < b
  const b = '乙'
  assert.ok(a < b, '前提：码点序里 e0 < 乙')
  assert.ok(b.localeCompare(a) < 0, '前提：本机 locale 序里 乙 < e0（与码点序相反）')
  assert.equal(compareDirName(a, b) < 0, true, 'compareDirName 必须走【码点序】（即 a < b）')
})

test('compareDirName：码点序，确定性', () => {
  assert.equal(compareDirName('a', 'b'), -1)
  assert.equal(compareDirName('b', 'a'), 1)
  assert.equal(compareDirName('a', 'a'), 0)
  // 同前缀时长的在后（码点序：'\0' 式前缀更小，而这里用普通字符串比较）
  assert.equal(compareDirName('ab', 'abc'), -1)
})
