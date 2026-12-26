// tests/context.test.ts — S2 验证：ALS 隔离 / 三个读取器 / 不在上下文里返回 undefined
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  runInContext,
  ctxDataRoot,
  ctxFS,
  ctxSandbox,
} from '../src/infra/context.ts'
import type { FsLike, SandboxLike } from '../src/infra/context.ts'

// 最小 fake fs：只为证明「fs 对象被按调用隔离地传进去」。
function fakeFs(tag: string): FsLike {
  return {
    async resolve(p: string) { return tag + ':' + p },
    async stat() { return undefined },
    async readText() { return tag },
    async writeText() { return undefined },
    async listDir() { return [] },
    contains(parent, child) { return String(child).startsWith(String(parent) + '/') },
  }
}

test('S2 上下文外：三个读取器全是 undefined（不读环境变量）', () => {
  assert.equal(ctxDataRoot(), undefined)
  assert.equal(ctxFS(), undefined)
  assert.equal(ctxSandbox(), undefined)
})

test('S2 上下文内：三个读取器拿到注入的值', () => {
  const fs = fakeFs('A')
  const sandbox: SandboxLike = { cwd: 'D:\\proj', policy: { mode: 'workspace-write' } }
  runInContext('D:\\proj\\.sanji', fs, sandbox, () => {
    assert.equal(ctxDataRoot(), 'D:\\proj\\.sanji')
    assert.equal(ctxFS(), fs)
    assert.equal(ctxSandbox(), sandbox)
  })
})

test('S2 sandbox 可省略（standalone）：fs 在、sandbox 为 undefined', () => {
  const fs = fakeFs('B')
  runInContext('/root', fs, undefined, () => {
    assert.equal(ctxDataRoot(), '/root')
    assert.equal(ctxFS(), fs)
    assert.equal(ctxSandbox(), undefined)
  })
})

test('S2 fs 可省略（纯 node:fs 回退场景）', () => {
  runInContext('/root', undefined, undefined, () => {
    assert.equal(ctxFS(), undefined)
    assert.equal(ctxDataRoot(), '/root')
  })
})

test('S2 ⭐ 并发隔离：两个上下文各读各的根（ALS 的核心价值）', async () => {
  const seen: string[] = []
  const task = (root: string, fs: FsLike, delayMs: number) =>
    runInContext(root, fs, undefined, async () => {
      const before = ctxDataRoot()
      // 让出事件循环 —— 若用模块级全局，这里就会串味
      await new Promise((r) => setTimeout(r, delayMs))
      const after = ctxDataRoot()
      const viaFs = await ctxFS()!.readText('probe')
      seen.push(`${before}|${after}|${viaFs}`)
    })

  const fs1 = fakeFs('ONE')
  const fs2 = fakeFs('TWO')
  await Promise.all([task('/r1', fs1, 20), task('/r2', fs2, 1)])

  assert.equal(seen.length, 2)
  // 每个任务前后读到的根必须一致，且 fs 也是自己那个
  assert.ok(seen.includes('/r1|/r1|ONE'), 'r1 上下文串味了：' + seen.join(' , '))
  assert.ok(seen.includes('/r2|/r2|TWO'), 'r2 上下文串味了：' + seen.join(' , '))
})

test('S2 返回 fn 的返回值，且支持 async fn', async () => {
  assert.equal(runInContext('/r', undefined, undefined, () => 42), 42)
  const v = await runInContext('/r', undefined, undefined, async () => 'later')
  assert.equal(v, 'later')
})

test('S2 上下文不泄漏：fn 跑完后外面仍是 undefined', () => {
  runInContext('/r', fakeFs('X'), undefined, () => {
    assert.equal(ctxDataRoot(), '/r')
  })
  assert.equal(ctxDataRoot(), undefined)
})

test('S2 嵌套时内层覆盖外层，退出内层恢复外层', () => {
  runInContext('/outer', undefined, undefined, () => {
    assert.equal(ctxDataRoot(), '/outer')
    runInContext('/inner', undefined, undefined, () => {
      assert.equal(ctxDataRoot(), '/inner')
    })
    assert.equal(ctxDataRoot(), '/outer')
  })
})
