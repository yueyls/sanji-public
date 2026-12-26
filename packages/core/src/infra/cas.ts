// infra/cas.ts — CAS 原语

// 多个会话可能同时改同一个 entity.yaml，load → mutate → save 会静默丢失更新
// 进程内锁跨会话无效
// 版本不符（CAS 冲突）重读重试，其它错误与 fn 抛的 SanjiError 立即抛不重试
// closed 拒绝是领域拒绝，若当冲突反复重试会报「账本并发冲突」，错误信息与真实原因不符
import { SanjiError } from './errors.ts'
import * as fsp from './fsp.ts'
import * as yaml from './yaml.ts'
import { assertLedgerId, ensureEventIds } from '../domain/entity.ts'
import { assertManagedPath } from './managed-path.ts'
import { dataRoot } from './paths.ts'

/** 默认重试次数（够覆盖正常竞争；再多说明有别的写入者在长跑）。 */
export const DEFAULT_CAS_RETRIES = 5

/**
 * 「版本/存在性不符」的判定有两类，都要认
 *
 * 宿主码：replaceIfVersion 版本不符或目标不见了给 FS_STALE_VERSION，
 * createIfAbsent 撞已存在给 FS_NOT_OBSERVED 而不是 STALE
 * 回退路径守卫必须抛带 FS_* 码或 staleVersion 标记的错误，抛裸 SanjiError('CONFLICT') 时
 * 本函数返回 false，updateEntity 直接 throw 永不重试，两个并发写账本都成功导致 CAS 守卫失效
 */
const STALE_CODES = new Set(['FS_STALE_VERSION', 'FS_NOT_OBSERVED'])

/** 这个错误是不是版本/存在性不符（可重试） */
export function isStaleVersionError(e: unknown): boolean {
  if (!e || typeof e !== 'object') return false
  // 宿主码
  const code = (e as { code?: unknown }).code
  if (typeof code === 'string' && STALE_CODES.has(code)) return true
  // 回退路径的显式标记
  if ((e as { staleVersion?: unknown }).staleVersion === true) return true
  return false
}

/**
 * 读-改-写一个实体的账本，冲突则重试
 *
 * fn 只能做只读校验，不能有外部写副作用，冲突时被重跑会让副作用执行两次
 * 语义检查要放进 fn，先查再写两步之间有窗口，别的会话可能恰好在此刻写入，
 * fn 跑在刚读到的版本上且写是带 replaceIfVersion 的同一次操作
 * fn 抛的错是领域拒绝，直接冒泡出本函数、不重试，根本走不到第 3 步的写
 *
 * @param file 目标账本文件（entity.yaml）
 * @param fn   拿到当前实体改它，或抛 SanjiError 表示领域拒绝
 */
export async function updateEntity<T>(
  file: string,
  fn: (e: Record<string, unknown>) => T | Promise<T>,
  opts: { retries?: number; id?: string } = {},
): Promise<T> {
  const retries = opts.retries ?? DEFAULT_CAS_RETRIES
  let staleCount = 0

  for (let i = 0; i < retries; i++) {
    // 1. 拿版本 + 内容（version 原样透传，绝不 String() 化，那会毁掉 CAS 的身份）
    await assertManagedPath(dataRoot(), file, '实体账本')
    const info = await fsp.stat(file)
    if (info === undefined) {
      throw new SanjiError('NOT_FOUND', '账本不存在：' + file, '用 sanji_list 查看已有实体，确认 id 拼写')
    }
    const text = await fsp.readText(file)
    const entity = (yaml.loadYamlText(text) ?? {}) as Record<string, unknown>
    // 旧事件缺 id 按原数组位置派生并在这次写入时持久化，只读路径不迁移，
    // 位置在过滤 null / 坏条目之前确定
    ensureEventIds(entity.event_log)

    if (
      typeof entity.id !== 'string' ||
      entity.id === '' ||
      typeof entity.name !== 'string' ||
      entity.name === ''
    ) {
      throw new SanjiError(
        'VALIDATION',
        '账本缺少 id / name，拒绝改写：' + file,
        '请核对原始资料并从备份恢复。账本 id 必须与实体目录中的 ID 一致。',
      )
    }

    assertLedgerId(file, entity.id, opts.id)
    const result = await fn(entity)
    assertLedgerId(file, entity.id, opts.id)

    // 3. 带版本写（判版本与写是同一次操作）
    try {
      await fsp.writeText(file, yaml.dumpYaml(entity), { kind: 'replaceIfVersion', version: info.version })
      return result
    } catch (e) {
      if (isStaleVersionError(e)) {
        staleCount++ // 版本变了重读重试
        continue
      }
      throw e // 沙箱拒绝 / IO 立即抛，不重试
    }
  }

  throw new SanjiError(
    'CONFLICT',
    `账本并发冲突：重试 ${retries} 次仍失败（${file}）`,
    `已连续 ${staleCount} 次版本冲突。稍后重试；若持续，检查是否有别的会话在写同一实体`,
  )
}

/**
 * 只有转发、又只有测试在用的壳等于多一层间接，本文件不收
 * init 的循环要分别管计数器 CAS、扫目录取 max、实体独占创建（见 app/init.ts），
 * 绑成一个封装会看不清这三件事的先后
 */
