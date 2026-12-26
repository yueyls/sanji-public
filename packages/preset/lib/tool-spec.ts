// lib/tool-spec.ts — 工具规格的类型（与 tools.ts 分开，让纯数据表零依赖）
// 这里不 import @sanji/core，数据表与 schema 构造才能被 node --test 直接加载断言（V2 判据）

/** 一个工具的参数描述（会被 `paramsToSchema` 转成 JSON Schema）。 */
export interface ParamSpec {
  type?: string
  description?: string
  enum?: readonly string[]
  items?: Record<string, unknown>
  /** true = 必填 */
  required?: boolean
  [k: string]: unknown
}

/** 一个工具的完整规格。 */
export interface ToolSpec {
  name: string
  description: string
  params: Record<string, ParamSpec>
  /**
   * 非空返回值 = 必审（返回的是给审批弹窗看的理由文本）
   * 不写 = 走放行（读类 / 常规写）
   */
  approval?: (args: Record<string, unknown>, exec: unknown) => string | undefined
  /**
   * true = 宿主可延迟加载这个工具的 schema
   * 只用于旧调用兼容的 sanji_mark，主工具是 sanji_update
   */
  deferLoading?: true
}

/**
 * 参数 spec → registry-ready JSON Schema
 * additionalProperties: false 让模型不能塞未声明的字段
 */
export function paramsToSchema(params: Record<string, ParamSpec>): Record<string, unknown> {
  const properties: Record<string, unknown> = {}
  const required: string[] = []
  for (const [key, spec] of Object.entries(params)) {
    const { required: isRequired, ...rest } = spec
    properties[key] = rest
    if (isRequired) required.push(key)
  }
  return { type: 'object', properties, required, additionalProperties: false }
}
