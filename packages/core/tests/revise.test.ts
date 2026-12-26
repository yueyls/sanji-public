import test from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { runInContext } from '../src/infra/context.ts'
import { initCmd } from '../src/app/init.ts'
import { documentInventory, readCatalog } from '../src/app/documents.ts'
import { checkRelations, reviseDocument } from '../src/app/relations.ts'
import { makeFakeFs } from './helpers/fake-fs.ts'

const root = path.resolve('.sanji-fixture')
const old = 'research/旧 #1.md'
const next = 'docs/新 (2).md'
const tagged = '* [unknown] [原题](./旧%20%231.md) 保留备注'
const before = ['# 标题', '~~~', tagged, '~~~', tagged, '尾注'].join('\r\n')

async function fixture(fs: ReturnType<typeof makeFakeFs>) {
  const a = await initCmd({ name: '任务' })
  const b = await initCmd({ name: '结论' })
  fs.seed(path.join(a.dir, old), '原始证据')
  const index = path.join(a.dir, 'research/INDEX.md')
  fs.seed(index, before)
  fs.seed(path.join(b.dir, next), '正式结论')
  const id = a.entity.id
  const targetId = b.entity.id
  const issues = async () => checkRelations((await documentInventory()).scan, id, await readCatalog(a.dir))
  return { id, targetId, index, issues, a, b }
}

test('跨实体引用 current，保留人工行、代码示例和正文；目标失效后提醒', async () => {
  const fs = makeFakeFs()
  await runInContext(root, fs, undefined, async () => {
    const { id, targetId, index, issues, a, b } = await fixture(fs)
    await assert.rejects(reviseDocument(id, old, 'reference', next, targetId), /current/)
    await reviseDocument(targetId, next, 'current')
    await reviseDocument(id, old, 'reference', next, targetId)
    const after = await fs.readText(index)
    assert.ok(after.includes('正式文档 ' + targetId))
    assert.equal(after.replace(/ → \[正式文档 .+?\]\([^)]+\)/, '').replace('[reference]', '[unknown]'), before)
    assert.equal(await fs.readText(path.join(a.dir, old)), '原始证据')
    assert.equal(await fs.readText(path.join(b.dir, next)), '正式结论')
    assert.deepEqual(await issues(), [])
    const writes = fs.writeAttempts.length
    await reviseDocument(id, old, 'reference', next, targetId)
    await reviseDocument(id, old, 'reference')
    assert.equal(fs.writeAttempts.length, writes)
    await reviseDocument(targetId, next, 'unknown')
    assert.match((await issues()).join(''), /正式文档失效/)
    await reviseDocument(id, old, 'current')
    assert.ok(!(await fs.readText(index)).includes('正式文档'))
  }, 'current')
})

test('更新前已有其他编辑时拒绝覆盖，旧目录模式禁止写入', async () => {
  let conflict = ''
  const fs = makeFakeFs({
    beforeWrite(p) {
      if (p === conflict) fs.seed(p, '外部更新')
    },
  })
  await runInContext(root, fs, undefined, async () => {
    const { id, index } = await fixture(fs)
    conflict = index
    await assert.rejects(reviseDocument(id, old, 'current'), { code: 'FS_STALE_VERSION' })
    assert.equal(await fs.readText(index), '外部更新')
    await assert.rejects(runInContext(root, fs, undefined, () => reviseDocument(id, old, 'current'), 'named'), /只读/)
  }, 'current')
})

test('同实体取代与状态冲突提示，禁止自指、越级、目录索引、重复状态及错误组合', async () => {
  const fs = makeFakeFs()
  await runInContext(root, fs, undefined, async () => {
    const { id, a, index, issues } = await fixture(fs)
    fs.seed(path.join(a.dir, next), '替代')
    await reviseDocument(id, next, 'current')
    await reviseDocument(id, old, 'superseded', next)
    assert.match(await fs.readText(index), /替代文档/)
    assert.deepEqual(await issues(), [])
    fs.seed(index, (await fs.readText(index)).replace('[superseded]', '[reference]'))
    assert.match((await issues()).join(''), /冲突/)
    await assert.rejects(reviseDocument(id, old, 'reference', old), /自身/)
    await assert.rejects(reviseDocument(id, 'docs/../research/旧 #1.md', 'current'), /相对路径/)
    await assert.rejects(reviseDocument(id, 'research/INDEX.md', 'current'), /相对路径/)
    await assert.rejects(reviseDocument(id, old, 'current', next), /仅 reference/)
    await assert.rejects(reviseDocument(id, old, 'reference', undefined, id), /需要 by/)
    fs.seed(index, before + '\r\n' + tagged)
    await assert.rejects(reviseDocument(id, old, 'unknown'), /重复/)
    assert.equal(await fs.readText(index), before + '\r\n' + tagged)
  }, 'current')
})
