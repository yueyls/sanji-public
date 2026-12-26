import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readFileSync } from 'node:fs'
import { main } from '../src/main.ts'
import { formatVersion, getVersion } from '../src/version.mjs'

test('CLI 版本跟随源码而非调用目录，且与插件和 UI 同版', async () => {
  const info = getVersion()
  for (const name of ['cli', 'preset', 'ui', 'core']) {
    const meta = JSON.parse(readFileSync(new URL(`../../${name}/package.json`, import.meta.url), 'utf8'))
    assert.equal(info.version, meta.version)
  }
  const client = readFileSync(new URL('../../ui/client.js', import.meta.url), 'utf8')
  assert.ok(client.includes(`const sanjiVersion = '${info.version}-dev'`))
  for (const flag of ['--version', '-v', 'version']) {
    const lines: string[] = []
    assert.equal(await main([flag], { cwd: 'not-a-project', stdout: s => lines.push(s), stderr: assert.fail }), 0)
    assert.deepEqual(lines, ['sanji ' + formatVersion(info)])
  }
})

test('构建信息区分干净提交、本地修改和无 Git 源码', () => {
  const build = { version: '1.2.3', revision: 'ab10122', dirty: false }
  assert.equal(formatVersion(build), '1.2.3+ab10122')
  assert.equal(formatVersion({ ...build, dirty: true }), '1.2.3+ab10122.dirty')
  assert.equal(formatVersion({ ...build, revision: 'unknown' }), '1.2.3-dev')
})
