import { test } from 'node:test'
import assert from 'node:assert/strict'
import { TOOL_SPECS, requiredApprovalToolNames, allToolNames } from '../lib/tools.ts'
import { paramsToSchema } from '../lib/tool-spec.ts'
// 只有类型/常量从引擎来（NOTE_KINDS 是一个冻结的字符串数组，零副作用）
// lib/tools.ts 本身仍然零运行时依赖，这条守卫在测试里做比对
import { NOTE_KINDS } from '@sanji/core'

test('V2 ⭐ 工具面逐项等于设计（主工具及兼容工具，不写死总数）', () => {
  // 凡列清单必须列出被列的每一项；不写死总数（数量会随实现漂移）
  assert.deepEqual(allToolNames(), [
    'sanji_init',
    'sanji_list',
    'sanji_status',
    'sanji_update',
    'sanji_note',
    'sanji_context',
    'sanji_revise',
    'sanji_handoff',
    'sanji_search',
    'sanji_doctor',
    'sanji_scaffold',
    'sanji_doc',
    'sanji_mark',
  ])
})

test('V2 ⭐ 主工具与兼容 mark 分开（不任意固定总数）', () => {
  // 将来主工具增删应改这份主清单，而不是改一个总数
  const main = TOOL_SPECS.filter((s) => s.deferLoading !== true).map((s) => s.name)
  const compat = TOOL_SPECS.filter((s) => s.deferLoading === true).map((s) => s.name)
  assert.deepEqual(main, [
    'sanji_init',
    'sanji_list',
    'sanji_status',
    'sanji_update',
    'sanji_note',
    'sanji_context',
    'sanji_revise',
    'sanji_handoff',
    'sanji_search',
    'sanji_doctor',
    'sanji_scaffold',
    'sanji_doc',
  ])
  assert.deepEqual(compat, ['sanji_mark'], '兼容项应只有旧 sanji_mark，且它必须 deferLoading:true')
})

test('V2 ⭐⭐ sanji_mark 是兼容项：deferLoading 必须是 true，描述里要说清是兼容工具', () => {
  const mark = TOOL_SPECS.find((s) => s.name === 'sanji_mark')!
  assert.equal(mark.deferLoading, true, 'sanji_mark 是旧调用兼容项，必须延迟加载（主工具是 sanji_update）')
  assert.match(mark.description, /兼容/, '兼容项的描述要明说它是兼容工具，不能假称完全隐藏')
  assert.match(mark.description, /sanji_update/, '兼容项要指回主工具 sanji_update')
})

test('V2 ⭐⭐ 只有兼容项带 deferLoading，主工具都不带', () => {
  for (const spec of TOOL_SPECS) {
    if (spec.name === 'sanji_mark') continue
    assert.equal(spec.deferLoading, undefined, spec.name + ' 是主工具，不该延迟加载')
  }
})

test('V2 ⭐⭐ 必审 = 恰好 0 个 —— sanji 里没有需要人点头的动作', () => {
  // 反向断言：必审集合应当是空的（mark 免审、run 删除之后）
  // 谁把 approval 加回任何一个工具，这条必须红 —— 那是改产品，不是改实现
  assert.deepEqual(requiredApprovalToolNames(), [])
})

test('V2 ⭐⭐ 没有工具带 approval（逐项查，不只是查汇总）', () => {
  // 上面那条查的是 `requiredApprovalToolNames()` 的输出；
  // 这条查**每个 spec 自身** —— 万一那个函数将来被改坏（比如过滤条件写错），
  // 汇总断言会跟着一起错，而逐项断言不会。
  const gated = TOOL_SPECS.filter((s) => typeof s.approval === 'function').map((s) => s.name)
  assert.deepEqual(gated, [], '这些工具挂了审批（现在一个都不该有）：' + gated.join(', '))
})

test('V2 ⭐⭐ `sanji_mark` 不挂审批 —— 了结是可逆的，不需要人事先点头', () => {
  // 这条与上面两条不重复：它守的是具体那一个工具
  // mark 是唯一改 status 的工具（一个有权威的事实），所以它是将来最可能被谁好心加回审批的那一个
  const mark = TOOL_SPECS.find((s) => s.name === 'sanji_mark')
  assert.ok(mark, '缺 sanji_mark')
  assert.equal(typeof mark.approval, 'undefined', 'sanji_mark 不该有审批（closed 可重开，判错可改回）')
  // 反向：它的描述里不许再教"这一步要人点头"
  assert.doesNotMatch(mark.description, /要人点头|人点头|需要审批/, 'mark 的描述不该再说要人点头')
})

test('V2 ⭐⭐ 新增的 sanji_note 【不挂审批】—— 加它就是为了让记账不再是高摩擦动作', () => {
  // 反向断言，它守的是一个刻意的决定：如果记一条决策都要人点头，工具一上线就会回到零事件
  // 谁把审批加回来，这条必须红（那是改产品，不是改实现）
  const note = TOOL_SPECS.find((s) => s.name === 'sanji_note')
  assert.ok(note, '缺 sanji_note')
  assert.equal(typeof note.approval, 'undefined', 'sanji_note 不该有审批（见上）')
})

test('V2 ⭐⭐ sanji_note 的 kind 枚举与引擎的 NOTE_KINDS 必须一致', () => {
  // 这是两份（lib/tools.ts 刻意零运行时依赖，不能 import 引擎），必须有一条守卫把它们绑在一起
  // 分家时模型会被 schema 放行、被引擎打回，表现为参数看着对却总是报错
  const note = TOOL_SPECS.find((s) => s.name === 'sanji_note')!
  const enumInSchema = note.params.kind.enum
  assert.ok(Array.isArray(enumInSchema), 'kind 必须是 enum')
  assert.deepEqual([...enumInSchema], [...NOTE_KINDS])
})

test('V2 若将来有工具挂审批，它的理由文本必须非空且带实体 id', () => {
  // 现在一个必审都没有，所以这个循环跑空
  // 留着它是为了将来谁加回审批时当场有约束，而不是等用户看到一个写着设状态：实体 （→ closed）的弹窗才发现理由没填
  // 空跑不算失败：它是一条条件守卫，条件当前不成立
  for (const spec of TOOL_SPECS) {
    if (typeof spec.approval !== 'function') continue
    const reason = spec.approval({ id: 'X', status: 'closed', reason: '做完了' }, undefined)
    assert.equal(typeof reason, 'string')
    assert.ok((reason ?? '').length > 0, spec.name + ' 的审批理由为空')
    assert.match(reason!, /X/, spec.name + ' 的审批理由应带上实体 id')
  }
})

test('S16 每个工具的参数 schema 都带 additionalProperties:false', () => {
  for (const spec of TOOL_SPECS) {
    const schema = paramsToSchema(spec.params)
    assert.equal(schema.additionalProperties, false, spec.name + ' 缺 additionalProperties:false')
    assert.equal(schema.type, 'object')
  }
})

test('S16 必填项正确进 required（且只有标了 required 的进）', () => {
  const byName = Object.fromEntries(TOOL_SPECS.map((s) => [s.name, s]))
  const req = (n: string) => paramsToSchema(byName[n].params).required
  assert.deepEqual(req('sanji_init'), ['name'], 'init 仅要求 name'); assert.equal('sources' in byName['sanji_init'].params, false)
  assert.deepEqual(req('sanji_list'), [], 'list 无必填（all / query / scope / status / limit / offset 可选）')
  assert.deepEqual(req('sanji_status'), ['id'], 'status 的三个筛选参数都是可选')
  assert.deepEqual(req('sanji_update'), ['id', 'reason'], 'update 只强制 id 与 reason；name/entry/status 可选')
  assert.deepEqual(req('sanji_note'), ['id', 'kind', 'text'], 'note 的 supersedes 可选')
  assert.deepEqual(req('sanji_mark'), ['id', 'status', 'reason'])
})

test('⭐⭐ status 的 limit/since/kind 是可选查询参数（不是必填、不是新工具）', () => {
  const status = TOOL_SPECS.find((s) => s.name === 'sanji_status')!
  for (const k of ['limit', 'since', 'kind']) {
    assert.ok(k in status.params, 'status 缺查询参数 ' + k)
    assert.equal(status.params[k].required, undefined, k + ' 不该是必填')
  }
  assert.equal(status.params.limit.type, 'integer', 'limit 必须是整数型')
  assert.match(status.description, /limit|since|kind/, 'description 要告诉模型有这三个查询能力')
})

test('⭐⭐ note 的 description 允许一段、仍不写进度，且给出「值不值得记」的判据', () => {
  const note = TOOL_SPECS.find((s) => s.name === 'sanji_note')!
  const d = note.params.text.description ?? ''
  assert.match(d, /可以是一段|一段/, '要承认实际用法是写一段，不再写「一句话」')
  assert.match(d, /4000/, '要说清已有长度上限，免得模型以为无边界')
  assert.match(d, /不写.*进度|进度/, '仍禁止写「完成了 X」这类进度')
  assert.match(d, /判据|才记一条/, '要给粒度判据（回答「修好一个 bug 算不算取舍」）')
})

test('S16 ⭐ 每个需要实体的工具都【显式】要 id（sanji 没有"当前实体"全局状态）', () => {
  const byName = Object.fromEntries(TOOL_SPECS.map((s) => [s.name, s]))
  for (const n of ['sanji_status', 'sanji_update', 'sanji_note', 'sanji_mark']) {
    assert.ok(paramsToSchema(byName[n].params).required.includes('id'), n + ' 必须显式要 id')
  }
  // list 与 init 不看某个特定实体 ⇒ 不要 id
  assert.equal(paramsToSchema(byName['sanji_list'].params).required.includes('id'), false)
  assert.equal(paramsToSchema(byName['sanji_init'].params).required.includes('id'), false)
})

test('S16 mark 的 status 是 closed|active 两值（可重开）', () => {
  const mark = TOOL_SPECS.find((s) => s.name === 'sanji_mark')!
  assert.deepEqual(mark.params.status.enum, ['closed', 'active'])
})

test('S16 update 的 status 也是 closed|active（主工具不引入新状态）', () => {
  const update = TOOL_SPECS.find((s) => s.name === 'sanji_update')!
  assert.deepEqual(update.params.status.enum, ['closed', 'active'])
  assert.equal(update.params.status.required, undefined, 'status 可选：不改状态就传别的字段')
})

test('S16 ⭐ entry 是 nullable 路径：schema 用 oneOf string|null（null = 清除入口）', () => {
  // 不能用 type: ['string','null'] 之类：本仓的 ParamSpec 直接进 JSON Schema，oneOf [{type:string},{type:null}] 是宿主与模型都认的形状
  const byName = Object.fromEntries(TOOL_SPECS.map((s) => [s.name, s]))
  for (const n of ['sanji_init', 'sanji_update']) {
    const entry = byName[n].params.entry
    assert.ok(entry, n + ' 缺 entry 参数')
    assert.deepEqual(entry.oneOf, [{ type: 'string' }, { type: 'null' }], n + ' 的 entry 必须是 string|null')
    assert.equal(entry.required, undefined, n + ' 的 entry 是可选的')
  }
})

test('S16 ⭐ note.supersedes 是 string[]（引用更早 note 的事件 id，不单数、不复合对象）', () => {
  const note = TOOL_SPECS.find((s) => s.name === 'sanji_note')!
  assert.equal(note.params.supersedes.type, 'array')
  assert.deepEqual(note.params.supersedes.items, { type: 'string' })
  assert.equal(note.params.supersedes.required, undefined, 'supersedes 可选')
})

test('已退役的消费工具与参数从 schema 移除', () => {
  // 第二阶段：consume/trace 与 init.sources 退场；旧账本物理保留由 core 读取兼容，不在 preset 工具面重新暴露。
  const names = allToolNames()
  for (const retired of ['sanji_consume', 'sanji_trace']) assert.ok(!names.includes(retired), retired + ' 已退役，不该在工具面')
  const init = TOOL_SPECS.find((s) => s.name === 'sanji_init')!
  assert.deepEqual(Object.keys(init.params).sort(), ['entry', 'name', 'project', 'scaffold', 'scope'], 'init 可选 entry 和 scaffold')
  assert.ok(!('sources' in init.params), 'init.set sources 已移除')
  for (const spec of TOOL_SPECS) {
    assert.doesNotMatch(spec.description, /sanji_consume|sanji_trace|旧账本登记|消费谱系/, spec.name + ' 描述不应再教已退役工具')
    for (const k of ['from', 'to', 'files', 'operation']) {
      assert.ok(!(k in spec.params) || spec.name === 'sanji_status', spec.name + ' 不应还带消费参数 ' + k)
    }
  }
})

test('status 描述不再把消费来源/消费方当现行事实，指向交接摘要与精确事件', () => {
  const d = TOOL_SPECS.find((s) => s.name === 'sanji_status')!.description
  assert.match(d, /交接摘要|决策/)
  assert.match(d, /候选入口/)
  assert.match(d, /eventId/)
  assert.doesNotMatch(d, /消费来源|消费方|sources/)
})
test('S16 ⭐ 工具面里【没有】已取消的工具（suspend/resume/advance/back/archive…）', () => {
  const names = allToolNames().join(' ')
  for (const gone of ['suspend', 'resume', 'advance', 'back', 'archive', 'instructions', 'ack_review', 'spawn_aspect', 'trace_file', 'audit', 'next_path', 'schema_check', 'precipitate', 'ref', 'init_workspace', 'wiki', 'spec']) {
    assert.doesNotMatch(names, new RegExp(gone), `不该有 ${gone} 工具`)
  }
})

test('S16 paramsToSchema 不把 required 键泄漏进属性 schema', () => {
  const schema = paramsToSchema({ a: { type: 'string', required: true, description: 'x' } })
  assert.deepEqual(Object.keys(schema.properties as object), ['a'])
  assert.equal('required' in (schema.properties as Record<string, any>).a, false)
})

// 工具 description 也是教模型怎么用的文本
// 工具的 description 随 schema 一直在上下文里（比按需加载的 SKILL 更常驻）⇒ 它说错话的代价与 persona 同级
// 这一组必须存在：只查参数形状与工具名、从不看 description 内容的判据，会把 consume 描述改回唯一允许写别人账本也全绿

test('⭐ 每个工具的 description 都非空且是中文（模型读它决定怎么调）', () => {
  for (const spec of TOOL_SPECS) {
    assert.equal(typeof spec.description, 'string', spec.name + ' 的 description 类型不对')
    assert.ok(spec.description.length >= 8, spec.name + ' 的 description 太短：' + spec.description)
    assert.match(spec.description, /[\u4e00-\u9fa5]/, spec.name + ' 的 description 应当是中文')
  }
})

test('⭐⭐ 工具 description 不许教做不到的事（实体间消息 / 工作范围围栏）', () => {
  for (const spec of TOOL_SPECS) {
    assert.doesNotMatch(
      spec.description,
      /给那个实体发消息|发消息给对方|message that entity/,
      spec.name + ' 的描述里教了"给别的实体发消息" —— 模型手上没有直达那个通道的工具',
    )
    assert.doesNotMatch(
      spec.description,
      /只在(你自己的)?实体目录内工作/,
      spec.name + ' 的描述把工作范围限死在实体目录内 —— 会话会拒绝对项目源码动手',
    )
  }
})

test('⭐⭐ 工具 description 与 SKILL/工具表【不冲突】：id 形态一致', () => {
  // 这是同一个事实写在多处的守卫：id 的形态在 SKILL 与工具描述里都出现过，而 SKILL 写错的形态是 NNN（见 skill.test.ts）
  // 这类失真只要有一处没改，就会从那一处漏出去
  for (const spec of TOOL_SPECS) {
    assert.doesNotMatch(spec.description, /NNN/, spec.name + ' 的描述里出现了补零形态 `NNN`')
  }
})

// ── 定位器 schema：参数形状与描述可被模型直接使用（零运行时依赖，纯数据） ──

test('定位器 schema：scope / status 是精确 enum，范围覆盖三组与现行实体状态', () => {
  const list = TOOL_SPECS.find((s) => s.name === 'sanji_list')!
  assert.deepEqual(list.params.scope.enum, ['all', 'entity', 'file', 'event'])
  assert.equal(list.params.scope.required, undefined, 'scope 可选，缺省 all（无词 only entity）')
  assert.deepEqual(list.params.status.enum, ['active', 'closed', 'all'])
  assert.equal(list.params.status.required, undefined, 'status 可选，缺省只约束现行实体 active')
  assert.equal(list.params.all.type, 'boolean', '旧 all 保留兼容')
})

test('定位器 schema：limit 1..20、offset 非负，均 integer 且可选；不新增工具名', () => {
  const list = TOOL_SPECS.find((s) => s.name === 'sanji_list')!
  assert.equal(list.params.limit.type, 'integer')
  assert.equal(list.params.limit.minimum, 1)
  assert.equal(list.params.limit.maximum, 20)
  assert.equal(list.params.limit.required, undefined)
  assert.equal(list.params.offset.type, 'integer')
  assert.equal(list.params.offset.minimum, 0)
  assert.equal(list.params.offset.required, undefined)
  const schema = paramsToSchema(list.params)
  assert.equal(schema.additionalProperties, false)
  assert.deepEqual(schema.required, [], '定位器无必填参数：不带词是工作清单')
})

test('定位器描述：说明无词工作清单 / 有词默认三组每组3 / 单组分页 / 状态只约束现行实体', () => {
  const d = TOOL_SPECS.find((s) => s.name === 'sanji_list')!.description
  assert.match(d, /工作清单/)
  assert.match(d, /active/)
  assert.match(d, /三组|entity\/file\/event\/shared\/legacy/)
  for (const s of ['entity', 'file', 'event']) assert.ok(d.includes(s), '描述缺范围 ' + s)
  assert.match(d, /每组最多 3 条/)
  assert.match(d, /不接受 limit\/offset/)
  assert.match(d, /单组分页/)
  assert.match(d, /status.*只筛选现行 entity\/file\/event/)
  assert.doesNotMatch(d, /shared|legacy/)
  assert.match(d, /sanji_init \{ name \}/, '告诉模型一次 name 可直接新建')
  const p = TOOL_SPECS.find((s) => s.name === 'sanji_list')!.params
  assert.match(p.status.description ?? '', /有词.*默认 all/)
  assert.doesNotMatch(p.status.description ?? '', /shared|legacy/)
  assert.match(p.query.description ?? '', /摘要/)
  assert.match(p.scope.description ?? '', /event/)
    assert.match(p.limit.description ?? '', /scope:all 不接受|单组/)
})

test('init 描述：一次 name 创建，不强制先搜/确认/分类；不把不存在的确认门写成必需', () => {
  const d = TOOL_SPECS.find((s) => s.name === 'sanji_init')!.description
  assert.match(d, /一次调用只给 name/)
  assert.match(d, /不强制先搜索、确认或分类/)
  assert.match(d, /独立责任成果|独立成果/)
  assert.doesNotMatch(d, /必须先|必须先搜|需要先审批|必须先确认/)
})

test('status schema：eventId 可选；与 limit/since/kind 并列，不新增工具', () => {
  const status = TOOL_SPECS.find((s) => s.name === 'sanji_status')!
  assert.equal(status.params.eventId.type, 'string')
  assert.equal(status.params.eventId.required, undefined)
  assert.match(status.params.eventId.description ?? '', /原文/)
  assert.match(status.params.eventId.description ?? '', /取代/)
  assert.ok(!allToolNames().includes('sanji_lookup'), '定位仍走 sanji_list，不新增重复工具')
})
