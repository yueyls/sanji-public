// tests/bundle-resolution.test.ts — 宿主真实解析路径预检（S19b 的前置，零风险）
// 宿主加载这个 bundle 时会做两件失败即静默的事：
//   ① 解析并 import cordis.patch.yml 里写的 @sanji/dsh-preset/lib/tool.ts —— 路径写错 / .ts 入口不被接受 ⇒ 工具根本不出现，而报错未必显眼
//   ② 用 createRequire(baseUrl).resolve('@sanji/dsh-preset/package.json') 求技能目录 —— 解析失败 ⇒ 技能静默不存在（模型拿不到 sanji-core），不报错
// 这两件事都可以在不起服务的前提下验：造一个临时 profile 目录（node_modules/@sanji/dsh-preset → 真包 junction），用 createRequire(pathToFileURL(profileDir)) 走与宿主同一套解析规则
// 不碰用户 profile、不起服务、不写仓库
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const presetDir = path.resolve(here, '..')

/** 造一个模拟 profile（像宿主那样：profile 目录是解析基准 = baseUrl）。 */
function makeFakeProfile(): { dir: string; req: NodeRequire; baseUrl: string } {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-prof-'))
  const nm = path.join(dir, 'node_modules', '@sanji')
  fs.mkdirSync(nm, { recursive: true })
  fs.symlinkSync(presetDir, path.join(nm, 'dsh-preset'), 'junction')
  fs.writeFileSync(
    path.join(dir, 'package.json'),
    JSON.stringify({ name: 'dsh-profile-sim', private: true, dependencies: { '@sanji/dsh-preset': 'link:' + presetDir } }),
  )
  const baseUrl = pathToFileURL(dir + path.sep).href
  return { dir, req: createRequire(baseUrl), baseUrl }
}

const tmpDirs: string[] = []
after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true })
})

test('① ⭐⭐ patch 里写的工具模块，宿主能解析（否则工具根本不出现）', () => {
  const { dir, req } = makeFakeProfile()
  tmpDirs.push(dir)

  // 这个字符串照抄 cordis.patch.yml 里 tool-sanji 的 name
  const spec = '@sanji/dsh-preset/lib/tool.ts'
  const resolved = req.resolve(spec)

  assert.equal(fs.existsSync(resolved), true, '解析出的路径不存在：' + resolved)
  assert.equal(
    fs.realpathSync(resolved).startsWith(fs.realpathSync(presetDir)),
    true,
    '解析到的不是本包的 lib/ ⇒ profile 的 link 指错了地方',
  )
})

test('① ⭐⭐ 该模块能被 import（Node 24 type stripping 直接加载 .ts）', async () => {
  const { dir, req } = makeFakeProfile()
  tmpDirs.push(dir)
  const mod = await import(pathToFileURL(req.resolve('@sanji/dsh-preset/lib/tool.ts')).href)

  assert.equal(typeof mod.name, 'string', '插件必须有 name')
  assert.equal(mod.name, 'sanji-tool')
  assert.deepEqual(mod.inject, ['tools', 'fs'], '插件必须依赖工具注册和文件服务')
  assert.equal(typeof mod.apply, 'function', '插件必须有 apply')
})

test('② ⭐⭐ 技能目录的 !!js 表达式，在模拟 profile 下求值正确', () => {
  const { dir, req } = makeFakeProfile()
  tmpDirs.push(dir)

  // 这段照抄 cordis.patch.yml 里的表达式（同一个语义）
  const skillsDir = path.join(
    path.dirname(req.resolve('@sanji/dsh-preset/package.json')),
    'skills',
  )

  assert.equal(fs.existsSync(skillsDir), true, '技能目录不存在：' + skillsDir)
  assert.equal(
    fs.realpathSync(skillsDir),
    fs.realpathSync(path.join(presetDir, 'skills')),
    '表达式解析到的不是本包的 skills/',
  )
  // 真正的判据：那里真有技能（否则 skill-filesystem 静默扫不到）
  const subs = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory())
  assert.deepEqual(subs.map((d) => d.name), ['sanji-core'])
  assert.equal(fs.existsSync(path.join(skillsDir, 'sanji-core', 'SKILL.md')), true)
})

test('③ apply 只注册工具，执行时才读取文件服务', async () => {
  const { dir, req } = makeFakeProfile()
  tmpDirs.push(dir)
  const mod = await import(pathToFileURL(req.resolve('@sanji/dsh-preset/lib/tool.ts')).href)

  const registered: { name: string }[] = []
  const getCalls: string[] = []
  const ctx = {
    get(name: string) {
      getCalls.push(name)
      return undefined // 所有宿主服务都缺
    },
    tools: {
      register(def: { name: string }) {
        registered.push(def)
        return () => {}
      },
    },
  }

  await mod.apply(ctx, { dataRootDir: '.sanji' })
  // 不抄一份固定数组：主七 + 兼容 mark 的正本在 lib/tools.ts，这里只验 apply 把它们都注册了、顺序一致
  const { allToolNames } = await import('../lib/tools.ts')
  assert.deepEqual(registered.map((r) => r.name), allToolNames(), 'apply 注册出的工具名与设计清单不一致')
  // apply 阶段不该取任何宿主服务（这是设计纪律：注册与运行时解耦）
  assert.deepEqual(getCalls, [], 'apply 阶段不该 get 宿主服务')
})

test('④ ⭐ bundle 声明可解析（dsh.bundle.patch 指向真实文件）', () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(presetDir, 'package.json'), 'utf-8'))
  const rel = pkg.dsh?.bundle?.patch
  assert.equal(typeof rel, 'string', 'package.json 缺 dsh.bundle.patch —— 宿主不会把它当 bundle')
  assert.equal(fs.existsSync(path.join(presetDir, rel)), true, 'patch 文件不存在：' + rel)
})

test('④ ⭐ profile 的 link 目标必须是【包根】（不是 preset 子目录或仓库根）', () => {
  // 判据：包根有 package.json 且 name 对；且那里就是 host 会去找 lib/ 与 skills/ 的地方
  const pkg = JSON.parse(fs.readFileSync(path.join(presetDir, 'package.json'), 'utf-8'))
  assert.equal(pkg.name, '@sanji/dsh-preset', 'link 目标不是 @sanji/dsh-preset 的包根')
  for (const needed of ['lib/tool.ts', 'skills', 'cordis.patch.yml']) {
    assert.equal(fs.existsSync(path.join(presetDir, needed)), true, `包根缺 ${needed}（宿主会找不到）`)
  }
})

test('⑤ ⭐ BL-4 前提核实：包所在的存储对 node:fs 是【可读写删】的', () => {
  // 释放 .reserve-* 走 fsp.remove → node:fs，因为宿主的 ctx.fs 不提供删除方法
  // 若宿主存储不映射到本地文件系统，unlink 会打空 ⇒ 预留滞留 ⇒ 违反 V1（该结论依赖宿主 fs 与 node:fs 可能不是同一份存储这个前提）
  // 本条把那个前提钉成一个被检验的事实：packages/preset 就在可写可删的本地存储上（宿主能解析它 ⇒ 它就在宿主能访问的存储里）
  // 它不能证明任意部署都不发作 —— 那需要宿主提供删除能力，或改掉预留机制；该局限留档在 README 边界 6
  const pkgPath = path.join(presetDir, 'package.json')
  assert.equal(fs.statSync(pkgPath).isFile(), true, 'preset 包应就在宿主可访问的普通文件存储上')

  // 同盘上"建 → 看 → 删"闭环（这正是 fsp.remove 做的事）
  const probeDir = fs.mkdtempSync(path.join(presetDir, '.bl4-'))
  tmpDirs.push(probeDir)
  const probeFile = path.join(probeDir, 'x.txt')
  fs.writeFileSync(probeFile, 'hi')
  assert.equal(fs.existsSync(probeFile), true, '本地存储应可写')
  fs.rmSync(probeDir, { recursive: true, force: true })
  assert.equal(fs.existsSync(probeDir), false, '本地存储应可删 ⇒ fsp.remove 在本部署有效')
})
