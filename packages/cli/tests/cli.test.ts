import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const cliDir = path.resolve(here, '..')
const bin = path.join(cliDir, 'bin', 'sanji.mjs')
const tmpDirs: string[] = []
after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true })
})

function tmpDir(prefix = 'sanji-cli-'): string {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), prefix))
  tmpDirs.push(d)
  return d
}

interface RunResult {
  code: number
  stdout: string
  stderr: string
}

function run(args: string[], opts: { cwd?: string } = {}): RunResult {
  const r = spawnSync(process.execPath, [bin, ...args], {
    cwd: opts.cwd ?? tmpDir('sanji-cwd-'),
    encoding: 'utf-8',
    windowsHide: true,
  })
  if (r.error) throw r.error
  return { code: r.status ?? -1, stdout: r.stdout ?? '', stderr: r.stderr ?? '' }
}

const ROOT = (): string => tmpDir('sanji-root-')

test('help：退出 0 并列出全部子命令；help note 给该命令自己的用法', () => {
  const r = run(['help'])
  assert.equal(r.code, 0)
  for (const c of ['init', 'list', 'lookup', 'status', 'note', 'update', 'handoff', 'search', 'doctor', 'doc', 'scaffold']) assert.match(r.stdout, new RegExp('\\b' + c + '\\b'))
  assert.match(r.stdout, /--root/)
  const n = run(['help', 'note'])
  assert.equal(n.code, 0)
  assert.match(n.stdout, /--supersedes/)
  assert.doesNotMatch(n.stdout, /sanji update <实体 id>/, 'help note 不该是全局 usage')
})

test('无参数：打印 usage 并以 2 退出（用法错误不是崩溃）', () => {
  const r = run([])
  assert.equal(r.code, 2)
  assert.match(r.stdout, /用法：sanji <命令>/)
})

test('init → list → note → status → update 全链路（真落盘 + 退出码 0）', () => {
  const root = ROOT()
  const i = run(['init', '库存重构', '--root', root])
  assert.equal(i.code, 0, i.stderr)
  const m = /已建实体 (\d{8}-\d+)/.exec(i.stdout)
  assert.ok(m, i.stdout)
  const id = m[1]

  const ym = fs.readdirSync(root).filter((n) => /^\d{4}-\d{2}$/.test(n))
  assert.equal(ym.length, 1, root + ' 下应有年月目录')
  const day = fs.readdirSync(path.join(root, ym[0])).filter((n) => /^\d{2}$/.test(n))
  assert.equal(day.length, 1)
  const entDir = path.join(root, ym[0], day[0], id)
  assert.equal(fs.existsSync(path.join(entDir, 'entity.yaml')), true, '账本必须真落盘')
  assert.equal(fs.existsSync(path.join(root, 'view.json')), true, '写操作后 view.json 应刷新')

  const l = run(['list', '--root', root])
  assert.equal(l.code, 0, l.stderr)
  assert.match(l.stdout, new RegExp(id))
  assert.match(l.stdout, /库存重构/)

  const n = run(['note', id, 'decision', '决定用方案 A；细节见 docs/plan.md', '--root', root])
  assert.equal(n.code, 0, n.stderr)
  assert.match(n.stdout, /已记：/)
  assert.match(n.stdout, /决定用方案 A/)
  const ev = /事件 (event-[0-9a-f-]+)/.exec(n.stdout)
  assert.ok(ev, 'note 输出要带事件 id：' + n.stdout)

  const s = run(['status', id, '--root', root])
  assert.equal(s.code, 0, s.stderr)
  assert.match(s.stdout, /交接摘要/)
  assert.match(s.stdout, /决定用方案 A/)

  const ex = run(['status', id, '--event-id', ev[1], '--root', root])
  assert.equal(ex.code, 0, ex.stderr)
  assert.match(ex.stdout, /原文/)
  assert.match(ex.stdout, /决定用方案 A/)

  const u = run(['update', id, '--entry', 'docs/plan.md', '--reason', '先登记入口', '--root', root])
  assert.equal(u.code, 0, u.stderr)
  assert.match(u.stdout, /docs\/plan.md/)
  const c = run(['update', id, '--status', 'closed', '--reason', '已定稿', '--root', root])
  assert.equal(c.code, 0, c.stderr)
  assert.match(c.stdout, /active → closed/)

  const l2 = run(['list', '--root', root])
  assert.equal(l2.code, 0)
  assert.doesNotMatch(l2.stdout, new RegExp(id))
  const l3 = run(['list', '--all', '--root', root])
  assert.equal(l3.code, 0)
  assert.match(l3.stdout, new RegExp(id))
})

test('note 的 --kind 写法与 --supersedes 显式取代', () => {
  const root = ROOT()
  const i = run(['init', 'E', '--root', root])
  const id = /已建实体 (\S+)/.exec(i.stdout)![1]
  const first = run(['note', id, 'goal', '最初目标', '--root', root])
  const ev1 = /事件 (\S+?)）/.exec(first.stdout)![1]
  const second = run(['note', id, '目标改成 B', '--kind', 'goal', '--supersedes', ev1, '--root', root])
  assert.equal(second.code, 0, second.stderr)
  assert.match(second.stdout, /目标改成 B/)
  const st = run(['status', id, '--kind', 'goal', '--root', root])
  assert.equal(st.code, 0, st.stderr)
  assert.match(st.stdout, /目标改成 B/)
  assert.match(st.stdout, /显式取代/)
})

test('list 带关键词走三组定位；--scope 单组分页；--limit 非法由 core 拒绝（退出 2）', () => {
  const root = ROOT()
  const i = run(['init', '风控脚本', '--root', root])
  const id = /已建实体 (\S+)/.exec(i.stdout)![1]
  const dir = /目录：(.+)/.exec(i.stdout)![1].trim()
  fs.mkdirSync(path.join(dir, 'scripts'), { recursive: true })
  fs.writeFileSync(path.join(dir, 'scripts', 'risk-check.ps1'), 'Write-Host 1\n')
  fs.writeFileSync(path.join(dir, 'README.md'), '# 风控\n')
  run(['note', id, 'decision', '用脚本跑风控巡检', '--root', root])

  const q = run(['list', 'risk-check', '--root', root])
  assert.equal(q.code, 0, q.stderr)
  assert.match(q.stdout, /【文件 file】/)
  assert.match(q.stdout, /risk-check\.ps1/)

  const q2 = run(['lookup', '风控', '--scope', 'entity', '--root', root])
  assert.equal(q2.code, 0, q2.stderr)
  assert.match(q2.stdout, /风控脚本/)

  const bad = run(['list', '风控', '--scope', 'all', '--limit', '5', '--root', root])
  assert.equal(bad.code, 2, 'scope=all 不收 limit 是 USAGE（core 拒绝），CLI 应退 2：' + bad.stderr)
  assert.match(bad.stderr, /\[sanji:USAGE\]/)

  const p = run(['list', '风控', '--scope', 'event', '--limit', '1', '--root', root])
  assert.equal(p.code, 0, p.stderr)
  assert.match(p.stdout, /事件/)
})

test('--root 缺省 = <cwd>/.sanji；显式 --root 相对 cwd 解析；两者互不串根', () => {
  const cwd = tmpDir('sanji-cwd-')
  const i = run(['init', '本机工作区'], { cwd })
  assert.equal(i.code, 0, i.stderr)
  assert.equal(fs.existsSync(path.join(cwd, '.sanji')), true, '缺省根必须落在 cwd/.sanji')
  assert.equal(fs.readdirSync(cwd).some((n) => n === '.sanji'), true)

  const i2 = run(['init', '相对根', '--root', 'sub-root'], { cwd })
  assert.equal(i2.code, 0, i2.stderr)
  assert.equal(fs.existsSync(path.join(cwd, 'sub-root')), true, '相对 --root 应相对 cwd')

  const a = run(['list', '--root', path.join(cwd, '.sanji')])
  assert.match(a.stdout, /本机工作区/)
  assert.doesNotMatch(a.stdout, /相对根/)
  const b = run(['list', '--root', path.join(cwd, 'sub-root')])
  assert.match(b.stdout, /相对根/)
  assert.doesNotMatch(b.stdout, /本机工作区/)
})

test('失败要响：NOT_FOUND 退 1，用法错退 2，未知选项/未知命令退 2，且不静默成功', () => {
  const root = ROOT()
  const nf = run(['status', '20990101-1', '--root', root])
  assert.equal(nf.code, 1)
  assert.match(nf.stderr, /\[sanji:NOT_FOUND\]/)
  assert.equal(nf.stdout, '', '失败时 stdout 不冒充成功输出')

  const unk = run(['frobnicate', '--root', root])
  assert.equal(unk.code, 2)
  assert.match(unk.stderr, /未知命令/)

  const opt = run(['list', '--bogus', '--root', root])
  assert.equal(opt.code, 2)
  assert.match(opt.stderr, /不认识选项 --bogus/)

  const noName = run(['init', '--root', root])
  assert.equal(noName.code, 2)
  assert.match(noName.stderr, /缺实体名/)

  const noReason = run(['init', 'X', '--root', root])
  assert.equal(noReason.code, 0, noReason.stderr)
  const id = /已建实体 (\S+)/.exec(noReason.stdout)![1]
  const ur = run(['update', id, '--status', 'closed', '--root', root])
  assert.equal(ur.code, 2)
  assert.match(ur.stderr, /缺 --reason/)

  const badKind = run(['note', id, 'bogus', 'x', '--root', root])
  assert.equal(badKind.code, 2)
  assert.match(badKind.stderr, /kind 必须是/)

  const badLimit = run(['status', id, '--limit', 'abc', '--root', root])
  assert.equal(badLimit.code, 2)
  assert.match(badLimit.stderr, /--limit 需要/)
})

test('--entry none 清除入口；--name 改名目录不动', () => {
  const root = ROOT()
  const i = run(['init', '原名', '--root', root])
  const id = /已建实体 (\S+)/.exec(i.stdout)![1]
  const dir = /目录：(.+)/.exec(i.stdout)![1].trim()
  const u1 = run(['update', id, '--entry', 'docs/a.md', '--name', '新名', '--reason', '改名并登记', '--root', root])
  assert.equal(u1.code, 0, u1.stderr)
  assert.match(u1.stdout, /名称：原名 → 新名/)
  assert.match(u1.stdout, /docs\/a\.md/)
  const st = run(['status', id, '--root', root])
  assert.match(st.stdout, /实体 新名（/)
  assert.equal(/目录：(.+)/.exec(st.stdout)![1].trim(), dir, '改名不挪目录')
  const u2 = run(['update', id, '--entry', 'none', '--reason', '清掉入口', '--root', root])
  assert.equal(u2.code, 0, u2.stderr)
  assert.match(u2.stdout, /→ （未指定）/)
})

test('CLI 提示是可照抄的 sanji 命令行；工具面默认输出不变（同一份 format 两种调用面）', async () => {
  const { formatInit, formatLookup } = await import('@sanji/dsh-preset/lib/format.ts')
  const entity = { id: '20260101-1', name: 'N', status: 'active' as const, relationships: { sources: [] }, event_log: [] } as never
  const toolInit = formatInit({ entity, dir: '/x', entry: null })
  const cliInit = formatInit({ entity, dir: '/x', entry: null }, { surface: 'cli', rootFlag: '--root R' })
  assert.match(toolInit, /sanji_update 设置 entry/)
  assert.match(cliInit, /sanji update 20260101-1 --entry <相对路径> --reason "为什么设这个入口" --root R/)
  assert.doesNotMatch(cliInit, /sanji_update/)

  const root = ROOT()
  for (let k = 0; k < 4; k++) {
    const r = run(['init', `批量${k}`, '--root', root])
    assert.equal(r.code, 0, r.stderr)
  }
  const q = run(['list', '批量', '--root', root])
  assert.equal(q.code, 0, q.stderr)
  assert.match(q.stdout, /要看更多请改用单组：sanji list 批量 --scope entity --root [^\s（]+/)
  assert.doesNotMatch(q.stdout, /sanji_list|sanji_init|sanji_status/)
})

test('brief 只返回实体行，保留筛选、分页和数据根，按需展开事件', () => {
  const root = tmpDir('sanji space-')
  const flags = ['--root', root]
  const i = run(['init', '知识甲', '--entry', 'docs/private.md', ...flags])
  const id = /已建实体 (\S+)/.exec(i.stdout)![1]
  const first = run(['note', id, 'goal', '仅此任务可见', ...flags])
  assert.equal(first.code, 0, first.stderr)
  assert.equal(run(['init', '知识乙', ...flags]).code, 0)
  const brief = run(['lookup', '知识', '--brief', ...flags])
  assert.equal(brief.code, 0, brief.stderr)
  assert.ok(brief.stdout.includes(id))
  assert.match(brief.stdout, /知识乙/)
  assert.doesNotMatch(brief.stdout, /仅此任务可见|private.md|event-|摘要|目录：/)
  const page = run(['list', '--brief', '--limit', '1', ...flags])
  assert.ok(page.stdout.includes('sanji list --brief --scope entity --limit 1 --offset 1 --root "' + root + '"'), page.stdout)
  const event = run(['list', '仅此任务可见', '--scope', 'event', ...flags])
  assert.ok(event.stdout.includes('sanji status ' + id + ' --event-id event-'))
  assert.ok(event.stdout.includes('--root "' + root + '"）'), event.stdout)
  assert.equal(run(['list', '--brief', '--scope', 'event', ...flags]).code, 2)
})

test('冲突参数在写入前失败，重复 --supersedes 可用', () => {
  const root = ROOT()
  const flags = ['--root', root]
  for (const args of [
    ['init', 'X', ...flags, '--root=' + root],
    ['init', 'X', '--root', '--'],
    ['list', 'X', '--query', 'Y'],
    ['status', 'X', '--id', 'Y'],
    ['note', 'X', 'goal', 'A', '--kind', 'progress'],
    ['note', 'X', 'A', '--kind', 'goal', '--text', 'B'],
    ['toString'], ['list', '--constructor', 'x'],
  ]) {
    const r = run(args)
    assert.equal(r.code, 2, r.stderr)
    assert.equal(r.stdout, '')
  }
  assert.deepEqual(fs.readdirSync(root), [])
  const id = /已建实体 (\S+)/.exec(run(['init', 'X', ...flags]).stdout)![1]
  const events = ['旧甲', '旧乙'].map(t =>
    /事件 (event-[0-9a-f-]+)/.exec(run(['note', id, 'goal', t, ...flags]).stdout)![1])
  const n = run(['note', id, 'goal', '新', '--supersedes', events[0], '--supersedes', events[1], ...flags])
  assert.equal(n.code, 0, n.stderr)
  const status = run(['status', id, ...flags])
  assert.match(status.stdout, /已显式取代 2/)
})

function sample(root: string, name: string, entry?: string) {
  const init = run(['init', name, '--root', root, ...(entry ? ['--entry', entry] : [])])
  assert.equal(init.code, 0, init.stderr)
  const id = /已建实体 (\S+)/.exec(init.stdout)![1]
  const dir = path.join(root, id.slice(0, 4) + '-' + id.slice(4, 6), id.slice(6, 8), id)
  function write(file: string, body: string) {
    const target = path.join(dir, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, body)
  }
  return { id, dir, write }
}

test('handoff 展示最新进度、显式下一步和候选，忽略被取代记录', () => {
  const root = ROOT()
  const { id, write } = sample(root, '接手', 'docs/待写.md')
  const flags = ['--root', root]
  write('docs/INDEX.md', '索引正文无需加载')
  assert.match(run(['handoff', id, ...flags]).stdout, /下一步：未明确记录/)
  const old = run(['note', id, 'wait', '旧等待项', ...flags])
  const event = /事件 (event-[0-9a-f-]+)/.exec(old.stdout)![1]
  assert.equal(run(['note', id, 'decision', '改用方案二', '--supersedes', event, ...flags]).code, 0)
  assert.equal(run(['note', id, 'progress', '过时进度', ...flags]).code, 0)
  assert.equal(run(['note', id, 'progress', '最新进度' + '长'.repeat(130) + '\n下一步：验证中文路径', ...flags]).code, 0)
  const h = run(['handoff', id, ...flags])
  assert.equal(h.code, 0, h.stderr)
  assert.match(h.stdout, /候选入口.*docs\/INDEX.md/)
  assert.match(h.stdout, /改用方案二/)
  assert.match(h.stdout, /最新进度.*…/)
  assert.match(h.stdout, /下一步：验证中文路径/)
  assert.ok(h.stdout.includes('--root ' + root))
  assert.doesNotMatch(h.stdout, /过时进度|旧等待项|索引正文无需加载/)
})

test('search 逐行定位正文，限定实体，跨实体显式包含 closed，分页保留真实行号', () => {
  const root = ROOT()
  const a = sample(root, '文档甲')
  const b = sample(root, '文档乙')
  a.write('docs/deep/甲.MD', '# 开始\r\n~~~\r\n# 代码\r\n~~~\r\n正文 A+B 不回显\r\n## 结论\r\n正文 a+b')
  a.write('docs/deep/乙.txt', 'A+B')
  b.write('research/同名.markdown', '正文 A+B')
  const flags = ['--root', root]
  assert.equal(run(['update', b.id, '--status', 'closed', '--reason', '已交付', ...flags]).code, 0)
  const q = ['search', 'a+b', ...flags]
  const before = fs.readFileSync(path.join(root, 'view.json'))
  const page = run([...q, '--id', a.id, '--limit', '1'])
  assert.equal(page.code, 0, page.stderr)
  assert.match(page.stdout, /甲.MD:5  § 开始/)
  assert.match(page.stdout, /--offset 1/)
  assert.doesNotMatch(page.stdout, /甲.MD:7|不回显|同名/)
  const tail = run([...q, '--id', a.id, '--offset', '1'])
  assert.match(tail.stdout, /甲.MD:7  § 结论/)
  assert.match(tail.stdout, /共命中 2 行/)
  assert.doesNotMatch(tail.stdout, /甲.MD:5|同名|乙.txt/)
  assert.match(run([...q, '--all']).stdout, /\[closed\] research\/同名.markdown:1/)
  assert.match(run(['search', '不存在', '--all', ...flags]).stdout, /没有命中/)
  assert.deepEqual(fs.readFileSync(path.join(root, 'view.json')), before)
  for (const options of [[], ['--id', a.id, '--all'], ['--all', '--limit', '51']]) {
    assert.equal(run([...q, ...options]).code, 2)
  }
  assert.equal(run([...q, '--id', '20990101-9']).code, 1)
})

test('doctor 区分未登记、缺失、候选和非空目录，检查不改写文件', () => {
  const root = ROOT()
  const a = sample(root, '缺入口')
  const b = sample(root, '缺文件', 'docs/main.md')
  a.write('docs/a.md', '原件')
  b.write('INDEX.md', '候选')
  b.write('research/INDEX.md', '')
  const before = fs.readFileSync(path.join(b.dir, 'entity.yaml'))
  const flags = ['--root', root]
  const all = run(['doctor', ...flags])
  assert.equal(all.code, 0, all.stderr)
  assert.match(all.stdout, /缺入口.*未登记入口.*docs\/INDEX.md 缺失/)
  assert.match(all.stdout, /缺文件.*入口文件缺失.*候选入口：INDEX.md.*research\/INDEX.md 为空/)
  assert.match(all.stdout, /需关注 2 个/)
  assert.deepEqual(fs.readFileSync(path.join(b.dir, 'entity.yaml')), before)
  assert.ok(!fs.existsSync(path.join(a.dir, 'docs/INDEX.md')))
  b.write('docs/main.md', '正文')
  b.write('docs/INDEX.md', '先读 [正文](./main.md)')
  b.write('research/INDEX.md', '资料')
  assert.match(run(['doctor', b.id, ...flags]).stdout, /检查 1 个实体，需关注 0 个/)
  assert.equal(run(['doctor', '--root', path.join(root, '不存在')]).code, 1)
})

test('只读取日期匹配的短 ID 目录，旧结构不参与查询和写入', () => {
  const root = ROOT()
  const flags = ['--root', root]
  const a = sample(root, '当前样本')
  for (const relative of ['2026-01/01/旧稿--20260101-1', '2026-02/01/20260101-1', 'Pipeline/旧稿--20260101-1']) {
    const dir = path.join(root, relative)
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'entity.yaml'), 'id: 20260101-1\nname: 旧稿\nstatus: active\nevent_log: []\n')
    fs.writeFileSync(path.join(dir, 'info.md'), '旧稿')
  }
  const list = run(['list', '旧稿', ...flags])
  assert.equal(list.code, 0, list.stderr)
  assert.doesNotMatch(list.stdout, /legacy|shared|20260101-1/)
  assert.ok(run(['list', '--brief', ...flags]).stdout.includes(a.id))
  assert.match(run(['search', '旧稿', '--all', ...flags]).stdout, /没有命中/)
  assert.match(run(['doctor', ...flags]).stdout, /检查 1 个实体/)
  assert.equal(run(['list', '旧稿', '--scope', 'legacy', ...flags]).code, 2)
  assert.equal(run(['note', '20260101-1', 'progress', '不能写入', ...flags]).code, 1)
})

test('scaffold 只补缺失模板，handoff 优先展示人工交接', () => {
  const root = ROOT()
  const flags = ['--root', root]
  const r = run(['init', '交接', '--scaffold', '--entry', 'docs/INDEX.md', ...flags])
  assert.equal(r.code, 0, r.stderr)
  const id = /已建实体 (\S+)/.exec(r.stdout)![1]
  const dir = /目录：(.+)/.exec(r.stdout)![1].trim()
  for (const f of ['docs/INDEX.md', 'research/INDEX.md', 'scripts', 'HANDOFF.md']) assert.ok(fs.existsSync(path.join(dir, f)))
  assert.equal(run(['note', id, 'wait', '早期记录', ...flags]).code, 0)
  assert.match(run(['handoff', id, ...flags]).stdout, /早期记录/)
  const body = '# 当前交接\n## 正在进行\n- 任务一\n- 任务二\n## 下一步\n验证两项'
  fs.writeFileSync(path.join(dir, 'HANDOFF.md'), body)
  assert.equal(run(['scaffold', id, ...flags]).code, 0)
  assert.equal(fs.readFileSync(path.join(dir, 'HANDOFF.md'), 'utf8'), body)
  const h = run(['handoff', id, ...flags])
  assert.match(h.stdout, /正在进行：- 任务一 · - 任务二/)
  assert.match(h.stdout, /下一步：验证两项/)
  assert.doesNotMatch(h.stdout, /早期记录/)
})

test('doc 创建与索引保留原文，拒绝重名和非法标题', () => {
  const root = ROOT()
  const flags = ['--root', root]
  const { id, dir, write } = sample(root, '文档', 'docs/INDEX.md')
  write('docs/INDEX.md', '# 保留\n- [current] [旧](./方案%20A--20200101.md)')
  write('docs/方案 A--20200101.md', '# 旧')
  const args = ['doc', id, '方案 A', '--state', 'current', ...flags]
  const r = run(args)
  assert.equal(r.code, 0, r.stderr)
  assert.match(r.stdout, /请核对同主题旧版/)
  const index = path.join(dir, 'docs/INDEX.md')
  const text = fs.readFileSync(index, 'utf8')
  assert.match(text, /^# 保留/)
  assert.match(text, /- \[current\] \[方案 A\]\(\.\/方案%20A--\d{8}\.md\)/)
  assert.equal(run(args).code, 1)
  assert.equal(fs.readFileSync(index, 'utf8'), text)
  assert.equal(run(['doc', id, '../非法', ...flags]).code, 2)
  assert.equal(run(['doc', id, '实测', '--research', ...flags]).code, 0)
  assert.match(fs.readFileSync(path.join(dir, 'research/INDEX.md'), 'utf8'), /\[reference\]/)
  assert.match(run(['doctor', id, ...flags]).stdout, /需关注 0 个/)
})

test('知识排序先于分页，已取代压到末尾，closed 仍有 current 文档', () => {
  const root = ROOT()
  const flags = ['--root', root]
  const { id, write } = sample(root, '资料', 'docs/z.md')
  write('docs/INDEX.md', '- [current] [采用](./y.md)\n- [superseded] [历史](./a.md)\n- [reference] [参考](./b.md)\n- [断链](./lost.md)')
  for (const f of ['a','b','c','d','y','z']) write('docs/' + f + '.md', (f === 'd' ? '# ' : '') + '关键词')
  assert.equal(run(['update', id, '--status', 'closed', '--reason', '完成', ...flags]).code, 0)
  const args = ['search', '关键词', '--all', ...flags]
  const result = run(args)
  assert.deepEqual([...result.stdout.matchAll(/docs\/(\w).md:1/g)].map(m => m[1]), ['z','y','d','c','b','a'])
  assert.match(result.stdout, /\[closed\] docs\/y.md:1  \[current\]/)
  assert.match(run([...args, '--offset', '5', '--limit', '1']).stdout, /a.md:1  \[superseded\]/)
  const check = run(['doctor', id, ...flags])
  assert.match(check.stdout, /未索引：docs\/z.md/)
  assert.match(check.stdout, /索引目标缺失：docs\/lost.md/)
  write('docs/INDEX.md', '- [superseded] [历史](./z.md)')
  assert.match(run(['handoff', id, ...flags]).stdout, /入口标记：superseded/)
  assert.match(run(['doctor', id, ...flags]).stdout, /登记入口已被取代/)
})

test('旧命名目录显式只读，兼容单、双连字符，同 ID 不串库', () => {
  const root = ROOT()
  const { id, dir } = sample(root, '现行')
  const old = path.join(path.dirname(dir), '旧成果--' + id)
  const second = id.split('-')[0] + '-99'
  for (const [name, key] of [['旧成果--' + id, id], ['早期-' + second, second]]) {
    const target = path.join(path.dirname(dir), name)
    fs.mkdirSync(path.join(target, 'notes'), { recursive: true })
    fs.writeFileSync(path.join(target, 'entity.yaml'), 'id: ' + key + '\nname: 历史' + key + '\nstatus: active\nevent_log: []\n')
    fs.writeFileSync(path.join(target, 'notes/旧记录.md'), '# 材料\n历史专有词')
  }
  const flags = ['--named', '--root', root]
  const list = run(['list', '--brief', ...flags])
  assert.equal(list.code, 0, list.stderr)
  assert.ok(list.stdout.includes('历史' + id) && list.stdout.includes('历史' + second))
  assert.match(list.stdout, /只读/)
  assert.match(list.stdout, /sanji handoff <id> --named --root/)
  assert.doesNotMatch(list.stdout, /现行  \[/)
  assert.match(run(['list', '--brief', '--limit', '1', ...flags]).stdout, /下一页：.*--named/)
  assert.ok(run(['handoff', id, ...flags]).stdout.includes(old))
  assert.ok(run(['status', id, ...flags]).stdout.includes(old))
  assert.match(run(['search', '历史专有词', '--id', second, ...flags]).stdout, /旧记录.md:2/)
  assert.match(run(['list', '旧记录', '--scope', 'file', ...flags]).stdout, /命中 2 条/)
  assert.match(run(['search', '历史专有词', '--all', '--root', root]).stdout, /没有命中/)
  assert.equal(run(['note', id, 'progress', '误写', ...flags]).code, 2)
  assert.equal(run(['scaffold', id, ...flags]).code, 2)
})

test('主题接手、索引取代与草稿隔离', () => {
  const root = ROOT()
  const ask = (...args: string[]) => {
    const r = run([...args, '--root', root])
    assert.equal(r.code, 0, r.stderr)
    return r.stdout
  }
  const init = ask('init', '知识库', '--project', '示例项目', '--scope', '渲染规则', '--scaffold')
  const id = /已建实体 (\S+)/.exec(init)![1]
  const dir = /目录：(.+)/.exec(init)![1].trim()
  fs.writeFileSync(path.join(dir, 'HANDOFF.md'), '## 下一步\n检查旧稿')
  fs.utimesSync(path.join(dir, 'HANDOFF.md'), 1, 1)
  fs.mkdirSync(path.join(dir, 'work'))
  fs.writeFileSync(path.join(dir, 'work/草稿.md'), '不入库的草图')
  fs.writeFileSync(path.join(dir, 'docs/规则.md'), '配色统一档位')
  fs.writeFileSync(path.join(dir, 'research/旧稿.md'), '历史旧猜想')
  ask('revise', id, 'docs/规则.md', '--state', 'current')
  ask('revise', id, 'research/旧稿.md', '--state', 'superseded', '--by', 'docs/规则.md')
  assert.match(fs.readFileSync(path.join(dir, 'research/INDEX.md'), 'utf8'), /替代文档/)
  ask('note', id, 'decision', '已确认配色规则')
  assert.match(ask('context', '旧猜想'), /superseded.*替代文档.*规则.md/)
  const handoff = ask('handoff', id)
  assert.match(handoff, /已确认配色规则/)
  assert.match(handoff, /资料改动/)
  assert.match(ask('context', '示例项目 配色'), /current.*规则.md:1.*统一档位/)
  assert.doesNotMatch(ask('search', '草图', '--all'), /草稿.md/)
  const work = ask('search', '草图', '--id', id, '--include-work', '--compact')
  assert.match(work, /草稿.md/)
  assert.doesNotMatch(work, /数据根：/)
  assert.match(ask('list', '渲染规则', '--compact'), /知识库/)
  ask('update', id, '--scope', 'none', '--reason', '调整方向')
  assert.doesNotMatch(ask('handoff', id), /渲染规则/)
})

test('CLI --origin 区分决定、假设与用户意见，--pending 可不传主题', () => {
  const root = ROOT()
  const call = (...args: string[]) => run([...args, '--root', root])
  const id = /已建实体 (\S+)/.exec(call('init', '稿件').stdout)![1]
  assert.equal(call('context').code, 2)
  assert.equal(call('note', id, 'decision', '无效', '--origin', 'feedback').code, 2)
  const out = call('note', id, 'progress', '稿件默认三列', '--origin', 'assumption')
  assert.match(out.stdout, /← 暂定假设/)
  const event = /事件 (event-[\w-]+)/.exec(out.stdout)![1]
  assert.ok(call('context', '--pending', '--id', id).stdout.includes(event))
  assert.match(call('status', id).stdout, /progress（暂定假设）/)
  assert.match(call('status', id, '--event-id', event).stdout, /progress（暂定假设）/)
  assert.match(call('list', '三列', '--scope', 'event').stdout, /暂定假设/)
  assert.match(call('note', id, 'progress', '稿件建议两列', '--origin', 'feedback').stdout, /← 用户意见/)
  const hint = call('handoff', id).stdout
  assert.ok(hint.includes('sanji context --pending --id ' + id + ' --root '), hint)
  assert.match(hint, /用户意见.*稿件建议两列/)
  assert.match(call('context', '两列').stdout, /feedback.*稿件建议两列/)
  assert.match(call('note', id, 'decision', '改成两列', '--origin', 'user', '--supersedes', event).stdout, /← 用户确认/)
  assert.match(call('status', id, '--kind', 'decision').stdout, /用户确认：改成两列/)
  assert.match(call('context', '--pending').stdout, /没有命中/)
  assert.doesNotMatch(call('handoff', id).stdout, /--pending/)
})

test('交接分开保留新意见、假设和进展，空模板也能找到普通进展的下一步', () => {
  const root = ROOT()
  const { id, dir, write } = sample(root, '讨论导出格式')
  const call = (cmd: string, ...args: string[]) => run([cmd, id, ...args, '--root', root]).stdout
  write('HANDOFF.md', '## 交接\n')
  call('note', 'progress', '已测大文件\n下一步：验收中文路径')
  call('note', 'progress', '下一步：允许编辑', '--origin', 'feedback')
  call('note', 'progress', '下一步：改用 HTML', '--origin', 'assumption')
  const fallback = call('handoff')
  assert.deepEqual(fallback.match(/^下一步：.*$/gm), ['下一步：验收中文路径'])
  assert.match(fallback, /用户意见.*下一步：允许编辑/)
  assert.match(fallback, /暂定假设.*下一步：改用 HTML/)
  write('HANDOFF.md', '## 已有结论\n默认导出 Markdown')
  fs.utimesSync(path.join(dir, 'HANDOFF.md'), 1, 1)
  call('note', 'progress', '路径测试完成')
  for (const cmd of ['handoff', 'status']) {
    const output = call(cmd)
    for (const text of ['路径测试完成', '允许编辑', '改用 HTML']) assert.ok(output.includes(text), output)
    assert.doesNotMatch(output, /已测大文件/)
  }
})

test('CLI 待核实截断时可按类型续查，保留旧目录和数据根', () => {
  const root = tmpDir('sanji space-')
  const id = '20261209-1'
  const old = path.join(root, '2026-12', '09', '旧名-' + id)
  fs.mkdirSync(old, { recursive: true })
  const event_log = Array.from({ length: 21 }, () => ({ type: 'note', detail: { kind: 'wait', text: '等待验收' } }))
  fs.writeFileSync(path.join(old, 'entity.yaml'), JSON.stringify({ id, name: '待核实', event_log }))
  const flags = ['--named', '--root', root]
  const pending = run(['context', '--pending', '--id', id, '--limit', '20', ...flags]).stdout
  assert.match(pending, /另有 1 条/)
  for (const kind of ['wait', 'progress']) {
    assert.ok(pending.includes('sanji status ' + id + ' --kind ' + kind + ' --limit 200 --named --root "' + root + '"'), pending)
  }
  assert.match(run(['status', id, '--kind', 'wait', '--limit', '200', ...flags]).stdout, /legacy-1\]/)
})
