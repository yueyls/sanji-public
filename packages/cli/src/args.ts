import { SanjiError } from '@sanji/core'

export interface OptionSpec {
  type: 'string' | 'boolean' | 'multi'
}

export type OptionSpecs = Record<string, OptionSpec>

export interface ParsedArgs {
  positionals: string[]
  values: Record<string, string | boolean | string[]>
}

export function usageError(message: string, hint = ''): SanjiError {
  return new SanjiError('USAGE', message, hint)
}

export function parseArgs(tokens: string[], specs: OptionSpecs, commandLabel: string): ParsedArgs {
  const positionals: string[] = []
  const values: Record<string, string | boolean | string[]> = {}
  const known = Object.keys(specs).sort()
  let onlyPositionals = false

  const failUnknown = (flag: string): never => {
    throw usageError(
      `${commandLabel} 不认识选项 ${flag}`,
      known.length > 0 ? `可用选项：${known.map((n) => '--' + n).join('、')}；运行 sanji help ${commandLabel} 看用法` : `运行 sanji help 看用法`,
    )
  }

  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i]
    if (onlyPositionals) {
      positionals.push(t)
      continue
    }
    if (t === '--') {
      onlyPositionals = true
      continue
    }
    if (t === '-h') {
      values.help = true
      continue
    }
    if (!t.startsWith('-') || t === '-') {
      positionals.push(t)
      continue
    }
    if (!t.startsWith('--')) throw failUnknown(t)

    let name = t.slice(2)
    let inline: string | undefined
    const eq = name.indexOf('=')
    if (eq >= 0) {
      inline = name.slice(eq + 1)
      name = name.slice(0, eq)
    }
    const spec = specs[name]
    if (!Object.hasOwn(specs, name)) throw failUnknown('--' + name)

    if (spec.type === 'boolean') {
      if (inline !== undefined) throw usageError(`选项 --${name} 是开关，不接受值`, `直接写 --${name}`)
      values[name] = true
      continue
    }
    const dup = spec.type !== 'multi' && Object.hasOwn(values, name)
    if (dup) throw usageError(`选项 --${name} 只能出现一次`)
    let value: string | undefined
    if (inline !== undefined) value = inline
    else {
      const next = tokens[i + 1]
      if (next === undefined || next.startsWith('--')) {
        throw usageError(`选项 --${name} 缺少值`, `写成 --${name} <值>`)
      }
      value = next
      i++
    }
    if (spec.type === 'string') {
      values[name] = value
    } else {
      const prev = (values[name] as string[] | undefined) ?? []
      const parts = value.split(',').map((s) => s.trim()).filter((s) => s !== '')
      if (parts.length === 0) throw usageError(`选项 --${name} 缺少值`, `写成 --${name} <值>`)
      values[name] = [...prev, ...parts]
    }
  }
  return { positionals, values }
}

export function stringOpt(parsed: ParsedArgs, name: string): string | undefined {
  const v = parsed.values[name]
  if (v === undefined) return undefined
  if (typeof v !== 'string') throw usageError(`内部错误：选项 --${name} 的类型不是字符串`)
  return v
}

export function boolOpt(parsed: ParsedArgs, name: string): boolean | undefined {
  const v = parsed.values[name]
  if (v === undefined) return undefined
  if (typeof v !== 'boolean') throw usageError(`内部错误：选项 --${name} 的类型不是布尔`)
  return v
}

export function multiOpt(parsed: ParsedArgs, name: string): string[] | undefined {
  const v = parsed.values[name]
  if (v === undefined) return undefined
  if (!Array.isArray(v)) throw usageError(`内部错误：选项 --${name} 的类型不是数组`)
  return v.length > 0 ? v : undefined
}

export function intOpt(parsed: ParsedArgs, name: string, allowNegative = false): number | undefined {
  const raw = stringOpt(parsed, name)
  if (raw === undefined) return undefined
  const re = allowNegative ? /^-?\d+$/ : /^\d+$/
  if (!re.test(raw)) {
    throw usageError(`选项 --${name} 需要${allowNegative ? '整数' : '非负整数'}，收到：${raw}`, `例如 --${name} 3`)
  }
  return Number(raw)
}
