import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { load } from 'js-yaml'
import { allToolNames } from '../lib/tools.ts'

const presetDir = fileURLToPath(new URL('../', import.meta.url))
const uiDir = path.resolve(presetDir, '../ui')
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-prof-'))
after(() => fs.rmSync(profile, { recursive: true, force: true }))
const scope = path.join(profile, 'node_modules', '@sanji')
fs.mkdirSync(scope, { recursive: true })
fs.symlinkSync(presetDir, path.join(scope, 'dsh-preset'), 'junction')
fs.symlinkSync(uiDir, path.join(scope, 'dsh-ui-entities'), 'junction')
const req = createRequire(path.join(profile, 'package.json'))
const pkg = req('@sanji/dsh-preset/package.json')
const source = fs.readFileSync(path.join(presetDir, pkg.dsh.bundle.patch), 'utf8')
const [patch] = load(source) as [{ insert: { id: string; name: string; config?: unknown }[] }]
const [tool, panel, skill] = patch.insert

type SkillProvider = {
  name: string
  list(): Promise<{ name: string }[]>
  get(): Promise<{
    provider: string
    source: string
    path: string
    resourceBase: { kind: string; path: string }
    content: string
    invocation: { modelInvocable: boolean; userInvocable: boolean }
  }>
}

function resolveEntry(specifier: string, expected: string) {
  // Windows junction 可能保留 node_modules 路径，导致 Node 禁止直接加载 TypeScript。
  const resolved = fs.realpathSync.native(req.resolve(specifier))
  assert.equal(resolved, fs.realpathSync.native(expected))
  return pathToFileURL(resolved).href
}

test('按开发版组件声明加载工具并注册会话投影', async () => {
  const mod = await import(resolveEntry(tool.name, path.join(presetDir, 'lib/tool.ts')))
  assert.equal(mod.name, 'sanji-tool')
  assert.deepEqual(mod.inject, ['tools', 'fs', 'workingDirectory'])
  const registered: string[] = []
  const projections: string[] = []
  await mod.apply({
    get(name: string) {
      assert.equal(name, 'sessionProjections')
      return { register: async (def: { key: string }) => projections.push(def.key) }
    },
    tools: { register: (def: { name: string }) => registered.push(def.name) },
  }, tool.config)
  assert.deepEqual(registered, allToolNames())
  assert.deepEqual(projections, ['sanjiDataRoot'])
})

test('按面板声明解析服务端和客户端入口', () => {
  resolveEntry(panel.name, path.join(uiDir, 'index.js'))
  resolveEntry(panel.name + '/client', path.join(uiDir, 'client.js'))
})

test('技能组件从本包提供 sanji-core 正文与相对资源', async () => {
  const mod = await import(resolveEntry(skill.name, path.join(presetDir, 'skill.mjs')))
  assert.equal(mod.name, skill.id)
  assert.deepEqual(mod.inject, ['skills'])
  const providers: SkillProvider[] = []
  await mod.apply({ skills: { registerProvider: (factory: () => SkillProvider) => providers.push(factory()) } })
  assert.equal(providers.length, 1)
  const [provider] = providers
  assert.equal(provider.name, skill.id)
  assert.deepEqual((await provider.list()).map(item => item.name), ['sanji-core'])
  const loaded = await provider.get()
  const dir = path.join(presetDir, 'skills', 'sanji-core')
  const file = path.join(dir, 'SKILL.md')
  assert.equal(loaded.path, file)
  assert.equal(loaded.resourceBase.kind, 'directory')
  assert.equal(path.resolve(loaded.resourceBase.path), dir)
  assert.equal(loaded.provider, skill.id)
  assert.equal(loaded.source, 'bundled')
  assert.deepEqual(loaded.invocation, { modelInvocable: true, userInvocable: true })
  const text = fs.readFileSync(file, 'utf8')
  assert.equal(loaded.content, text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '').trim())
})
