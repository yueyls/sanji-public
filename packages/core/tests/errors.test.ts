// tests/errors.test.ts — S1 验证：六个错误码 / isSanjiError / formatSanjiError
import { test } from 'node:test'
import assert from 'node:assert/strict'
import {
  SanjiError,
  SANJI_ERROR_CODES,
  isSanjiError,
  formatSanjiError,
} from '../src/infra/errors.ts'

test('S1 六个错误码：恰好 6 个，且与设计一致', () => {
  // 凡数数必须列出被数的每一项
  assert.deepEqual(
    [...SANJI_ERROR_CODES],
    ['USAGE', 'NOT_FOUND', 'CONFLICT', 'VALIDATION', 'DEADLOCK', 'IO'],
  )
  assert.equal(SANJI_ERROR_CODES.length, 6)
})

test('S1 code / message / hint 正确挂上', () => {
  const e = new SanjiError('NOT_FOUND', '实体 x 不存在', '用 sanji_list 查看已有实体')
  assert.equal(e.code, 'NOT_FOUND')
  assert.equal(e.message, '实体 x 不存在')
  assert.equal(e.hint, '用 sanji_list 查看已有实体')
  assert.equal(e.name, 'SanjiError')
})

test('S1 hint 缺省为空串（不是 undefined）', () => {
  assert.equal(new SanjiError('IO', 'boom').hint, '')
})

test('S1 isSanjiError：认得 SanjiError，不认普通 Error', () => {
  assert.equal(isSanjiError(new SanjiError('USAGE', 'x')), true)
  assert.equal(isSanjiError(new Error('x')), false)
  assert.equal(isSanjiError(undefined), false)
  assert.equal(isSanjiError(null), false)
  assert.equal(isSanjiError('SanjiError'), false)
  assert.equal(isSanjiError({ code: 'USAGE', message: 'x' }), false) // 鸭子类型不算，要真实例
})

test('S1 formatSanjiError 渲染格式：带 hint 两行，不带 hint 一行', () => {
  assert.equal(
    formatSanjiError(new SanjiError('CONFLICT', '实体已了结', '先 sanji_mark active')),
    '[sanji:CONFLICT] 实体已了结\n提示：先 sanji_mark active',
  )
  assert.equal(
    formatSanjiError(new SanjiError('IO', '沙箱拒绝写入')),
    '[sanji:IO] 沙箱拒绝写入',
  )
})

test('S1 ⭐⭐ formatSanjiError 对非 SanjiError 【就地渲染】，不再抛（W-2 修复）', () => {
  // 工具层是 `catch (e) { return formatSanjiError(e) }`
  // ⇒ 若原样抛出，工具 execute 会 rejected，设计承诺的「中文 + hint」与「必审 fail-closed」文案全失效
  const out = formatSanjiError(new TypeError('path must be a string'))
  assert.match(out, /内部错误/, '要明确标注这不是业务错误')
  assert.match(out, /TypeError/, '原始类型名要保留')
  assert.match(out, /path must be a string/, '原始 message 要保留（不被改写）')
  assert.match(out, /提示：/, '要有 hint（设计承诺"消息一律中文，带 hint"）')
  // 若给内部错误套上业务码，会伪装成六个定死全集里的一个业务错误
  assert.doesNotMatch(out, /\[sanji:(USAGE|NOT_FOUND|CONFLICT|VALIDATION|DEADLOCK|IO)\]/, '不该伪装成业务错误')
})

test('S1 formatSanjiError 对非 Error 值也不抛', () => {
  for (const v of ['字符串', 42, undefined, null, { weird: true }]) {
    const out = formatSanjiError(v)
    assert.equal(typeof out, 'string', '对 ' + String(v) + ' 应返回文本')
    assert.match(out, /内部错误/)
  }
})
