// tests/patch.test.ts — S17 验证：装配行必需项齐备（不是行数差值）
// 行数与旧（254）对比给出差值不是判据（少 100 行可能是删对了，也可能是漏了必需的 bundle 行）
// ⇒ 改成必需行逐项齐备 + YAML 可解析；能不能挂载留给 S19b
import { test } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
// js-yaml 是本包新增的 devDependency（只为测试）：persona 的断言必须查解析后的正文，而不是原始 YAML 文本
import yaml from 'js-yaml'

const here = path.dirname(fileURLToPath(import.meta.url))
const presetDir = path.resolve(here, '..')
const patchPath = path.join(presetDir, 'cordis.patch.yml')

const text = fs.readFileSync(patchPath, 'utf-8')

/** 本文件只做文本级检查（不引 YAML 解析器 —— preset 包不依赖 js-yaml） */
function hasRow(id: string): boolean {
  return new RegExp('^\\s*-?\\s*id:\\s*' + id + '\\s*$', 'm').test(text)
}

test('S17 装配行：preset 自身 + 身份 + 说明文件', () => {
  assert.match(text, /id:\s*preset-sanji/, '缺 preset 行')
  assert.match(text, /name:\s*'@deepseek-ai\/dsh-agent-preset'/, 'preset 行的模块名不对')
  assert.match(text, /^\s*id:\s*sanji\s*$/m, 'preset config.id 必须是 sanji')
  assert.ok(hasRow('persona'), '缺 persona（三季人的身份）')
  assert.ok(hasRow('agent-instructions'), '缺 agent-instructions')
})

test('S17 装配行：两个文件系统工具 + 两个 shell 工具（按平台互斥）', () => {
  for (const id of ['tool-fs', 'tool-fs-search', 'tool-bash', 'tool-pwsh']) {
    assert.ok(hasRow(id), '缺 ' + id)
  }
  assert.match(text, /platform === 'win32'/, 'tool-bash 的禁用条件丢了')
  assert.match(text, /platform !== 'win32'/, 'tool-pwsh 的禁用条件丢了')
})

test('S17 ⭐ 装配行：sanji 引擎工具挂在本包内，dataRootDir 传了', () => {
  assert.ok(hasRow('tool-sanji'), '缺 tool-sanji')
  assert.match(text, /name:\s*'@sanji\/dsh-preset\/lib\/tool\.ts'/, 'tool-sanji 的模块路径不对')
  assert.match(text, /dataRootDir:\s*'\.sanji'/, '缺 dataRootDir')
})

/** 只看配置行（去掉注释）—— 注释里说明为什么删掉 X 是允许的 */
const configOnly = text
  .split('\n')
  .filter((l) => !l.trim().startsWith('#'))
  .join('\n')

test('S17 ⭐⭐ 技能目录【只有一根】：技能随本包走', () => {
  assert.ok(hasRow('skill-filesystem'), '缺 skill-filesystem')
  assert.ok(hasRow('tool-skill'), '缺 tool-skill')
  const dirs = text.match(/customSkillDirs:/g) ?? []
  assert.equal(dirs.length, 1, 'customSkillDirs 只能出现一次')
  // 只解析本包自身，不做"先 preset 再引擎"的链式解析
  assert.match(text, /resolve\('@sanji\/dsh-preset\/package\.json'\)/, '技能目录必须从本包解析')
  assert.doesNotMatch(configOnly, /@sanji\/engine/, '不该再有引擎技能根（技能只有 1 个，在本包内）')
})

test('S17 ⭐ 保留 compaction（长驻实体会话靠它续命）', () => {
  assert.ok(hasRow('compaction'), '缺 compaction 组')
  for (const id of ['compaction-basic', 'command-compact', 'tool-result-pruner']) {
    assert.ok(hasRow(id), '缺 ' + id)
  }
})

test('S17 ⭐⭐ 挂上了 tool-schedule（"等三天再看"要有个真载体）', () => {
  // 标准预设有 tool-schedule 这一行，宿主 dsh-schedule 到期会唤醒原会话，
  // 所以实体比会话活得久、跨很多轮时，等三天再看有真载体，不必只靠告诉人
  assert.ok(hasRow('tool-schedule'), '缺 tool-schedule（标准预设已有，本包唯独缺它）')
  assert.match(
    configOnly,
    /name:\s*'@deepseek-ai\/dsh-tool-schedule'/,
    'tool-schedule 的模块名不对（写错名字挂不上，且不报错）',
  )

  // 反向：不许把宿主的 dsh-schedule 服务也抄进来 —— 它由 web-app 层提供
  // 单个 preset 重复挂会让同一个服务挂两遍
  const scheduleServiceRows = (configOnly.match(/name:\s*'@deepseek-ai\/dsh-schedule'/g) ?? []).length
  assert.equal(
    scheduleServiceRows,
    0,
    'preset 里不该挂 `@deepseek-ai/dsh-schedule`（那是 Host 服务，由 web-app 层提供；这里只要工具行）',
  )
})

test('S17 ⭐⭐ 挂上了 time-context（跨轮次要知道"现在几点"）', () => {
  // 标准预设有 time-context 这一行
  // 实体跨轮次就要判时间，而会话自己不知道现在几点
  // 它和 tool-schedule 不是同一件事，两条都得有：
  //   · tool-schedule：管什么时候回来（到期唤醒本会话）—— 宿主 README：reminders as follow-up messages in their original Session … restores a cold Session
  //   · time-context：管现在是什么时候（让我判三天到了没有）—— 宿主 README：每条注入读数包含三行：…时间戳，…浏览器时区策略，…经过时长
  // ⇒ 只有闹钟、不知道今天是几号 ⇒ 仍然判不了到没到
  assert.ok(hasRow('time-context'), '缺 time-context（标准预设已有，本包唯独缺它）')
  assert.match(
    configOnly,
    /name:\s*'@deepseek-ai\/dsh-time-context'/,
    'time-context 的模块名不对（写错名字挂不上，且不报错）',
  )

  // 反向：不许给它配 timeZone —— 配了会把浏览器时区降级成 fallback，而浏览器时区才是人所在的那个
  // 宿主原话：当当前开放轮次只包含一个经 Host 校验的浏览器时区时，时间戳按该请求本地时区格式化。浏览器来源信息缺失或混杂时，配置的 timeZone 格式化显示
  // ⇒ 不配 = 优先真人时区；配了 = 真人时区只在浏览器给得出时才用，优先级反了
  const i = configOnly.indexOf("name: '@deepseek-ai/dsh-time-context'")
  assert.ok(i >= 0, '没找到 time-context 行')
  // 只看到同级的下一行 `- id:` 为止（不跨到别的行去抓）
  const rest = configOnly.slice(i)
  const nextRow = rest.search(/\n\s*-\s+id:/)
  const rowText = nextRow >= 0 ? rest.slice(0, nextRow) : rest
  assert.doesNotMatch(
    rowText,
    /timeZone:/,
    'time-context 不该配 timeZone —— 不配才优先用浏览器时区（人所在的那个）',
  )

  // 反向：不许把 refreshIntervalMs 调成 0 或很小的值 ——
  // 每条读数都是持久历史里的一条 user 消息（宿主：每个读数都会累积，直到压缩将其遮蔽），而 sanji 会话本来就长驻 ⇒ 那会把上下文成本放大
  assert.doesNotMatch(
    rowText,
    /refreshIntervalMs:/,
    'time-context 保持默认 10 分钟就好 —— 每个读数都是一条持久 user 消息，会累积到压缩为止',
  )
})

test('S17 ⭐⭐ delegation 用 standard 的完整版（多 4 行：codex / claude-code / workflow / ralph）', () => {
  assert.ok(hasRow('delegation'), '缺 delegation 组')
  for (const id of ['tool-subagent', 'tool-subagent-fork', 'tool-subagent-control']) {
    assert.ok(hasRow(id), '缺 ' + id)
  }
  // 反向：不许再出现 tool-subagent-list-agents 那一行
  // 宿主 0.2.1-rc.2 里 list_agents 是 dsh-tool-subagent-control 的独立子路径（exports['./list-agents']），所以旧装配行把它单列一行
  // 0.2.2-rc.1 把三个工具收进根入口，exports 只剩 . ⇒ 那一行永远解析不出来，而后果是整个预设挂不起来：auditRows() 记 … : never started → mountPreset() 直接 throw
  // 这条判据是文本级的，只能挡住有人照旧版抄回来
  assert.doesNotMatch(configOnly, /list-agents/, '不该再有 list-agents 那一行（宿主 0.2.2 把它并进了根入口）')
  // standard 版比旧版多这几行（都 disabled: true，是"装了但没开"）
  for (const id of ['tool-subagent-codex', 'tool-subagent-claude-code', 'tool-workflow', 'tool-ralph']) {
    assert.ok(hasRow(id), '缺 ' + id + '（standard 的 delegation 成员，照抄过来但要 disabled）')
  }
  // 两个 subagent 工具都要 backgroundMode: continuable（否则实体间发消息没有可用通道）
  const continuable = configOnly.match(/backgroundMode:\s*continuable/g) ?? []
  assert.equal(continuable.length, 2, 'subagent 与 subagent_fork 都该是 continuable')
})

test('S17 ⭐ persona 只许用宿主**真正注册**的提示词变量（`{{cwd}}` 会整轮失败）', () => {
  // 判据必须是解析后的人设正文（注释里出现 {{cwd}} 是允许的，那正是在解释为什么不能用）
  const persona = personaPrefix()
  // standard 的 persona 是 You are a coding agent powered by the {{model}} model.
  // 本包那份含三季纪律 ⇒ 用本包的，但把 {{model}} 那句并进 prefix 开头（它告诉模型自己是哪个模型）
  // 两行 persona 不能都留（见上面的不重复测试）
  assert.match(persona, /\{\{model\}\}/, 'persona 里丢了 {{model}} 声明')

  // 宿主 0.2.1-rc.2 起不再注册 cwd 变量（@deepseek-ai/dsh-system-prompt/README.md:78 明写 the loop does not register it…Remove the `Your working directory is {{cwd}}.` clause from … preset `suffix` fields）
  // 而插值是严格的 ⇒ 引用未注册变量会在任何模型请求之前抛 unknown prompt variable "{{cwd}}" in section "deployment:persona-prefix"
  // 症状是整轮运行失败，且只在跑三季模式时才出现（standard 不受影响）
  // ⇒ 不写死必须有 cwd，而是逐个比对白名单：宿主删一个变量，这里就红一次
  // 当前宿主真正注册的变量（dsh-agent-loop/lib/index.js:1591-1592，全宿主仅此两处）：
  const HOST_REGISTERED = ['model', 'provider']
  const used = [...persona.matchAll(/\{\{([a-z][a-z0-9_]*)\}\}/gu)].map((match) => match[1])
  const unknown = used.filter((name) => !HOST_REGISTERED.includes(name))
  assert.deepEqual(
    unknown,
    [],
    '人设引用了宿主没注册的提示词变量（会让整轮在发出请求前失败）：' +
      unknown.join(', ') +
      '；宿主当前只注册 ' +
      HOST_REGISTERED.join(', ') +
      '（新增变量请更新这份白名单并注明宿主出处）',
  )
  assert.deepEqual(
    [...new Set(used)].sort(),
    ['model'],
    '人设实际只该用 {{model}}（多用一个就多一份"宿主改了就炸"的风险）',
  )
})

test('S17 ⭐ 带上了 planning / goal（用户裁定：sanji 不管这两件事 ⇒ 无冲突）', () => {
  // 旧版写的是不该带 planning / tool-goal，理由是与 sanji 无关；理由本身没错，但结论错了
  // plan-mode 约束的是这个会话要不要先出计划，goal 是会话持续推进的机制，两者都不写 entity.yaml、不碰实体/消费 ⇒ 无耦合，不冲突
  for (const id of ['planning', 'plan-mode', 'command-goal', 'tool-goal']) {
    assert.ok(hasRow(id), '缺 ' + id)
  }
})

test('S17 ⭐⭐ plan-mode 必须带【非空 section】—— 漏了会让整个 profile 加载失败', () => {
  // @deepseek-ai/dsh-plan-mode 的 Config 里 section 是 required、没有默认值 ⇒ 不给它，宿主加载这个 preset 直接失败，报错 plan-mode 需要 non-empty section
  // 旧包 preset/cordis.patch.yml:130 本来有这一整段（照抄宿主 standard 预设的正文），新包只写到 name: '@deepseek-ai/dsh-plan-mode'，把下面的 config.section 整个漏了 ⇒ 一个看起来完整的装配行实际挂不上
  // ⇒ 本测试就是那条下次会红的守卫
  const i = text.indexOf("name: '@deepseek-ai/dsh-plan-mode'")
  assert.ok(i >= 0, '没找到 plan-mode 行')
  const rest = text.slice(i)
  const s = rest.indexOf('section: |')
  assert.ok(
    s >= 0,
    'plan-mode 行缺 config.section —— 它是 required（无默认值），漏了会让整个 profile 加载失败',
  )
  const body = rest.slice(s + 'section: |'.length)
  const stop = body.search(/\n\s*#|\n\s*-\s*id:/)
  const content = (stop >= 0 ? body.slice(0, stop) : body).replace(/\s+/g, ' ').trim()
  assert.ok(content.length > 200, 'plan-mode 的 section 太短/为空（' + content.length + ' 字符）')
  // 内容必须真的是"计划模式指南"，不是随便一段话
  assert.match(
    content,
    /Stay in plan mode until exit_plan_mode succeeds/,
    'section 正文不对（不是宿主那份指南）',
  )
})

test('S17 ⭐ 不带与三季无关的 workflow / presentation', () => {
  // 注意 workflow-ptc / tool-workflow / tool-ralph 在 delegation 组里是有的（它们是 standard 的 delegation 成员，不是独立的 workflow 组）
  // 这里查的是旧版的 workflow 组与 presentation，那两个不带
  for (const gone of ['tool-presentation', 'command-sanji', 'workflow']) {
    assert.equal(hasRow(gone), false, '不该带 ' + gone)
  }
})

test('S17 ⭐⭐ 并集不重复：每个 id 只出现一次（persona 尤其不能两份）', () => {
  // 这是三季模式 = sanji ∪ standard 最容易出的错：把 standard 的行抄过来 ⇒ 同一个能力挂两遍
  // persona 挂两遍 = 两段自相矛盾的身份声明
  const ids = [...text.matchAll(/^\s*-?\s*id:\s*(\S+)\s*$/gm)].map((m) => m[1])
  const dup = ids.filter((id, i) => ids.indexOf(id) !== i)
  assert.deepEqual([...new Set(dup)], [], '重复的 id：' + [...new Set(dup)].join(', '))
})

test('S17 ⭐⭐ 整个配置不含已取消机制（flow / stage / advance / suspend / review）', () => {
  // 只看配置与 persona（注释里出现为什么不做 X 是允许的，那是否定声明）
  for (const banned of ['sanji_advance', 'sanji_suspend', 'sanji_resume', 'sanji_back', 'sanji_archive', 'sanji_instructions', 'current_step', 'review-gate', 'spawn_aspect', 'ack_review']) {
    assert.doesNotMatch(configOnly, new RegExp(banned), '配置或 persona 里不该出现 ' + banned)
  }
})

// ── persona 的【解析后】正文 ──────────────────────────────────────────────────
//
// persona 真正进上下文的是解析后的字符串，与原始 YAML 文本可以不一样
// prefix: >- 是 folded block scalar，把同级非空行之间的换行折成空格 ⇒ 6 条纪律 bullet 在真实提示词里只剩 2 行
// 而抠原文的断言看不到折平（折平前后都是绿的）
// ⇒ 现在真的解析 YAML（js-yaml 是本包新增的 devDependency，只为测试），断言的对象是 config.prefix 的值
// 为什么要绕开 !!js：本文件的 YAML 里有 !!js process.platform === 'win32' 这类宿主自定义标签，裸 yaml.load 会因未知标签而抛
// ⇒ 用只截取 persona 那一段的方式，并把 !!js 就地替换成占位字符串，其余原样解析

/** 取 persona 的 config.prefix（解析后的真实字符串） */
function personaPrefix(): string {
  const start = text.indexOf('- id: persona')
  assert.ok(start >= 0, '装配行里找不到 persona')
  const end = text.indexOf('- id: agent-instructions', start)
  assert.ok(end > start, '找不到 persona 段的结束位置（agent-instructions）')
  // 只取 `prefix:` 那一行到段尾，并把 `!!js …` 折成普通字符串（本段里其实没有，但防将来）
  const seg = text.slice(text.indexOf('prefix:', start), end)
  const sanitized = seg.replace(/!!js\s+(.+)$/gm, "'__js__'")
  const doc = yaml.load(sanitized) as { prefix?: unknown }
  assert.equal(typeof doc?.prefix, 'string', 'persona 的 config.prefix 必须是字符串')
  return doc.prefix as string
}

const PERSONA = personaPrefix()

test('S17 ⭐⭐⭐ persona 的纪律在【解析后】仍是独立 bullet（不许被 YAML 折平）', () => {
  // 判据是解析结果而不是原文 —— 这是 P1-1 的守卫：prefix: >-（folded）会把同级非空行的换行折成空格
  // 只截取 persona 段单独解析：原文 6 行 bullet，解析后只剩 2 行以 - 开头；改成 |- 之后才是逐条独立
  //
  const bullets = PERSONA.split('\n').filter((l) => l.startsWith('- '))
  assert.equal(
    bullets.length, 6,
    `Persona has ${bullets.length} parsed bullets; expected all 6 separate boundaries` +
      ` ⇒ 若原文是逐条而这里很少，说明用的是 folded（\`>-\`）而不是 literal（\`|-\`）。\n` +
      `解析后的正文：\n${PERSONA}`,
  )
  // 反向：折平的指纹 —— 一行里出现 "。 - " 或 ". - " 这种"句号+空格+bullet"的连排
  for (const l of PERSONA.split('\n')) {
    assert.doesNotMatch(
      l,
      /[.。]\s+-\s/,
      '这一行里有被折平的 bullet（".- " 形状）⇒ 换行丢了：' + l.slice(0, 90),
    )
  }
})

test('S17 ⭐⭐ persona 必须【短】（它在每一轮的上下文里 —— 长度是持续成本）', () => {
  // 这段 persona 每个会话每一轮都在上下文里 ⇒ 它的长度是持续成本
  // 判据不是能不能看懂，而是有没有重复别处已有的东西：
  //   · 每个工具的 description 随 schema 一直在上下文（lib/tools.ts）⇒ 不重复
  //   · 目录约定 / event_log 四类 / 常见错误 → 在 sanji-core 技能里，按需加载 ⇒ 不重复
  //   · 只留出了边界会做错事的纪律（这类不能等用到再查 —— 做错时不会先来查）
  // 量的是解析后的长度（那才是进上下文的字节数）—— 改成 |- 之后它会略增，因为换行不再被折成空格（这正是想要的）
  const lines = PERSONA.split('\n').filter((l) => l.trim() !== '')
  const chars = PERSONA.replace(/\s+/g, ' ').trim().length
  // 旧版 26 行 / 1956 字符 ⇒ 这两条上限是砍掉重复之后的余量
  assert.ok(lines.length <= 20, `persona 太长了：${lines.length} 行（上限 20；旧版 26）`)
  assert.ok(chars <= 1250, `persona 太长：${chars} 字符（上限 1250；旧版 1956）`)
})

test('S17 ⭐ persona 只说【边界】，不重复工具说明与技能内容', () => {
  // 反向断言：这些内容不该出现在 persona 里（它们在别处，且是按需的）
  // 查的是解析后的正文
  assert.doesNotMatch(PERSONA, /Pipeline\/<Y>/, 'persona 里不该有目录布局细节（在 SKILL.md）')
  assert.doesNotMatch(PERSONA, /event_log/, 'persona 里不该讲 event_log（在 SKILL.md）')
  assert.doesNotMatch(PERSONA, /sanji_init \/ sanji_list/, 'persona 里不该逐个数工具（schema 里有）')
})

test('S17 ⭐ persona 明确说清责任单元的边界（否则模型不知边界）', () => {
  // 逐条查解析后的正文；查原文时注释也会命中，persona 被删空了测试照样绿
  // 实体责任单元与接手闭环：
  //    · 实体是可独立接手、交付、维护的责任单元 —— 不是一个会话的私产
  //    · 一个会话可以协调多个实体，多个 Agent 可以为同一实体分工
  //    · 每次写入显式指定 id；不持久化 owner / session，也没有当前实体
  //    · 搜到的命中/摘要/旧登记不认证准确性，也不授予正文访问权限
  //    · 同一成果的迭代/换手继续原实体；只有另一个独立成果才新建（一次 name 创建足够）
  //    ⇒ 旧措辞里一个实体同时只归一个会话的排他绑定不再成立，下面用反向断言挡住
  assert.match(PERSONA, /sanji-core skill/, '要点 1：指向技能（细节在那，不在这）')
  assert.match(PERSONA, /NO global "current entity"/, '要点 2：必须显式传 id，没有全局当前实体')
  assert.match(
    PERSONA,
    /responsibility (unit|boundary)|unit of responsibility|责任单元|independently[^\n]{0,30}(responsib|own|deliver|maintain)|独立[^\n]{0,10}(接手|交付|维护)/i,
    '实体是可独立接手、交付、维护的责任单元（不是会话的附属物）',
  )
  assert.match(
    PERSONA,
    /session[^\n]{0,70}(multiple|several|many|more than one)|(multiple|several|many) entities|多个实体|coordinat[^\n]{0,40}entit/i,
    '要点：一个会话可以协调多个实体',
  )
  assert.match(
    PERSONA,
    /NOT your\s+work scope|NOT your work scope/,
    '要点 3：实体目录是【账本与产物的归处】，不是【工作范围】' +
      '（原措辞把工作范围限死在实体目录内 ⇒ 会话会拒绝对项目源码动手）',
  )
  assert.match(
    PERSONA,
    /(hits|summaries|registrations)[\s\S]{0,140}(do not|don't|not)[\s\S]{0,80}(grant|granting|access|certif)/i,
    '要点：命中、摘要、旧登记不授予文件访问权限，也不认证内容准确',
  )
  assert.match(PERSONA, /across entities within host and user permissions/)
  assert.doesNotMatch(PERSONA, /Read assigned or explicitly authorized files/)
  assert.doesNotMatch(PERSONA, /they are stale|will mislead|consumed to you/, '不得保留登记即准确或登记独占阅读的旧断言')
  // 不强制人设保留账本没有挂起的具体措辞 —— 它属于技能侧写域（设计只要求不新增等待/当前实体工具）
  // 这里不再把一句可能被正当重写的措辞钉成人设契约
  assert.match(PERSONA, /tell the human|告诉人/, '卡住时的出路是【告诉人】')
  assert.match(
    PERSONA,
    /check your own tool list|your own tool list/,
    '要点：要指回去看【自己的工具列表】—— 工具面是部署决定的，不能写死',
  )
  assert.match(PERSONA, /use DSH's\s+own mechanisms|own mechanisms/, '要点：别重建已有的东西')
  assert.match(PERSONA, /metadata[\s\S]*readable across entities/i, '要点：元数据可跨实体读')
})

test('S17 ⭐⭐ persona 不许教【做不到的事】：实体间消息 / 工作范围围栏', () => {
  // 这两条都是教了一个做不到的事，而 persona 是每一轮都在上下文里的那一份 ⇒ 教错一次，错的是全部开出的会话
  assert.doesNotMatch(
    PERSONA,
    /message that entity/,
    '不许教"给那个实体发消息" —— 那条通道要求 exact adjacency，sanji_run 建的是根会话',
  )
  // 反向守卫：不能把本部署的工具面写成常量（工具面随部署变）
  // spec 要求（external-capability-coordination 第 3 条）：Documentation MUST NOT assert that the model lacks a class of tool
  // ⇒ persona 是每轮都在的那一面，写错一次错的是所有会话
  assert.doesNotMatch(
    PERSONA,
    /no message tool[^\n]{0,40}in your hands/,
    '不许断言"你手上没有那种工具" —— 工具面随部署变；改为指回工具列表',
  )
  assert.doesNotMatch(
    PERSONA,
    /Work only inside your own entity directory/,
    '不许把工作范围限死在实体目录内 —— 会话会因此拒绝对项目源码动手，' +
      '而"实现"是这套东西的唯一目的',
  )
  // 第二阶段：persona 不再教已退役的消费工具；但"分开的成果才新建、不会每派 Agent 都建"仍要留住
  assert.doesNotMatch(PERSONA, /sanji_consume|sanji_trace|consume|consumption|records sources/i, 'persona 不保留已退役的消费登记义务')
  assert.match(PERSONA, /separate\s+outcome|not for each Agent/, '仍要留住同一成果不另建、独立成果才新建')
  assert.match(PERSONA, /One sanji_init call with a name is enough/i, '一次 name 创建，不强制先搜/确认/分类')
})

test('S17 ⭐⭐ persona 不许再写"一个实体只归一个会话"这种排他绑定', () => {
  // 实体是责任单元，一个会话可协调多个，多个 Agent 可为同一实体分工
  // 旧 persona/技能里的一个实体同时只归一个会话，拥有是排他的不再成立
  // 这里挡住排他绑定的措辞回潮 —— 技能侧（skill.test.ts）有各自对应断言
  assert.doesNotMatch(
    PERSONA,
    /only one session[^\n]{0,30}own|owned by (exactly )?one session|一个实体同时只归一个会话|拥有是排他的/,
    '不许把实体与会话排他绑定 —— 一个会话可以协调多个实体，多个 Agent 可为同一实体分工',
  )
})

// ── 装配层形状：一个 bundle、三个可独立开关的组件行 ─────────────────────────────
//
// 这些判据都绑定到位置（顶层 insert 块 / preset 段 / 顶层覆盖块），不写全文有没有这个词 —— 全文扫描会被别处同名的行喂饱，改坏真东西照样绿
// 切段助手自己也有元测试：它退化成全文、空串或越界时，下面全部断言会一起失效

/**
 * 顶层 - insert: 块里第一层 - id: 的名字（嵌套的 plugin 行缩进更深，不算）
 *
 * 第一层的缩进取该块内第一个 - id: 的缩进，不写死空格数：preset 段边界也用同一
 * 个值判断，两处对第一层的定义必须一致，否则缩进重排后其中一个会静默失配
 */
function firstLevelIndent(): number {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => /^- insert:\s*(?:#.*)?$/.test(l))
  assert.ok(start >= 0, '找不到顶层 - insert: 块 —— 装配层不再是「一个块装多个组件行」')
  const first = lines.slice(start + 1).find((l) => /^\s*-\s+id:\s*\S/.test(l))
  assert.ok(first, 'insert 块里一个 - id: 都没有 —— 提取规则对不上这份文件了')
  return (first.match(/^(\s*)/) ?? ['', ''])[1].length
}

function insertBlockFirstLevelIds(): string[] {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => /^- insert:\s*(?:#.*)?$/.test(l))
  assert.ok(start >= 0, '找不到顶层 - insert: 块 —— 装配层不再是「一个块装多个组件行」')
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^- /.test(lines[i])) {
      end = i
      break
    }
  }
  const baseIndent = firstLevelIndent()
  return lines
    .slice(start + 1, end)
    .map((l) => ({ l, indent: (l.match(/^(\s*)/) ?? ['', ''])[1].length }))
    .filter(({ l, indent }) => /^\s*-\s+id:\s*\S/.test(l) && indent === baseIndent)
    .map(({ l }) => /^\s*-\s+id:\s*(\S+)/.exec(l)![1])
}

/**
 * 顶层 insert 块里 GUI 组件行的 `name:` 值。
 * 宿主按 entry 行的 name 枚举 client 模块，所以这个值决定了加载哪个包的 `./client`。
 */
function guiComponentRowName(): string {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => /^- insert:\s*(?:#.*)?$/.test(l))
  assert.ok(start >= 0, '找不到顶层 - insert: 块')
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^- /.test(lines[i])) { end = i; break }
  }
  const block = lines.slice(start + 1, end)
  const idx = block.findIndex((l) => /^\s*-\s+id:\s*sanji-ui-entities\b/.test(l))
  assert.ok(idx >= 0, '顶层 insert 块里找不到 sanji-ui-entities 组件行')
  const baseIndent = firstLevelIndent()
  for (let i = idx + 1; i < block.length; i++) {
    const l = block[i]
    const indent = (l.match(/^(\s*)/) ?? ['', ''])[1].length
    if (/^\s*-\s+id:\s*\S/.test(l) && indent === baseIndent) break
    const m = l.match(/^\s*name:\s*'([^']+)'\s*$/)
    if (m) return m[1]
  }
  assert.fail('sanji-ui-entities 组件行里没有 name: —— 宿主无法解析 client 模块')
}

/** 从 - id: preset-sanji 到下一个顶层项或下一个第一层组件行为止，就是 preset 那一段 */
function presetSegment(): string {
  const lines = text.split('\n')
  const baseIndent = firstLevelIndent()
  const start = lines.findIndex((l) => {
    const indent = (l.match(/^(\s*)/) ?? ['', ''])[1].length
    return indent === baseIndent && /^\s*-\s+id:\s*preset-sanji\b/.test(l)
  })
  assert.ok(start >= 0, '找不到 - id: preset-sanji 组件行')
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i]
    const indent = (l.match(/^(\s*)/) ?? ['', ''])[1].length
    if (/^- /.test(l) || (indent === baseIndent && /^\s*-\s+id:/.test(l))) {
      end = i
      break
    }
  }
  return lines.slice(start, end).join('\n')
}

/** 顶层 `- id: skill-filesystem` 配置覆盖行那一块（到下一个顶层项为止）。 */
function skillOverrideBlock(): string {
  const lines = text.split('\n')
  const start = lines.findIndex((l) => /^- id:\s*skill-filesystem\b/.test(l))
  assert.ok(start >= 0, '找不到顶层 - id: skill-filesystem 配置覆盖行')
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^- /.test(lines[i])) {
      end = i
      break
    }
  }
  return lines.slice(start, end).join('\n')
}

/** 去掉整行注释 —— 注释里解释「为什么不带 name」是允许的，不该被判据抓到。 */
function stripComments(s: string): string {
  return s
    .split('\n')
    .filter((l) => !/^\s*#/.test(l))
    .join('\n')
}

const uiDir = path.resolve(presetDir, '..', 'ui')

// 元测试：助手静默退化时，G1/G2/G4/G5/G7 会一起变成全文匹配或永远不命中，而它们看起来仍然在守着
// 先把切出来的是那一段钉死
test('装配层 ⭐⭐ 元测试：切段助手真的切出了 preset 段与覆盖块，不是全文/空串/越界', () => {
  const seg = presetSegment()
  assert.ok(seg.length > 200, 'preset 段太短 —— 切段退化成空串了？')
  assert.ok(seg.length < text.length, 'preset 段等于全文 —— 边界没生效')
  assert.match(seg, /^\s*-\s+id:\s*preset-sanji\b/m, '段头不是 preset-sanji 组件行')
  assert.match(stripComments(seg), /-\s+id:\s*persona\b/, '段里没有 persona —— 切出来的不是 preset 的 plugins')
  assert.doesNotMatch(seg, /^- /m, '段里混进了顶层项 —— 边界没在下一个顶层项处收口')
  assert.doesNotMatch(stripComments(seg), /customSkillDirs:/, '段里混进了顶层覆盖行的 customSkillDirs')

  const block = skillOverrideBlock()
  assert.match(block, /^- id:\s*skill-filesystem\b/m, '覆盖块助手没切到 skill-filesystem 行')
  assert.ok(block.length < text.length, '覆盖块等于全文 —— 边界没生效')
})

// G1 完全依赖 insertBlockFirstLevelIds()：它退化成全文所有 - id: 时，G1 会把
// preset 段内几十个 plugin 行也算进来而仍然报三个之外的某个集合，看起来在守着
test('装配层 ⭐⭐ 元测试：firstLevelIndent 只数 insert 块第一层，不把嵌套 plugin 行算进去', () => {
  const ids = insertBlockFirstLevelIds()
  assert.ok(ids.length > 0, '一个第一层组件行都没提取到 —— G1 会退化成空转')
  assert.ok(ids.length < 10, '提取到 ' + ids.length + ' 行 —— 把 preset 段内嵌套的 plugin 行也算进来了')
  assert.deepEqual([...new Set(ids)].length, ids.length, '第一层 id 有重复 —— 切段边界没生效')
  const indent = firstLevelIndent()
  assert.ok(indent > 0, '第一层缩进为 0 —— 顶层项被当成了组件行')
  // 全文里同缩进的 - id: 只该出现在 insert 块内（- id: skill-filesystem 是顶层的，缩进 0）
  const sameIndent = text.split('\n').filter((l) => {
    const i = (l.match(/^(\s*)/) ?? ['', ''])[1].length
    return i === indent && /^\s*-\s+id:\s*\S/.test(l)
  })
  assert.equal(sameIndent.length, ids.length, '全文里同缩进的组件行数与提取结果不一致 —— 切段漏了或多了')
})

test('装配层 ⭐⭐ 元测试：guiComponentRowName 从组件行里取 name，不是全文 grep', () => {
  assert.equal(guiComponentRowName(), '@sanji/dsh-ui-entities', 'GUI 组件行的 name 不是 ui 包的包名')
  // 反向：全文里这句话只该出现一次（组件行 + 头部注释里提到它不算 name: 行）
  const nameLines = text.split('\n').filter((l) => /^\s*name:\s*'@sanji\/dsh-ui-entities'\s*$/.test(l))
  assert.equal(nameLines.length, 1, 'name: @sanji/dsh-ui-entities 全文出现次数不是 1 —— 取值可能抓错了行')
})

// G1 —— 顶层恰好三个组件行，集合精确相等（多一个、少一个、换一个都会红）。
test('装配层 G1 ⭐ 顶层 insert 块恰好三个可独立开关的组件行', () => {
  const ids = insertBlockFirstLevelIds()
  assert.deepEqual(
    ids.slice().sort(),
    ['preset-sanji', 'sanji-ui-entities', 'tool-sanji'],
    '顶层组件行不是预期的三个 —— 合并 bundle 后组件粒度会丢：' + ids.join(', '),
  )
})

// G2 —— 工具必须在顶层，且不在 preset 段内（否则选中三季模式的会话会注册两遍 7 个工具）。
test('装配层 G2 ⭐ tool-sanji 在顶层、不在 preset 段内', () => {
  assert.ok(insertBlockFirstLevelIds().includes('tool-sanji'), 'tool-sanji 不是顶层组件行')
  const seg = stripComments(presetSegment())
  assert.doesNotMatch(seg, /-\s+id:\s*tool-sanji\b/, 'tool-sanji 还在 preset 段内 —— 会被重复挂载')
  assert.doesNotMatch(seg, /dataRootDir:/, 'preset 段里出现 dataRootDir —— tool-sanji 的配置还在段内')
})

// G3 —— 技能目录靠配置覆盖宿主已有的 skill-filesystem 行，不是新增一行
// 带 name 会被 patch.ts:97-100 整行 skip；用 - insert 会让 provider 注册两份
test('装配层 G3 ⭐ skill-filesystem 是不带 name 的 - id: 配置覆盖行', () => {
  const block = stripComments(skillOverrideBlock())
  assert.doesNotMatch(block, /^\s*name:/m, '覆盖行带了 name —— 宿主会因 name 不匹配整行跳过')
  assert.doesNotMatch(block, /insert:/, '覆盖行是 - insert: 新增行 —— 技能 provider 会注册两份')
  assert.match(block, /customSkillDirs:/, '覆盖行缺 config.customSkillDirs —— 全局技能目录没挂上')
  assert.match(
    block,
    /^\s*disabled:\s*false\s*$/m,
    '覆盖行缺 disabled: false —— web-app 层把宿主的全局行关掉了，换一份 profile 就失效',
  )
  assert.match(
    block,
    /resolve\('@sanji\/dsh-preset\/package\.json'\)/,
    '技能目录不再从本包解析 —— 换基准会让 sanji-core 静默不存在',
  )
})

// G4 —— preset 内部不许再有 skill-filesystem（与顶层覆盖行重复注册）。
test('装配层 G4 ⭐ preset 段内不含 skill-filesystem', () => {
  const seg = stripComments(presetSegment())
  assert.doesNotMatch(seg, /-\s+id:\s*skill-filesystem\b/, 'preset 段里还有 skill-filesystem —— 同名 provider 在两层各挂一份')
})

// G5 —— 组件行 name 指向的包装了 ./client；宿主按 entry 行的 name 枚举 client 模块。
//        判据必须先读组件行的 name，再读那个包的 package.json，不能硬编码一个目录：
//        否则把 name 改成不含 dsh.client 的包时，守卫会去读一个没被改的文件而全绿。
const GUI_BASELINE_NAME = '@sanji/dsh-ui-entities'

test('装配层 G5 ⭐ 组件行 name 指向的包摘掉 dsh.bundle、保留 dsh.client 全部声明', () => {
  assert.equal(guiComponentRowName(), GUI_BASELINE_NAME, 'GUI 组件行的 name 被改了 —— 宿主会去别的包找 ./client')
  const pkg = JSON.parse(fs.readFileSync(path.join(uiDir, 'package.json'), 'utf-8'))
  assert.equal(pkg.name, GUI_BASELINE_NAME, '被检查的包与组件行 name 不是同一个包 —— 守卫读错了文件')
  assert.equal(
    Object.hasOwn(pkg.dsh ?? {}, 'bundle'),
    false,
    'ui 包还是 bundle —— 宿主插件列表里会多出第二个 sanji 插件',
  )
  assert.equal(pkg.dsh?.client?.platform, 'web', 'client 半边的 platform 丢了')
  assert.ok(pkg.exports?.['./client'], 'exports 里缺 ./client —— client-modules 加载不到面板')
  assert.equal(pkg.dsh?.client?.immediately, true, 'client 半边的 immediately 丢了 —— 启动期注册屏障会变')
  assert.deepEqual(
    pkg.dsh?.client?.inject,
    ['@deepseek-ai/dsh-client-ui-conversation', '@deepseek-ai/dsh-client-ui-sidebar-right'],
    'dsh.client.inject 被改动 —— 面板依赖的 UI 槽注入源会缺项',
  )
})

// G6 —— 组件行已在 preset 的 insert 块里；另一份 patch 会重复注册同 id。
test('装配层 G6 ⭐ 装配层只有一份 patch 声明组件行', () => {
  assert.equal(
    fs.existsSync(path.join(uiDir, 'cordis.patch.yml')),
    false,
    'packages/ui/cordis.patch.yml 又回来了 —— sanji-ui-entities 会被注册两次',
  )
})

// 基线是硬编码常量，不从被测文件读出来再跟自己比（那是 assert.equal(a, a)）
const ID_BASELINE = 'sanji'
const NAME_BASELINE = '三季模式'
const DESC_BASELINE = 'DSH 标准模式 + sanji：用实体把不同目标、不同阶段的中间产物隔离开。'
// G7 —— 模式身份每轮都在上下文里，改错会错到全部会话
// persona 正文的逐字基线已退场：人设随实体责任单元重写，由技能侧 Agent 定稿；逐字钉死一段不属于本测试写域的正文，会让每次正当重写都红 —— 那不是判据，是过期的快照
// ⇒ 改为：身份三字段逐字不变（它们才是不该漂的），persona 的语义要点由上一条「persona 明确说清责任单元的边界」与下面的折平守卫覆盖
test('装配层 G7 ⭐ preset 身份字段逐字不变（persona 正文改由语义断言守）', () => {
  const seg = stripComments(presetSegment())
  const id = /^        id:\s*(.+)$/m.exec(seg)
  const name = /^        name:\s*(.+)$/m.exec(seg)
  const desc = /^        description:\s*(.+)$/m.exec(seg)
  assert.ok(id && name && desc, 'preset 段里找不到 config 的三个身份字段（8 空格缩进）')
  assert.equal(yaml.load(id[1]), ID_BASELINE, 'preset 的 config.id 被改动了')
  assert.equal(yaml.load(name[1]), NAME_BASELINE, 'preset 的显示名被改动了')
  assert.equal(yaml.load(desc[1]), DESC_BASELINE, 'preset 的 description 被改动了')
  // persona 仍须真的存在且非空（语义要点在专门那一条里查）
  assert.ok(PERSONA.length > 100, 'persona 正文太短/为空 —— 它每轮都在上下文里')
})
