import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import { fileURLToPath } from 'node:url'
import { execFile, spawn } from 'node:child_process'
import { once } from 'node:events'
import { promisify } from 'node:util'
import { runCommand, runInContext, loadEntity } from '@sanji/core'
import { apply } from '../../preset/lib/tool.ts'
import { makeLocalFs } from '../../preset/tests/helpers/local-fs.ts'

const bin = fileURLToPath(new URL('../bin/sanji.mjs', import.meta.url))

test('独立 CLI 与 DSH 工具共享账本、索引和快照', async t => {
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-mixed-'))
  t.after(() => fs.rmSync(cwd, { recursive: true, force: true }))
  const root = path.join(cwd, '.sanji')
  async function cli(...args: string[]) {
    return (await promisify(execFile)(process.execPath, [bin, ...args, '--root', root], { windowsHide: true })).stdout
  }
  const created = await Promise.all(Array.from({ length: 4 }, (_, i) => cli('init', 'test-' + i, '--scaffold')))
  const ids = created.map(out => out.match(/\d{8}-\d+/)![0])
  assert.equal(new Set(ids).size, ids.length)
  const id = ids[0]
  const dir = path.join(root, id.slice(0, 4) + '-' + id.slice(4, 6), id.slice(6, 8), id)
  const service = makeLocalFs()
  type Tool = { name: string; execute(args: unknown, exec: unknown): Promise<string> }
  const tools = new Map<string, Tool>()
  await apply({
    workingDirectory: { get: () => cwd, host: () => undefined },
    get: name => name === 'fs' ? service : undefined,
    tools: { register(def) {
      const tool = def as Tool
      tools.set(tool.name, tool)
      return () => tools.delete(tool.name)
    } },
  })
  const dsh = (name: string, args: object) => tools.get('sanji_' + name)!.execute(
    { id, ...args }, { callId: name, agent: { session: { header: { cwd } } } },
  )
  const write = service.writeText
  let checked = false
  service.writeText = async (target, ...args) => {
    if (!checked && path.basename(String(target)) === 'entity.yaml') {
      await assert.rejects(runCommand(root, 'note', async () => assert.fail(), 0), { code: 'CONFLICT' })
      checked = true
    }
    return write(target, ...args)
  }
  const jobs = Array.from({ length: 12 }, (_, i) => {
    const text = 'concurrent-' + i + '-end'
    return i < 10 ? cli('note', id, 'progress', text) : dsh('note', { kind: 'progress', text })
  })
  const outputs = await Promise.all(jobs)
  const entity = await runInContext(root, undefined, undefined, () => loadEntity(id), 'current')
  assert.ok(checked)
  assert.ok(entity)
  const view = JSON.parse(fs.readFileSync(path.join(root, 'view.json'), 'utf8'))
  assert.equal(view.entities.length, ids.length)
  const row = view.entities.find((e: { id: string }) => e.id === id)
  assert.equal(row.eventCounts.note, jobs.length)
  assert.equal(entity.event_log.filter(e => e.type === 'note').length, jobs.length)
  for (const [i, output] of outputs.entries()) {
    const eventId = output.match(/event-[a-f0-9-]+/)?.[0]
    assert.ok(eventId, output)
    for (const events of [entity.event_log, row.events]) {
      const recorded = events.filter((e: { id: string }) => e.id === eventId)
      assert.equal(recorded.length, 1, output)
      assert.equal(recorded[0].detail.text, 'concurrent-' + i + '-end')
    }
  }
  await cli('doc', id, 'first')
  const first = fs.readdirSync(path.join(dir, 'docs')).find(s => s.startsWith('first--'))!
  await Promise.all([
    cli('revise', id, 'docs/' + first, '--state', 'current'),
    cli('doc', id, 'second'),
    dsh('doc', { title: 'third' }),
  ])
  const index = fs.readFileSync(path.join(dir, 'docs/INDEX.md'), 'utf8')
  assert.match(index, /\[current\] \[first\]/)
  for (const title of ['second', 'third']) assert.ok(index.includes('[' + title + ']'), index)
})

test('写入超时明确失败，读命令不等待，进程退出自动解锁', async t => {
  const root = path.join(os.tmpdir(), 'sanji-lock-' + process.pid)
  const module = new URL('../../core/src/infra/command.ts', import.meta.url).href
  const holder = spawn(process.execPath, ['--input-type=module', '-e',
    "import {runCommand} from '" + module + "'; await runCommand(process.argv[1], 'note', () => { process.send('ready'); return new Promise(() => {}) })", root],
    { stdio: ['ignore', 'ignore', 'inherit', 'ipc'], windowsHide: true })
  t.after(() => { if (!holder.killed) holder.kill() })
  await once(holder, 'message', { signal: AbortSignal.timeout(10000) })
  await assert.rejects(runCommand(root, 'update', async () => assert.fail(), 50), { code: 'CONFLICT' })
  assert.equal(await runCommand(root, 'handoff', async () => 1, 0), 1)
  const exit = once(holder, 'exit')
  holder.kill()
  await exit
  assert.equal(await runCommand(root, 'update', async () => 2), 2)
})
