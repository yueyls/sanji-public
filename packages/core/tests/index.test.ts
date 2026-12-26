// tests/index.test.ts — S8b 验证：唯一对外面（导出面正确 + 不导出内部）
import { test } from 'node:test'
import assert from 'node:assert/strict'
import * as core from '../src/index.ts'

test('S8b 现行用例全部从包根导出，旧关系不再导出', () => {
  const expected = ['initCmd', 'listCmd', 'lookupCmd', 'statusCmd', 'updateCmd', 'markCmd', 'noteCmd']
  for (const name of expected) {
    assert.equal(typeof (core as Record<string, unknown>)[name], 'function', '缺用例：' + name)
  }
  assert.equal('consumeCmd' in core, false)
  assert.equal('traceCmd' in core, false)
})

test('S8b `run` 的两个用例【不再导出】—— 实体不绑会话之后它们不存在了', () => {
  // 若把 `runPrepareCmd` / `attachSessionCmd` 加回导出面，会重新拾起"实体绑会话"机制，这条必须红
  const m = core as Record<string, unknown>
  assert.equal(m.runPrepareCmd, undefined, 'runPrepareCmd 不该还在导出面')
  assert.equal(m.attachSessionCmd, undefined, 'attachSessionCmd 不该还在导出面')
})

test('S8b 运行时三项导出（runInContext / ctxDataRoot / ctxFS）+ DATA_ROOT_DIR', () => {
  assert.equal(typeof core.runInContext, 'function')
  assert.equal(typeof core.ctxDataRoot, 'function')
  assert.equal(typeof core.ctxFS, 'function')
  assert.equal(core.DATA_ROOT_DIR, '.sanji', 'DATA_ROOT_DIR 必须从包根可见（preset 不得再写一遍 .sanji）')
})

test('S8b 错误面导出', () => {
  assert.equal(typeof core.SanjiError, 'function')
  assert.equal(typeof core.isSanjiError, 'function')
  assert.equal(typeof core.formatSanjiError, 'function')
  // 零外部消费者，`SANJI_ERROR_CODES` 不该出现在对外面
  assert.equal('SANJI_ERROR_CODES' in core, false, '零外部消费者的常量不该在对外面上')
})

test('S8b ⭐ 导出面【不含内部】：fsp / cas / paths 全函数 / yaml 都不可见', () => {
  const keys = Object.keys(core)
  // 这份清单只列真实存在的内部符号。若列不存在的名字，断言会变成"不存在的名字没被导出" ⇒ 恒真、测不出东西
  for (const internal of [
    // fsp 门面
    'writeText', 'writeTextExclusive', 'readText', 'stat', 'exists', 'remove', 'isFile', 'isDir',
    'readDirEntries', 'readDirNames',
    // CAS 原语
    'updateEntity', 'isStaleVersionError', 'DEFAULT_CAS_RETRIES',
    // paths（只允许 DATA_ROOT_DIR / DATA_ROOT_DIR_RE / entityDir 出门）
    'entityFile', 'parseDirName', 'dayDir', 'date8Of', 'dataRoot', 'yearMonth',
    'splitDate', 'isYearMonthDir', 'isDayDir',
    // yaml（dumpYaml / loadYamlText 是内部实现；文件进出那对已删）
    'dumpYaml', 'loadYamlText',
    // 领域内部
    'assertEntityName', 'isSafeRelPath', 'serializeEntity', 'parseEntity',
    'sourcesOf', 'normalizeRelPath', 'findEntityFileById', 'scanLeafDirs',
  ]) {
    assert.equal(keys.includes(internal), false, `${internal} 是内部实现，不该出现在对外面上`)
  }
  // scanEntities / loadEntity 是导出的门面读取能力，若不导出，list/status/trace 拿不到扫描结果（见 index.ts）
  assert.equal(keys.includes('scanEntities'), true)
  assert.equal(keys.includes('loadEntity'), true)
  // DATA_ROOT_DIR_RE 是 dataRootDir 值卫生的唯一判据，不出门会被抄成第二份规则（见 index.ts）
  assert.equal(keys.includes('DATA_ROOT_DIR_RE'), true, '判据必须出门，否则会被抄成第二份')
})

test('S8b ⭐⭐ scanEntities / loadEntity 必须导出：否则 list/status/trace 无法被调用', () => {
  // 若导出面不含扫描能力，list/status/trace 拿不到扫描结果，无法被调用
  assert.equal(typeof core.scanEntities, 'function')
  assert.equal(typeof core.loadEntity, 'function')
  // 若 `entityDir` 出门，会诱导按 yaml 的 name 重算路径；渲染目录要用引擎交出的 `r.dir`（见 preset/lib/tool.ts）
  assert.equal(
    'entityDir' in core,
    false,
    'entityDir 不该出门：它的既定用途已被 `r.dir` 取代，导出会诱导人重算路径',
  )
})

test('S8b 导出面规模受控（对比旧 index.ts 的约 90 个导出）', () => {
  const keys = Object.keys(core)
  for (const name of ['topicContext', 'reviseDocument', 'checkRelations']) assert.ok(keys.includes(name))
  assert.ok(keys.length <= 33, `对外面应保持小而稳，实际 ${keys.length} 个：${keys.join(', ')}`)
  assert.ok(keys.length >= 15, `导出太少，可能漏了：${keys.join(', ')}`)
})
