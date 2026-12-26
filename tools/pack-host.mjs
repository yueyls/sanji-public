import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

const host = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
const { Context } = host('@deepseek-ai/cordis')
const { ToolsService } = host('@deepseek-ai/dsh-tools')
const { SkillRegistry, BUNDLED_SKILL_RANK } = host('@deepseek-ai/dsh-skill')
const { ClientModuleRegistry } = host('@deepseek-ai/dsh-client-modules')
const { evaluatePluginCompatibility, readPluginMeta } = host('@deepseek-ai/dsh-app-boot')
const { version } = host('@deepseek-ai/dsh/package.json')
const parent = pathToFileURL(path.resolve('package.json'))
const installed = createRequire(parent)
const pkg = installed('@sanji/dsh-sanji/package.json')
assert.equal(evaluatePluginCompatibility(pkg, {}, version), undefined)

const registry = Object.create(ClientModuleRegistry.prototype)
registry.ctx = { loader: {} }
for (const suffix of ['', '/tool', '/skill']) {
  const id = pkg.name + suffix
  const meta = readPluginMeta(id, parent.href)
  assert.ok(meta.title.zh && meta.title.en && meta.description.zh && meta.description.en)
  assert.match(meta.icon, /^data:image\/svg/)
  const client = registry.resolveMeta(id, parent.href)
  if (suffix) assert.equal(client, null)
  else assert.equal(client.meta.clientPath, installed.resolve(`${id}/client`))
}

const ctx = new Context()
ctx.provide('systemPrompt')
ctx.set('systemPrompt', { tools() {} })
const tools = new ToolsService(ctx)
const skills = new SkillRegistry(ctx)
await installed(`${pkg.name}/tool`).apply({ tools })
await installed(`${pkg.name}/skill`).apply({ skills })
assert.deepEqual([...tools.names().known], JSON.parse(process.argv[2]))
const skill = await skills.get('sanji-core')
assert.equal(skill.source, 'bundled')
assert.equal(skill.provider, 'skill-sanji')
assert.equal(BUNDLED_SKILL_RANK, 600)
console.log(`DSH ${version}: ${tools.names().known.size} tools, ${skill.name}, 1 client`)
