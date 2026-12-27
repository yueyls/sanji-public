import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import os from 'node:os'
import fs from 'node:fs'
import {
  workspaceOf,
  engineCtxFrom,
  resolveSandbox,
  sanitizeDataRootDir,
  runEngine,
  formatSanjiError,
} from '../lib/engine-runner.ts'
import { makeLocalFs } from './helpers/local-fs.ts'
import { SanjiError, DATA_ROOT_DIR, DATA_ROOT_DIR_RE } from '@sanji/core'

const exec = { agent: { session: { header: { cwd: 'D:\\original' } } } }
const hostAt = (cwd: unknown) => ({
  workingDirectory: { get: () => cwd, host: () => undefined },
  get: (name: string) => name === 'fs' ? makeLocalFs() : undefined,
})

test('工作目录取自 DSH 服务，拒绝缺失、相对路径和未指定盘符的 Windows 路径', () => {
  const cwd = process.cwd()
  assert.equal(workspaceOf(hostAt(cwd), exec), cwd)
  assert.throws(() => workspaceOf(hostAt(cwd), {}), /会话或工作目录服务不可用/)
  for (const path of [undefined, 123, '', 'relative', 'D:drive-relative', cwd + '\0bad', ...(process.platform === 'win32' ? ['\\rooted', '/rooted'] : [])]) {
    assert.throws(() => workspaceOf(hostAt(path), exec), /无法解析/)
  }
  if (process.platform === 'win32') {
    for (const path of ['D:\\项目 A', 'E:/项目 B', '\\\\host\\share\\checkout']) {
      assert.equal(workspaceOf(hostAt(path), exec), path)
    }
  }
})

test('部署默认目录仅在会话投影明确记录该路径时可用', () => {
  const cwd = process.cwd()
  const workingDirectory = { ...hostAt(cwd).workingDirectory, defaultDirectory: cwd }
  let directory: string | null = null
  const ctx = { workingDirectory, get: () => ({ getProjections: () => ({ values: { workingDirectory: directory } }) }) }
  assert.throws(() => workspaceOf(ctx, exec), /尚未记录/)
  directory = cwd
  assert.equal(workspaceOf(ctx, exec), cwd)
})

test('sandbox 使用有效工作目录，保留宿主策略及父工具令牌', () => {
  const policy = { mode: 'workspace-write', workspaceRoot: 'D:\\authorization-root' }
  const svc = { resolve(request: unknown) {
    assert.deepEqual(request, { session: exec.agent.session, parent: 'parent' })
    return policy
  } }
  const cwd = 'D:\\checkout-B'
  assert.deepEqual(resolveSandbox(svc, { ...exec, parent: { token: 'parent' } }, cwd), { cwd, policy })
  assert.equal(resolveSandbox(undefined, exec, cwd).cwd, cwd)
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
    await runEngine(await engineCtxFrom(hostAt(cwd), exec, '.sanji'), async () => {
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
    await runEngine(await engineCtxFrom(hostAt(cwd), exec, '../evil'), async () => {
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
