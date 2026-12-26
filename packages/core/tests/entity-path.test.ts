// tests/entity-path.test.ts — W-1 回归：手改 yaml 的 name 不能让工具说"账本不存在"
//
// 若 `mark` / `note` 用 `entityFile(id, entity.name)`，而 `entity.name` 读自 yaml、可能被手改，
// 会拼出不存在的路径并报 `NOT_FOUND`，而 `status` 走 scan 用目录名仍正常 ⇒ 同一实体两个工具互相矛盾
//
// 读路径一律以目录名为准，不信 yaml 里的 name（D4）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInContext } from '../src/infra/context.ts'
import { initCmd } from '../src/app/init.ts'
import { markCmd } from '../src/app/mark.ts'
import { statusCmd } from '../src/app/status.ts'
import { noteCmd } from '../src/app/note.ts'
import { loadEntity, entityFilePath } from '../src/domain/entity.ts'

async function withRoot<T>(fn: (root: string) => Promise<T>): Promise<T> {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-ename-'))
  try {
    return await runInContext(root, undefined, undefined, () => fn(root))
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
}

/** 把账本里的 `name:` 改成别的值（目录名与 id 不动）—— 模拟手改。 */
function handEditName(dir: string): void {
  const file = path.join(dir, 'entity.yaml')
  const text = fs.readFileSync(file, 'utf-8')
  fs.writeFileSync(file, text.replace(/^name: .*$/m, 'name: EDITED-BY-HAND'), 'utf-8')
}

test('W-1 ⭐⭐ 手改 yaml 的 name 后，mark 仍能正常改状态（不再误报 NOT_FOUND）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: '原名' })
    handEditName(a.dir)

    const r = await markCmd({ id: a.entity.id, status: 'closed', reason: '验 W-1' })
    assert.equal(r.entity.status, 'closed', 'mark 应正常生效')
    assert.equal(r.previousStatus, 'active')
  })
})

test('W-1 ⭐⭐ 手改 name 后，note 仍能写实际实体目录', async () => {
  await withRoot(async () => {
    const e = await initCmd({ name: '原名' })
    handEditName(e.dir)
    await noteCmd({ id: e.entity.id, kind: 'decision', text: '接手线索' })
    assert.match(fs.readFileSync(path.join(e.dir, 'entity.yaml'), 'utf8'), /接手线索/)
  })
})

test('W-1 ⭐⭐ 手改 name 后，写账本仍能找到目录（以目录名为准，不按 yaml 的 name 重算）', async () => {
  // W-1 要防的是"用 yaml 里的 name 重算路径"；`markCmd` 走 `updateEntity(entityFilePath(entity))`，与写哪个字段无关
  await withRoot(async () => {
    const a = await initCmd({ name: '待开工' })
    handEditName(a.dir)
    await markCmd({ id: a.entity.id, status: 'closed', reason: '手改 name 之后仍要能写' })
    const e = await loadEntity(a.entity.id)
    assert.equal(e?.status, 'closed', '手改 name 之后写账本仍要落到**真实目录**')
  })
})

test('W-1 ⭐ 一致性：手改 name 后，各工具对同一实体的判断不能互相矛盾', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: '一致性' })
    handEditName(a.dir)

    // status 一直正常（它走 scan）
    const st = await statusCmd(a.entity.id)
    assert.equal(st.entity.id, a.entity.id)

    // 若按 yaml 的 name 重算路径，两个写分支都会报 NOT_FOUND；mark 两次同样穿过这两个分支
    const outcomes: string[] = []
    for (const status of ['closed', 'active'] as const) {
      try {
        await markCmd({ id: a.entity.id, status, reason: 'x' })
        outcomes.push('mark:' + status + ':ok')
      } catch (e) {
        outcomes.push('mark:' + status + ':' + ((e as { code?: string }).code ?? '?'))
      }
    }

    assert.deepEqual(
      outcomes,
      ['mark:closed:ok', 'mark:active:ok'],
      '手改 name 不该产生任何错误（尤其不该是 NOT_FOUND）：' + outcomes.join(', '),
    )
  })
})

test('W-1 ⭐ entityFilePath 用【目录名】，且 dir 缺失时 fail-loud（不静默拼错路径）', async () => {
  await withRoot(async () => {
    const a = await initCmd({ name: '派生字段' })
    const e = (await loadEntity(a.entity.id))!
    assert.equal(
      entityFilePath(e).replace(/\\/g, '/'),
      path.join(a.dir, 'entity.yaml').replace(/\\/g, '/'),
    )
    // dir 缺失 ⇒ 抛 VALIDATION（而不是拼出一个错的路径去读）
    assert.throws(
      () => entityFilePath({ ...e, dir: undefined }),
      (err: unknown) => (err as { code?: string }).code === 'VALIDATION',
    )
  })
})
