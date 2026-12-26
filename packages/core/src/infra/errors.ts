// infra/errors.ts — sanji 错误类型（纯基础设施，无业务依赖）
//
// 六个错误码是全集：
//   USAGE       调用方用错（缺参、name 非法）
//   NOT_FOUND   实体不存在
//   CONFLICT    状态不允许（closed / 已有活会话 / CAS 重试耗尽）
//   VALIDATION  数据不合规（files 含绝对路径或 .. 逃逸）
//   DEADLOCK    自消费（from === to）
//   IO          文件或宿主服务失败
//
// 不加 ERROR_CODES 映射表与 exitError，exitError 是 CLI 出口（process.exit），
// 本仓库没有命令行入口，加进来就是零消费者的死代码

/** 六个错误码（字符串字面量联合，不用 enum，strip-only 模式不支持 enum） */
export type SanjiErrorCode = 'USAGE' | 'NOT_FOUND' | 'CONFLICT' | 'VALIDATION' | 'DEADLOCK' | 'IO'

/** 全部错误码的可枚举清单（供测试与校验用，顺序与上表一致） */
export const SANJI_ERROR_CODES: readonly SanjiErrorCode[] = [
  'USAGE',
  'NOT_FOUND',
  'CONFLICT',
  'VALIDATION',
  'DEADLOCK',
  'IO',
] as const

/**
 * sanji 统一错误
 * hint 必须给出怎么修而不是复述错误，例「用 list 查看已有实体，确认 id 拼写」而不是「实体不存在」
 */
export class SanjiError extends Error {
  readonly code: SanjiErrorCode
  readonly hint: string

  constructor(code: SanjiErrorCode, message: string, hint = '') {
    super(message)
    this.name = 'SanjiError'
    this.code = code
    this.hint = hint
  }
}

export function isSanjiError(e: unknown): e is SanjiError {
  return e instanceof SanjiError
}

/**
 * 渲染成模型读的文本 `[sanji:CODE] message\n  提示：hint`
 * 非 SanjiError 不许再抛：写成 if (!isSanjiError(e)) throw e 时工具层
 * catch (e) { return formatSanjiError(e) } 会 reject，消息一律中文带 hint 这条承诺失效，
 * 模型看到未经渲染的宿主原始错误，所以渲染成一条明确标注为内部错误的文本
 * 原始 message 与类型原样保留在文本里，只是不伪装成业务错误（六个码是全集，宿主异常不属于任何一类）
 */
export function formatSanjiError(e: unknown): string {
  if (isSanjiError(e)) {
    return '[sanji:' + e.code + '] ' + e.message + (e.hint ? '\n提示：' + e.hint : '')
  }
  const name = e instanceof Error ? e.constructor.name : typeof e
  const msg = e instanceof Error ? e.message : String(e)
  return (
    '[sanji] 内部错误（非 SanjiError）：' + name + ': ' + msg +
    '\n提示：这是实现或宿主侧的缺陷，不是你的用法问题；请把这条原文报告出来。' +
    '\n（设计上工具不该抛出，所以这条被就地渲染成文本；原始错误信息未被改写。）'
  )
}
