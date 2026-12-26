// tests/engine-runner.test.ts — S16 验证：会话工作区解析 / 数据根拼接 / sandbox 透传
// ctx.fs.writeText 的 checkedTarget 用 ctx.sandboxPolicy.resolve() 无参时会拿部署默认根，而数据根在会话工作区下 ⇒ 被判越界
// 修法是透传会话 cwd，本文件验的就是 sandbox 必须带对 cwd
import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {
  workspaceOf,
  sessionOf,
  resolveSandbox,
  sanitizeDataRootDir,
  runEngine,
  formatSanjiError,
} from '../lib/engine-runner.ts'
import { SanjiError, DATA_ROOT_DIR, DATA_ROOT_DIR_RE } from '@sanji/core'

const execWithCwd = (cwd: unknown) => ({ agent: { session: { header: { cwd } } } })

test('S16 workspaceOf：取会话 header.cwd', () => {
  assert.equal(workspaceOf(execWithCwd('D:\\proj')), 'D:\\proj')
})

test('S16 workspaceOf：cwd 缺失/非串/空 ⇒ 回退 process.cwd()（fail-soft）', () => {
  assert.equal(workspaceOf(undefined), process.cwd())
  assert.equal(workspaceOf({}), process.cwd())
  assert.equal(workspaceOf(execWithCwd(undefined)), process.cwd())
  assert.equal(workspaceOf(execWithCwd('')), process.cwd())
  assert.equal(workspaceOf(execWithCwd(123)), process.cwd())
})

test('S16 sessionOf：拿 exec.agent.session，缺失为 undefined', () => {
  const s = { header: { cwd: 'x' } }
  assert.equal(sessionOf({ agent: { session: s } }), s)
  assert.equal(sessionOf({}), undefined)
  assert.equal(sessionOf(undefined), undefined)
})

test('S16 ⭐⭐ resolveSandbox 必须带【会话 cwd】（旧仓库在此踩过"数据根误判越界"）', () => {
  const resolved: unknown[] = []
  const svc = {
    resolve(req?: unknown) {
      resolved.push(req)
      return { mode: 'workspace-write', workspaceRoot: 'D:\\proj' }
    },
  }
  const exec = execWithCwd('D:\\proj')
  const sandbox = resolveSandbox(svc, exec)

  assert.equal(sandbox?.cwd, 'D:\\proj', 'sandbox.cwd 必须是会话工作区 —— 否则沙箱拿部署默认根判越界')
  assert.equal((sandbox?.policy as { workspaceRoot?: string })?.workspaceRoot, 'D:\\proj')
  // 必须把 session 传给它（否则它 resolve 出的是部署默认根）
  assert.deepEqual(resolved, [{ session: exec.agent.session }])
})

test('S16 resolveSandbox：服务缺失 ⇒ undefined（standalone，fsp 回退 node:fs）', () => {
  assert.equal(resolveSandbox(undefined, execWithCwd('D:\\x')), undefined)
  assert.equal(resolveSandbox({}, execWithCwd('D:\\x')), undefined, '没有 resolve 方法也算缺失')
})

test('S16 resolveSandbox：policy 没给 workspaceRoot ⇒ 回退会话 cwd（不交白卷）', () => {
  const svc = { resolve: () => ({ mode: 'workspace-write' }) }
  const sandbox = resolveSandbox(svc, execWithCwd('D:\\fallback'))
  assert.equal(sandbox?.cwd, 'D:\\fallback')
})

test('S16 sanitizeDataRootDir：非法值回退默认，合法值保留', () => {
  assert.equal(sanitizeDataRootDir('.sanji'), '.sanji')
  assert.equal(sanitizeDataRootDir('.myroot'), '.myroot')
  assert.equal(sanitizeDataRootDir(''), DATA_ROOT_DIR)
  assert.equal(sanitizeDataRootDir(undefined), DATA_ROOT_DIR)
  assert.equal(sanitizeDataRootDir('.'), DATA_ROOT_DIR)
  assert.equal(sanitizeDataRootDir('..'), DATA_ROOT_DIR)
  assert.equal(sanitizeDataRootDir('a/b'), DATA_ROOT_DIR, '含分隔符 ⇒ 拒绝（否则数据根会跑出工作区）')
  assert.equal(sanitizeDataRootDir('a\\b'), DATA_ROOT_DIR)
})

test('S16 ⭐⭐ 判据必须是引擎的 DATA_ROOT_DIR_RE —— 逐输入与正则对齐（回归防线）', () => {
  // 这条测试穷举分歧样本，每个都拿引擎正则当基准逐一对齐
  // 若只测上面那 8 个值（它们恰好是两份规则结论相同的输入），实现里丢掉引擎正则、另写一条只拒空/点/分隔符的规则，8 条断言全绿
  const mustReject = [
    'C:',        // 真会坏：数据根 = <cwd>/C: ⇒ mkdir ENOENT（: 是 NTFS 数据流分隔符）
    'a:b',       // 同一类
    'C:\\x',     // 盘符 + 分隔符
    '...',       // 正则拒（不是合法目录名语义）
    ' ',         // 空白
    'a b',       // 含空格
    '数据',       // 非 ASCII（正则只收 [A-Za-z0-9._-]）
    '../x',      // 穿越
    'a/../b',    // 穿越
  ]
  for (const v of mustReject) {
    assert.equal(DATA_ROOT_DIR_RE.test(v), false, `前提：正则本就该拒 ${JSON.stringify(v)}`)
    assert.equal(
      sanitizeDataRootDir(v),
      DATA_ROOT_DIR,
      `${JSON.stringify(v)} 必须回退 —— 放行会让数据根变成非法目录名`,
    )
  }

  // 反向：正则收的必须原样保留（防"一律回退"这种把测试骗过的实现）
  const mustKeep = ['.sanji', '.myroot', 'sanji', 'a.b', '_x', '-x', 'x-', 'sanji2', 'a..b']
  for (const v of mustKeep) {
    assert.equal(DATA_ROOT_DIR_RE.test(v), true, `前提：正则本就该收 ${JSON.stringify(v)}`)
    assert.equal(sanitizeDataRootDir(v), v, `${JSON.stringify(v)} 是合法值，不该被回退`)
  }
})

test('S16 ⭐ runEngine：数据根 = <会话 cwd>/<dataRootDir>（真落盘验证）', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-er-'))
  try {
    let seenRoot: string | undefined
    await runEngine({}, execWithCwd(cwd), '.sanji', async () => {
      const { ctxDataRoot } = await import('@sanji/core')
      seenRoot = ctxDataRoot()
    })
    assert.equal(seenRoot, path.join(cwd, '.sanji'), '数据根必须拼在会话工作区下')
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true })
  }
})

test('S16 runEngine：非法 dataRootDir ⇒ 回退默认（不放任它跑出工作区）', async () => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-er2-'))
  try {
    let seenRoot: string | undefined
    await runEngine({}, execWithCwd(cwd), '../evil', async () => {
      const { ctxDataRoot } = await import('@sanji/core')
      seenRoot = ctxDataRoot()
    })
    assert.equal(seenRoot, path.join(cwd, DATA_ROOT_DIR))
  } finally {
    fs.rmSync(cwd, { recursive: true, force: true })
  }
})

test('S16 formatSanjiError：SanjiError 渲染成两行；非 SanjiError 就地渲染（不抛）', () => {
  const rendered = formatSanjiError(new SanjiError('CONFLICT', '实体已了结', '先 mark active'))
  assert.equal(rendered, '[sanji:CONFLICT] 实体已了结\n提示：先 mark active')
  assert.equal(formatSanjiError(new SanjiError('IO', '没 hint')), '[sanji:IO] 没 hint')

  // W-2：非 SanjiError 渲染成内部错误文本（原始信息保留），不抛
  const internal = formatSanjiError(new TypeError('host fs exploded'))
  assert.match(internal, /内部错误/)
  assert.match(internal, /TypeError: host fs exploded/, '原始信息必须保留')
  assert.doesNotMatch(internal, /\[sanji:(USAGE|CONFLICT)\]/, '不该伪装成业务错误')
})

test('S16 ⭐ formatSanjiError 是【单一正本】：preset 从 core 转发，不自己写一份', async () => {
  // core 与 preset 各写一份 formatSanjiError 会让文案漂移
  const core = await import('@sanji/core')
  assert.equal(formatSanjiError, core.formatSanjiError, 'preset 的应是 core 那一个（同一引用）')
})
