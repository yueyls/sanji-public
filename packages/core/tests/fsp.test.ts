// tests/fsp.test.ts — S3 验证：写读往返 / 独占创建 / 空文件语义 / 父目录自动建 / 沙箱归一化
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInContext } from '../src/infra/context.ts'
import { makeFakeFs, FakeSandboxDeniedError } from './helpers/fake-fs.ts'
import * as fsp from '../src/infra/fsp.ts'
import { isSanjiError } from '../src/infra/errors.ts'

// 统一在一个临时 dataRoot 里跑（node:fs 回退路径用）
// 必须支持 async：同步版会在 async 体跑完之前就删掉目录（见 yaml.test.ts tmp 的同一约束）
async function withTmp<T>(fn: (root: string) => T | Promise<T>): Promise<T> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-fsp-'))
  try {
    return await fn(root)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

test('S3 写读往返（fake fs）', async () => {
  const fake = makeFakeFs()
  await runInContext('/root', fake, undefined, async () => {
    await fsp.writeText('/root/a.txt', 'hello')
    assert.equal(await fsp.readText('/root/a.txt'), 'hello')
    assert.equal(await fsp.exists('/root/a.txt'), true)
    assert.equal(await fsp.isFile('/root/a.txt'), true)
  })
})

test('S3 stat 的 version 原样透传（不 String() 化）—— CAS 的必要条件', async () => {
  const fake = makeFakeFs()
  const opaque = { weird: 'object-token' } // 故意用非字符串，证明没被 String() 化
  fake.seed('/root/e.yaml', 'x', opaque as unknown as string)
  await runInContext('/root', fake, undefined, async () => {
    const info = await fsp.stat('/root/e.yaml')
    assert.equal(info?.version, opaque, 'version 被改写了 ⇒ CAS 会永远失败或误判无冲突')
  })
})

test('S3 stat 不存在 = undefined；exists=false', async () => {
  const fake = makeFakeFs()
  await runInContext('/root', fake, undefined, async () => {
    assert.equal(await fsp.stat('/root/nope'), undefined)
    assert.equal(await fsp.exists('/root/nope'), false)
    assert.equal(await fsp.isFile('/root/nope'), false)
    assert.equal(await fsp.isDir('/root/nope'), false)
  })
})

test('S3 独占创建：第一次 written，第二次 exists', async () => {
  const fake = makeFakeFs()
  await runInContext('/root', fake, undefined, async () => {
    assert.equal(await fsp.writeTextExclusive('/root/e.yaml', 'first'), 'written')
    assert.equal(await fsp.writeTextExclusive('/root/e.yaml', 'second'), 'exists')
  })
})

test('S3 ⭐ 独占创建失败时【一个字节都没写】', async () => {
  const fake = makeFakeFs()
  await runInContext('/root', fake, undefined, async () => {
    await fsp.writeTextExclusive('/root/e.yaml', 'original')
    const r = await fsp.writeTextExclusive('/root/e.yaml', 'MUST-NOT-LAND')
    assert.equal(r, 'exists')
    assert.equal(await fsp.readText('/root/e.yaml'), 'original', '第二个写入者污染了文件')
  })
})

test('S3 ⭐ 独占创建保留零字节文件', async () => {
  const fake = makeFakeFs()
  fake.seed('/root/e.yaml', '') // 0 字节占位
  await runInContext('/root', fake, undefined, async () => {
    assert.equal(await fsp.writeTextExclusive('/root/e.yaml', 'now-real'), 'exists')
    assert.equal(await fsp.readText('/root/e.yaml'), '')
  })
})

test('S3 沙箱拒绝归一化成 SanjiError(IO) 并带 hint', async () => {
  const fake = makeFakeFs({
    beforeWrite: () => new FakeSandboxDeniedError('EPERM: 越界'),
  })
  await runInContext('/root', fake, undefined, async () => {
    await assert.rejects(
      () => fsp.writeText('/root/x.txt', 'y'),
      (e: unknown) => {
        assert.ok(isSanjiError(e), '没归一化成 SanjiError')
        assert.equal((e as { code: string }).code, 'IO')
        assert.match((e as { hint: string }).hint, /沙箱/)
        return true
      },
    )
  })
})

test('S3 ⭐ 沙箱拒绝不被 writeTextExclusive 当成"被占位"吞掉', async () => {
  // 目标不存在 + 沙箱拒绝 ⇒ 必须抛，而不是返回 'exists'
  const fake = makeFakeFs({ beforeWrite: () => new FakeSandboxDeniedError('EPERM') })
  await runInContext('/root', fake, undefined, async () => {
    await assert.rejects(
      () => fsp.writeTextExclusive('/root/x.txt', 'y'),
      (e: unknown) => isSanjiError(e) && (e as { code: string }).code === 'IO',
    )
  })
})

test('S3 replaceIfVersion：版本对 ⇒ 写成功；版本旧 ⇒ 抛（fake 的宿主语义）', async () => {
  const fake = makeFakeFs()
  await runInContext('/root', fake, undefined, async () => {
    await fsp.writeText('/root/e.yaml', 'v1')
    const info = await fsp.stat('/root/e.yaml')
    await fsp.writeText('/root/e.yaml', 'v2', { kind: 'replaceIfVersion', version: info!.version })
    assert.equal(await fsp.readText('/root/e.yaml'), 'v2')
    // 用旧 version 再写 ⇒ 版本不符，必须失败
    await assert.rejects(
      () => fsp.writeText('/root/e.yaml', 'v3', { kind: 'replaceIfVersion', version: info!.version }),
      /版本不符/,
    )
    assert.equal(await fsp.readText('/root/e.yaml'), 'v2', '过期写入竟然生效了')
  })
})

test('S3 readDirEntries / readDirNames：列一层 + 不存在 = []', async () => {
  const fake = makeFakeFs()
  await runInContext('/root', fake, undefined, async () => {
    await fsp.writeText('/root/d/a.txt', '1')
    await fsp.writeText('/root/d/b.txt', '2')
    await fsp.writeText('/root/d/sub/c.txt', '3')
    const names = (await fsp.readDirNames('/root/d')).sort()
    assert.deepEqual(names, ['a.txt', 'b.txt', 'sub'])
    const entries = await fsp.readDirEntries('/root/d')
    assert.equal(entries.find((e) => e.name === 'a.txt')?.isFile, true)
    assert.equal(entries.find((e) => e.name === 'sub')?.isDir, true)
    assert.deepEqual(await fsp.readDirNames('/root/nothing'), [])
  })
})

test('S3 readText 的 maxBytes 只取前 N 字节', async () => {
  const fake = makeFakeFs()
  await runInContext('/root', fake, undefined, async () => {
    await fsp.writeText('/root/a.txt', 'abcdefgh')
    assert.equal(await fsp.readText('/root/a.txt', 3), 'abc')
  })
})

// node:fs 回退路径（无 ctx.fs）

test('S3 node:fs 回退：写读往返 + 自动建父目录', async () => {
  await withTmp(async (root) => {
    const target = path.join(root, 'deep', 'nested', 'a.txt')
    await runInContext(root, undefined, undefined, async () => {
      await fsp.writeText(target, 'hi') // 父目录不存在，必须自动建
      assert.equal(await fsp.readText(target), 'hi')
      assert.equal(await fsp.isFile(target), true)
    })
  })
})

test('S3 node:fs 回退：独占创建的原子性（open wx ⇒ EEXIST）', async () => {
  await withTmp(async (root) => {
    const target = path.join(root, 'e.yaml')
    await runInContext(root, undefined, undefined, async () => {
      assert.equal(await fsp.writeTextExclusive(target, 'first'), 'written')
      assert.equal(await fsp.writeTextExclusive(target, 'second'), 'exists')
      assert.equal(await fsp.readText(target), 'first')
      // 没有留下临时文件
      const leftovers = fs.readdirSync(root).filter((n) => n.endsWith('.tmp'))
      assert.deepEqual(leftovers, [], '原子写留下了临时文件')
    })
  })
})

test('S3 node:fs 回退：独占创建保留零字节文件', async () => {
  await withTmp(async (root) => {
    const target = path.join(root, 'e.yaml')
    fs.writeFileSync(target, '', 'utf-8')
    await runInContext(root, undefined, undefined, async () => {
      assert.equal(await fsp.writeTextExclusive(target, 'real'), 'exists')
      assert.equal(await fsp.readText(target), '')
    })
  })
})

test('S3 node:fs 回退：中文路径 + 双横线目录名可用', async () => {
  await withTmp(async (root) => {
    const dir = path.join(root, '2026-09', '22', '示例商城-库存重构--20260922-005')
    const target = path.join(dir, 'entity.yaml')
    await runInContext(root, undefined, undefined, async () => {
      await fsp.writeText(target, 'id: x')
      assert.equal(await fsp.readText(target), 'id: x')
      assert.deepEqual(await fsp.readDirNames(dir), ['entity.yaml'])
    })
  })
})

test('S3 node:fs 回退：replaceIfVersion 版本不符时拒绝', async () => {
  await withTmp(async (root) => {
    const target = path.join(root, 'e.yaml')
    await runInContext(root, undefined, undefined, async () => {
      await fsp.writeText(target, 'v1')
      const info = await fsp.stat(target)
      await fsp.writeText(target, 'v2', { kind: 'replaceIfVersion', version: info!.version })
      await assert.rejects(
        () => fsp.writeText(target, 'v3', { kind: 'replaceIfVersion', version: info!.version }),
        (e: unknown) => isSanjiError(e) && (e as { code: string }).code === 'CONFLICT',
      )
      assert.equal(await fsp.readText(target), 'v2')
    })
  })
})

// contains / canonical containment（2026-11 新增）

test('CONTAIN containsPath：宿主缺 contains ⇒ 明确失败，不绕过（不按字符串比较）', async () => {
  const fake = makeFakeFs()
  // 故意去掉 contains，模拟旧 mock / 旧宿主
  delete (fake as { contains?: unknown }).contains
  await runInContext('/root', fake, undefined, async () => {
    await assert.rejects(
      () => fsp.containsPath('/root/a', '/root/a/b'),
      (e: unknown) => isSanjiError(e) && (e as { code: string }).code === 'IO',
      '需要安全校验时缺 contains 必须明确失败',
    )
  })
})

test('CONTAIN containsPath：宿主 contains 决定结果（不透明目标）', async () => {
  const fake = makeFakeFs()
  await runInContext('/root', fake, undefined, async () => {
    assert.equal(await fsp.containsPath('/root/a', '/root/a/b'), true)
    assert.equal(await fsp.containsPath('/root/a', '/root/ab'), false, '前缀相似但不是子目录')
    assert.equal(await fsp.containsPath('/root/a', '/root/a'), false, '自身不算严格包含')
  })
})

test('CONTAIN 宿主返回不透明对象时保持目标身份，不强转成字符串', async () => {
  const fake = makeFakeFs()
  const parent = Object.freeze({ kind: 'parent' })
  const child = Object.freeze({ kind: 'child' })
  fake.resolve = async (p) => p === '/root/a' ? parent : child
  fake.contains = (p, c) => {
    assert.equal(p, parent, 'The exact parent target must be forwarded')
    assert.equal(c, child, 'The exact child target must be forwarded')
    return true
  }
  await runInContext('/root', fake, undefined, async () => {
    assert.equal(await fsp.containsPath('/root/a', '/root/a/b'), true)
  })
})

test('CONTAIN 断链不能被当作实体内的待写入路径', async (t) => {
  await withTmp(async (root) => {
    const inside = path.join(root, 'inside')
    fs.mkdirSync(inside)
    const link = path.join(inside, 'link')
    try {
      fs.symlinkSync(path.join(root, 'missing-outside'), link, process.platform === 'win32' ? 'junction' : 'dir')
    } catch (error) {
      if (['EPERM', 'ENOSYS', 'ENOTSUP'].includes((error as NodeJS.ErrnoException).code ?? '')) {
        t.skip('The environment does not support creating symbolic links')
        return
      }
      throw error
    }
    await runInContext(root, undefined, undefined, async () => {
      await assert.rejects(
        () => fsp.containsPath(inside, path.join(link, 'future.md')),
        (error: unknown) => isSanjiError(error) && error.code === 'IO',
        'A dangling link has unresolved identity and must not pass as a missing regular path',
      )
    })
  })
})

test('CONTAIN standalone：未存在文件解析最近存在祖先，中间符号链接逃逸被拒', async (t) => {
  await withTmp(async (root) => {
    const inside = path.join(root, 'inside')
    const outside = path.join(root, 'outside')
    fs.mkdirSync(inside, { recursive: true })
    fs.mkdirSync(outside, { recursive: true })
    try {
      fs.symlinkSync(outside, path.join(inside, 'link'), 'dir')
    } catch (error) {
      if (['EPERM', 'ENOSYS', 'ENOTSUP'].includes((error as NodeJS.ErrnoException).code ?? '')) {
        t.skip('The environment does not support creating symbolic links')
        return
      }
      throw error
    }
    await runInContext(root, undefined, undefined, async () => {
      // 已存在：真实普通文件在内部
      fs.writeFileSync(path.join(inside, 'a.md'), 'x')
      assert.equal(await fsp.containsPath(inside, path.join(inside, 'a.md')), true)
      // 未存在：最近存在祖先是 inside ⇒ 仍在内
      assert.equal(await fsp.containsPath(inside, path.join(inside, 'not-yet.md')), true)
      // 逃逸：lexically 看似在内，realpath 之后在外
      assert.equal(await fsp.containsPath(inside, path.join(inside, '..', 'outside', 'x.md')), false)
      assert.equal(
        await fsp.containsPath(inside, path.join(inside, 'link', 'x.md')),
        false,
        'A symbolic link to an outside directory must fail containment',
      )
    })
  })
})
