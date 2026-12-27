import { execSync } from 'node:child_process'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { dump, load } from 'js-yaml'
import { getVersion, formatVersion } from '../packages/cli/src/version.mjs'
import { skillFiles } from './skill-files.mjs'

const root = fileURLToPath(new URL('../', import.meta.url))
const name = '@sanji/dsh-sanji'
const read = file => fs.readFileSync(path.join(root, file), 'utf8')
const json = value => JSON.stringify(value, null, 2) + '\n'

const labels = {
  '': {
    zh: ['Sanji · 三季', '按成果查找交接记录与决策，在主区或右侧栏浏览实体文件。工具与技能可分别启用。'],
    en: ['Sanji', 'Find handoffs and decisions by outcome. Browse entity files in the main view or sidebar. Enable tools and guidance separately.'],
  },
  tool: {
    zh: ['Sanji 工具', '让智能体在当前工作区查找实体、记录决定、整理文档并交接工作。'],
    en: ['Sanji tools', 'Let agents search entities, record decisions, organize documents and hand off work in this workspace.'],
  },
  skill: {
    zh: ['Sanji 技能', '提供 sanji-core 技能，指导智能体检索资料、放置成果和接手工作。'],
    en: ['Sanji skill', 'Give agents the sanji-core guide to finding material, storing deliverables and resuming work.'],
  },
}

const icon = `<svg xmlns="http://www.w3.org/2000/svg" width="36" height="36" viewBox="0 0 36 36" fill="none">
  <path d="M7 12 18 7 29 12 18 17Z" fill="#42BFA9"/>
  <path d="M8 18 18 22.5 28 18" stroke="#459CDC" stroke-width="3.5" stroke-linejoin="round"/>
  <path d="M8 23.5 18 28 28 23.5" stroke="#536DE1" stroke-width="3.5" stroke-linejoin="round"/>
</svg>`

function client(version) {
  const code = read('packages/ui/client.js')
  const token = `const sanjiVersion = '${version.version}-dev'`
  const id = "id: '@sanji/dsh-ui-entities'"
  if (code.split(token).length !== 2 || code.split(id).length !== 2) {
    throw new Error('Expected a unique client version and the Sanji module ID')
  }
  return code.replace(token, `const sanjiVersion = ${JSON.stringify(formatVersion(version))}`)
    .replace(id, `id: '${name}'`)
}

async function assemble(dir, version) {
  const write = (file, data) => {
    const target = path.join(dir, file)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, data)
  }
  const ui = JSON.parse(read('packages/ui/package.json'))
  const exports = {
    '.': './index.js', './client': './client.js', './tool': './tool.js', './skill': './skill.js',
    './package.json': './package.json', './cordis.patch.yml': './cordis.patch.yml',
  }
  for (const [part, translations] of Object.entries(labels)) {
    const prefix = part ? `${part}/` : ''
    exports[`./${prefix}locale/*.json`] = `./${prefix}locale/*.json`
    exports[`./${prefix}icon`] = './icon.svg'
    for (const [lang, [title, description]] of Object.entries(translations)) {
      write(`${prefix}locale/${lang}.json`, json({ meta: { title, description } }))
    }
  }
  write('package.json', json({
    name, version: version.version, license: 'MIT', type: 'module', description: labels[''].en[1],
    engines: { dsh: '0.4.0-rc.1' }, icon: './icon.svg', exports,
    dsh: { bundle: { patch: './cordis.patch.yml' }, client: ui.dsh.client },
    sanji: version,
  }))
  const [patch] = load(read('packages/preset/cordis.patch.yml'))
  const modules = new Map([
    ['tool-sanji', `${name}/tool`],
    ['sanji-ui-entities', name],
    ['skill-sanji', `${name}/skill`],
  ])
  for (const row of patch.insert) {
    if (!modules.has(row.id)) throw new Error('Unexpected Sanji component: ' + row.id)
    row.name = modules.get(row.id)
    modules.delete(row.id)
  }
  if (modules.size) throw new Error('Missing Sanji component: ' + [...modules].join(', '))
  write('cordis.patch.yml', dump([patch]))
  write('LICENSE', read('LICENSE'))
  write('icon.svg', icon)
  write('index.js', read('packages/ui/index.js'))
  write('client.js', client(version))
  const skill = 'skills/sanji-core'
  const preset = path.join(root, 'packages/preset')
  for (const file of skillFiles(path.join(preset, skill, 'SKILL.md'))) {
    write(path.relative(preset, file), fs.readFileSync(file))
  }
  const yaml = fileURLToPath(import.meta.resolve('js-yaml'))
  write('LICENSE.js-yaml', fs.readFileSync(path.resolve(path.dirname(yaml), '../LICENSE')))
  const { metafile } = await build({
    absWorkingDir: root, outdir: dir, bundle: true, splitting: true, format: 'esm',
    platform: 'node', target: 'node22', charset: 'utf8', metafile: true,
    entryPoints: { tool: 'packages/preset/lib/tool.ts', skill: 'packages/preset/skill.mjs' },
    alias: { '@sanji/core': './packages/core/src/index.ts', 'js-yaml': yaml },
  })
  for (const file of Object.values(metafile.outputs)) {
    for (const dep of file.imports) {
      if (dep.external && !dep.path.startsWith('node:')) throw new Error(`Unbundled dependency: ${dep.path}`)
    }
  }
}

export async function pack(dist = path.join(root, 'dist')) {
  const version = getVersion()
  fs.mkdirSync(dist, { recursive: true })
  const buildDir = fs.mkdtempSync(path.join(dist, '.pack-'))
  const dir = path.join(dist, 'dsh-sanji')
  try {
    await assemble(buildDir, version)
    const [result] = JSON.parse(execSync('npm pack --offline --ignore-scripts --json', { cwd: buildDir, encoding: 'utf8' }))
    const tarball = path.join(dist, result.filename)
    if (fs.existsSync(dir)) {
      if (fs.lstatSync(dir).isSymbolicLink() || JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8')).name !== name) {
        throw new Error(`Not a Sanji build: ${dir}`)
      }
      fs.rmSync(dir, { recursive: true })
    }
    await fs.promises.rename(path.join(buildDir, result.filename), tarball)
    await fs.promises.rename(buildDir, dir)
    return { tarball, dir, version: formatVersion(version), integrity: result.integrity }
  } finally {
    fs.rmSync(buildDir, { recursive: true, force: true })
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) console.log(await pack())
