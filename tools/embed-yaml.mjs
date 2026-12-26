// tools/embed-yaml.mjs —— 把 js-yaml 内联进 `packages/ui/client.js`（幂等，可重复跑）
//
// 浏览器 require 只认宿主冻结表（`PLATFORM_MODULES` + 已注册 factory），其余一律抛错，所以 js-yaml 必须内联
// 宿主自定义通道要 Typert `/remote` 产物，第三方搬不动，`client.js` 是发布物，宿主 `fetchBundle` 不解析不打包，没有构建步骤可注入依赖
// 浏览器侧用与 core 相同的 js-yaml 解析器，才能让"读 view.json / 直读账本结果一致"结构上成立
// 自写子集会静默读错：引擎写新形态时两边悄悄不一样
// 账本有锚点：`sources[].files` 与 `event_log[].detail.files` 指向同一数组时 js-yaml 的 `dump` 输出 `&ref_0` / `*ref_0`，解析器必须支持锚点/别名
//
// 用法：
//   node tools/embed-yaml.mjs            # 内联（已内联则替换，幂等）
//   node tools/embed-yaml.mjs --check    # 只检查是否已内联且与源一致（CI/测试用）
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const here = path.dirname(fileURLToPath(import.meta.url))
const repoRoot = path.resolve(here, '..')

const CLIENT = path.join(repoRoot, 'packages', 'ui', 'client.js')
const YAML_SRC = path.join(repoRoot, 'packages', 'core', 'node_modules', 'js-yaml', 'dist', 'js-yaml.min.js')

/** 起止标记：靠它们做幂等替换，不靠找某一行 */
const BEGIN = '// >>> EMBEDDED js-yaml (BEGIN — 由 tools/embed-yaml.mjs 生成，不要手改) >>>'
const END = '// <<< EMBEDDED js-yaml (END) <<<'

const checkOnly = process.argv.includes('--check')

if (!fs.existsSync(YAML_SRC)) {
  console.error('❌ 找不到 js-yaml 产物：' + YAML_SRC + '\n   先 `cd packages/core && npm i`')
  process.exit(2)
}

const raw = fs.readFileSync(YAML_SRC, 'utf8')

// 内联前的四项卫生：
//    ① 去掉 sourceMappingURL：必须带 `m` 标志，min.js 是单行文件，不带它 `$` 只匹配整个字符串末尾，那行注释会留着并指向不存在的 `.map`
//    ② 不允许出现 `</script>`：宿主把 bundle 放进 <script> 时会提前闭合
//    ③ 不允许裸反引号
//    ④ 它会命中 preset 的 V4 判据：js-yaml 内部有 `flowLevel` / `condenseFlow`，是 YAML 规范的 flow style，与已取消的 flow 机制无关，处理方式见 `SCAN_EXEMPT`
const cleaned = raw.replace(/\/\/# sourceMappingURL=.*$/m, '')
if (/<\/script/i.test(cleaned)) {
  console.error('❌ js-yaml 产物里含 `</script` —— 内联进 <script> 会提前闭合，必须转义')
  process.exit(2)
}
if (cleaned.includes('`')) {
  console.error('❌ js-yaml 产物里含反引号 —— 放进模板串会被当成结束符')
  process.exit(2)
}

/**
 * 内联块本身：js-yaml 的 min 产物是 UMD，头部三分支（CJS / AMD / 浏览器）
 * 顶层没有 `module`/`exports` 时会走浏览器分支，把东西挂到 `globalThis.jsyaml` 污染全局
 * 在 IIFE 里自己造局部 `module`/`exports` 引到 CJS 分支，才能拿到可用的 `yaml` 且 `globalThis.jsyaml` 仍是 undefined
 */
const block = [
  BEGIN,
  '// 来源：packages/core/node_modules/js-yaml/dist/js-yaml.min.js（js-yaml 4.x · MIT）',
  '// ⚠️ 内联的理由见 tools/embed-yaml.mjs 头注（浏览器 require 只认宿主冻结表）。',
  '// ⚠️ 包装：局部 module/exports ⇒ 走 UMD 的 CJS 分支 ⇒ **不污染 globalThis**。',
  '    var yaml = (function () {',
  '      var module = { exports: {} }',
  '      var exports = module.exports',
  cleaned,
  '      return module.exports',
  '    })()',
  END,
].join('\n')

const src = fs.readFileSync(CLIENT, 'utf8')
const hasBegin = src.includes(BEGIN)
const hasEnd = src.includes(END)

if (hasBegin !== hasEnd) {
  console.error('❌ 内联标记不成对（只有 BEGIN 或只有 END）—— 文件处于半途状态，请人工检查')
  process.exit(2)
}

/** 把内联块插在 `const h = React.createElement` 之后（factory 内部，React 已就绪） */
const ANCHOR = '    const h = React.createElement\n'

if (checkOnly) {
  if (!hasBegin) {
    console.error('❌ client.js 里没有内联的 js-yaml —— 跑 `node tools/embed-yaml.mjs`')
    process.exit(1)
  }
  const cur = src.slice(src.indexOf(BEGIN), src.indexOf(END) + END.length)
  // `block` 已经是字符串（`.join` 在上面就做完了），这里再调一次 `.join` 会抛
  if (cur !== block) {
    console.error('❌ 内联块与 js-yaml 产物**不一致** —— 跑 `node tools/embed-yaml.mjs` 重新内联')
    process.exit(1)
  }
  console.log('✅ 内联的 js-yaml 与产物一致（' + Buffer.byteLength(block) + ' B）')
  process.exit(0)
}

let out
if (hasBegin) {
  // 幂等替换：把旧块整段换掉（含标记）
  const i = src.indexOf(BEGIN)
  const j = src.indexOf(END) + END.length
  out = src.slice(0, i) + block + src.slice(j)
} else {
  if (!src.includes(ANCHOR)) {
    console.error('❌ 找不到插入锚点（`' + ANCHOR.trim() + '`）—— client.js 结构变了？')
    process.exit(2)
  }
  out = src.replace(ANCHOR, ANCHOR + block + '\n')
}

if (out === src) {
  console.log('（无变化：已经是最新的内联块）')
} else {
  fs.writeFileSync(CLIENT, out, 'utf8')
  console.log('✅ 已内联 js-yaml（' + Buffer.byteLength(block) + ' B）')
}
console.log('   client.js: ' + Buffer.byteLength(src) + ' B → ' + Buffer.byteLength(out) + ' B')
