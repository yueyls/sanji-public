// tests/boundaries.test.ts — V6/V7/V8/V11 的机器判据（sanji 没做不归它的事）
// 判据不是关键词出现 0 次（注释里必然出现否定声明），而是去掉注释后代码里没有这些机制的实现
// 本文件把注释剥掉再查，让这四条可以机器筛
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..', '..', '..')

/**
 * 所有实现源文件，排除测试
 *
 * 扫描范围要覆盖 packages/core/src、packages/preset/lib、packages/ui、tools，且认 .ts/.js/.mjs/.cjs
 * 若只扫两个目录、只认 .ts，ui/client.js 与 tools/pack.mjs 会漏出扫描面，机器判据只覆盖约一半实现面
 * 扩到 packages/ui 与 tools 后七个判据新增命中数为 0，不需要豁免
 * 若将来有误报，加一条带理由的豁免，不要缩回范围（缩回等于因为难判所以不判）
 */
function sourceFiles(): string[] {
  const out: string[] = []
  const walk = (dir: string, exts: readonly string[]) => {
    if (!fs.existsSync(dir)) return
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.name === 'node_modules' || e.name === '.git') continue
      const full = path.join(dir, e.name)
      if (e.isDirectory()) walk(full, exts)
      else if (exts.some((x) => e.name.endsWith(x)) && !e.name.endsWith('.test.ts') && !e.name.endsWith('.test.js')) {
        out.push(full)
      }
    }
  }
  walk(path.join(repoRoot, 'packages', 'core', 'src'), ['.ts'])
  walk(path.join(repoRoot, 'packages', 'preset', 'lib'), ['.ts'])
  out.push(path.join(repoRoot, 'packages', 'preset', 'skill.mjs'))
  // packages/ui 与 tools 也在扫描面内，漏了会让机器判据只覆盖一半实现面
  walk(path.join(repoRoot, 'packages', 'ui'), ['.js', '.mjs', '.cjs'])
  walk(path.join(repoRoot, 'tools'), ['.ts', '.js', '.mjs'])
  return out
}

/** 剥掉行注释与块注释（保留行号对齐），只留代码 */
function codeOnly(text: string): string {
  return text
    .split('\n')
    .map((line) => line.replace(/\/\/.*$/, ''))
    .join('\n')
    .replace(/\/\*[\s\S]*?\*\//g, '')
}

/**
 * 内联的第三方产物必须排除在扫描之外
 *
 * packages/ui/client.js 内联了 js-yaml，而 js-yaml 内部含 flowLevel / condenseFlow
 * ⇒ 放进扫描面会命中 V4 的 \bflow\b 判红；V4 问的是 sanji 自己有没有实现这些机制，vendored 的解析器不是 sanji 的实现
 *
 * 排除用显式标记区间：起止标记在文件里看得见
 * 不缩 sourceFiles() 范围（会连带放过 sanji 自己的代码），不按整行很长/看着像 minified 启发式排除（会误伤真代码）
 *
 * 豁免必须自带守卫，否则它会变成能藏任何东西的黑洞：
 *   ① 若标记不成对或重复出现 ⇒ 区块被截断/重复，元判据应红
 *   ② 若被排除的不止那一段 ⇒ 标记之外的内容脱离扫描面，元判据应红
 *   ③ 若排除掉的文本不是 js-yaml（而是 sanji 自己的代码被挪进去）⇒ 元判据应红
 */
const VENDOR_BEGIN = '// >>> EMBEDDED js-yaml (BEGIN'
const VENDOR_END = '// <<< EMBEDDED js-yaml (END)'

/** 把内联的第三方区块替换成等长的空白（保住行号与列号，别让报错位置漂移） */
function stripVendored(text: string): string {
  const i = text.indexOf(VENDOR_BEGIN)
  if (i < 0) return text
  const j = text.indexOf(VENDOR_END)
  if (j < 0) return text
  const end = j + VENDOR_END.length
  // 必须等长替换：若用 .replace(/[^\n]/g, '') 删掉字符，长度从 180192 掉到 136162，列号全错，等长替换守卫当场红
  // 换成空格才能等长 + 行号列号都不动
  const blanked = text.slice(i, end).replace(/[^\n]/g, ' ')
  return text.slice(0, i) + blanked + text.slice(end)
}

/** 在"只有代码"的文本里找关键词，返回命中位置（文件名:行号）。 */
function hitsInCode(pattern: RegExp): string[] {
  const out: string[] = []
  for (const f of sourceFiles()) {
    const code = codeOnly(stripVendored(fs.readFileSync(f, 'utf-8')))
    code.split('\n').forEach((line, i) => {
      if (pattern.test(line)) out.push(`${f.replace(repoRoot, '…')}:${i + 1}  ${line.trim().slice(0, 70)}`)
    })
  }
  return out
}

/**
 * 只读历史定位的窄豁免：不是把文件整份跳过，而是逐条标出「读取旧流水线资料」的代码。
 *
 * 现行机制（产物预声明、归档/移动实体）仍绝不复活；但 V6/V11 曾禁止这些词，而第二阶段
 * 允许 `sanji_list` 只读定位旧 `Pipeline/` 旧档（读取旧账本的 produced 指针和 `_archive` 目录名）。
 * 只读定位器的豁免必须同时满足：
 *   ① 命中行在 core/src/app/lookup.ts 的 listLegacy 读取路径里；
 *   ② 该行只做读（不出现 write/rename/remove/copy/mkdir/append 等写入或移动操作）。
 * 任何其它文件或写入语句命中仍报红 —— 这比按文件/模式整段跳过窄，且 test 下面用元判据证明豁免不是黑洞。
 */
const LEGACY_LOOKUP_FILE = path.join(repoRoot, 'packages', 'core', 'src', 'app', 'lookup.ts')
const WRITE_OR_MOVE = /\b(write\w*|rename\w*|remove\w*|unlink\w*|mkdir\w*|append\w*|copy\w*|moveDir|renameDir|archiveDir|rmSync|truncate\w*)\b/i
function legacyReadExempt(absoluteFile: string, line: string, pattern: RegExp): boolean {
  return path.resolve(absoluteFile) === path.resolve(LEGACY_LOOKUP_FILE) && (pattern.source.includes('produced') || pattern.source.includes('archive')) && !WRITE_OR_MOVE.test(line)
}
function hitsInCodeOutsideLegacyReads(pattern: RegExp): string[] {
  return hitsInCode(pattern).filter((h) => {
    // hitsInCode 的字符串形如 …\path:line  code；还原实际文件与代码再判（不靠截断后的显示文本）
    const m = /^…(?:\\|\/)([^:]+):(\d+)\s+(.*)$/.exec(h)
    if (!m) return true
    const abs = path.join(repoRoot, m[1])
    return !legacyReadExempt(abs, m[3], pattern)
  })
}

test('⭐⭐ 元判据：内联第三方的豁免**不许变成黑洞**（标记成对、范围最小、内容确实是 js-yaml）', () => {
  // 给 stripVendored 配的守卫：没有它，那个函数就是能让任意代码免检的洞，且从测试报告里看不出来
  const client = fs.readFileSync(path.join(repoRoot, 'packages', 'ui', 'client.js'), 'utf-8')

  // ① 标记成对且各只出现一次
  const begins = client.split(VENDOR_BEGIN).length - 1
  const ends = client.split(VENDOR_END).length - 1
  assert.equal(begins, 1, 'BEGIN 标记应当恰好出现一次，实际 ' + begins)
  assert.equal(ends, 1, 'END 标记应当恰好出现一次，实际 ' + ends)
  assert.ok(
    client.indexOf(VENDOR_BEGIN) < client.indexOf(VENDOR_END),
    'BEGIN 必须在 END 之前（顺序反了 ⇒ 切出来的区间是空的）',
  )

  // ② 被排除的确实只是一段，而且没把整个文件吃掉
  const stripped = stripVendored(client)
  assert.equal(stripped.length, client.length, 'stripVendored 必须等长替换（否则行号会漂）')
  assert.ok(
    stripped.length > 2000,
    '排除之后剩下的内容太少了（' + stripped.length + ' B）—— 豁免把整个文件都吃掉了吗？',
  )

  // ③ 被排除的文本确实是 js-yaml（不是 sanji 自己的代码被挪进那个区间）
  const block = client.slice(client.indexOf(VENDOR_BEGIN), client.indexOf(VENDOR_END))
  assert.match(block, /js-yaml/, '被排除的区块里要能看出它是 js-yaml')
  assert.match(block, /tag:yaml\.org,2002:str/, '被排除的区块要含 YAML 核心 schema（确认真是解析器本体）')

  // ④ 反向：sanji 自己的代码仍然在扫描面上
  //    在 client.js 的非豁免区里找一个只可能属于 sanji 的标识（sanji）
  assert.match(
    stripped,
    /@sanji\/dsh-ui-entities/,
    '豁免之后仍要看得见 sanji 自己的代码（否则等于整份文件免检）',
  )
})

test('⭐ 元判据：扫描范围必须覆盖【全部】实现面（防止它悄悄缩回去）', () => {
  // 这条守的是 sourceFiles() 的范围：本文件所有判据的效力都建立在它看得到那些文件之上
  // 若只扫 core/src + preset/lib、只认 .ts，ui/client.js 连扩展名都过不了，机器判据只覆盖约一半实现面，且从测试报告里看不出来
  const seen = sourceFiles().map((f) => path.relative(repoRoot, f).replace(/\\/g, '/'))
  const mustInclude = [
    'packages/core/src/index.ts', // 引擎门面
    'packages/preset/lib/tool.ts', // 工具注册
    'packages/preset/skill.mjs',
    'packages/ui/client.js', // 客户端插件
    'tools/pack.mjs',
  ]
  for (const f of mustInclude) {
    assert.ok(
      seen.includes(f),
      `扫描范围漏了 ${f} —— 本文件的那几条判据就【看不到】它。当前扫到 ${seen.length} 个文件`,
    )
  }
  assert.ok(seen.length >= 20, `扫到的文件太少（${seen.length}）—— 范围被缩小了？`)
})

test('V6 产物不预先声明：代码里没有产物登记 / 模板 / 版本号规则', () => {
  const raw = hitsInCode(/\b(produced|template|nextProductPath|next_path|schema_check)\b/i)
  const found = hitsInCodeOutsideLegacyReads(/\b(produced|template|nextProductPath|next_path|schema_check)\b/i)
  assert.deepEqual(found, [], 'V6：除只读旧档定位外，产物机制不该有实现：\n' + found.join('\n'))
  // 元判据：豁免确实只落在 lookup.ts 的旧档读取，且所有命中都能逐条归类（不漏、不放宽未知命中）
  for (const h of raw.filter((x) => !found.includes(x))) {
    const m = /^…(?:\\|\/)([^:]+):(\d+)\s+(.*)$/.exec(h)!
    assert.equal(path.resolve(path.join(repoRoot, m[1])), path.resolve(LEGACY_LOOKUP_FILE), 'V6 豁免必须只在旧档只读定位器：' + h)
    assert.doesNotMatch(m[3], WRITE_OR_MOVE, 'V6 只读豁免不许包住写入/移动操作：' + h)
  }
  // 反向元判据：现行写入路径里仍有 produced 等词时不能被豁免
  assert.equal(legacyReadExempt(path.join(repoRoot, 'packages', 'core', 'src', 'app', 'init.ts'), 'writeText(produced)', /\bproduced\b/i), false)
  assert.equal(legacyReadExempt(LEGACY_LOOKUP_FILE, 'await fsp.writeText(produced)', /\bproduced\b/i), false)
})

test('V7 知识不归 sanji：代码里没有知识注入 / contexts 解析', () => {
  const found = hitsInCode(/\b(contexts|knowledge|steadyKnowledge|injectContext)\b/i)
  assert.deepEqual(found, [], 'V7：知识注入不该有实现：\n' + found.join('\n'))
})

test('V8 文件改动观测不在 sanji 内：没有 file-changes 模块', () => {
  assert.equal(
    fs.existsSync(path.join(repoRoot, 'packages', 'core', 'src', 'domain', 'file-changes.ts')),
    false,
    'V8：file-changes.ts 不该存在（文件改动观测交给 VCS）',
  )
  const found = hitsInCode(/\b(tracks_files|fileChanges|trackFile)\b/i)
  assert.deepEqual(found, [], 'V8：文件追踪不该有实现：\n' + found.join('\n'))
})

test('V11 状态标记不搬目录：代码里没有归档 / 移动实体目录', () => {
  // 判据要精确：renameSync 本身不是罪证 —— fsp.writeText 的原子写就是 staging + rename（解决半截文件），那是必须的
  // 真正要禁的是把实体目录挪到别处（归档 _archive / 改目录名）
  const raw = hitsInCode(/\b(archive|_archive|archiveDir|moveDir|renameDir)\b/i)
  const found = hitsInCodeOutsideLegacyReads(/\b(archive|_archive|archiveDir|moveDir|renameDir)\b/i)
  assert.deepEqual(found, [], 'V11：除只读旧档定位外，归档/挪目录不该有实现：\n' + found.join('\n'))
  // 元判据：把旧档只读命中逐条钉到 lookup.ts 且不得含写/改名调用；任何 archiveDir/moveDir/renameDir 都不能因豁免逃逸
  for (const h of raw) {
    const m = /^…(?:\\|\/)([^:]+):(\d+)\s+(.*)$/.exec(h)!
    if (WRITE_OR_MOVE.test(m[3]) || /\b(archiveDir|moveDir|renameDir)\b/i.test(m[3])) {
      assert.ok(found.includes(h), 'V11 写入/移动/归档函数命中不得被只读豁免：' + h)
    } else if (!found.includes(h)) {
      assert.equal(path.resolve(path.join(repoRoot, m[1])), path.resolve(LEGACY_LOOKUP_FILE), 'V11 豁免必须只在旧档只读定位器：' + h)
    }
  }

  // `renameSync` 只允许出现在 fsp 的原子写里（且必须紧邻 writeFileSync 的临时文件语义）
  const renameHits = hitsInCode(/renameSync/)
  for (const h of renameHits) {
    assert.match(h, /fsp\.ts/, 'V11：`renameSync` 只该用于 fsp 的原子写，实际出现在：' + h)
  }
})

test('V4 无 flow / stage / advance / back / 门禁 / 挂起', () => {
  const found = hitsInCode(/\b(current_step|flow|stage|advance|reviewGate|checkIn|suspended_on|suspendCmd|resumeCmd)\b/i)
  assert.deepEqual(found, [], 'V4：已取消机制不该有实现：\n' + found.join('\n'))
})

test('V9 跨进程写入协调集中在 core 命令入口，不建持久锁文件', () => {
  const found = hitsInCode(/\b(lockfile|acquireLock|releaseLock)\b/i)
  assert.deepEqual(found, [])
  const endpoints = hitsInCode(/\bcreateServer\b/)
  assert.ok(endpoints.length > 0)
  for (const hit of endpoints) assert.match(hit, /infra[\\/]command\.ts:/)
})

test('Sanji 只提供一个技能', () => {
  const skillsRoot = path.join(repoRoot, 'packages', 'preset', 'skills')
  const dirs = fs.readdirSync(skillsRoot, { withFileTypes: true }).filter((d) => d.isDirectory())
  assert.deepEqual(dirs.map((d) => d.name), ['sanji-core'], 'V3：sanji 自己持有的技能只能有 1 个')
})

test('⭐ 实现代码里不能出现 CLI 风格的工具调用（这七个是【模型工具】，参数走 JSON）', () => {
  // 判据来源：SKILL.md 顶部那条纪律 —— 这些是模型工具，参数以 JSON 传（不是命令行）
  // 文档/代码里出现 mark --active 会误导读者以为有命令行
  // 这条只该查代码：历史档案里保留 CLI 风格是正确的（那是当时的样子）
  const found = hitsInCode(/sanji_[a-z_]+\s+--[a-z]|`(?:mark|run|consume|init|list|status|trace|archive)\s+--[a-z]/)
  assert.deepEqual(found, [], '实现代码里不该有 CLI 风格调用：\n' + found.join('\n'))
})
