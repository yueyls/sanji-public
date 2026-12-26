// infra/yaml.ts — YAML 序列化（纯函数，不碰文件系统）
//
// 依赖钉在 js-yaml@^4 不是 ^5 或 latest：4.3.2 的 import yaml from 'js-yaml' 有 default export，
// 5.4.3 改成具名导出会报 SyntaxError: does not provide an export named 'default'，装最新版会直接崩
//
// 本模块只有两个函数且都是字符串进出，文件级的 loadYaml(file) / saveYaml(file, data) 不许加回来：
// cas.updateEntity 要读文件 + 解析分两步（先 stat 拿 version 再 readText，合成一个 loadYaml 拿不到 version），
// init 只序列化成字符串交给 writeTextExclusive 不回读，谁真需要直接 loadYamlText(await fsp.readText(f)) 一行
// 本模块不 import fsp，YAML 序列化不该依赖 fs
//
// 三条已验证的性质（保证 entity.yaml 的往返不失真）：
//   ① ISO 时间戳 dump 成带引号，load 回来是 string 而不是 Date
//   ② Norway problem 不适用：yes/no/on/off/y/n/null/~/123/1.0 全部带引号，load 回来仍是 string
//   ③ 中文原样输出（不转义）
import yaml from 'js-yaml'

/**
 * 序列化成 YAML 文本（供 CAS 的独占创建/版本写直接用字符串）
 * lineWidth: 120 是继承的序列化参数
 * dump 会丢弃注释与格式，entity.yaml 是机器文件，笔记要写别的文件
 */
export function dumpYaml(data: unknown): string {
  return yaml.dump(data, { lineWidth: 120 })
}

/**
 * 解析 YAML 文本（同步）
 * entity.yaml 的所有读写路径拿到的都是字符串不是文件， cas.updateEntity 先 fsp.readText 再解析
 * （为了同时拿到 version），init 只 dump 不解析
 */
export function loadYamlText(text: string): unknown {
  return yaml.load(text)
}
