import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { load } from 'js-yaml'

export const name = 'skill-sanji'
export const inject = ['skills']

export function apply(ctx) {
  const url = new URL('./skills/sanji-core/SKILL.md', import.meta.url)
  const text = readFileSync(url, 'utf8')
  const header = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text)
  if (!header) throw new Error('Missing sanji-core skill frontmatter')
  const { name: skillName, description, metadata } = load(header[1])
  const skill = {
    name: skillName, description, metadata, provider: name, source: 'bundled',
    path: fileURLToPath(url),
    resourceBase: { kind: 'directory', path: fileURLToPath(new URL('.', url)) },
    invocation: { modelInvocable: true, userInvocable: true },
  }
  ctx.skills.registerProvider(() => ({
    name,
    list: async () => [{ ...skill, rank: 600, locator: url }],
    get: async () => ({ ...skill, content: text.slice(header[0].length).trim() }),
  }))
}
