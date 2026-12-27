import assert from 'node:assert/strict'
import fs from 'node:fs'
import { createRequire } from 'node:module'
import path from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'
import { pathToFileURL } from 'node:url'

const host = createRequire(path.join(process.env.DSH_INSTALL_DIR, 'package.json'))
const { Context } = host('@deepseek-ai/cordis')
const { fileAddressFor } = host('@deepseek-ai/dsh-util-workspace-path')
const { buildSessionHeader } = host('@deepseek-ai/dsh-session')
const { ConnectionAuthentication, HostConnectionService } = host('@deepseek-ai/dsh-client-connection')
const { BUNDLED_SKILL_RANK } = host('@deepseek-ai/dsh-skill')
const { ClientModuleRegistry } = host('@deepseek-ai/dsh-client-modules')
const { evaluatePluginCompatibility, readPluginMeta } = host('@deepseek-ai/dsh-app-boot')
const { version } = host('@deepseek-ai/dsh/package.json')
const parent = pathToFileURL(path.resolve('package.json'))
const installed = createRequire(parent)
const pkg = installed('@sanji/dsh-sanji/package.json')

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
const A = path.resolve('checkout A')
const B = path.resolve('checkout B 中文')
for (const dir of [A, B]) fs.mkdirSync(dir)

async function mount() {
  for (const name of [
    'session-store', 'session-data-persisted', 'session-projection', 'system-prompt',
    'fs-local', 'working-directory', 'sandbox-policy', 'typert-registry', 'api-remote-access',
    'api-gateway', 'api-workspace-files', 'tools', 'skill',
  ]) await ctx.plugin(host('@deepseek-ai/dsh-' + name).default, {})
  await ctx.plugin(scope => {
    new ConnectionAuthentication(scope)
    new HostConnectionService(scope, [])
  })
  ctx.typert.register(host('@deepseek-ai/dsh-api-workspace-files/typert').TYPERT)
  await ctx.plugin(host('@deepseek-ai/dsh-tool-registry-native'))
  await ctx.plugin(installed(pkg.name + '/tool'))
  await ctx.plugin(installed(pkg.name + '/skill'))
  assert.deepEqual([...ctx.tools.names().known], JSON.parse(process.argv[2]))
  const skill = await ctx.skills.get('sanji-core')
  assert.equal(skill.source, 'bundled')
  assert.equal(skill.provider, 'skill-sanji')
  assert.equal(BUNDLED_SKILL_RANK, 600)
}

async function live(id, cwd) {
  const data = await ctx.sessionData.create(buildSessionHeader(id, { cwd }))
  const session = ctx.sessions.prepare(data, { mode: 'create' })
  await data.flush()
  const leave = ctx.sessions.enter(session)
  ctx.sessions.announce(session)
  ctx.effect(() => async () => { leave(); await data.close() })
  return { ctx, id, session, inject() {} }
}

async function checkPanel(agent, other) {
  const ui = createRequire(new URL('../packages/ui/package.json', import.meta.url))
  const { JSDOM } = ui('jsdom')
  const dom = new JSDOM('<!doctype html><body><main></main></body>', { pretendToBeVisual: true })
  globalThis.window = dom.window
  globalThis.document = window.document
  const React = ui('react')
  const root = ui('react-dom/client').createRoot(document.querySelector('main'))
  const peer = ctx.connection.browserPeer
  const watches = new Map()
  let ledgerReads = 0
  const release = Promise.withResolvers()
  let delayed = false
  const rpc = (method, args, signal) => ctx.typertGateway.dispatchRpc('workspaceFiles/' + method, { args }, signal, peer)
  const workspaceFiles = {
    list: (workspaceFileScopeId, location, signal) => rpc('list', { workspaceFileScopeId, location }, signal),
    stat: (workspaceFileScopeId, location, signal) => rpc('stat', { workspaceFileScopeId, location }, signal),
    async read(workspaceFileScopeId, location, range, signal) {
      if (path.basename(location.path) === 'entity.yaml' && range.offset === 1) ledgerReads++
      const result = await rpc('read', { workspaceFileScopeId, location, range }, signal)
      if (result.ok && result.value.text === 'handoff-A' && !delayed) {
        delayed = true
        await release.promise
      }
      return result
    },
    async *changes(workspaceFileScopeId, location, signal) {
      const payload = { args: { workspaceFileScopeId, location } }
      const stream = await ctx.typertGateway.openWireStream('workspaceFiles/changes', payload, undefined, peer, signal, new AbortController())
      for await (const value of stream) {
        watches.set(path.normalize(location.path), signal)
        yield { ok: true, value }
      }
    },
  }
  let client, tab, opened
  window.__ModuleLoader__ = { load: def => { client = def } }
  installed(pkg.name + '/client')
  client.factory(() => React).apply({
    effect: cb => cb(), remote: { workspaceFiles },
    sidebarRight: { openResource: address => { opened = address } },
    sidebarRightTabs: { register() {} },
    slots: {
      inject: (_, fn) => fn(),
      register(opts, component) {
        if (opts.name === 'sidebar.right.pane.tab') tab = { opts, component }
      },
    },
  })
  const render = ({ session }) => {
    const { values } = ctx.sessionProjections.getProjections(session)
    root.render(React.createElement(tab.component, {
      sessionId: session.id, useProjection: key => values[key], ...tab.opts.inject(session.id),
    }))
  }
  async function until(check, label) {
    for (let i = 0; i < 200; i++) {
      if (check()) return
      await delay(25)
    }
    assert.fail(label + ' ' + document.body.textContent.slice(0, 500))
  }
  async function click(selector) {
    await until(() => document.querySelector(selector), selector)
    document.querySelector(selector).click()
  }
  const signal = dir => watches.get(path.join(dir, '.sanji/view.json'))
  const shownRoot = dir => document.querySelector('[data-sanji-workspace]')?.title === path.join(dir, '.sanji').replaceAll('\\', '/')
  const text = name => document.body.textContent.includes(name)
  const run = (name, args) => ctx.tools.get('sanji_' + name).execute(args, { agent, callId: name, signal: AbortSignal.timeout(5000) })
  async function seed(dir, label) {
    const result = await run('init', { name: 'entity-' + label, scaffold: true })
    const id = result.match(/\b\d{8}-\d+\b/)?.[0]
    assert.ok(id, result)
    const base = path.join(dir, '.sanji', id.slice(0, 4) + '-' + id.slice(4, 6), id.slice(6, 8), id)
    fs.writeFileSync(path.join(base, 'HANDOFF.md'), 'handoff-' + label)
    return { id, base, ledger: () => fs.readFileSync(path.join(base, 'entity.yaml'), 'utf8') }
  }
  try {
    const a = await seed(A, 'A')
    const original = a.ledger()
    render(agent)
    await until(() => text('entity-A') && shownRoot(A) && signal(A), 'A')
    await click('[data-sanji-card]')
    await click('[data-sanji-file="HANDOFF.md"]')
    await until(() => delayed, 'pending A handoff')
    await ctx.workingDirectory.set(agent, B)
    assert.equal(agent.session.header.cwd, A)
    const b = await seed(B, 'B')
    assert.equal(a.id, b.id)
    render(agent)
    await until(() => text('entity-B') && shownRoot(B) && signal(B), 'B')
    assert.ok(signal(A).aborted)
    await click('[data-sanji-card]')
    await click('[data-sanji-file="HANDOFF.md"]')
    await until(() => text('handoff-B'), 'B handoff')
    await click('[data-sanji-material="HANDOFF.md"]')
    assert.equal(opened, fileAddressFor(agent.id, B, path.join(b.base, 'HANDOFF.md')))
    release.resolve()
    await delay(550)
    assert.equal(ledgerReads, 2, 'ready should not trigger a second scan')
    const note = await run('note', { id: b.id, kind: 'progress', text: 'only-in-B' })
    assert.match(b.ledger(), /only-in-B/, note)
    assert.equal(a.ledger(), original)
    await until(() => text('only-in-B'), 'automatic refresh')
    assert.ok(!text('handoff-A') && !text('entity-A'))
    const scope = await ctx.workspaceFiles.scopeOf(agent.id)
    const nested = path.join(B, '.sanji')
    const roots = [A, B, nested].map(rootDir => ({ host: { kind: 'local' }, rootDir }))
    const listing = await ctx.workspaceFiles.list({ ...scope, roots }, { path: nested }, AbortSignal.timeout(5000))
    assert.equal(listing.path, '')
    assert.ok(listing.entries.some(entry => entry.name === 'view.json'))
    render(other)
    await until(() => text('entity-A') && shownRoot(A) && signal(B).aborted, 'session switch')
    assert.ok(!text('only-in-B') && !text('handoff-B'))
  } finally {
    release.resolve()
    root.unmount()
    dom.window.close()
  }
}

try {
  await mount()
  await checkPanel(await live('sanji-test', A), await live('sanji-other', A))
  assert.equal(evaluatePluginCompatibility(pkg, {}, version), undefined)
  console.log('DSH ' + version + ': tools, skill, panel, checkout switch, handoff and live changes passed')
} finally {
  await ctx.fiber.dispose()
}
