import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { load } from 'js-yaml'

const presetDir = fileURLToPath(new URL('../', import.meta.url))
const uiDir = path.resolve(presetDir, '../ui')
const source = fs.readFileSync(path.join(presetDir, 'cordis.patch.yml'), 'utf8')
const components = [
  { id: 'tool-sanji', name: '@sanji/dsh-preset/lib/tool.ts', config: { dataRootDir: '.sanji' } },
  { id: 'sanji-ui-entities', name: '@sanji/dsh-ui-entities' },
  { id: 'skill-sanji', name: '@sanji/dsh-preset/skill.mjs' },
]

test('开发版只插入全局工具、面板和技能，保留宿主原配置', () => {
  assert.deepEqual(load(source), [{ insert: components }])
  const pkg = JSON.parse(fs.readFileSync(path.join(presetDir, 'package.json'), 'utf8'))
  assert.equal(pkg.name, '@sanji/dsh-preset')
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml')
  for (const entry of ['lib', 'skill.mjs', 'skills', 'cordis.patch.yml']) {
    assert.ok(pkg.files.includes(entry), '缺少发布文件 ' + entry)
  }
  assert.ok(pkg.dependencies['js-yaml'])
})

test('面板由同一个 bundle 注册，保留两个 UI 插槽', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(uiDir, 'package.json'), 'utf8'))
  assert.equal(pkg.name, components[1].name)
  assert.equal(fs.existsSync(path.join(uiDir, 'cordis.patch.yml')), false)
  assert.equal(Object.hasOwn(pkg.dsh, 'bundle'), false)
  assert.equal(pkg.dsh.client.platform, 'web')
  assert.equal(pkg.dsh.client.immediately, true)
  assert.deepEqual(pkg.dsh.client.inject, [
    '@deepseek-ai/dsh-client-ui-conversation',
    '@deepseek-ai/dsh-client-ui-primitives',
    '@deepseek-ai/dsh-client-ui-sidebar-right',
  ])
})

const installDir = process.env.DSH_INSTALL_DIR
test('宿主 Cordis 应用补丁时不更改已有技能来源和会话模式', { skip: !installDir }, () => {
  const host = createRequire(path.resolve(installDir!, 'package.json'))
  const { parseEntryYaml, applyEntryPatches } = host('@deepseek-ai/cordis-plugin-include')
  const base = [
    { id: 'skill-filesystem', name: '@deepseek-ai/dsh-skill-filesystem', disabled: true },
    { id: 'preset-standard', name: '@deepseek-ai/dsh-agent-preset' },
  ]
  const { data } = applyEntryPatches(base, parseEntryYaml(source), assert.fail)
  assert.deepEqual(data, [...base, ...components])
})
