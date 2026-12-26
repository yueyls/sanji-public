// app/init.ts — init 用例：分配 id + 建实体
//
// 预留必须与 name 无关，实体路径 <YYYY>-<MM>/<DD>/<name>--<id>/entity.yaml 含 name，
// 两个并发 init 用不同 name 时路径根本不同，createIfAbsent 各自成功谁也不排斥谁，
// 8 个并发 8 个不同 name 会都拿到 20261010-1，而 scanEntities 是 Map<id, …>，
// 同 id 只保留一个，另外 7 个实体静默消失，所以预留的键只能是日期
//
// 分配路径里不许出现删除：DSH 的 ctx.fs 不提供删除方法，宿主存储不映射到本地盘时
// 预留会永久滞留；fs.rmSync 在含中文的路径上会让进程崩掉（退出码 -1073740791 / 0xC0000409），
// 而 sanji 的路径天然含中文，正解是当天一个计数器文件单调自增 + CAS 从不删除任何东西
//
// 机制：<YYYY>-<MM>/<DD>/.seq 内容是当天已分配到第几号
//   文件不存在 ⇒ createIfAbsent 写入候选值（成功即拿到它）
//   已存在 ⇒ 读出来算候选，用 replaceIfVersion 写回（版本变了重读重试）
//
// 写回值 = 候选值 = 返回值必须是同一个数，调用方拿到的是返回值
// 若返回值另算 Math.max(next, fromDirs + 1)，fromDirs 来自 CAS 之外的目录扫描，
// 只要 fromDirs + 1 > next，max() 就把两两不同的 next 折叠成同一个号，
// 计数器永不落后于目录时 max() 退化为恒等，CAS 保证的两两不同直接传到调用方
//
// 还要扫目录取 max，计数器只增但人手建的目录它不知道，取 max(计数器 + 1, 扫到的最大序号 + 1)
// 既满足删除后不复用又吸收外部干预，max 必须在算候选时取不能在返回时取
//
// .seq 是纯协调用的点前缀文件（parseDirName 与扫描天然忽略），每天一个从不删除
import path from 'node:path'
import { dataRoot, dayDir, date8Of, parseDirName } from '../infra/paths.ts'
import { assertManagedPath } from '../infra/managed-path.ts'
import {
  assertEntityName,
  routingFields,
  assertEntryPath,
  newEventId,
  serializeEntity,
  observeEntry,
} from '../domain/entity.ts'
import { SanjiError } from '../infra/errors.ts'
import { isStaleVersionError } from '../infra/cas.ts'
import * as fsp from '../infra/fsp.ts'
import type { EntryInfo, SanjiEntity } from '../domain/entity.ts'

export interface InitResult {
  entity: SanjiEntity
  /** 实体目录的绝对路径（供渲染返回文本） */
  dir: string
  /** 入口事实（未指定入口三项 null，指定且存在为 true，不存在为 false） */
  entry: EntryInfo
}

/**
 * 当天计数器的文件名（点前缀让 parseDirName 与扫描天然忽略它）
 * 不是 sanji 的产物也不是实体，是纯协调用的文件，每天一个从不删除
 */
const SEQ_FILE = '.seq'

/**
 * 重试上限，每一轮只有一个并发者能 CAS 成功，其余重读重试，
 * 第 K 个并发者最多需要 K 轮，上限要大于预期的并发 init 数
 */
const INIT_RETRIES = 64

/**
 * .seq 与目录序号共用的唯一判据，只认十进制自然数且必须是 safe integer
 * 不能用 Number.parseInt + Number.isFinite，那个组合区分不了合法序号与超出安全范围的浮点，
 * Number.parseInt('999999999999999999999', 10) 是 1e+21 而 Number.isFinite(1e+21) 仍为 true，
 * init 会建出 <name>--20261012-1e+21 这样不匹配 ID_RE 的目录，parseDirName 返回 null，
 * scanEntities / list / status / trace 全看不到它
 * 毒在目录名上时 fromDirs 每次都重扫，会持续把每个新实体的号抬成 1e+21 且不自愈，
 * parseInt 与 Number 在这里不等价（parseInt('1e+21') 是 1 而 Number('1e+21') 是 1e21），
 * 先用 /^\d+$/ 把科学计数法整个排除，两条路都堵住
 * 返回 null 而不是抛错，调用方当没读到处理，下一轮写回健康值让 .seq 自愈，
 * 抛错会把数据根里有一个畸形目录变成整个 sanji 不能建实体
 */
export function parseSeqNumber(text: string): number | null {
  const t = text.trim()
  if (!/^\d+$/.test(t)) return null // 空 / 垃圾 / 负号 / 科学计数法 / 带小数 一律不认
  const n = Number(t)
  return Number.isSafeInteger(n) ? n : null // 超界 当没读到
}

/**
 * 扫当天目录里已被实体占用的最大序号（吸收人手建的目录）
 * 判据走 parseSeqNumber（与 .seq 同一个函数），Name.parseInt 会把畸形目录的序号读成 1e21
 */
async function maxSeqFromDirs(day: string, seqPrefix: string): Promise<number> {
  let maxSeq = 0
  for (const entry of await fsp.readDirNames(day)) {
    const parsed = parseDirName(entry)
    if (!parsed || !parsed.id.startsWith(seqPrefix)) continue
    const seq = parseSeqNumber(parsed.id.slice(seqPrefix.length))
    if (seq !== null) maxSeq = Math.max(maxSeq, seq)
  }
  return maxSeq
}

/**
 * 分配一个全局唯一的序号（当天范围内），单调自增 + CAS
 * 它从不删除任何东西（这正是它不用预留文件的原因）
 * 不变量：写回值 = 候选值 = 返回值，必须是同一个数
 * 写回 next 而返回 Math.max(next, fromDirs + 1) 时，fromDirs 来自 CAS 之外的目录扫描，
 * 只要 fromDirs + 1 > next，max() 就把两两不同的 next 折叠成同一个号，
 * 并发 init 拿到同一个 id，<name>--<id> 路径不同让两个目录都建成，
 * 而 scanEntities 是 Map<id, …> 同 id 只留一个，其余静默消失
 * 写回值 = 返回值时计数器永不落后于目录，max() 退化为恒等，
 * 每个并发者的候选值只由 CAS 保证的 cur 决定，两两不同
 * CAS 保证拿到不同的号只对 next 成立，对返回值不成立，而返回值才是调用方拿到的 id
 */
async function allocateSeq(day: string, seqPrefix: string, retries: number): Promise<string> {
  const seqFile = path.join(day, SEQ_FILE)
  await assertManagedPath(dataRoot(), seqFile, '实体计数器')

  for (let i = 0; i < retries; i++) {
    // ① 吸收人手建的目录，扫到的 max 也要算进来
    const fromDirs = await maxSeqFromDirs(day, seqPrefix)

    // ② 读计数器
    const info = await fsp.stat(seqFile)
    if (info === undefined) {
      // 还没人建过，先算候选再把同一个数独占创建进去
      // 写成 writeTextExclusive(seqFile, '1\n') 再返回 Math.max(1, fromDirs + 1)
      // 就是写的是 1 返回的是 fromDirs+1，两个并发者都走这一支时会拿到同一个号，
      // 这一支恰恰是 .seq 缺席（备份/复制丢了点文件）之后必然走的那条
      const candidate = Math.max(1, fromDirs + 1)
      const got = await fsp.writeTextExclusive(seqFile, String(candidate) + '\n')
      if (got === 'written') {
        return seqPrefix + String(candidate) // 与写入值同源
      }
      continue // 别人先建了重读
    }

    const text = await fsp.readText(seqFile)
    const cur = parseSeqNumber(text)
    // 候选 = max(计数器 + 1, 目录 max + 1)，这一个数同时用于写回与返回
    const candidate = Math.max((cur ?? 0) + 1, fromDirs + 1)

    // ③ CAS 写回，判版本与写是同一次操作，并发下只有一个能成功
    try {
      await fsp.writeText(seqFile, String(candidate) + '\n', {
        kind: 'replaceIfVersion',
        version: info.version,
      })
      return seqPrefix + String(candidate) // 与写入值同源
    } catch (e) {
      if (isStaleVersionError(e)) continue // 版本变了重读重试
      throw e // 沙箱拒绝 / IO 立即抛
    }
  }

  throw new SanjiError(
    'CONFLICT',
    `id 分配连续 ${retries} 次冲突（当天并发 init 过多）`,
    '稍后重试；若持续，检查当天目录是否有大量残留',
  )
}


/**
 * 建一个实体
 * 并发安全靠 allocateSeq 的 CAS 自增（与 name 无关，不同 name 的并发也被正确串行化）
 */
export async function initCmd(input: { name: string; project?: string; scope?: string; entry?: string | null }): Promise<InitResult> {
  const name = assertEntityName(input.name)
  const fields = routingFields(input)
  const entry = assertEntryPath(input.entry)
  if (Object.hasOwn(input, 'sources')) {
    throw new SanjiError('USAGE', 'sources 已退役', '可在入口或交付说明中引用已有成果与授权文件路径')
  }

  const now = new Date()
  const date8 = date8Of(now)
  const seqPrefix = date8 + '-'
  const day = dayDir(now)

  // 所有新事件 ID 在创建重试循环外固定，一次调用只生成一次，
  // 即使实体文件撞了重来也不会改变这次调用的事件身份
  const initEventId = newEventId()

  let lastId = ''
  for (let attempt = 0; attempt < INIT_RETRIES; attempt++) {
    const id = await allocateSeq(day, seqPrefix, INIT_RETRIES)
    lastId = id

    // 新形态目录名就是 <id>（不再携带实体名，旧 <name>--<id> 继续可读）
    const dir = path.join(day, id)
    const file = path.join(dir, 'entity.yaml')
    await assertManagedPath(dataRoot(), file, '实体账本')

    // 发布前完成入口存在性/边界/IO 校验，宿主缺 contains、非法链接、
    // 目录入口、权限错误都在这里失败，失败时不写账本不做删除回滚
    // 目录还不存在，但 assertContained/stat 会解析最近存在祖先并观察到 IO 错误
    let entryInfo: EntryInfo = { path: null, absolutePath: null, exists: null }
    if (entry !== null) {
      entryInfo = await observeEntry({ id, name, status: 'active', entry, dir, event_log: [] })
    }

    const entity: SanjiEntity = {
      id,
      name,
      ...fields,
      status: 'active',
      ...(entry !== null ? { entry } : {}),
      event_log: [{ id: initEventId, at: new Date().toISOString(), type: 'init' }],
    }

    const outcome = await fsp.writeTextExclusive(file, serializeEntity(entity))
    if (outcome === 'written') {
      // 返回本次成功创建的对象本身（含 dir），不写后回读并发的新状态
      return { entity: { ...entity, dir }, dir, entry: entryInfo }
    }
    // 'exists' 这个号已被实体占了（计数器落后于现实，如有人手写过），再分配一个
  }

  throw new SanjiError(
    'CONFLICT',
    `建实体连续 ${INIT_RETRIES} 次撞车（最后尝试：${lastId}）`,
    `稍后重试；若持续，检查当天目录 ${day} 是否有大量同名残留`,
  )
}
