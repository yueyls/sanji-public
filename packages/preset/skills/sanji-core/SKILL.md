---
name: sanji-core
description: 在使用 Sanji 的工作区接手已有成果、检索文档和账本、创建或更新实体交接材料时读本文。支持 DSH 原生工具和 Codex CLI。普通无关文件操作无需加载。
metadata:
  version: "2.0"
---

# sanji 核心

有 DSH 原生工具时直接用下表的 JSON 参数。Codex 等外部 Agent 只有 `sanji` 命令时，先看 [CLI 对照与示例](references/cli.md)，每次显式给同一个绝对数据根。常规清单与写入只处理 `YYYY-MM/DD/YYYYMMDD-N/`，日期需匹配。按主题发现资料时，sanji_context 默认跨现行与旧命名目录查找，按 ID 查旧资料仍需 named: true。DSH 的 sanji_list、sanji_status、sanji_handoff、sanji_search 可传 named: true，CLI 对应命令加 --named。按 ID 继续查旧资料时保留该参数，避免同 ID 指向现行实体。没有可用入口时说明缺少什么，不要自行改账本。

实体是可独立接手、交付、维护的**责任单元**：一件事、一个成果的落点。
它不绑会话 —— 会话会来会走，实体留在磁盘上；一个会话可以协调多个实体，
多个 Agent 也可以为同一个实体分工（写域与调度由 DSH 管，sanji 不管）。

```
实体（entity） = 一个可独立接手的责任单元 = <YYYY-MM>/<DD>/<id>/ + 一份 entity.yaml
账本（ledger） = 事务事实与陈述：创建、状态/入口变更、note（目标/决定/等待/验证边界）
```

同一个成果的迭代、修正、换手，都在原实体上接着做 —— 换手是允许的，那还是同一个责任单元。
只有当你要交付、维护、复用的是**另一个独立的责任成果**时，才新建实体。
为了派一个 Agent 而新建实体不是理由。

每次写入都显式传实体 id：没有全局的"当前实体"，账本里也不记 owner 或 session。
一个会话可以协调多个实体，多个 Agent 也可以进同一个实体干活 —— 谁能改哪里（写域）与怎么调度，由 DSH 管，不由 sanji 强制。

它记录账本、组织文档并按需检索。要共享材料，把真实文件路径与授权说明写进当前入口或文档，用文件工具读取。

## 边界（先记住这几条）

- Sanji 负责组织文档和记录交接。调度、消息和提醒使用宿主提供的工具。
- 每次写入显式传 `id`：没有全局"当前实体"，账本也不记谁在做。
- 实体不绑会话：一个会话可以协调多个实体，多个 Agent 可以为一个实体分工。当前写作业由明确维护者协调并授权分工；共享文件写域与调度交给 DSH。维护者不是持久 owner 字段。
- 同一成果的迭代、修正、换手留在原实体；独立可交付、维护、复用的责任成果才新建。派一个 Agent 本身不是新建理由。
- 按任务需要跨实体检索并局部读原文，遵守用户授权和宿主权限。实体命中和摘要不授予访问权限。
- 接手先用 `sanji_handoff` 返回的「目录：」列文件，已有文件先读再改。未登记入口时可以看候选 INDEX.md。
- 给下游/其他会话材料时，把**真实文件路径、用途与本轮授权**说清楚，并用文件工具读原件；不要求写一份消费登记。不要越界改别人的实体目录或账本，更新元数据不是交付。
- 临时让子代理读某份产物：把路径直接给它、用你手上的文件工具读就行。
- 同机 CLI 与 DSH 使用同一绝对数据根。写入超时先核对状态再重试。手工编辑同一正文或交接文件时指定一人合并。
- 把活分给 Agent 时，在它的 prompt 里写清实体 id、实体目录的绝对路径、入口（entry）、相关依据文件的授权路径与本轮目标/写域 —— 它不携带你的历史，也不该自己拼路径。
- 工具怎么调看各自的 schema；`note` 与 `update` 的区别见下表后的说明。
- 只在目标变了 / 做了取舍 / 卡住时记 `note`；每次动手都记会把它淹掉，下一个接手的人就不看了。粒度判据与「可以写一段」见 `entity.md`。
- 已知 ID 用 `sanji_handoff`，查正文用 `sanji_search` 指定 ID。同一成果后续沿用这个 ID。只有主题时先用 `sanji_context`（CLI 用 `sanji context`），按来源和行号核对原文。提示扫描不完整时，缩小到目标实体或直接查原文。任务方向变化时，按最终成果的主题复查维护范围。只需浏览清单时用 `sanji_list { brief: true }`，需要历史依据时用 `sanji_status` 核对原文。检索结果只供定位。
- 新建按所属成果归位：同一个成果的迭代、修正、换手留在原实体；只有另一个独立责任成果才新建。**一次 `sanji_init { name }` 就建好**，不强制先搜、确认或分类；需要时可带上入口。不要为了派 Agent 或每个文件各建一个实体。

## 工具速查

> 以下是 DSH 原生工具，参数用 JSON。命令行示例见 [CLI 对照](references/cli.md)。

| 工具 | 做什么 | 什么时候用 |
|---|---|---|
| `sanji_init` | 建实体：一次只给 `name` 就得到一个 id、时间目录与账本；可选 project、scope（项目与维护范围）、`entry`（入口）及 `scaffold: true`（模板） | 为一个独立责任成果开实体 |
| `sanji_context` | {query, id?, named?, limit?}，空格分词，默认 8 条 | 定位当前结论、未取代决定和可复用脚本，核对原文后使用 |
| `sanji_revise` | {id, path, state, by?, targetId?}，路径相对各实体 | 更新索引状态。reference 可指向吸收研究的 current 正文，superseded 可指向替代正文。by 给出目标路径，targetId 默认本实体 |
| `sanji_list` | compact 精简各组，brief 精简清单。带 query 默认查 entity、file、event，每组最多 3 项。单组支持 limit 和 offset | 定位实体、文件和账本事件 |
| `sanji_handoff` | {id}，先核对交接后的决定与资料改动，再读 HANDOFF.md，空模板回退到账本摘要 | 接手和换手 |
| `sanji_search` | {query, id} 或 {query, all: true}，可带 limit、offset、compact。默认跳过 work/，includeWork: true 可包括它 | 搜 Markdown 正文，按路径和行号局部阅读 |
| `sanji_scaffold` | {id}，补齐缺少的目录和模板 | 已有实体保留原文件 |
| `sanji_doc` | {id, title, research?, state?}，创建带日期的 Markdown 并追加索引 | 新文档或调研 |
| `sanji_doctor` | {id}，省略 ID 检查全库 | 只读检查入口、索引、失效链接和状态冲突 |
| `sanji_status` | 某实体的账本事实：入口是否存在、候选入口、归一化账本水位、每类最新一条交接摘要（最多 100 字）；可用 `limit` / `since` / `kind` 收窄回原历史全文，或用 `eventId` 单看一条原文及取代状态；旧账本遗留登记仅作历史留痕显示 | 核对账本及历史原文 |
| `sanji_note` | 往账本记一条陈述：`{id, kind: goal\|decision\|wait\|progress, text, supersedes?}` | 目标变了 / 做了取舍 / 在等什么 / 验证到哪一级 |
| `sanji_update` | 改元数据：`{id, name?, project?, scope?, entry?, status?, reason}`（reason 必填；status 只有 active/closed；closed 只能显式重开为 active） | 改名 / 设入口 / 了结 / 重开 |

> `sanji_mark` 是旧调用的兼容工具，只设 `status`。新动作一律用 `sanji_update`，别把 `sanji_mark` 当成第二个改状态的入口。
> `sanji_note` 与 `sanji_update` 别混：`update` 改字段（name/entry/status），`note` 只追加一条陈述（不改任何字段）。
> `note` 的 `supersedes` 只能显式引用同实体更早的 note；"没被取代"不等于"仍然有效"，那只是一条事实。

## 一轮怎么走

```
① 接手：有明确 id 就 sanji_handoff { id }，看目录和入口；不知道 id 就 sanji_list { brief: true, query } 定位
② 干活：怎么做是你的判断，sanji 不管；产物放哪见下一节
③ 交接：把产物与当前入口写清楚，给其他会话/下游真实文件路径与授权说明；有消息工具就通知，不把通知当成 sanji 的事
④ 卡住时：sanji_note { id: 实体 id, kind: 'wait', text: '在等什么' } ＋ 告诉人
⑤ 收尾时：整件事做完了、或者不做了，才 sanji_update { id, status: 'closed', reason: '...' }
```
④ 只在卡住时走，⑤ 只在整件事收尾时走 —— 不是每轮都要做，也不是 ③ 之后接着做。

交接是这一轮的终点，不是整件事的终点：`closed` 管的是整件事（做完了，或者不做了），
这一轮做完交出去就行，别关掉它。想接着做用 `sanji_update { id, status: 'active', reason: '…' }` 重开。
「要做什么」来自人的话、当前入口与相关决定，做的过程中会变，变了仍在这一个实体上接着做；
只有它已经是另一个独立的责任成果时，才新建实体。依据文件、未完成项与验证覆盖写进入口或交接文档。
五步之外为什么还在、卡住怎么等，见 [references/workflow.md](references/workflow.md)（等待判据在 `entity.md`）。

## 定位与归档口径

- **先定位再读**：`sanji_list` 只返回线索（摘要/路径/事件 id），不是全文；要读原文用 `sanji_status { id, eventId }`，要读正文用文件工具并遵守当前读取权限。未取代不等于有效，入口存在不等于已更新。
- **范围**：`scope` 可选 entity（实体）、file（产物路径）、event（账本事件）。指定关键词且省略 scope 时查询全部三组。
- **摘要与原文分开**：默认 `sanji_status` 每类只取最新一条未显式取代的 note，最多 100 字；原文、已取代的历史或 mark 变更用 `eventId` 或显式 `limit` / `since` / `kind`。历史仍保留，用于理解为什么改向，不直接当现行指令。
- **按成果归位**：调研报告、设计、脚本若都属于同一个可交付成果，放同一实体；另一个独立可交付、维护、复用的成果才新建。新建只需一次 `sanji_init { name }`（可选 `entry`），不要求先搜、征求确认或选分类；之后按需用 `sanji_update` 补入口，用 `sanji_note` 记决定。

## 产物落点与 INDEX.md

阶段切换时先记必要的决定或进展，再更新根目录 HANDOFF.md，写明目标、结论、并行事项、未解决问题、下一步和关键资料。账本更新较晚时用 status 复核。

对应 INDEX.md 里用 `- [current] [标题](./文件名.md)` 标注当前结论。参考资料用 reference，已取代用 superseded，未确认用 unknown。检索时已取代的排最后。closed 表示实体结束，文档仍可能有效。

实体目录里没有规定文件，但有个默认落点（有理由就自己定）：
`research/` 放为做判断查来的东西（外部证据、实测数据、被否掉的方案），
`scripts/` 放能重新跑的脚本，`docs/` 放写给人读的正文（送审说明、交接说明、验收记录）。
`research/` 与 `docs/` 里的文件按 `<主题>--<YYYYMMDD>` 命名，日期在后；`scripts/` 不用。

`research/` 与 `docs/` 各写一份 `INDEX.md`：只记推不出来的东西 ——
哪份是当前结论、哪份已作废、先读哪个。别抄文件清单（列目录现算就有，抄一份只会过期）。
可选 `scripts/INDEX.md` 记录复用工具的用途、环境、输入输出和副作用。一次性中间文件放 `work/`。`sanji_status` 返回的「目录：」是实体目录的绝对路径，直接拿它列目录。

完整规则见 [references/practices.md](references/practices.md) 的
「产物：三个目录，按用途分开」与「那两个目录里的 `INDEX.md` 写什么」两节。

## 出了错再查

按主题分组的完整常见错误表在
[references/common-errors.md](references/common-errors.md)，撞到具体某类错再读。

## 按需读哪份

下列文件在本技能目录下（宿主已给出 base directory），这张表是全部；按需用文件读取工具读
`references/xxx.md`，宿主不会替你展开这些链接，也不会把引用文件送进上下文。

| 要做什么 | 读哪份 |
|---|---|
| 看清 `entity.yaml` 账本字段、`status` / `event_log` 四类、目录结构、`note` 四种 kind 与 `supersedes` | [references/entity.md](references/entity.md) |
| 接手时先读什么、卡住了怎么等、时钟与提醒的分工 | [references/entity.md](references/entity.md) |
| 产物放哪、`INDEX.md` 写什么、授权阅读、给别人的说明里写什么、人 `@` 来的快照怎么对待 | [references/practices.md](references/practices.md) |
| 分派 Agent 的两种情形（已有实体协作 / 独立取得新成果）、prompt 要给什么 | [references/practices.md](references/practices.md) |
| 一轮从接手到收尾的五步之外（为什么还在、卡住怎么等） | [references/workflow.md](references/workflow.md)（等待判据见 `entity.md`） |
| 查某一类常见错误 | [references/common-errors.md](references/common-errors.md) |
