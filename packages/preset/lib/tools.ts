import type { ToolSpec } from './tool-spec.ts'

const named = { type: 'boolean', description: 'true 只查带名称的旧实体，历史参考，排除 Pipeline' }
const id = { type: 'string', required: true, description: '实体 ID' }

export const TOOL_SPECS: readonly ToolSpec[] = [
  {
    name: 'sanji_init',
    description:
      '为一个独立责任成果建责任单元（实体）：一次调用只给 name 就能得到一个 id + 时间目录 + 一份 entity.yaml，' +
      '不强制先搜索、确认或分类。可选 entry（目录内相对文件路径，可尚未写入）；可用 scaffold 同时补齐模板。' +
      '同一成果的迭代留在原实体；确有另一个独立成果时才新建。',
    params: {
      project: { type: 'string', description: '所属项目' },
      scope: { type: 'string', description: '成果长期负责的内容和关键词' },
      scaffold: { type: 'boolean', description: '同时创建交接模板、文档索引和脚本目录' },
      name: {
        type: 'string',
        required: true,
        description: '实体名（人读的；不能含 / \\ : * ? " < > | 与控制字符，不能以点/空格结尾）',
      },
      entry: {
        oneOf: [{ type: 'string' }, { type: 'null' }],
        description: '入口文件：实体目录内的相对路径，可尚未写入；不传 = 没有入口',
      },
    },
  },
  {
    name: 'sanji_list',
    description:
      '定位已有成果与知识：不带词是工作清单（默认只列在做 active 的实体；all:true 兼容等价于 status:all）；' +
      '带 query 按项目/维护范围/名称/ID/入口/最新决定摘要找实体，也可查文件、单条事件。brief:true 只列实体，查正文用 sanji_search。' +
      'scope 默认 all：有词时固定显示 entity/file/event 三组，每组最多 3 条，不接受 limit/offset；' +
      '单组分页默认 10 条，limit 1..20，offset 非负。status（active/closed/all）只筛选现行 entity/file/event。查询无命中可换个词；' +
      '若这是另一个独立成果，直接用 sanji_init { name } 新建即可。',
    params: {
      named,
      compact: { type: 'boolean', description: '精简输出，保留分页和告警' },
      brief: { type: 'boolean', description: '只列实体 ID、名称、状态和最后活动时间，不展开摘要' },
      all: { type: 'boolean', description: '兼容旧调用：true 等价于 status:"all"（只看实体组）；false/不传默认只列 active' },
      query: {
        type: 'string',
        description: '关键词：匹配项目、维护范围、名称、ID、入口、最新未取代 note 的摘要，或按 scope 查文件/事件；空或不传是工作清单',
      },
      scope: {
        type: 'string',
        enum: ['all', 'entity', 'file', 'event'],
        description:
          '查哪类：all 三组（有词固定每组最多 3 条，不能分页）；entity 责任实体；file 实体产物线索；' +
          'event 单条决策事件',
      },
      status: {
        type: 'string',
        enum: ['active', 'closed', 'all'],
        description: '只筛选现行 entity/file/event：active、closed 或 all（无词默认 active；有词且未显式传 status/all 时默认 all）',
      },
      limit: { type: 'integer', minimum: 1, maximum: 20, description: '单组分页条数，1..20 的整数（不传：单组 10、工作清单 20）；scope:all 不接受' },
      offset: { type: 'integer', minimum: 0, description: '单组分页偏移，非负整数（默认 0）；scope:all 不接受' },
    },
  },
  {
    name: 'sanji_status',
    description:
      '看某个实体的账本事实：目录、入口存在事实与可核实的候选入口、「最后活动」、账本水位、每类最新一条交接摘要。' +
      '接手先看 sanji_handoff，需要账本事实时用本工具。（只给事实，不做"卡住了"或"材料已验证"的判定。）' +
      '决策历史可用 limit / since / kind 收窄回原文；用 eventId 单看一条原文与取代状态。id 认目录名时会给相近候选。',
    params: {
      named,
      id: { type: 'string', required: true, description: '实体 id（显式传）' },
      limit: { type: 'integer', description: '决策历史保留几条（不传有默认值；整数，超范围会拒绝）' },
      since: { type: 'string', description: 'ISO 8601 完整时间（含 T 与时区，如 2026-11-19T00:00:00Z）：只看这个时刻之后的决策' },
      kind: { type: 'string', description: '只看某类陈述：goal / decision / wait / progress（例如只看「在等」传 wait；其它值会拒绝）' },
      eventId: { type: 'string', description: '按事件 id 单看一条 mark/note 的完整原文与是否已被显式取代（不搜全文；不与其他过滤混用）' },
    },
  },
  {
    name: 'sanji_update',
    description:
      '原地更新一个实体的元数据：name / project / scope / entry / status。至少一个字段真的变化，reason 必填。' +
      'entry:null 清除入口；status 为 closed 的实体只能明确重开为 active（可在同一次重开中改其他字段）。' +
      '不挪目录、保留历史。',
    params: {
      id: { type: 'string', required: true, description: '实体 id（显式传）' },
      project: { oneOf: [{ type: 'string' }, { type: 'null' }], description: '所属项目，null 清除' },
      scope: { oneOf: [{ type: 'string' }, { type: 'null' }], description: '维护范围，null 清除' },
      name: { type: 'string', description: '新名称（沿用实体名规则）；不改则不传' },
      entry: {
        oneOf: [{ type: 'string' }, { type: 'null' }],
        description: '新入口（实体目录内相对路径）；传 null = 清除入口；不改则不传',
      },
      status: {
        type: 'string',
        enum: ['closed', 'active'],
        description: 'closed = 已了结；active = 重开（closed 实体只允许这一种变化）',
      },
      reason: { type: 'string', required: true, description: '为什么改（写进 event_log，不能为空）' },
    },
  },
  {
    name: 'sanji_note',
    description:
      '往实体的账本里记一条陈述：目标变了（goal）、做了个决定（decision）、在等什么（wait）、验证边界、暂定假设或用户意见（progress）。' +
      '只追加一条事件，不改任何字段（status 不动、目录不动）。' +
      'supersedes 显式取代同一实体更早的 note（只是事实，不认证有效性）。' +
      '接手的人靠它知道「这件事为什么走到这里」—— 产物里只有结论，没有取舍过程。',
    params: {
      id: { type: 'string', required: true, description: '实体 id（显式传；通常是你自己的）' },
      kind: {
        type: 'string',
        enum: ['goal', 'decision', 'wait', 'progress'],
        required: true,
        description:
          'goal = 目标变了（原先要做 A，现在要做 B）；' +
          'decision = 做了个决定（含为什么否掉别的方案）；' +
          'wait = 在等什么、等谁；' +
          'progress = 验证边界、暂定假设或用户意见（不含能从目录推算的进度）',
      },
      text: {
        type: 'string',
        required: true,
        description:
          '写结论与理由，可以是一段（上限 4000 字），但不写「完成了 X」这类从目录就能看出来的进度。' +
          '长篇分析、方案全文写进实体目录里的文档。' +
          '判据：目标变了、做了取舍、或在等什么，且这个理由会改变接手的人下一步怎么做 —— 才记一条。',
      },
      origin: {
        type: 'string',
        enum: ['user', 'project', 'ai', 'assumption', 'feedback'],
        description: 'decision 可标 user（用户明确确认）、project（项目约束）、ai（AI 自主）。progress 可标 assumption（暂定假设）、feedback（用户意见，不表示确认）。其他 kind 不填。',
      },
      supersedes: {
        type: 'array',
        items: { type: 'string' },
        description: '要显式取代的更早 note 事件 id（同实体、去重；引用不存在或非 note 会拒绝，不写入）',
      },
    },
  },
  {
    name: 'sanji_context',
    description: '按主题查找实体、决策、用户意见、有效文档与脚本索引。pending:true 只查未取代的等待和暂定假设。默认跨现行与只读旧目录，指定 id 默认只查现行。排除 work/。',
    params: {
      query: { type: 'string', description: '主题，多个关键词用空格分开。仅 pending:true 时可省略' },
      pending: { type: 'boolean', description: '仅列待核实记录，实际是否仍需确认请核对原文' },
      id: { type: 'string', description: '限定实体' },
      named,
      limit: { type: 'integer', minimum: 1, maximum: 20, description: '默认 8 条' },
    },
  },
  {
    name: 'sanji_revise',
    description: '更新已有文档的索引状态，保留原文。可用 by 将旧方案或研究指向采用它的 current 文档。',
    params: {
      id,
      path: { type: 'string', required: true, description: '实体内 docs/ 或 research/ 文档路径' },
      state: { type: 'string', required: true, enum: ['current', 'reference', 'superseded', 'unknown'] },
      by: { type: 'string', description: '仅 reference 或 superseded 使用，目标实体内的正式文档路径' },
      targetId: { type: 'string', description: 'by 所在的现行实体，默认同实体' },
    },
  },
  {
    name: 'sanji_handoff',
    description: '接手指定实体，优先看 HANDOFF.md，缺失或空模板时回退到最新未被取代的账本摘要。',
    params: { id, named },
  },
  {
    name: 'sanji_search',
    description: '按字面搜索 Markdown 正文，指定 id 或 all:true。按入口、有效性和标题排序，返回路径、行号和标题。',
    params: {
      named,
      compact: { type: 'boolean', description: '省略查询头和末页说明' },
      includeWork: { type: 'boolean', description: '同时搜索 work/ 内的临时 Markdown，默认跳过' },
      query: { type: 'string', required: true, description: '正文关键词' },
      id: { type: 'string', description: '只查这个实体' },
      all: { type: 'boolean', description: '本库所有实体，含已结束实体，与 id 二选一' },
      limit: { type: 'integer', minimum: 1, maximum: 50, description: '每页条数，默认 10' },
      offset: { type: 'integer', minimum: 0, description: '跳过前几条命中' },
    },
  },
  {
    name: 'sanji_doctor',
    description: '只读检查入口、索引和文档状态冲突。省略 id 检查本库全部实体。',
    params: { id: { type: 'string', description: '指定实体 ID' } },
  },
  {
    name: 'sanji_scaffold',
    description: '补齐 HANDOFF.md、docs/INDEX.md、research/INDEX.md 和 scripts/，保留已有文件。',
    params: { id },
  },
  {
    name: 'sanji_doc',
    description: '按本地日期创建 Markdown 文档并追加到对应 INDEX.md，拒绝覆盖同名文件。',
    params: {
      id,
      title: { type: 'string', required: true, description: '主题，不带目录、日期和扩展名' },
      research: { type: 'boolean', description: 'true 放入 research/，否则放入 docs/' },
      state: { type: 'string', enum: ['current', 'reference', 'superseded', 'unknown'], description: '默认 unknown，调研默认 reference' },
    },
  },
  {
    name: 'sanji_mark',
    description:
      '【兼容旧调用】设一个实体的状态：closed（已了结）或 active（重开）。' +
      '主工具是 sanji_update；这里保留同样的重复状态拒绝与返回形状。只改标记，不挪目录；可重开。',
    params: {
      id: { type: 'string', required: true, description: '实体 id（显式传）' },
      status: {
        type: 'string',
        enum: ['closed', 'active'],
        required: true,
        description: 'closed = 已了结（做完了或不做了）；active = 重开',
      },
      reason: { type: 'string', required: true, description: '一句理由（写进 event_log）' },
    },
    deferLoading: true,
  },
]

export function requiredApprovalToolNames(): string[] {
  return TOOL_SPECS.filter((s) => typeof s.approval === 'function').map((s) => s.name)
}

export function allToolNames(): string[] {
  return TOOL_SPECS.map((s) => s.name)
}
