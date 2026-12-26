import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

export function getVersion() {
  const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  const source = { version, revision: 'unknown', dirty: false }
  const cwd = fileURLToPath(new URL('../../../', import.meta.url))
  if (!existsSync(new URL('../../../.git', import.meta.url))) return source
  try {
    const git = (...args) => execFileSync('git', ['--no-optional-locks', ...args], {
      cwd, encoding: 'utf8', timeout: 4000, stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
    const revision = git('rev-parse', '--short', 'HEAD')
    const dirty = !!git('status', '--porcelain', '--', 'packages', 'tools')
    return { version, revision, dirty }
  } catch {
    return source
  }
}

export function formatVersion({ version, revision, dirty }) {
  return revision === 'unknown' ? `${version}-dev` : `${version}+${revision}${dirty ? '.dirty' : ''}`
}
