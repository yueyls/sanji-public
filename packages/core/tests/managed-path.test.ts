import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { test, type TestContext } from 'node:test'
import { createDocument, readCatalog, scaffold } from '../src/app/documents.ts'
import { initCmd } from '../src/app/init.ts'
import { updateCmd } from '../src/app/mark.ts'
import { noteCmd } from '../src/app/note.ts'
import { reviseDocument } from '../src/app/relations.ts'
import { loadEntity, scanEntities } from '../src/domain/entity.ts'
import { runInContext } from '../src/infra/context.ts'
import { makeFakeFs } from './helpers/fake-fs.ts'

function fixture(t: TestContext, run: (root: string, outside: string) => Promise<void>) {
  const parent = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-path-'))
  t.after(() => fs.rmSync(parent, { recursive: true, force: true }))
  const root = path.join(parent, 'data')
  const outside = path.join(parent, 'outside')
  fs.mkdirSync(outside)
  return runInContext(root, undefined, undefined, () => run(root, outside), 'current')
}

test('目录 ID 与账本不一致时直接读取、note、update 均拒绝', async t => {
  await fixture(t, async () => {
    const { dir, entity: { id } } = await initCmd({ name: 'A' })
    const file = path.join(dir, 'entity.yaml')
    const other = 'id: ' + id + '1\nname: B\n'
    fs.writeFileSync(file, other)
    await assert.rejects(loadEntity(id), /与目录名不一致/)
    await assert.rejects(noteCmd({ id, kind: 'progress', text: 'x' }), /与目录名不一致/)
    await assert.rejects(updateCmd({ id, name: 'C', reason: 'x' }), /与目录名不一致/)
    assert.equal(fs.readFileSync(file, 'utf8'), other)
  })
})

test('扫描跳过目录联接，保留同日正常实体并告警', async t => {
  await fixture(t, async (_, outside) => {
    const { dir, entity: { id } } = await initCmd({ name: 'A' })
    const linkedId = id + '1'
    fs.writeFileSync(path.join(outside, 'entity.yaml'), 'id: ' + linkedId + '\nname: B\n')
    fs.symlinkSync(outside, path.join(path.dirname(dir), linkedId), 'junction')
    const warnings: string[] = []
    const scan = await scanEntities(msg => warnings.push(msg))
    assert.deepEqual([...scan.keys()], [id])
    assert.ok(warnings.some(message => message.includes(linkedId)))
  })
})

test('日期目录联接不能用于分配序号或写入新账本', async t => {
  await fixture(t, async (root, outside) => {
    const { dir } = await initCmd({ name: 'A' })
    const month = path.basename(path.dirname(path.dirname(dir)))
    const nextRoot = path.join(root, 'second')
    fs.mkdirSync(nextRoot)
    fs.symlinkSync(outside, path.join(nextRoot, month), 'junction')
    await runInContext(nextRoot, undefined, undefined, async () => {
      await assert.rejects(initCmd({ name: 'B' }), /越界|链接/)
    })
    assert.deepEqual(fs.readdirSync(outside), [])
  })
})

test('文档目录联接不允许创建、补模板、读取索引或修改状态', async t => {
  await fixture(t, async (_, outside) => {
    const { dir, entity: { id } } = await initCmd({ name: 'A' })
    fs.symlinkSync(outside, path.join(dir, 'docs'), 'junction')
    await assert.rejects(scaffold(dir), /越界|链接/)
    await assert.rejects(createDocument(dir, 'x', false, 'current'), /越界|链接/)
    assert.deepEqual(fs.readdirSync(outside), [])
    const row = '- [unknown] [x](./x.md)\n'
    fs.writeFileSync(path.join(outside, 'x.md'), 'x')
    fs.writeFileSync(path.join(outside, 'INDEX.md'), row)
    assert.equal((await readCatalog(dir)).states.size, 0)
    await assert.rejects(reviseDocument(id, 'docs/x.md', 'current'), /越界|链接/)
    assert.equal(fs.readFileSync(path.join(outside, 'INDEX.md'), 'utf8'), row)
  })
})

test('文件链接不会被当成可写索引', async t => {
  await fixture(t, async (_, outside) => {
    const { dir } = await initCmd({ name: 'A' })
    const target = path.join(outside, 'file.md')
    fs.writeFileSync(target, 'original')
    fs.mkdirSync(path.join(dir, 'docs'))
    try {
      fs.symlinkSync(target, path.join(dir, 'docs', 'INDEX.md'), 'file')
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EPERM') return t.skip('系统未授权创建文件符号链接')
      throw err
    }
    await assert.rejects(createDocument(dir, 'x', false, 'current'), /越界|链接/)
    assert.equal(fs.readFileSync(target, 'utf8'), 'original')
  })
})

test('宿主拒绝索引归属时不写文档', async () => {
  const fs = makeFakeFs()
  await runInContext(path.resolve('mock'), fs, undefined, async () => {
    const { dir } = await initCmd({ name: 'A' })
    const before = fs.writeAttempts.length
    fs.contains = (_, child) => !String(child).endsWith('INDEX.md')
    await assert.rejects(createDocument(dir, 'x', false, 'unknown'), /越界/)
    assert.equal(fs.writeAttempts.length, before)
  })
})

test('宿主目录枚举报告的是链接目标类型时，逐层检查后才遍历', async () => {
  const host = makeFakeFs()
  const root = path.resolve('mock')
  host.seed(path.join(root, '2026-12/01/20261201-1/entity.yaml'), 'id: 20261201-1\nname: A')
  host.lstat = async p => path.basename(p) === '01' ? { type: 'symlink' } : host.stat(p)
  const list = host.listDir
  const visited: string[] = []
  host.listDir = async target => {
    visited.push(path.basename(String(target)))
    return list(target)
  }
  await runInContext(root, host, undefined, async () => {
    const warnings: string[] = []
    assert.equal((await scanEntities(msg => warnings.push(msg))).size, 0)
    assert.ok(warnings.some(msg => msg.includes('链接目录')))
    assert.deepEqual(visited, ['mock', '2026-12'])
  })
})
