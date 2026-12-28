import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'
import { build } from 'esbuild'
import { load } from 'js-yaml'
import { allToolNames } from '../packages/preset/lib/tools.ts'
import { pack } from './pack.mjs'

test('release from locked build tools works in isolation', async t => {
  const base = fileURLToPath(new URL('../dist/', import.meta.url))
  fs.mkdirSync(base, { recursive: true })
  const temp = fs.mkdtempSync(path.join(base, 'sanji release-'))
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }))
  const dist = path.join(temp, 'dist')
  const { tarball, integrity, version } = await pack(dist)
  assert.equal((await pack(dist)).integrity, integrity)
  const pkg = path.join(temp, 'node_modules/@sanji/dsh-sanji')
  fs.mkdirSync(pkg, { recursive: true })
  execFileSync('tar', ['-xzf', tarball, '--strip-components', '1', '-C', pkg])
  const installed = createRequire(path.join(temp, 'package.json'))
  const manifest = installed('@sanji/dsh-sanji/package.json')
  assert.equal(manifest.dependencies, undefined)
  assert.equal(manifest.engines.dsh, '0.4.0-rc.1')
  assert.equal(manifest.dsh.client.platform, 'web')
  const read = file => fs.readFileSync(path.join(pkg, file), 'utf8')
  assert.equal(manifest.license, 'MIT')
  for (const file of ['LICENSE', 'LICENSE.js-yaml']) {
    const expected = fs.readFileSync(new URL('../' + file, import.meta.url), 'utf8')
    assert.equal(read(file).replaceAll('\r\n', '\n'), expected.replaceAll('\r\n', '\n'))
  }
  const [{ insert }] = load(read(manifest.dsh.bundle.patch))
  assert.deepEqual(insert.map(i => i.id), ['tool-sanji', 'sanji-ui-entities', 'skill-sanji'])
  const [dev] = load(fs.readFileSync(new URL('../packages/preset/cordis.patch.yml', import.meta.url), 'utf8'))
  const settings = rows => rows.map(({ name, ...rest }) => rest)
  assert.deepEqual(settings(insert), settings(dev.insert))
  assert.deepEqual(insert.map(row => row.name), [manifest.name + '/tool', manifest.name, manifest.name + '/skill'])
  const [tool, ui, skill] = insert.map(i => installed(i.name))
  assert.equal(typeof ui.apply, 'function')

  await t.test('isolated file service creates and reads an entity', async () => {
    const fixture = path.join(temp, 'local-fs.mjs')
    await build({
      absWorkingDir: fileURLToPath(new URL('../', import.meta.url)),
      entryPoints: ['packages/preset/tests/helpers/local-fs.ts'], outfile: fixture,
      platform: 'node', bundle: true, format: 'esm',
      alias: { '@sanji/core': './packages/core/src/index.ts', 'js-yaml': fileURLToPath(import.meta.resolve('js-yaml')) },
    })
    const { makeLocalFs } = await import(pathToFileURL(fixture))
    const services = { fs: makeLocalFs() }
    const defs = new Map()
    const cwd = path.join(temp, 'workspace')
    fs.mkdirSync(cwd)
    await tool.apply({
      get: key => services[key],
      workingDirectory: { get: () => cwd, host: () => undefined },
      tools: { register: def => defs.set(def.name, def) },
    }, insert[0].config)
    assert.deepEqual([...defs.keys()], allToolNames())
    const exec = { agent: { session: { header: { cwd: temp } } }, callId: 'test' }
    const result = await defs.get('sanji_init').execute({ name: '打包验收' }, exec)
    assert.match(result, /[0-9]{8}-[0-9]+/)
    assert.match(await defs.get('sanji_list').execute({}, exec), /打包验收/)
    assert.ok(fs.existsSync(path.join(cwd, '.sanji/view.json')))
  })

  await t.test('bundled skill resolves its references from the installed package', async () => {
    let provider
    skill.apply({ skills: { registerProvider: create => { provider = create() } } })
    const [candidate] = await provider.list()
    assert.equal(candidate.name, 'sanji-core')
    const definition = await provider.get(candidate)
    const base = definition.resourceBase.path
    assert.equal(path.join(base, 'SKILL.md'), definition.path)
    assert.ok(definition.path.startsWith(pkg + path.sep))
    assert.ok(definition.content.startsWith('# '))
    const links = [...definition.content.matchAll(/\((references\/[^)]+\.md)\)/g)]
    assert.ok(links.length > 0)
    for (const [, file] of links) assert.ok(fs.existsSync(path.join(base, file)), file)
  })

  await t.test('browser module exposes both views and the stamped version', () => {
    let client
    const code = read(manifest.exports['./client'])
    assert.ok(code.includes(`const sanjiVersion = ${JSON.stringify(version)}`))
    vm.runInNewContext(code, { window: { __ModuleLoader__: { load: def => { client = def } } } })
    assert.equal(client.id, manifest.name)
    const slots = []
    const modules = new Set(['react', ...manifest.dsh.client.inject.map(id => id + '/client')])
    client.factory(id => { assert.ok(modules.has(id), id); return {} }).apply({
      effect: fn => fn(), sidebarRightTabs: { register() {} },
      slots: { inject: (_, fn) => fn(), register: slot => slots.push(slot.name) },
    })
    assert.deepEqual(slots, ['sidebar.right.pane.tab', 'conversation.view'])
  })

  const { DSH_NODE_EXECUTABLE, DSH_INSTALL_DIR } = process.env
  await t.test('DSH host services, RPC and mounted panel without a desktop profile', { skip: !DSH_NODE_EXECUTABLE || !DSH_INSTALL_DIR }, () => {
    const script = fileURLToPath(new URL('./pack-host.mjs', import.meta.url))
    const result = execFileSync(DSH_NODE_EXECUTABLE, [script, JSON.stringify(allToolNames())], {
      cwd: temp, encoding: 'utf8', env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
    })
    t.diagnostic(result.trim())
  })
})
