// tests/skill.test.ts — S18 验证：V3（技能 = 1 个，且不含已取消机制的说明）
// V3 不能用 grep = 0 判：技能里必然出现没有 flow、没有 suspend 这类否定声明，它们正是 V3 想要的东西
// ⇒ 正确判法：逐行看命中行是否定句还是讲解句；这里把那条人判尽量机械化：命中行若含否定词 ⇒ 允许；否则 ⇒ 失败
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { allToolNames } from '../lib/tools.ts'

const here = path.dirname(fileURLToPath(import.meta.url))
const presetDir = path.resolve(here, '..')
const skillDir = path.join(presetDir, 'skills', 'sanji-core')
const skillPath = path.join(skillDir, 'SKILL.md')
const mainText = fs.readFileSync(skillPath, 'utf-8')
const refsDir = path.join(skillDir, 'references')
const refFiles = fs.readdirSync(refsDir).filter((f) => f.endsWith('.md')).sort()
// 断言读的是技能整体：主文件 + 按需引用文件拼接
// 不能只读主文件 —— 渐进式披露把章节搬进 references 之后，sectionOf 会解析不出任何一节，几十条断言会一起退化成全文匹配
const refTexts = refFiles.map((f) => fs.readFileSync(path.join(refsDir, f), 'utf-8'))
const text = [mainText, ...refTexts].join('\n')
const lines = text.split('\n')

test('V3 技能落在包内，且只有一个技能', () => {
  assert.equal(fs.existsSync(skillPath), true, '技能没进包：' + skillPath)
  const skillsRoot = path.join(presetDir, 'skills')
  const dirs = fs.readdirSync(skillsRoot, { withFileTypes: true }).filter((d) => d.isDirectory())
  assert.deepEqual(dirs.map((d) => d.name), ['sanji-core'], 'sanji 自己持有的技能必须只有 1 个')
})

test('⭐⭐ 主文件自己要写清实体是责任单元、不绑会话（不许只靠 references 副本）', () => {
  // 旧契约是实体是那件事的载体 / 跨很多轮 / 另开等于劈成两半
  // 主文件必须说清：责任单元、不绑会话、同一成果迭代/换手留原实体、只有独立责任成果才新建（用入口/普通路径，不再用 sources）、派 Agent 不是新建理由
  // 判据落在主文件，因为 text 是主文件 + references 的拼接，全文正向断言会被 references 里的副本喂饱（假绿）
  assert.match(mainText, /责任单元/, '主文件没写「责任单元」')
  assert.match(mainText, /不绑会话|不绑.*会话/, '主文件没写实体不绑会话')
  assert.match(mainText, /同一个成果的迭代|换手/, '主文件没写同一成果的迭代/换手留在原实体')
  assert.match(mainText, /另一个独立的责任成果|独立的责任成果/, '主文件没写只有独立责任成果才新建')
  assert.match(mainText, /只新建实体|新建实体/, '主文件说明独立成果才新建')
  assert.doesNotMatch(mainText, /sources|sanji_consume|sanji_trace/, '主文件不再把移除的 sources/consume/trace 当现行能力')
  assert.match(mainText, /为了派一个 Agent 而新建实体不是理由|派一个 Agent.*不是.*理由/, '主文件没写「派 Agent 不是新建理由」')
})

test('V3 技能有 frontmatter（name + description），且 name 与目录一致', () => {
  assert.match(text, /^---\n/, '缺 frontmatter')
  assert.match(text, /^name:\s*sanji-core\s*$/m, 'frontmatter 的 name 必须是 sanji-core')
  assert.match(text, /^description:\s*\S+/m, 'frontmatter 缺 description（技能靠它被模型发现）')
})

test('⭐⭐ 元测试：断言读的是主文件 + references 的拼接，不是只读主文件', () => {
  // 为什么需要这条：渐进式披露把章节搬进 references/ 之后，若 text 退化成只读 SKILL.md，下面所有 sectionOf(text, …) 都会解析不出节
  // 而 assert.ok(sec.length > 0) 之外的全文匹配型断言会静默变绿
  const mustHave = [
    '## 一、实体',
    '## 四、在一个实体上干活，一轮长什么样',
    '### 是什么',
    '### 接手一个实体，第一件事',
    '### 卡住了怎么办',
    '#### 等多久：用手上的工具，别自己扛着',
    '### 实体不绑会话：协作靠分派与写域，不靠拥有',
    '### 产物：三个目录，按用途分开',
    '### 实体间怎么说话：看工具面',
    '#### 两个分派例子：已有的实体协作 vs 独立的新实体',
    '#### 人把别的会话「引」给你看时怎么办',
    '### 接手时读哪些、写哪些：普通文件与授权',
  ]
  for (const h of mustHave) {
    assert.ok(text.includes(h), `拼接后的技能全文里缺标题「${h}」—— references 没被读进来`)
  }
  assert.equal(
    text,
    [mainText, ...refTexts].join('\n'),
    'text 不是「主文件 + 全部 references」的逐字拼接 —— 漏读或改写会让断言一起变松',
  )
  // 逐份钉住：只查目录数量时，清空某份 reference 的内容（保留文件名）不会红
  const refAnchors: Record<string, string> = {
    'common-errors.md': '## 五、常见错误',
    'practices.md': '### 产物：三个目录，按用途分开',
    'entity.md': '### `entity.yaml` 长什么样',
    'workflow.md': '## 四、在一个实体上干活，一轮长什么样',
  }
  assert.equal(fs.existsSync(path.join(refsDir, 'consume.md')), false, '旧消费参考应已退场为 practices.md')
  for (const [name, anchor] of Object.entries(refAnchors)) {
    const abs = path.join(refsDir, name)
    assert.ok(fs.existsSync(abs), `references/ 缺 ${name}`)
    assert.ok(
      text.includes(fs.readFileSync(abs, 'utf-8')),
      `${name} 的内容没被逐字拼进 text —— 它的判据会静默失效`,
    )
    assert.ok(text.includes(anchor), `拼接全文里缺 ${name} 的专属锚点「${anchor}」`)
  }
  assert.ok(text.length > mainText.length, '拼接结果与主文件一样长 —— 它退化成只读主文件了')
})

test('V3 ⭐⭐ 已取消机制只允许出现在【否定语境】里', () => {
  // 名单里不再有 Index.md：那是旧机制的名字（引擎从 produced 重建产物清单），而 INDEX.md 现在是一个新东西——会话自己写、只为查找服务的索引
  // ⇒ 禁的不该是这个名字，而是旧机制的形状：下面两条中文短语才是引擎登记产物的指纹。名字可以复用，机制不能复活
  // 中文词不能套 \b：\b 要求一侧是 \w 而另一侧不是，而汉字不属于 \w ⇒ \b产物清单\b 在引擎自动维护产物清单，会话不用管里不命中（两侧都是汉字）
  // 用 \b 判中文 ⇒ 守卫是空转的
  // ⇒ 判据：含该子串 + 不是否定语境就报，不复用英文那套边界
  const bannedEn = ['flow', 'stage', 'advance', 'back', 'instructions', 'contexts', 'suspend', 'resume', 'current_step', 'review-gate', 'spawn_aspect', 'ack_review', 'archive']
  const bannedCjk = ['产物清单', '引擎自动维护']
  // 否定词：同一行里出现这些，说明它在说"没有 X"，而不是"用 X 做 Y"
  const negation = /没有|不含|不再|无\s|不是|已取消|已删|别|不要|不需要|禁|gone|no |not |never|N\/A|✅|✗|❌/
  const violations: string[] = []

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (negation.test(line)) continue // 否定声明 ⇒ 允许
    for (const word of bannedEn) {
      const re = new RegExp('\\b' + word.replace('.', '\\.') + '\\b', 'i')
      if (re.test(line)) violations.push(`第 ${i + 1} 行提到「${word}」但没有否定词：${line.trim().slice(0, 80)}`)
    }
    for (const word of bannedCjk) {
      if (line.includes(word)) violations.push(`第 ${i + 1} 行提到「${word}」但没有否定词：${line.trim().slice(0, 80)}`)
    }
    // Index.md 与 INDEX.md 是两样东西，判据必须大小写敏感 —— 前者是旧机制（引擎从 produced 重建清单），后者是会话自己写的索引
    // 不许把这一条并进 bannedEn：那个数组带 i 标志 ⇒ Index.md 会把 INDEX.md 一起抓，于是新索引一写进 SKILL 就会红
    // 也不能因为名字可以复用就整条删掉 —— 删掉之后 Index.md 由引擎在每次产物落盘后重建这类旧机制最直接的名字不再被任何断言覆盖
    if (line.includes('Index.md') && !line.includes('INDEX.md')) {
      violations.push(`第 ${i + 1} 行提到旧机制的 \`Index.md\`（大小写敏感）：${line.trim().slice(0, 80)}`)
    }
  }

  assert.deepEqual(
    violations,
    [],
    'V3：这些行像在【讲解】已取消的机制（而不是声明它不存在），要改：\n' + violations.join('\n'),
  )
})

test('V3 技能写清了全部现行工具（逐个出现，含主工具 update 与兼容 mark）', () => {
  for (const t of ['sanji_init', 'sanji_list', 'sanji_status', 'sanji_note', 'sanji_update', 'sanji_context', 'sanji_revise', 'sanji_search', 'sanji_handoff', 'sanji_doctor', 'sanji_scaffold', 'sanji_doc']) {
    assert.match(text, new RegExp(t), '技能里没写 ' + t)
  }
  // 兼容旧调用的 sanji_mark 只作为兼容项出现，不当作第二个主入口
  assert.match(text, /sanji_mark[^。\n]{0,40}兼容|兼容[^。\n]{0,20}sanji_mark/, '技能要点明 sanji_mark 只是旧调用的兼容工具')
  assert.doesNotMatch(text, /sanji_consume|sanji_trace/, '技能不再教已退役的 consume/trace')
})

test('V3 ⭐⭐ 技能里【不再提】`sanji_run` —— 那个工具已经删了', () => {
  // 反向断言：实体不再绑会话之后 sanji_run 不存在了
  // 谁把它的用法写回 SKILL，这条必须红 —— 那是在教模型调一个不存在的工具（它第一次尝试就会拿到没有这个工具，而它会以为是自己记错了）
  // 只允许出现在说明为什么没有它的语境里 —— 那种提及是必要的（否则接手的人会以为是漏了）
  // 所以判据是不许教它怎么用：出现 sanji_run {（带参数的调用形状）就算违规
  assert.doesNotMatch(text, /sanji_run\s*\{/, 'SKILL 里不该再有 `sanji_run {` 这种调用形状')
})

test('V3 ⭐ 技能含 D9（接手第一件事：先看目录里已有什么）', () => {
  // 本断言限定到那一节内（P4-3）：旧版写的是 assert.match(text, /先看实体目录里已有什么/)，全文任意位置命中就算过
  // 而同一个文件里的 sectionOf() 就是为限定在节内写的 ⇒ 现在两句都查那一节
  const sec = sectionOf(text, '接手一个实体')
  assert.ok(sec.length > 0, '没解析出「接手一个实体」这一节（标题里带 emoji，见下面的 sectionOf 说明）')
  assert.match(sec, /先看实体目录里已有什么/, 'D9 是必须写进技能的一条（否则会话会按"应该是空的"重写）')
  assert.match(sec, /已有文件先读再动/)
  // 查实体拿不到目录时，会话会自己拼 <数据根>/<年-月>/<日>/<name>--<id> —— yaml 的 name 被手改就拼出空目录
  // ⇒ 接手这一段必须把目录就在 sanji_status 返回里、别自己拼写进来
  // 这一节在 references/entity.md 里（主文件没有这个标题），所以判 sec 而不是 mainText
  assert.match(sec, /目录路径就在 `sanji_status`/, '接手段要写清：目录路径在 status 返回里')
  assert.match(sec, /别自己按/, '接手段要写清：不要自己拼实体目录')
})

test('V3 ⭐⭐ 主文件自己就看得见产物落点与 INDEX.md（不许只藏在 references）', () => {
  // 产物三目录 / INDEX.md 规范全在 references/practices.md；主文件要有摘要与路标，判据限定主文件防被子文件喂饱
  const sec = sectionOf(mainText, '产物落点与 INDEX.md')
  assert.ok(sec.length > 0, '主文件缺「产物落点与 INDEX.md」这一节')
  for (const dir of ['research/', 'scripts/', 'docs/']) {
    assert.ok(sec.includes(dir), `主文件这一节里缺 ${dir}（AI 不知道产物往哪放）`)
  }
  assert.match(sec, /INDEX\.md/, '主文件要说出 INDEX.md 存在（否则 AI 不会去读 practices.md）')
  assert.match(sec, /别抄文件清单/, '主文件要说出索引不抄清单这条核心禁令')
  assert.match(sec, /references\/practices\.md/, '要留指到完整规则的路标')
})

test('V3 ⭐ 技能说清交接用普通文件与授权路径，不把命中/摘要/旧登记当访问权限或准确性认证', () => {
  assert.match(text, /普通文件路径|已授权的真实文件|真实文件路径/, '交接引用走普通文件路径与授权说明')
  assert.match(text, /不认证|不代表已验证|不认证准确性/, '素材引用不认证内容准确或新鲜')
  assert.match(text, /不授予(访问)?权限|不授予任何访问权限|不是授权/, '命中/摘要/旧登记不授予访问权限')
  assert.doesNotMatch(text, /sanji_consume|sanji_trace/, '不再教已退役的消费工具')
})

test('V3 ⭐ 技能含"卡住了怎么办"（没有挂起 ⇒ 写文档 + 告诉人）', () => {
  assert.match(text, /卡住了怎么办/, '要给会话一条明确的出路，否则它会自己找机制')
  // 本断言必须限定在那一节之内：旧版写的是 assert.match(text, /发消息/)，全文任意位置出现发消息就算过
  // 该节改成了写文档 + 告诉人；若不限定范围，全文别处（如通知节讲人点名要你发消息时…）一出现这三个字，这条断言就会在设计已经改掉之后依然变绿 —— 判据测的是字面在场，不是能力还在
  const sec = sectionOf(text, '卡住了怎么办')
  assert.ok(sec.length > 0, '没解析出「卡住了怎么办」这一节')
  // 本节改写成一段（不再有四步列表），写文档这条出路收敛成记一条 wait + 告诉人，文档只在需要细节时写（见等多久子节）
  // 判据跟着放宽到要么写文档、要么记 wait，但不能两者都不要求
  assert.match(sec, /写一份文档|记下来|sanji_note/, '卡住时要给出具体的动作（记下来 / 写文档）')
  assert.match(sec, /告诉人/, '卡住时的出路是告诉人（sanji 没有实体间消息通道）')
  // 反向：这一节里不该再教发消息给对方（实体会话之间没有可达的消息通道）
  assert.doesNotMatch(sec, /发消息给对方/, '卡住时不再教"发消息给对方" —— 实体会话之间没有可达的消息通道')
})

/**
 * 取 ### <标题> 到下一个同级或更高级标题之间的正文
 *
 * 为什么要这个：本文件里凡是某节必须含 X 的断言，都必须限定在该节内，否则 text 全文匹配会让别处的同名文字冒充
 *
 * 标题用包含匹配，不是前缀匹配：早先写的是 '^#{2,4}\\s*' + heading 要求标题紧跟缩进，而 SKILL 的标题实际写作 ### ⚠️ 接手一个实体，第一件事（带 emoji 前缀）
 * ⇒ sectionOf(text, '接手一个实体') 一个字都解析不出（start < 0 ⇒ 返回 ''）
 * ⇒ 判据改成标题行里含这个字符串，并把 heading 里的正则元字符转义（否则标题里出现 . / ( 之类就会改变匹配含义）
 */
function sectionOf(source: string, heading: string): string {
  const lines = source.split('\n')
  const esc = heading.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const start = lines.findIndex((l) => new RegExp('^#{2,4}\\s*.*' + esc).test(l))
  if (start < 0) return ''
  const rest = lines.slice(start + 1)
  const end = rest.findIndex((l) => /^#{1,4}\s/.test(l))
  return (end < 0 ? rest : rest.slice(0, end)).join('\n')
}

test('V3 ⭐⭐ sectionOf 真的能解析出节（不许静默返回全文或空串）', () => {
  // 元测试：本文件所有某节必须含 X 的断言都建立在 sectionOf 可用之上
  // 它若静默退化成返回全文，那些断言就全部变成全文匹配（假绿）；退化成返回空串，那些断言会红但红在一个看不出原因的地方
  // ⇒ 这里直接钉住它的两个性质
  //
  // 一个必须放行的合法情形：## 一、实体 这种纯分组标题，它下面紧跟 ### 是什么（没有自己的正文）⇒ sectionOf 对它返回 '' 是正确的
  // 返回空串要区分解析失败与这节本来就没正文
  const lines = text.split('\n')
  /** 一个标题【本身】有没有正文（下一个标题之前有没有非空行）。 */
  const hasOwnBody = (idx: number): boolean => {
    const rest = lines.slice(idx + 1)
    const end = rest.findIndex((l) => /^#{1,4}\s/.test(l))
    return (end < 0 ? rest : rest.slice(0, end)).join('\n').trim().length > 0
  }

  const headings = [...text.matchAll(/^#{2,4}\s+(.*)$/gm)].map((m) => ({
    line: text.slice(0, m.index).split('\n').length - 1,
    title: m[1].trim(),
  }))
  assert.ok(headings.length > 0, 'skills 里一个标题都没有？')

  let resolved = 0
  let skippedGroup = 0
  for (const { line, title } of headings) {
    // 用标题里的一段（去掉 emoji / 标点前缀）去查，模拟调用方的用法
    const key = title.replace(/^[^\p{L}\p{N}]+/u, '').slice(0, 6)
    if (key.length < 2) continue
    const sec = sectionOf(text, key)
    if (!hasOwnBody(line)) {
      skippedGroup++ // 纯分组标题：返回空是合法的
      continue
    }
    assert.ok(sec.length > 0, `sectionOf 解析不出「${key}」这一节（标题实际是「${title}」）`)
    assert.notEqual(sec, text, `sectionOf 对「${key}」返回了全文 ⇒ 限定失效 ⇒ 断言退化成全文匹配`)
    resolved++
  }
  assert.ok(resolved >= 5, `只验证了 ${resolved} 个标题，太少（sectionOf 的覆盖不足）`)
  assert.ok(skippedGroup >= 1, '应当有纯分组标题被判为"合法空正文"（否则这条放行逻辑没被测到）')
})

test('V3 ⭐⭐ SKILL 写清了产物落点（三个目录 + 索引用途 + 日期形态）', () => {
  // 它不是机制 —— 没有工具、没有校验、没有字段，只是给会话一个默认值：没有默认值时，会话每次现场起一个名字，而那个名字当场就丢进历史（下一个接手的人只看得到名字，看不到为什么这么起）
  // 判据必须落在承载信息的那一段上，不能只是全文出现这三个词：docs / scripts 这类词在本文别处也可能出现
  const sec = sectionOf(text, '三个目录')
  assert.ok(sec.length > 0, '没解析出「产物：三个目录，按用途分开」这一节')

  // ① 三个目录名各自绑定它放什么
  // 判据必须把用途关键词与目录名咬在同一行 —— 只判目录名在场会漏掉两种改坏：
  //   · 把放什么 / 目录 / 带日期+索引那张表整张删掉，只留一句放 research/ scripts/ docs/ ⇒ 三条 includes 仍被别处的 research/ 满足 ⇒ 全绿，而哪个目录放什么正是这条规范全部的信息量所在
  //   · 把 research/ 与 docs/ 的语义对调（表格两行互换目录列）⇒ 两个名字都还在 ⇒ 全绿，而任务卡说的是对的 ⇒ 两个提示词面开始互相矛盾
  // 用同一行而不是同一节：表格里它们本来就同行，而拆成两句时同行关系就断了
  const 用途 = [
    ['research/', ['外部证据', '先例', '实测数据', '被否掉的方案']],
    ['scripts/', ['测量脚本', '校验脚本', '生成器', '能重新跑']],
    ['docs/', ['送审说明', '设计方案', '交接说明', '验收记录', '写给人读']],
  ] as const
  for (const [dir, kws] of 用途) {
    const hit = sec
      .split('\n')
      .find((l) => l.includes(dir) && kws.some((k) => l.includes(k)))
    assert.ok(hit, `\`${dir}\` 必须与它的用途写在同一处（缺了它，读者只知道有个目录，不知道往里放什么）`)
  }

  // ② 它是默认落点，不是规定 —— 这条不写清，读者会以为放别处是错的
  assert.match(sec, /默认落点/, '要写明"默认落点"这个定性（不是规定）')
  assert.match(sec, /你自己定|不是规定/, '要说清"有理由就自己定" —— 否则它以为这是硬性要求')
  // 反向：不许把它写成硬规定
  // 这里只认规定用语 + 范围的组合，不列孤立的禁词：列孤立禁词时会有永不命中的分支（例如一个在本文件里根本不存在的词），那条分支占着预算却从不红 ⇒ 等于这条断言少守了一块
  // ⇒ 判据要覆盖真实会写出的那几种硬规定：一律 / 必须 / 只能 / 禁止 / 不许 + 三处/三个目录
  assert.doesNotMatch(
    sec,
    /(一律|必须|只能|禁止|不许)[^。\n]{0,12}(这三处|这三个目录|三个目录)/,
    '默认落点不许写成硬规定 —— 那是 sanji 不会执行的一条规矩',
  )

  // ③ 日期形态：<主题>--<YYYYMMDD>，且日期在后
  // 判据只认那个占位符本身，不许放宽成 /--\d{8}/：示例文件名 …精度--20261113.md 也含 --20261113 ⇒ 放宽之后，把规范句改成日期在前而示例不改，这条断言照样绿
  // ⇒ 判据要落在承载规则的那句上，不能落在它的示例上
  assert.match(sec, /<主题>--<YYYYMMDD>/, '要给出 `<主题>--<日期>` 的形态（占位符本身，不是示例）')
  // 反向：不许把日期在前写成规定
  // 判据要看分句首，不能只匹配形态串 —— 否则会误杀正当的反面解释：日期在后（不是按 <YYYYMMDD>-<主题> 命名那种）：眼睛先扫主题… 这句话是对的
  // 要表达没有 A，不要在否定句里把 A 当成规定来说
  // 判据必须是肯定句形状：句首（或分句首）就是形态串，前面没有否定词
  // ⇒ 用句首/分句首 + 形态 + 命名判，把前面 12 个字一起看
  const 日期在前被当规定 = sec
    .split(/[。；\n]/)
    .map((s) => s.trim())
    .filter((s) => /^按\s*\*{0,2}`?<YYYYMMDD>-<主题>/.test(s) || /^日期在前/.test(s))
  assert.deepEqual(日期在前被当规定, [], '日期不许写成"在前"的规定 —— 那是另一个形态，排序结果相反')
  assert.match(sec, /日期在后/, '要说清为什么日期在后（眼睛先扫主题、同主题挨在一起）')

  assert.match(sec, /scripts\/` 可选 `INDEX\.md/)
  assert.match(sec, /副作用/)
  assert.match(sec, /work\/.*默认不进入知识检索/)

  // ⑤ 索引只写推不出来的东西（这一节与下一节分工，判据要落在承载它的那段）
  const idx = sectionOf(text, '那两个目录里的')
  assert.ok(idx.length > 0, '没解析出「那两个目录里的 INDEX.md 写什么」这一节')
  assert.match(idx, /列目录.*文件清单|不抄文件清单|不要抄.*清单/)
  assert.match(idx, /用途及有效状态|现算|过期副本/)
  assert.match(idx, /当前结论/, '要写清索引真正该写的东西：哪份是当前结论')
  assert.match(idx, /不看正文就写不出来/, '要留下那句判据 —— 它是"写什么进索引"的唯一可执行标准')
})

test('V3 ⭐ SKILL 的示例树用新落点，旧例子退场', () => {
  // 示例树是会话照抄形状的地方（与 entity.yaml 示例同理）
  // 它若还印着 notes/调研.md，读者会照那个结构建目录，而全文别处又说三个目录
  // 那棵树在是什么这一节（不在目录约定 —— 那一节讲的是年月分层，没有树）
  const sec = sectionOf(text, '是什么')
  assert.ok(sec.length > 0, '没解析出「是什么」这一节')
  assert.match(sec, /\bentity\.yaml\b/, '示例树里要有账本')
  for (const dir of ['research/', 'scripts/', 'docs/']) {
    assert.ok(sec.includes(dir), '示例树里缺 ' + dir)
  }
  assert.doesNotMatch(sec, /notes\/调研\.md/, '旧的 `notes/调研.md` 要退场 —— 与三个目录的约定冲突')
})

test('V3 ⭐⭐ 主文件常驻面自己就说清交接/授权口径（不再靠消费登记）', () => {
  // 限定 mainText：主文件是唯一保证进上下文的面，不能只靠 references 副本
  assert.match(mainText, /真实文件路径|普通文件路径/, '主文件要说清给别人的是真实文件路径')
  assert.match(mainText, /授权/, '主文件要说明阅读依赖授权')
  assert.match(mainText, /不管理.*权限|不授予访问权限|不是授权/, '主文件要说明 sanji 不授予权限')
  assert.match(mainText, /不要越界改别人|越界改别人/, '主文件要提醒不要越界改别人的实体/账本')
  assert.doesNotMatch(mainText, /别省|登记那一步|sanji_consume|sanji_trace|sources/, '主文件不再保留消费登记义务或旧工具')
})

test('V3 ⭐ 技能说清 entity.yaml 是机器文件（别手改、别写注释）', () => {
  assert.match(text, /机器读写|机器文件/)
  assert.match(text, /不要手改|不手改|也不要手改/)
})

test('V3 技能不能把已取消的机制当能力介绍（只许出现契约里的工具名）', () => {
  // 工具表那一段只列 sanji_* 真实存在的那些，不该出现别的 sanji_*
  //
  // 白名单不再手抄，直接从 TOOL_SPECS 取
  // 原先这里是硬编码的 8 个名字，注释写着必须与 TOOL_SPECS 逐项一致 —— 而 sanji_run 删除后这里没有跟着删 ⇒ 那一格变成了假绿：
  // 谁把 sanji_run 写回 SKILL，白名单照样认它，这条不会红
  // 注释承诺与代码一致不是守卫；从代码取值才是
  //
  // 责任单元变更：主工具 sanji_update 由 preset 桥接（lib/tools.ts / lib/tool.ts）落地，不在本技能写域内
  // ⇒ 在桥接补齐之前，allToolNames() 仍可能只有旧的 7 个；这里把契约新增的 sanji_update 显式并入白名单，免得技能先写、桥接后到之间出现假失败
  // 这不是放宽判据：sanji_run 之类不在这个显式集合里，写回来照样红
  const toolMentions = new Set((text.match(/sanji_[a-z_]+/g) ?? []).map((s) => s))
  const CONTRACT_NEW_TOOLS = ['sanji_update']
  const allowed = new Set([...allToolNames(), ...CONTRACT_NEW_TOOLS])
  const extra = [...toolMentions].filter((t) => !allowed.has(t))
  assert.deepEqual(extra, [], '技能里出现了不存在的工具：' + extra.join(', '))
})

test('V3 ⭐⭐ 各面列的是工具名，不写死工具数（用户裁定：数量会过期，列有哪些就好）', () => {
  // 旧断言把描述 / 章节标题 / persona / patch 注释里的中文数词与 TOOL_SPECS.length 对齐，那等于在四个面上各抄一份会过期的计数
  // 改成：逐项列全工具名，且不许再出现数词
  // frontmatter description 只写什么时候用这个技能，不列工具名（工具名在三、工具速查表与随 schema 常驻的工具描述里，各一份就够）
  // ⇒ description 退出列全工具名的行列，但仍不许写回工具数词或工具名清单
  const names = allToolNames()
  assert.ok(names.length > 0, 'TOOL_SPECS 空了')
  const patchText = fs.readFileSync(path.join(presetDir, 'cordis.patch.yml'), 'utf-8')
  const fm = text.match(/^description: (.+)$/m)
  assert.ok(fm, '缺 frontmatter description')

  const missing = names.filter((n) => !text.includes(n))
  assert.deepEqual(missing, [], `SKILL 没列全工具名，缺：${missing.join(', ')}`)

  // ② 这些内容里不许再出现「<数词>个工具 / the <word> … tools」这种计数声明
  const forbidden = /([五六七八九十]|\d+)\s*个工具|the\s+(five|six|seven|eight|nine|ten)\s+sanji/i
  for (const [label, body] of [
    ['SKILL 全文', text],
    ['persona / patch', patchText],
  ] as const) {
    const hit = body.match(forbidden)
    assert.equal(hit, null, `${label} 又写回了工具数「${hit?.[0] ?? ''}」—— 数量会过期，列名字就好`)
  }

  // ③ frontmatter description 是触发式：不许把工具名清单抄进来（那是内容，不是"什么时候用"）
  assert.doesNotMatch(
    fm[1],
    /sanji_[a-z_]+\s*\/.*sanji_[a-z_]+/,
    'description 里不许列工具名清单 —— 它写的是"什么时候用这个技能"，工具名在正文表里',
  )
})

// SKILL 的三处失真（P1-4 id 形态 / P1-5 唯一 / P1-6 一定送达）
// 这一组有个共同点：它们都是文档对能力的断言比实际强，而 SKILL 是会话按需加载的说明书 —— 它说错，会话就按错的做

test('V3 ⭐⭐ SKILL 教的 id 形态必须是 `YYYYMMDD-N`（不补零），不许教补零形态', () => {
  // initCmd 建出的第一个实体是 20261012-1，不是 20261012-001（paths.ts 的 ID_RE 是 \d{8}-\d+，分配时直接 String(candidate)，从不 padStart）
  // 而 SKILL 先前写着 YYYYMMDD-NNN；同一天超过 999 个会自动加宽 ⇒ 同一份文件里，示例是对的（20261012-1）、文字定义是错的
  // ⇒ 会话若按它推出 20261012-001 填进 from / id，只会拿到 NOT_FOUND，而它会以为是自己记错了，不是文档错了
  // 判据同样排除引用块（改正说明会引用旧形态来对照）
  const 正文 = text
    .split('\n')
    .filter((l) => !/^\s*>/.test(l))
    .join('\n')

  assert.doesNotMatch(正文, /NNN/, '正文里不该出现补零形态的 `NNN` —— id 的序号是自然数、不补零')
  assert.doesNotMatch(正文, /YYYYMMDD-0/, '正文里不该出现 `YYYYMMDD-0…` 这种补零示例')
  assert.match(正文, /YYYYMMDD-N/, '正文要明确写清 id 形态是 `YYYYMMDD-N`')
  // 更硬的一条：举出来的 id 例子必须真的是那个形态（防止定义写对了、例子还是补零的 —— 那正是先前那个缺陷的形状）
  for (const m of 正文.matchAll(/`(\d{8}-\d+)`/g)) {
    assert.doesNotMatch(m[1], /-0\d/, `示例 id ${m[1]} 是补零形态 —— 实测建出来的是 ${m[1].slice(0, 9)}1（不补零）`)
  }
  // 这里不再要求 SKILL 里保留改正说明
  // 旧断言是 assert.match(text, /> ⚠️…先前|本轮改过/, '改正说明必须保留 —— 纠错要留痕')
  // 它与 AGENTS.md §三 冲突：禁止变更标记、禁止过时的历史说明，而 SKILL 正是 prompt 表面 —— 留着先前写的是错的，等于把错的说法又塞回模型眼前
  // 纠错的来龙去脉在这里（测试注释）与 git history 里，不会丢
  // ⇒ 保留的是判据：正文不许出现补零形态，改回去照样红
})

test('V3 ⭐⭐ SKILL 说清「实体是责任单元、比会话活得久、同一成果迭代留在原实体」', () => {
  // 断言落在「一、实体 → 是什么」这一节（**限定节内**，理由见上面 `sectionOf` 的说明）
  const sec = sectionOf(text, '是什么')
  assert.ok(sec.length > 0, '没解析出「是什么」这一节')

  // ① 责任单元 + 不绑会话：要说清"会话会来会走、实体一直在"
  assert.match(sec, /责任单元/, '要说清实体是责任单元')
  assert.match(sec, /不绑会话|不绑.*会话/, '要说清实体不绑会话')
  assert.match(
    sec,
    /换很多个会话|很多个会话|会话(会来会走|来了又走|更替)/,
    '要说清"是会话更替，不是实体更替" —— 否则读者仍然以为一实体一执行',
  )

  // ② 同一成果迭代留在原实体；只有独立责任成果才新建（并登记 sources）
  assert.match(sec, /同一个成果的迭代/, '要说清"同一个成果的迭代/修正留在原实体"')
  assert.match(
    sec,
    /另一个独立的责任成果|独立的责任成果/,
    '要说清"只有另一个独立责任成果才新建"（否则读不出何时该新建）',
  )
  assert.match(sec, /另一个独立的责任成果/, '独立责任成果才新建')
  assert.doesNotMatch(sec, /sources|sanji_consume/, '不再用 sources')

  // ③ 反向兜底：这一节里不许再把实体说成"只做一件事"
  assert.doesNotMatch(
    sec,
    /一个实体(只|就)?(做|执行|干)一(件|个)事/,
    '不许把实体说成"只做一件事" —— 实体是责任单元，不是一次性任务',
  )
})

test('V3 ⭐⭐ SKILL 的第四章【不再】把这件事叫「一次交付」，且说清这一轮之外', () => {
  // 旧标题是 ## 四、一次交付长什么样，旧 description 里也有一次交付；这个词把这件长期的事框成一次交付

  // ① 标题不许再用「一次交付」（标题是读者对整节的第一个印象）
  const 含一次交付的标题 = lines.filter((l) => /^#{2,4}\s/.test(l)).filter((l) => /一次交付/.test(l))
  assert.deepEqual(含一次交付的标题, [], '标题里不许再出现「一次交付」：\n' + 含一次交付的标题.join('\n'))

  // ② 正文里也不再把它当成整件事的名字
  //    只在正文里判（引用块是纠错留痕，会引用旧说法）
  const sec = sectionOf(text, '在一个实体上干活')
  assert.ok(sec.length > 0, '没解析出第四章（⚠️ 标题改过之后，这条断言的关键词要跟着改）')
  const 正文 = sec
    .split('\n')
    .filter((l) => !/^\s*>/.test(l))
    .join('\n')
  assert.doesNotMatch(正文, /一次交付/, '这一节的正文里不许再把整件事叫「一次交付」')

  // ③ 正向：这一节必须说清实体在这一轮之外还在
  assert.match(sec, /继续存在|照旧存在|照旧在|还是同一个实体/, '要说清实体在这一轮之后仍然存在')
  assert.match(
    sec,
    /交接[^\n]{0,20}(这一轮|一轮)的终点|交接只是[^\n]{0,10}一轮|交付只是[^\n]{0,10}一轮/,
    '要说清"交接只是这一轮的终点" —— 这是"任务不是一次交付"那句的直接落点',
  )
  assert.match(sec, /不是一次定死的|会变/, '要说清"要做什么"不是一次定死的')
})

test('V3 ⭐ SKILL 的 frontmatter description 只写「什么时候用」，不写内容', () => {
  // frontmatter 的 description 是技能被发现时读到的第一行：catalog 里 AI 只看得到 name + description，用它决定要不要加载
  // 它写的是触发场景，不是实体是什么、不是工具清单、不是读哪份 references —— 那些是正文的事
  // 同一条纪律：实体定义/工具清单/路由指令不许写进 description
  const fm = text.match(/^description: (.+)$/m)
  assert.ok(fm, '缺 frontmatter description')
  // ① 不许把实体定义写进来（「目录 + 账本 + 下一个接手的人」那一段的形状）
  assert.doesNotMatch(
    fm[1],
    /一个目录|一份账本|攒着|看不到.{0,12}(对话|聊过)|只能看这里/,
    'description 里不许写「实体是什么」—— 那是正文，catalog 这一行只写什么时候用',
  )
  // ② 不许把「一次交付」这种把实体读成一次性的说法写回来
  assert.doesNotMatch(fm[1], /一次交付/, 'frontmatter 里不许再说「一次交付」（它是读者看到的第一句）')
  // ③ 必须是触发式：至少有一个「…时读本文」的场景句
  assert.match(fm[1], /时读本文|时读/, 'description 要写成「什么时候用这个技能」的场景句')
})

test('V3 ⭐ SKILL 的「一轮怎么走」把「这一轮做完」与「整件事了结」分开', () => {
  // 主文件原来用一张 11 行常见错误表防这个错，但整张表是边界段、工具速查与 persona 的重复副本；而该怎么做（五步流程）却压在 references 里按需读
  // ⇒ 表退回 references，五步骨架提到主文件；判据跟着改指向新段，限定主文件：全文匹配会被 workflow.md / common-errors.md 里的同义句喂饱
  const sec = sectionOf(mainText, '一轮怎么走')
  assert.ok(sec.length > 0, '主文件缺「一轮怎么走」这一节')
  // 原判据是 OR（/交付是这一轮的终点|`closed` 管的是整件事/），把前半句改成语义相反的话、或删掉后半句，测试都照样绿 ⇒ 最该守的语义被放空
  // ⇒ 拆成彼此独立的正向断言；同时把做完了，或者不做了这支也钉住
  //      （工具描述 tools.ts:77 与 entity.md:119 / workflow.md:35 都是两支）。
  assert.match(sec, /交接是这一轮的终点/, '要说清交接只是这一轮的终点')
  assert.match(sec, /不是整件事的终点/, '要说清它不是整件事的终点（两句不能互相顶替）')
  assert.match(sec, /`closed` 管的是整件事/, '要说清 closed 管的是整件事')
  assert.match(sec, /做完了，或者不做了|做完了或不做了/, 'closed 要覆盖"不做了"这一支，不能只说"做完"')
  assert.match(sec, /别关掉它/, '要有一条挡住"交付完一轮就把实体标 closed"')
  assert.match(sec, /status: 'active'/, '重开示例要给出 active 形态')
  assert.match(sec, /重开/, '要说清能重开')
  assert.match(sec, /③ 交接：/, '五步里③是交接：写清入口/真实路径并通知')
  assert.match(sec, /真实文件路径/, '交接给真实路径')
  assert.doesNotMatch(sec, /sanji_consume|登记那一步|别省/, '不再要求消费登记')
  // 责任单元变更后，⑤ 了结/重开用主工具 sanji_update（旧 sanji_mark 只作兼容）
  assert.match(sec, /sanji_update/, '⑤「一轮怎么走」的收尾要用主工具 sanji_update')
  // ④ 只在卡住时、⑤ 只在收尾时 —— 不能读成 ③ 之后顺序执行
  assert.match(sec, /只在卡住时走|只在整件事收尾时走/, '要写明 ④⑤ 是条件分支，不是每轮顺序执行')
})

test('V3 ⭐ 工具表里 `sanji_init` 的用途【不许】写成"开始一件新事"', () => {
  // 把那一格从开始一件新事改成开始做那件事，而没有给它任何断言 ⇒ 改了但没守与没改在回归意义上是同一件事（下一个人改回去不会被发现）
  // 判据必须绑定到那一行（sanji_init 所在的表格行），不能全文匹配 —— 否则任何别处出现新事都会影响它
  const row = lines.find((l) => /^\|\s*`sanji_init`/.test(l))
  assert.ok(row, '工具表里应当有 `sanji_init` 那一行（连表头都找不到说明表格结构变了）')
  assert.doesNotMatch(
    row,
    /一件新事|一次性/,
    '`sanji_init` 的用途不许写成"开始一件新事" —— 那把实体说成了一次性的：' + row,
  )
  assert.match(row, /责任成果/, '要写成"为一个独立责任成果开实体"这类说法（实体是责任单元）')
})

// 和 DSH 外置能力怎么协同
// 这一组由两个真实发现的过时断言驱动：
//   ① sanji 没有挂起这回事被读成你不能等 —— 而 dsh-schedule（标准预设有、本包先前缺）到期会唤醒原会话
//   ② 模型手上没有直达实体间消息的工具 —— 那是当时的工具面，不是常量；宿主已有 dsh-experimental-agent-team（9 个工具，含 send_message），本部署没挂，但文档不该把本部署没有写成不可能
// 凡是模型能做到/做不到 X 的断言，都必须限定到某个工具面，否则 DSH 一加功能，这句话就变成误导 —— 而它读起来仍然很像事实
// ⇒ 新写法一律先看你手上有什么，不硬编码能力
// ══════════════════════════════════════════════════════════════════════════════

test('V3 ⭐⭐ SKILL 的「卡住了怎么办」给出的是正路，不是否定式辩白', () => {
  // 判据：这一节不许出现挂起/suspend 这类词，且必须直接给出 sanji_note 的 wait 这条路
  // 账本没有挂起状态，sanji 也没有 suspend 工具；提"没有 suspend"等于把那个词塞进模型眼前
  const sec = sectionOf(text, '卡住了怎么办')
  assert.ok(sec.length > 0, '没解析出「卡住了怎么办」这一节')

  // ① 不许再提"挂起/暂停"这类它不会想到的机制
  assert.doesNotMatch(
    sec,
    /挂起|suspend|暂停状态/,
    '不许提"挂起/suspend" —— 工具面只有 7 个，不提它 AI 不会想到；提了反而教了一个不存在的概念',
  )

  // ② 必须直接给正路：用 wait 记下来
  //
  // 断言要绑到那一行调用上，不能只查 /sanji_note/：
  //    本节别处也会出现这个词，只查它的话"删掉 wait 示例"不会红（实测过）。
  assert.match(
    sec,
    /sanji_note\s*\{[^}]*kind:\s*'wait'/,
    '要给出 `sanji_note { kind: \'wait\' }` 的实际调用形状，不是只提一句工具名',
  )
  assert.match(sec, /下一个接手|sanji_status|停在哪/, '要说清记下来的用处（下一个人看得到）')

  // ③ "怎么等"的出路仍在 `#### 等多久` 子节里（sectionOf 到 h4 就停）
  const 等多久 = sectionOf(text, '等多久')
  assert.match(等多久, /用户已授权|用户.*授权/, 'A scheduling capability is not permission to create a reminder')
  assert.ok(等多久.length > 0, '没解析出「等多久」这一子节')
  assert.match(
    等多久,
    /到期会唤醒目标会话/,
    'A reminder must name its target session rather than imply an entity state',
  )

  // ③ 关键：必须说看你自己手上有什么，而不是写死没有
  //
  // 这条正则第一版只认手上有什么 / 工具面，而正文写的是
  //    「若**手上有时钟/提醒类工具**（如 `schedule_*`）」⇒ **判据比正文窄**，自己红了。
  //    ⇒ 补上"手上有时钟/提醒类工具"这个真实写法（判据要匹配**实际承载信息的那句**）。
  assert.match(
    等多久,
    /手上有什么|看你的工具|看你自己的工具|工具面|手上有时钟|手上.*提醒类工具|若手上/,
    '要实现"按工具面决定"，而不是把"没有某工具"写成常量',
  )

  // ②b 「卡住时」那条提醒出路必须还在（只是从"第 3 步"改成一句话）
  //
  // 断言挪位置后原段没人守：
  //    `等多久` 子节，于是**父节里那三步再没人管** ⇒ 把第 3 步删掉照样绿。
  //    ⇒ 教训：**断言挪位置时，原来那段就没人守了** —— 挪走要顺手确认原地还有没有别的判据。
  //
  // 判据必须绑在父节：父节里仍要提提醒，不许只看 等多久 子节
  assert.match(
    sec,
    /提醒|定时|schedule/,
    '父节里仍要给出"定一条提醒"这条出路（不能只在「等多久」子节里说）',
  )

  // ⑤ 时钟与提醒必须分开讲，它们回答的是两个问题
  //
  // 为什么这条值得单独守：`tool-schedule`（到点叫醒我）与 `time-context`（现在几点）
  // 是**两个不同的能力**，很容易被合并成一句"我有定时能力"。
  // 合成一句之后，模型会在**只有其中一半**的部署里以为"等这件事已经安排好了"。
  //
  // 断言必须落在被检测的字面量上，否则恒真：
  //    我断言 `/没人叫你回来|到点叫我|什么时候回来/` ——
  //    而删掉「**没人叫你回来**」之后，**同一行左边的「什么时候回来干活」**照样满足它。
  //    ⇒ 又一次"判据落在同一行别处也有的词上"。
  //    ⇒ 修法：**按表格行判** —— 找「时钟」那一行，判定它的"后果"格；
  //      找「提醒」那一行，判它的"后果"格。删掉任一行 ⇒ 找不到 ⇒ 红。
  const 表 = 等多久.split('\n').filter((l) => l.trim().startsWith('|'))
  // ⚠️ 关键词不带 `**`：提示词面已按 AGENTS.md 去掉装饰性粗体。
  //
  // 必须锚定到表格第一格
  //    同一节里更早还有一行「有提醒/定时类工具（schedule_*）→ 定一条到期提醒」，
  //    它也含"提醒" ⇒ `find(l => l.includes('提醒'))` 会抓到**那一行**，
  //    于是"没人叫你回来"那格永远找不到（这是第 N 次"判据落在别处也有的词上"）。
  //    ⇒ 判据：去掉首尾分隔符后，**第一个格子**以该词开头。
  const 行 = (kw) =>
    表.find((l) => l.split('|').slice(1, 2).join('').trim().startsWith(kw) && !l.includes('---'))
  const 时钟行 = 行('时钟')
  const 提醒行 = 行('提醒')
  assert.ok(时钟行, '要有一行专门讲「时钟」—— 它和"到点叫我"不是一件事')
  assert.ok(提醒行, '要有一行专门讲「提醒」—— 它和"知道现在几点"不是一件事')

  // 判"后果"那一格：删掉/改软都不许
  assert.match(时钟行, /判不了/, '时钟那一行要写出后果：有闹钟也**判不了**"三天到了没有"')
  assert.match(时钟行, /三天到了没有/, '时钟的后果要具体到"三天到了没有"，不能只说"有助于判断"')
  assert.match(提醒行, /没人叫你回来/, '提醒那一行要写出后果：知道现在几点，但**没人叫你回来**')

  // ⑥ 时区来源混杂时**要问人**，不许猜
  //
  // ⚠️ 依据是宿主原文（`dsh-time-context/README.zh.md`「已知限制」）：
  //    「如果同一个开放轮次包含来自不同浏览器时区的提示词，模型会收到要求澄清的指令，
  //      而不会猜测哪个时区拥有未限定的时间。」
  //    ⇒ 文档要把这条**转达**给会话，否则它会照"自己算"去理解"下周一"。
  assert.match(
    等多久,
    /时区[^\n]{0,30}(混杂|不可用|缺失)[^\n]{0,40}(问人|去问)/,
    '时区来源混杂/不可用时要说"去问人" —— 宿主明确要求澄清而不是猜',
  )

  // ④ 反向：不许再出现"你想等别人 ⇒ 只能写文档告诉人"这种把路堵死的说法
  //
  // 必须排除引用旧措辞的纠错说明，否则判据假绿：
  //    本仓库的纪律是"**纠错必须留痕**" ⇒ 改正处会**引用**旧措辞来对照
  //    （「它先前写的是『sanji 没有"挂起"这回事』」）。那种引用**不是在主张它**。
  //
  // 只滤 > 引用块不够
  //      ⇒ 断言罚了正确的写法（这是"判据把自己写错的地方罚了"，
  //        与上一轮"取词太窄"是同一类：**判据的射程与它声称的不一致**）。
  //    ⇒ 修法：**按"叙述句"排除** —— 含「先前 / 这句 / 射程 / 改准过」的行是纠错说明。
  const 正文 = sec
    .split('\n')
    .filter((l) => !/^\s*>/.test(l))
    .filter((l) => !/先前|这句|射程|改准过|用户原话/.test(l))
    .join('\n')
  assert.doesNotMatch(
    正文,
    /sanji 没有"挂起"这回事/,
    '旧措辞"sanji 没有挂起这回事"被读成"你不能等"—— 要限定到账本（纠错说明里的引用不算）',
  )
})

test('V3 ⭐⭐⭐ SKILL 讲清「实体不绑会话：一个会话可协调多个，多 Agent 可进同一实体」', () => {
  // 责任单元契约：实体是可独立接手、交付、维护的责任单元，不绑会话
  //    · 一个会话可以协调多个实体
  //    · 多个 Agent 可以为同一个实体分工
  //    · 写域与调度由 DSH 管，不是 sanji 强制
  //  判据：这些正向说法必须在，且不许写回双向排他
  const sec = sectionOf(text, '实体不绑会话')
  assert.ok(sec.length > 0, '没解析出「实体不绑会话」这一节')

  // ① 一个会话可协调多个实体
  assert.match(
    sec,
    /一个会话[^。；\n]{0,12}(可以)?(协调|做|碰|推)[^。；\n]{0,6}(多个|不止一个)/,
    '要说清"一个会话可以协调多个实体"',
  )
  // ② 多个 Agent 可以为同一实体分工
  assert.match(
    sec,
    /多个[^。；\n]{0,8}(Agent|子代理|会话)[^。；\n]{0,10}(同一个|同一)[^。；\n]{0,4}实体/,
    '要说清"多个 Agent 可以为同一个实体分工"',
  )
  // ③ 写域与调度归 DSH，不由 sanji 强制
  assert.match(sec, /写域/, '要说清"写域"这件事')
  assert.match(sec, /DSH/, '要说清写域与调度归 DSH 管')
  // ④ 换手是允许的，且还是同一个实体
  assert.match(sec, /换手|交接/, '要说明"换手是允许的"')

  // ⑤ 反向：不许再把双向排他写回来（旧契约）
  assert.doesNotMatch(
    sec,
    /一个实体[^。；\n]{0,12}只归[^。；\n]{0,6}(一个|1)[^。；\n]{0,4}(会话|AI|Agent)/,
    '不许写回旧契约"一个实体只归一个会话" —— 实体不绑会话',
  )
  assert.doesNotMatch(
    sec,
    /一个会话[^。；\n]{0,12}只[^。；\n]{0,6}(归|管|做)[^。；\n]{0,6}(一个|1)[^。；\n]{0,4}实体/,
    '不许写回旧契约"一个会话只做一个实体" —— 一个会话可协调多个',
  )
})

// 一个实体由一支 team 做
// 依据是变更 2026-10-20-attribute-delivery-to-entity，其中有一次真实探针：用 spawn_teammate 起一个 fresh teammate，让它只读回答四个问题
//   · 不带 Lead 历史
//   · 拿不到 sanji_run 的任务卡、不知道实体 id
//   · 有全部 9 个 team 工具
//   · 有没有 sanji 工具：测到的是没有，但那次 Lead 本身没绑 preset ⇒ 不能推广
// 凡是 teammate 能做什么的话，必须条件化（手上有/没有），不能断言

test('V3 ⭐⭐ SKILL 讲清分派 Agent 时要在 prompt 里给实体 id / 目录 / 入口 / 依据路径 / 目标写域', () => {
  const sec = sectionOf(text, '两个分派例子')
  assert.ok(sec.length > 0, '没解析出「两个分派例子」这一小节')

  // ① 必须在 prompt 里写明实体 id
  assert.match(sec, /subagent \{/, '示例使用实际 subagent 工具')
  assert.equal((sec.match(/description:/g) ?? []).length, 2, '两个 subagent 示例都必须有必填 description')
  assert.match(
    sec,
    /prompt[^\n]{0,60}实体 id|至少.{0,6}写明.{0,10}(实体 id|五样)|实体 id[^\n]{0,20}prompt/i,
    '要说清"在 spawn 的 prompt 里写明实体 id" —— 这是本条要求的核心动作',
  )
  // ② 还要给绝对目录、入口、来源、本轮目标/写域
  assert.match(
    sec,
    /实体目录的绝对路径|目录：|别让.*自己按名字拼|别自己拼/,
    'spawn 时还要附上实体目录的绝对路径（sanji_status 的「目录：」），不能让 fresh agent 自己拼',
  )
  assert.match(sec, /入口/, 'prompt 里要给入口 entry')
  assert.match(sec, /依据文件|依据路径|相关依据/, 'prompt 里要给相关依据的授权路径，不再叫做 sources')
  assert.match(sec, /本轮目标|写域/, 'prompt 里要给本轮目标或写域')

  // ③ 必须写**理由**：没有历史 + 账本里也查不到"谁在做"
  assert.match(sec, /不携带[^\n]{0,20}历史|没有历史|fresh/, '要说明它是 fresh 起的、没有历史')
  assert.match(
    sec,
    /账本[^\n]{0,30}(不记|没有|查不到)[^\n]{0,20}谁在做|查不到[^\n]{0,10}谁在做/,
    '要说明"账本里查不到谁在做"（这是必须写明实体 id 的理由）',
  )

  // ④ ⭐ 两个分支都要写：手上有工具 ⇒ 自己更新入口并告知；没有 ⇒ 交回派你的人
  assert.match(sec, /并告诉派你的人|告诉派你的人/, '要说清"手上有工具就自己告知结果"')
  assert.match(
    sec,
    /没有[^\n]{0,20}sanji_\*?[^\n]{0,40}交回|交回[^\n]{0,20}派你的人|由它[^\n]{0,10}(更新|告知)/,
    '要写"没有工具"那一支：把结果与路径交回派你的人由它更新入口（不能只写有工具那一支）',
  )
  assert.match(sec, /不是失败/, '要说明"缺工具"不等于"活干得不对"')

  // ⑤ 不确定就问，不许猜实体或写域
  assert.match(sec, /去问|问派你的人|问人/, '要给出"不知道自己属于哪个实体时"的出路：问')
  assert.match(
    sec,
    /不要靠改别人的账本|别猜|不要[^\n]{0,40}猜/,
    '要明确禁止猜测实体与写域，应去问派你的人',
  )

  // ⑥ 「实体 id 不是归属」那一句本身
  const 归属行 = sec.split('\n').find((l) => /归属|被告知/.test(l) && /实体 id/.test(l))
  assert.ok(归属行, '要有一句明确写"实体 id 是被告知的事实，不是归属"')
  assert.match(
    归属行,
    /不是"归属"|不是归属|不需要拥有/,
    '那行必须写清"实体 id 不是归属" —— 只有它能满足，别处的同义句不能替代',
  )

  // ⑦ 必须讲清两种分派：已有实体协作 vs 独立实体依赖（后者才新建 + 登记 sources）
  assert.match(sec, /例一|已有实体协作/, '要给出「已有实体协作」（同一成果）这一种')
  assert.match(sec, /例二|独立成果另建|独立.*新成果/, '要给出「独立成果另建」（带入口或依据路径，不再登记 sources）这一种')
  assert.match(sec, /不要默认每派一个 Agent 就新建一个实体|不默认.*新建/, '要写明"不默认每派一个 Agent 就新建实体"')
})

test('V3 SKILL 的多实体分派逐项明确落点，不把 Agent 排他绑定到实体', () => {
  const 子节 = sectionOf(text, '两个分派例子')
  const 多实体行 = 子节.split('\n').find((line) => line.startsWith('同一个 Agent 可以被分派多个实体'))
  assert.ok(多实体行, 'Multi-entity assignment must be stated in the delegation section')
  for (const 字段 of ['实体 id', '绝对目录', '入口', '依据路径', '授权写域']) {
    assert.ok(多实体行.includes(字段), 'Multi-entity assignment must specify ' + 字段)
  }
  assert.match(子节, /不是 Agent 与实体的排他绑定/)
  assert.doesNotMatch(子节, /一个子代理在同一时刻替一个实体干活|同一时刻只替一个实体/)
})

test('V3 ⭐⭐ SKILL 不再声称「模型手上一定没有某类工具」', () => {
  // ⚠️⚠️ 这条守的是**一类措辞**，不是某个具体句子 —— 因为这类措辞会随 DSH 升级而变假：
  //    第 8 轮发现宿主已有 `dsh-experimental-agent-team`（9 个工具，含 send_message），
  //    只是本部署没挂。若文档写死"模型手上没有"，部署一换它就是错的了。
  //
  // ⚠️ 判据要**排除引用块**：纠错说明会引用旧措辞来对照（本仓库的纪律是"纠错留痕"）。
  const 正文 = text
    .split('\n')
    .filter((l) => !/^\s*>/.test(l))
    .join('\n')

  assert.doesNotMatch(
    正文,
    /模型手上没有直达实体间消息的工具/,
    '不许再断言"模型手上没有…工具"—— 那取决于部署挂了什么（改为"看你的工具面"）',
  )
  assert.doesNotMatch(
    正文,
    /平级实体之间通常不行/,
    '不许断言"平级实体之间送不到"—— 团队类工具一旦挂上就能发',
  )
})
