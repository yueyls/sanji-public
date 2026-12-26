import { test } from 'node:test'
import assert from 'node:assert/strict'
import path from 'node:path'
import { runInContext } from '../src/infra/context.ts'
import { topicContext } from '../src/app/topic.ts'
import { LOOKUP_DIR_BUDGET } from '../src/app/lookup.ts'
import { makeFakeFs } from './helpers/fake-fs.ts'

const id = '20261209-1'
const root = path.resolve('virtual-sanji')

function fixture() {
  const fs = makeFakeFs()
  const dir = path.join(root, '2026-12', '09')
  const seed = (file: string, text: string) => fs.seed(path.join(dir, id, file), text)
  seed('entity.yaml', JSON.stringify({
    id, name: '生成器', project: '示例商城', scope: '主题图集',
    event_log: [
      { type: 'note', at: '2026-12-08', detail: { kind: 'decision', text: '配色决定已失效' } },
      { type: 'note', at: '2026-12-09', detail: { kind: 'decision', text: '配色决定已更新', supersedes: ['legacy-1'] } },
    ],
  }))
  seed('docs/INDEX.md', '- [current] [方案](./a.md)\n- [superseded] [配色](./b.md)')
  seed('docs/a.md', '# 配色\n配色采用四档\n配色重复行')
  seed('docs/b.md', '配色历史记录')
  seed('scripts/INDEX.md', '| band.py | 配色生成工具 |')
  seed('scripts/band.py', '')
  seed('work/draft.md', '配色草稿')
  fs.seed(path.join(dir, '旧--' + id, 'entity.yaml'), JSON.stringify({ id, name: '示例商城旧版' }))
  fs.seed(path.join(dir, '旧--' + id, 'notes/notes.md'), '旧版配色')
  return fs
}

test('主题跨元数据、正文与脚本索引，全词命中、保留证据、按文档去重且不写入', async () => {
  const fs = fixture()
  await runInContext(root, fs, undefined, async () => {
    const text = (await topicContext('示例商城 配色')).join('\n')
    assert.match(text, /\[current\] docs\/a.md:2  配色采用四档/)
    assert.match(text, /legacy-2  配色决定已更新/)
    assert.match(text, /scripts\/INDEX.md:1 → scripts\/band.py/)
    assert.doesNotMatch((await topicContext('band.py')).join('\n'), /\[脚本\]/)
    assert.match(text, /\[superseded\] docs\/b.md:1/)
    assert.doesNotMatch(text, /草稿|已失效|重复行/)
    assert.ok(text.indexOf('[current]') < text.indexOf('[superseded]'))
    assert.match((await topicContext('示例商城 主题图集')).join('\n'), /entity.yaml.*主题图集/)
    assert.match((await topicContext('其他项目 配色')).join('\n'), /没有命中/)
  })
  assert.deepEqual(fs.writeAttempts, [])
})

test('新旧同 ID 分组保留真实目录，按 ID 查询不会误读旧目录', async () => {
  const fs = fixture()
  await runInContext(root, fs, undefined, async () => {
    const text = (await topicContext('配色')).join('\n')
    assert.match(text, /旧命名 · 只读.*旧--20261209-1/)
    assert.match(text, /notes\/notes.md:1  旧版配色/)
    assert.doesNotMatch((await topicContext('配色', id)).join('\n'), /旧版/)
    const first = (await topicContext('配色', undefined, 1)).join('\n')
    assert.match(first, /采用四档/)
    assert.doesNotMatch(first, /band.py|旧版配色/)
    assert.match(first, /含旧命名 1 条/)
    assert.match(first, /--named.*named:true/)
  }, 'current')
  await runInContext(root, fs, undefined, async () => {
    assert.doesNotMatch((await topicContext('配色', id)).join('\n'), /采用四档/)
  }, 'named')
})

test('大库扫描不进入工作稿、备份和依赖，行内摘录保留远端关键词且限制输出', async () => {
  const fs = fixture()
  const base = path.join(root, '2026-12', '09', id)
  for (const folder of ['work', 'docs/node_modules', 'research/backup', 'scripts/20261208-备份', 'vendor', 'other']) {
    fs.seed(path.join(base, folder, 'LongNeedle.md'), 'LongNeedle不应读取')
  }
  const visited: string[] = []
  const list = fs.listDir
  fs.listDir = async p => {
    visited.push(path.relative(root, String(p)))
    return list(p)
  }
  const sample = '普通记录\n'.repeat(100)
  for (let i = 0; i < 500; i++) {
    fs.seed(path.join(base, 'docs', 'sample-' + i + '.md'), sample + 'LongNeedle')
    fs.seed(path.join(base, 'scripts', 'job-' + i + '.py'), '')
  }
  fs.seed(path.join(base, 'docs/a.md'), 'x'.repeat(100000) + 'LongNeedle原文')
  await runInContext(root, fs, undefined, async () => {
    const text = (await topicContext('longneedle')).join('\n')
    assert.match(text, /docs\/a.md:1 .*LongNeedle原文/)
    assert.ok(text.length < 2000)
    assert.match(text, /另有 493 条/)
    assert.doesNotMatch(visited.join('\n'), /work|node_modules|backup|备份|vendor|other/)
  })
})

test('拒绝空主题、非法预算和未识别的实体', async () => {
  await runInContext(root, fixture(), undefined, async () => {
    await assert.rejects(topicContext('  '), /不能为空/)
    for (const n of [0, 1.5, 21]) await assert.rejects(topicContext('配色', undefined, n), /limit/)
    await assert.rejects(topicContext('配色', 'missing'), /不存在/)
  })
})

test('主题正文和索引共用文件预算，现行资料先查交接、采用正文和脚本索引', async () => {
  const fs = fixture()
  const base = path.join(root, '2026-12', '09', id)
  fs.seed(path.join(base, 'HANDOFF.md'), '配色交接')
  for (let i = 0; i < 1100; i++) fs.seed(path.join(base, 'docs', '0-' + i + '.md'), '无关内容')
  const reads: string[] = []
  const read = fs.readText
  fs.readText = async p => {
    if (String(p).endsWith('.md')) reads.push(path.basename(String(p)))
    return read(p)
  }
  await runInContext(root, fs, undefined, async () => {
    const text = (await topicContext('配色')).join('\n')
    assert.match(text, /采用四档/)
    assert.match(text, /配色交接/)
    assert.match(text, /配色生成工具/)
    assert.match(text, /扫描预算.*1024.*结果不完整/)
    assert.equal(reads.length, 1024)
    assert.equal(reads.filter(file => file === 'INDEX.md').length, 2)
    assert.ok(!reads.includes('notes.md'))
  })
})

test('按文件大小预扣跨实体字节预算，超额索引和正文不读取，小文件仍可命中', async () => {
  const fs = fixture()
  const base = path.join(root, '2026-12', '09', id)
  fs.seed(path.join(base, 'research', 'INDEX.md'), '跳过大索引')
  const reads: string[] = []
  fs.lstat = async file => {
    const info = await fs.stat(file)
    if (info?.type !== 'file') return info
    const name = path.basename(file)
    if (name === 'INDEX.md' && path.basename(path.dirname(file)) === 'research') return { ...info, size: 17 * 1024 * 1024 }
    if (['a.md', 'notes.md'].includes(name)) return { ...info, size: 9 * 1024 * 1024 }
    return info
  }
  const read = fs.readText
  fs.readText = async p => {
    const content = await read(p)
    reads.push(content)
    return content
  }
  await runInContext(root, fs, undefined, async () => {
    const text = (await topicContext('配色')).join('\n')
    assert.match(text, /采用四档/)
    assert.match(text, /配色历史记录/)
    assert.match(text, /扫描预算.*16 MiB.*结果不完整/)
    assert.doesNotMatch(reads.join('\n'), /跳过大索引|旧版配色/)
  })
})

test('资料目录项预算耗尽后不再递归，即使未命中也明确提示结果不完整', async () => {
  const fs = fixture()
  const list = fs.listDir
  fs.listDir = async p => {
    const name = path.basename(String(p))
    if (name === 'docs') return Array.from({ length: LOOKUP_DIR_BUDGET }, (_, i) => ({ type: 'directory', name: 'child-' + i }))
    assert.doesNotMatch(name, /^child-/)
    return list(p)
  }
  await runInContext(root, fs, undefined, async () => {
    const text = (await topicContext('无此关键词', id)).join('\n')
    assert.match(text, /已查范围内没有命中/)
    assert.match(text, /目录项.*结果不完整/)
    assert.ok(text.includes('现行 ' + id))
    assert.doesNotMatch(text, /AssertionError/)
  })
})
