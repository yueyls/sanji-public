// tests/cjk-paths.test.ts — 含中文的路径：删除不能崩、不能静默失败
//
// `fs.rmSync(p, { recursive: true })` 在 Windows 上遇到含中文的路径会让进程崩溃
// （退出码 `-1073740791` = `0xC0000409`，stack buffer overrun），或静默不删
// sanji 的目录名是 `<name>--<id>`，`name` 是人读的实体名，天然含中文，这是主路径不是边角情形
// ⇒ `fsp.remove` 不用 `rmSync`，改成递归 `unlinkSync` 文件 + 自底向上 `rmdirSync` 目录
// 崩溃是进程级的，测试框架来不及报告，所以这里逐项断言"删掉了"而不是"没抛错"
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInContext } from '../src/infra/context.ts'
import * as fsp from '../src/infra/fsp.ts'
import { initCmd } from '../src/app/init.ts'

async function withRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-cjk-'))
  try {
    return await runInContext(root, undefined, undefined, () => fn(root))
  } finally {
    // 根目录下有中文实体目录，删根也要走同样的安全递归，不能用 rmSync
    safeRm(root)
  }
}

/** 安全递归删除（与 fsp.remove 同款思路，供测试脚手架用）。 */
function safeRm(dir: string): void {
  let entries: fs.Dirent[]
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const full = path.join(dir, e.name)
    if (e.isDirectory() && !e.isSymbolicLink()) safeRm(full)
    else fs.unlinkSync(full)
  }
  fs.rmdirSync(dir)
}

test('中文路径 ⭐⭐ 删【目录】不崩、且真的删掉（不用 rmSync）', async () => {
  await withRoot(async (root) => {
    const dir = path.join(root, '丙--20261010-2', 'notes', '更深一层')
    fs.mkdirSync(dir, { recursive: true })
    fs.writeFileSync(path.join(dir, 'entity.yaml'), 'id: x\n')
    const target = path.join(root, '丙--20261010-2')

    assert.equal(fs.existsSync(target), true)
    await fsp.remove(target) // 若用 rmSync 删中文路径，这一步会让进程崩掉
    assert.equal(fs.existsSync(target), false, 'delete 后目录必须真的不在了（不能静默失败）')
  })
})

test('中文路径 ⭐⭐ 删【单个文件】（.reserve-<id> 的形状）', async () => {
  await withRoot(async (root) => {
    const dir = path.join(root, '示例商城-库存重构--20261010-3')
    fs.mkdirSync(dir, { recursive: true })
    const reserve = path.join(dir, '.reserve-20261010-4')
    fs.writeFileSync(reserve, '1234')

    await fsp.remove(reserve)
    assert.equal(fs.existsSync(reserve), false, '预留文件必须真的被删掉')
    assert.equal(fs.existsSync(dir), true, '不该顺手删掉父目录')
  })
})

test('中文路径 ⭐⭐ 端到端：中文实体名的 init 全流程不崩', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: '示例商城-库存重构' })
    const b = await initCmd({ name: '配置治理-第二阶段' })
    assert.notEqual(a.entity.id, b.entity.id)
    assert.equal(fs.existsSync(path.join(a.dir, 'entity.yaml')), true)
    // 新短目录：目录名就是 id，不再携带中文实体名
    assert.equal(path.basename(a.dir), a.entity.id)
    // 计数器方案不建预留：当天目录里不该有 `.reserve-*`
    const day = path.dirname(a.dir)
    const leaked = fs.readdirSync(day).filter((n) => n.startsWith('.reserve-'))
    assert.deepEqual(leaked, [], '中文路径下预留残留了：' + leaked.join(', '))
  })
})

test('中文路径 ⭐ 并发 init（中文名）不崩、不撞 id、不留预留', async () => {
  await withRoot(async () => {
    const N = 8
    const rs = await Promise.all(Array.from({ length: N }, (_, i) => initCmd({ name: '中文并发' + i })))
    assert.equal(new Set(rs.map((r) => r.entity.id)).size, N)
    const day = path.dirname(rs[0].dir)
    assert.deepEqual(
      fs.readdirSync(day).filter((n) => n.startsWith('.reserve-')),
      [],
      '并发中文名下预留残留',
    )
  })
})

test('中文路径 ⭐ remove 对不存在的东西是幂等的（不抛）', async () => {
  await withRoot(async (root) => {
    await fsp.remove(path.join(root, '根本没有这个目录--20261010-9'))
    await fsp.remove(path.join(root, '不存在的文件.md'))
    // 没抛就是通过
    assert.equal(true, true)
  })
})

test('中文路径 ⭐⭐ remove 能删【嵌套较深 + 中文子目录】的树', async () => {
  await withRoot(async (root) => {
    const top = path.join(root, '示例商城--20261010-5')
    const deep = path.join(top, '调研', '第一轮', '附录')
    fs.mkdirSync(deep, { recursive: true })
    fs.writeFileSync(path.join(deep, '找找看.md'), '# 中文内容\n')
    fs.writeFileSync(path.join(top, 'README.md'), 'hi\n')

    await fsp.remove(top)
    assert.equal(fs.existsSync(top), false, '深层中文树必须整棵删掉')
    assert.equal(fs.existsSync(deep), false)
  })
})
