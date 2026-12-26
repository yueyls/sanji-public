// tools/skill-files.mjs —— 渐进式披露之后，变异脚本定位技能锚点的共用件。
//
// SKILL.md 已拆成「主文件 + references/*.md」。变异脚本的 `from` 锚点可能落在任意一份里，
// 而它们的执行器都按 `original[m.file]` 取原文、按 `m.file` 写盘。
// ⇒ 这里把「技能侧所有文件」交给调用方登记，并把每条变异重定向到锚点唯一命中的那一份。
//
// 命中多处 / 零命中都保持原样交回执行器：由它按既有规则报「锚点找不到 / 匹配多处」，
//    不在这里吞掉 —— 变异未生效必须算失败，不能算通过。
import fs from 'node:fs'
import path from 'node:path'

/** 技能目录下所有参与变异的 .md（主文件 + references 下按名排序）。 */
export function skillFiles(skillMdPath) {
  const dir = path.dirname(skillMdPath)
  const refsDir = path.join(dir, 'references')
  const refs = fs.existsSync(refsDir)
    ? fs.readdirSync(refsDir).filter((f) => f.endsWith('.md')).sort().map((f) => path.join(refsDir, f))
    : []
  return [skillMdPath, ...refs]
}

/**
 * 把技能侧的每条变异重定向到 `from` 唯一命中的文件；非技能文件原样返回。
 * 锚点跨多份技能文件命中时抛错：副本留在别处会让测试被它满足，
 * 看起来像"判据没判别力"，必须让维护者换一个只在目标文件里出现的锚点。
 */
export function resolveSkillMutation(m, skillCandidates, original) {
  if (typeof m.from !== 'string' || m.from === '') return m
  if (!skillCandidates.includes(m.file)) return m
  const hits = skillCandidates.filter((f) => (original[f] ?? '').includes(m.from))
  if (hits.length <= 1) return { ...m, file: hits[0] ?? m.file }
  throw new Error(
    `锚点「${m.from.slice(0, 30)}…」跨多个技能文件命中（${hits.map((f) => f.split(/[\\/]/).pop()).join(', ')}）；` +
      `换一个只在目标文件里出现的锚点`,
  )
}
