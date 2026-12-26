// tests/cas.test.ts — S7 验证：重试 / 领域拒绝不重试 / 错误分类 / 独占创建 / fn 被重跑
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { runInContext } from '../src/infra/context.ts'
import { makeFakeFs, FakeStaleVersionError, FakeSandboxDeniedError } from './helpers/fake-fs.ts'
import { updateEntity, isStaleVersionError, DEFAULT_CAS_RETRIES } from '../src/infra/cas.ts'
import { SanjiError, isSanjiError } from '../src/infra/errors.ts'

const ROOT = '/data/.sanji'
const F = ROOT + '/2026-09/22/e--20260922-001/entity.yaml'

function seed(fake: ReturnType<typeof makeFakeFs>) {
  fake.seed(F, 'id: 20260922-001\nname: e\nstatus: active\n')
}

test('CAS 冲突后重读到另一实体时拒绝重跑回调', async () => {
  const other = 'id: 20260922-002\nname: other\nstatus: active\n'
  const fake = makeFakeFs({
    beforeWrite: (_p, attempt) => {
      if (attempt !== 1) return
      fake.seed(F, other)
      return new FakeStaleVersionError('已替换')
    },
  })
  seed(fake)
  await runInContext(ROOT, fake, undefined, async () => {
    let calls = 0
    await assert.rejects(updateEntity(F, () => calls++, { id: '20260922-001' }), /20260922-002.*与目录名不一致/)
    assert.equal(calls, 1)
    assert.equal(fake.files.get(F)?.content, other)
    assert.equal(fake.writeAttempts.length, 1)
  })
})

test('S7 无冲突：fn 跑 1 次，写回生效', async () => {
  const fake = makeFakeFs()
  seed(fake)
  await runInContext(ROOT, fake, undefined, async () => {
    let calls = 0
    const r = await updateEntity(F, (e) => {
      calls++
      e.status = 'closed'
      return 'ok'
    })
    assert.equal(r, 'ok')
    assert.equal(calls, 1)
    assert.match(fake.files.get(F)!.content, /status: closed/)
  })
})

test('S7 ⭐ 版本冲突一次后成功：fn 跑 2 次（重读重试是正常路径）', async () => {
  const fake = makeFakeFs({
    beforeWrite: (_p, attempt, intent) => {
      // 第一次写时，模拟"别人抢先改了版本"
      if (attempt === 1 && intent?.kind === 'replaceIfVersion') {
        fake.files.get(F)!.version = 'moved-by-someone-else'
        return new FakeStaleVersionError('版本不符')
      }
      return undefined
    },
  })
  seed(fake)
  await runInContext(ROOT, fake, undefined, async () => {
    let calls = 0
    await updateEntity(F, (e) => {
      calls++
      e.status = 'closed'
    })
    assert.equal(calls, 2, '冲突后应重读重试 ⇒ fn 跑 2 次')
    assert.match(fake.files.get(F)!.content, /status: closed/)
  })
})

test('S7 ⭐⭐ 领域拒绝：fn 抛 SanjiError ⇒ 【只跑 1 次】，不重试', async () => {
  const fake = makeFakeFs()
  seed(fake)
  await runInContext(ROOT, fake, undefined, async () => {
    let calls = 0
    await assert.rejects(
      () =>
        updateEntity(F, () => {
          calls++
          throw new SanjiError('CONFLICT', '下游已了结，拒绝写', '先 sanji_mark active')
        }),
      (e: unknown) => {
        assert.ok(isSanjiError(e), '领域拒绝必须原样透传')
        assert.equal((e as { code: string }).code, 'CONFLICT')
        assert.match((e as { message: string }).message, /下游已了结/, '报的必须是真实原因，不能变成"并发冲突"')
        return true
      },
    )
    assert.equal(calls, 1, '领域拒绝【绝不能】重试 —— 重试一万次也是同样结论')
  })
})

test('S7 ⭐ 沙箱拒绝 ⇒ 立即抛，不当成冲突重试（否则报假原因）', async () => {
  const fake = makeFakeFs({ beforeWrite: () => new FakeSandboxDeniedError('EPERM') })
  seed(fake)
  await runInContext(ROOT, fake, undefined, async () => {
    let calls = 0
    await assert.rejects(
      () => updateEntity(F, () => { calls++; return 1 }),
      (e: unknown) => isSanjiError(e) && (e as { code: string }).code === 'IO',
    )
    assert.equal(calls, 1, 'IO/沙箱错误必须立即抛，不能重试')
  })
})

test('S7 冲突到上限 ⇒ CONFLICT + hint 说清怎么修', async () => {
  const fake = makeFakeFs({
    beforeWrite: (_p, _a, intent) =>
      intent?.kind === 'replaceIfVersion' ? new FakeStaleVersionError('永远冲突') : undefined,
  })
  seed(fake)
  await runInContext(ROOT, fake, undefined, async () => {
    let calls = 0
    await assert.rejects(
      () => updateEntity(F, (e) => { calls++; return e }, { retries: 3 }),
      (e: unknown) => {
        assert.ok(isSanjiError(e))
        assert.equal((e as { code: string }).code, 'CONFLICT')
        assert.match((e as { hint: string }).hint, /重试|别的会话/, 'hint 必须给出"怎么修"')
        return true
      },
    )
    assert.equal(calls, 3, '重试次数应等于 retries')
  })
})

test('S7 默认重试次数 = 5', async () => {
  assert.equal(DEFAULT_CAS_RETRIES, 5)
})

test('S7 账本不存在 ⇒ NOT_FOUND（不静默返回）', async () => {
  const fake = makeFakeFs()
  await runInContext(ROOT, fake, undefined, async () => {
    await assert.rejects(
      () => updateEntity(F, () => 1),
      (e: unknown) => isSanjiError(e) && (e as { code: string }).code === 'NOT_FOUND',
    )
  })
})

test('S7 ⭐ createIfAbsent 撞已存在 ⇒ 认出它是"可重试"的码', () => {
  // 宿主对 createIfAbsent 用 FS_NOT_OBSERVED，对 replaceIfVersion 用 FS_STALE_VERSION
  assert.equal(isStaleVersionError({ code: 'FS_STALE_VERSION' }), true)
  assert.equal(isStaleVersionError({ code: 'FS_NOT_OBSERVED' }), true, '只认 STALE 会把"被抢先创建"漏判成真错误')
  assert.equal(isStaleVersionError({ code: 'FS_SANDBOX_DENIED' }), false)
  assert.equal(isStaleVersionError(new Error('x')), false)
  assert.equal(isStaleVersionError(undefined), false)
})

test('S7 ⭐ fn 被重跑 ⇒ 它绝不能有副作用（用计数证明会被调用多次）', async () => {
  const fake = makeFakeFs({
    beforeWrite: (_p, attempt, intent) =>
      attempt <= 2 && intent?.kind === 'replaceIfVersion' ? new FakeStaleVersionError('冲突') : undefined,
  })
  seed(fake)
  await runInContext(ROOT, fake, undefined, async () => {
    const sideEffects: string[] = []
    await updateEntity(F, () => {
      sideEffects.push('我写了一次文件') // 若 fn 有副作用，重跑时会执行多次
    })
    assert.equal(sideEffects.length, 3, 'fn 确实被重跑了 ⇒ 有副作用就会被执行多次（所以纪律是"fn 必须纯"）')
  })
})
