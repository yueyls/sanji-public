import path from 'node:path'
import { SanjiError } from './errors.ts'
import { ctxDataRoot, entityLayout } from './context.ts'

export const DATA_ROOT_DIR = '.sanji'

export const DATA_ROOT_DIR_RE = /^(?!\.{1,2}$)(?!.*[\\/])(?!\.\.)(?!.*\.[\\/])[A-Za-z0-9._-]+$/

export function dataRoot(): string {
  const root = ctxDataRoot()
  if (!root) {
    throw new SanjiError(
      'USAGE',
      '未设置 sanji 数据根。',
      '在工具调用前用 runInContext 注入数据根后重试',
    )
  }
  return root
}

const BARE_ID_RE = /^(\d{8}-\d+)$/
// 名称本身可能含有双连字符，只从末尾提取 ID。
const LEGACY_ID_RE = /^(.+?)--?(\d{8}-\d+)$/

export function acceptsEntityDir(ym: string, day: string, leaf: string): boolean {
  const layout = entityLayout()
  if (layout === 'compatible') return true
  const parsed = parseDirName(leaf)
  return parsed !== null && parsed.legacy === (layout === 'named') && parsed.date === ym.replace('-', '') + day
}

export interface ParsedDirName {
  name: string
  id: string
  date: string
  legacy: boolean
}

/** 从目录名解析 `{ name, id, date, legacy }`，非匹配返回 null */
export function parseDirName(dirName: string): ParsedDirName | null {
  const bare = dirName.match(BARE_ID_RE)
  if (bare) {
    return { name: '', id: bare[1], date: bare[1].slice(0, 8), legacy: false }
  }
  const m = dirName.match(LEGACY_ID_RE)
  if (!m || !m[1].trim() || /^-+$/.test(m[1])) return null
  return { name: m[1], id: m[2], date: m[2].slice(0, 8), legacy: true }
}

export function splitDate(date8: string): { y: string; m: string; d: string } {
  return { y: date8.slice(0, 4), m: date8.slice(4, 6), d: date8.slice(6, 8) }
}

/**
 * { y, m } → 年月目录名 YYYY-MM
 * 月份必须保持两位，拼错会让十月和一月排在同一个名字上（2026-1 与 2026-1），
 * 目录名是排序键（扫描按名字序），顺序会乱
 */
export function yearMonth(y: string, m: string): string {
  return y + '-' + m
}

export function date8Of(date: Date): string {
  return date.toISOString().slice(0, 10).replace(/-/g, '')
}

/**
 * 实体目录 = <dataRoot>/<YYYY>-<MM>/<DD>/<name>--<id>
 * 日期优先从 id 里提取（id 自带 YYYYMMDD），这样 id 与目录天然一致，
 * 不会传错 date 定位到别的日期目录，只有 id 不是标准形态时才回退到 date 参数 / 今天
 */
export function entityDir(id: string, name: string, date?: Date): string {
  const date8 = id.slice(0, 8)
  const valid = /^\d{8}$/.test(date8) && id.charAt(8) === '-'
  const d = valid ? splitDate(date8) : splitDate(date8Of(date ?? new Date()))
  return path.join(dataRoot(), yearMonth(d.y, d.m), d.d, `${name}--${id}`)
}

export function entityFile(id: string, name: string, date?: Date): string {
  return path.join(entityDir(id, name, date), 'entity.yaml')
}

export function dayDir(now: Date): string {
  const d = splitDate(date8Of(now))
  return path.join(dataRoot(), yearMonth(d.y, d.m), d.d)
}

/**
 * 数据根下的年月目录名（用于扫描，只收 YYYY-MM）
 * 年月合并成一个判定，同时兼任防线：数据根下还有 view.json 这类非实体项，
 * 只收这个形状让它们天然被跳过
 */
export function isYearMonthDir(name: string): boolean {
  return /^\d{4}-\d{2}$/.test(name)
}

export function isDayDir(name: string): boolean {
  return /^\d{2}$/.test(name)
}

/**
 * 把 id 拆成 [日期, 序号] 两个数值（畸形 id 给 null）
 * 序号用 Number 并判 isSafeInteger，与 init.ts 的 parseSeqNumber 同一纪律，
 * 形状不对就不认，避免变成能参与比较的怪值
 */
function parseIdParts(id: string): [number, number] | null {
  const m = /^(\d{8})-(\d+)$/.exec(id)
  if (!m) return null
  const d = Number(m[1])
  const s = Number(m[2])
  return Number.isSafeInteger(d) && Number.isSafeInteger(s) ? [d, s] : null
}

/**
 * 实体 id 排序的唯一判据，数值比较先日期再序号
 * 字符串比较在序号 ≥10 时失效，'9' > '1' 会把 -9 排在 -12 前面，
 * 建 12 个实体会让最新的 12 排在第 9 位
 * localeCompare 依赖运行环境的 locale，同一份数据在 zh-CN 与 en-US 上顺序不同，
 * ['乙','e0','甲','a'] 在两种 locale 下给出相反答案，输出稳定达不到
 * 所以用数值比较，畸形 id 排最后，两个都畸形时退回码点序给确定结果
 */
export function compareEntityId(a: string, b: string): number {
  const ka = parseIdParts(a)
  const kb = parseIdParts(b)
  if (ka && kb) return ka[0] - kb[0] || ka[1] - kb[1]
  if (ka) return -1 // 合法的在前
  if (kb) return 1
  return a < b ? -1 : a > b ? 1 : 0 // 两个都畸形：退回码点序（确定性）
}

/**
 * 目录名排序的判据（同 id 多目录时的裁决用），刻意用码点序不用 localeCompare
 * 这里要的是确定性，localeCompare 依赖 locale，同一份数据在不同机器上结论可能不同，
 * 同 id 双目录取 name 最小这条规则会变成不确定的
 * zh-CN 下 'e0'.localeCompare('乙') === 1 而码点序里 'e0' < '乙'，两种序给出相反答案
 */
export function compareDirName(a: string, b: string): number {
  return a < b ? -1 : a > b ? 1 : 0
}
