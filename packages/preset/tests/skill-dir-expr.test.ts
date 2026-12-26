// tests/skill-dir-expr.test.ts — S17 验证：customSkillDirs 的 !!js 表达式真的能解析到本包的 skills/
// 技能目录解析失败时不会报错，skill-filesystem 扫不到就跳过，表现为技能静默不存在（模型拿不到 sanji-core）
// 用定向抽取 + 真 eval 来验，比能否解析 YAML 更接近风险点（preset 包不依赖 js-yaml/yaml，不为测试加依赖）
import { test, after } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const presetDir = path.resolve(here, '..')
const patchPath = path.join(presetDir, 'cordis.patch.yml')
const patchText = fs.readFileSync(patchPath, 'utf-8')
const lines = patchText.split('\n')

/** 找到真的 customSkillDirs: 键（跳过注释里对它的提及） */
function findKeyLine(): number {
  const i = lines.findIndex((l) => /^\s*customSkillDirs:\s*$/.test(l))
  assert.notEqual(i, -1, 'cordis.patch.yml 里找不到真的 customSkillDirs 键（只有注释提到它？）')
  return i
}

/** 抠出该键下那个 `- !!js` 表达式的完整文本（含续行）。 */
function extractExpr(): string {
  const i = findKeyLine()
  const head = lines[i + 1]
  assert.match(head, /^\s*-\s*!!js\s+\S/, 'customSkillDirs 的第一项不是 `- !!js <表达式>`')
  let expr = head.replace(/^\s*-\s*!!js\s+/, '')
  const baseIndent = (head.match(/^\s*/) as RegExpMatchArray)[0].length
  for (let k = i + 2; k < lines.length; k++) {
    const l = lines[k]
    if (!l.trim() || l.trim().startsWith('#')) break
    if ((l.match(/^\s*/) as RegExpMatchArray)[0].length <= baseIndent) break
    expr += l.trim()
  }
  return expr
}

const tmpDirs: string[] = []
after(() => {
  for (const d of tmpDirs) fs.rmSync(d, { recursive: true, force: true })
})

test('S17 ⭐⭐ customSkillDirs 的表达式能真解析到本包的 skills/（端到端 eval）', () => {
  const expr = extractExpr()

  // 造一个"像 profile 一样"的临时根：node_modules/@sanji/dsh-preset → 真包（junction）
  const fakeProfile = fs.mkdtempSync(path.join(os.tmpdir(), 'sanji-profile-'))
  tmpDirs.push(fakeProfile)
  const nm = path.join(fakeProfile, 'node_modules', '@sanji')
  fs.mkdirSync(nm, { recursive: true })
  fs.symlinkSync(presetDir, path.join(nm, 'dsh-preset'), 'junction')

  const baseUrl = pathToFileURL(fakeProfile + path.sep).href
  // eslint-disable-next-line no-new-func -- 刻意 eval：这就是宿主对 !!js 做的事
  const evaluate = new Function('process', 'baseUrl', 'return (' + expr + ')') as (
    p: unknown,
    b: string,
  ) => string
  const resolved = evaluate(process, baseUrl)

  assert.equal(
    String(resolved).endsWith('skills'),
    true,
    `表达式应解析到 skills 目录，实际：${resolved}`,
  )
  assert.equal(fs.existsSync(resolved), true, '解析出来的目录不存在：' + resolved)

  // 真正的判据：那里真的有技能（否则 skill-filesystem 扫不到，会静默失败）
  const skillMd = path.join(resolved, 'sanji-core', 'SKILL.md')
  assert.equal(fs.existsSync(skillMd), true, 'skills/ 里没有 sanji-core/SKILL.md ⇒ 技能会静默不存在')

  // 且指向的是**本包**（不是别处）
  assert.equal(
    fs.realpathSync(resolved),
    fs.realpathSync(path.join(presetDir, 'skills')),
    '表达式解析到的不是本包的 skills/',
  )
})

test('S17 customSkillDirs 只有【一根】，且不做链式解析', () => {
  const keyLines = lines.filter((l) => /^\s*customSkillDirs:\s*$/.test(l))
  assert.equal(keyLines.length, 1, 'customSkillDirs 只能出现一次')

  const i = findKeyLine()
  // 该键下只能有一个 `- !!js` 项
  const items = lines.slice(i + 1).filter((l) => /^\s*-\s*!!js/.test(l))
  assert.equal(items.length, 1, '只该有一根技能目录，实际 ' + items.length)

  const expr = extractExpr()
  assert.match(expr, /resolve\('@sanji\/dsh-preset\/package\.json'\)/, '应从本包解析')
  // 旧实现的链式解析（先 preset 再引擎）在新设计里不该再有
  assert.doesNotMatch(expr, /@sanji\/engine/, '不该再解析引擎包（技能只有 1 个，在本包内）')
})

test('S17 skill-filesystem 只浅扫一层 ⇒ 目录形状必须是 <name>/SKILL.md', () => {
  const skillsDir = path.join(presetDir, 'skills')
  const entries = fs.readdirSync(skillsDir, { withFileTypes: true }).filter((d) => d.isDirectory())
  assert.ok(entries.length > 0, 'skills/ 下没有任何技能目录')
  for (const e of entries) {
    assert.equal(
      fs.existsSync(path.join(skillsDir, e.name, 'SKILL.md')),
      true,
      `${e.name}/ 下没有 SKILL.md ⇒ 浅扫发现不了它`,
    )
  }
})
