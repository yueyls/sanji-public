// tests/yaml.test.ts — S4 验证：往返 / 时间戳保持字符串 / Norway / 中文 / lineWidth
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { runInContext } from '../src/infra/context.ts'
import { dumpYaml, loadYamlText } from '../src/infra/yaml.ts'
import * as fsp from '../src/infra/fsp.ts'

// 必须支持 async 回调：同步版会在 async 体跑完之前删掉临时目录，导致 ENOENT
async function tmp<T>(fn: (dir: string) => T | Promise<T>): Promise<T> {
  const d = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-yaml-'))
  try {
    return await fn(d)
  } finally {
    fs.rmSync(d, { recursive: true, force: true })
  }
}

test('S4 往返：对象 → dump → 落盘 → 读回 → 解析 等值（走生产的真实路径）', async () => {
  await tmp(async (dir) => {
    const file = path.join(dir, 'a.yaml')
    const data = {
      id: '20260922-005',
      name: '示例商城-库存重构',
      status: 'active',
      relationships: { sources: [{ entity: '20260920-001', at: '2026-09-22T10:00:00.000Z', files: ['requirement_snapshot.md'] }] },
      event_log: [{ at: '2026-09-22T10:00:00.000Z', type: 'init' }],
    }
    await runInContext(dir, undefined, undefined, async () => {
      // 这就是 cas/init 的写法：dump 成字符串 → writeText（不回读）→ 需要时再 readText + loadYamlText
      await fsp.writeText(file, dumpYaml(data))
      const back = loadYamlText(await fsp.readText(file)) as typeof data
      assert.deepEqual(back, data)
    })
  })
})

test('S4 ⭐ 时间戳保持【字符串】，不会变成 Date', () => {
  const at = '2026-09-22T10:00:00.000Z'
  const text = dumpYaml({ at })
  // 必须带引号 —— 不带引号 YAML 会把它解析成 Date
  assert.match(text, /at: '2026-09-22T10:00:00\.000Z'/, '时间戳没被引号保护：' + text.trim())
  const back = loadYamlText(text) as { at: unknown }
  assert.equal(typeof back.at, 'string')
  assert.equal(back.at instanceof Date, false)
  assert.equal(back.at, at)
})

test('S4 ⭐ Norway problem 不适用：布尔样字符串全部保持 string', () => {
  // y/yes/on/off/n/no 与 null/~/数字 都是 YAML 1.1 的雷区
  const risky = ['yes', 'no', 'on', 'off', 'y', 'n', 'null', '~', '123', '1.0', 'true', 'false', 'Y', 'N']
  for (const v of risky) {
    const back = loadYamlText(dumpYaml({ name: v })) as { name: unknown }
    assert.equal(typeof back.name, 'string', `name=${v} 被解析成了 ${typeof back.name}`)
    assert.equal(back.name, v, `name=${v} 变成了 ${String(back.name)}`)
  }
})

test('S4 中文原样输出，不转义', () => {
  const text = dumpYaml({ name: '示例商城-库存重构' })
  assert.match(text, /示例商城-库存重构/)
  assert.doesNotMatch(text, /\\u/)
})

test('S4 entity.yaml 的真实形状：event_log 四类事件往返无损', () => {
  const data = {
    id: '20260922-005',
    name: 'x',
    status: 'closed',
    relationships: { sources: [] },
    event_log: [
      { at: '2026-09-22T10:00:00.000Z', type: 'init' },
      { at: '2026-09-22T11:00:00.000Z', type: 'consume', by: '20260920-001', detail: { to: '20260922-005', files: ['a.md'] } },
      { at: '2026-09-22T12:00:00.000Z', type: 'note', detail: { kind: 'decision', text: '选了方案 A：否掉 B 是因为它要求上游先动' } },
      { at: '2026-09-22T18:00:00.000Z', type: 'mark', detail: { status: 'closed', reason: '已验收' } },
    ],
  }
  const back = loadYamlText(dumpYaml(data)) as typeof data
  assert.deepEqual(back, data)
  assert.equal(back.event_log.length, 4) // init / consume / note / mark —— 四类
  // `note` 正文里有全角冒号与中文标点，若落盘再读回被折行或改引号，那句理由就失真
})

test('S4 lineWidth:120 不报错且不改变列表形态（它只管长标量折行）', () => {
  const data = { files: ['aaa.md', 'bbb.md', 'ccc.md', 'ddd.md'] }
  const text = dumpYaml(data)
  const back = loadYamlText(text) as typeof data
  assert.deepEqual(back.files, data.files)
})

test('S4 ⭐ dump→writeText 走 fsp ⇒ 自动建父目录（init 依赖这条）', async () => {
  await tmp(async (dir) => {
    const file = path.join(dir, '2026-09', '22', 'e', 'entity.yaml')
    await runInContext(dir, undefined, undefined, async () => {
      // 这就是 `init` 的写法（`app/init.ts:173`）：不 mkdir，靠 writeText 自己建父目录
      // 若先 mkdir 再写，写失败会留空目录，重扫跳号
      await fsp.writeText(file, dumpYaml({ id: 'x' }))
      assert.equal(fs.existsSync(file), true)
      assert.equal((loadYamlText(fs.readFileSync(file, 'utf-8')) as { id: string }).id, 'x')
    })
  })
})
