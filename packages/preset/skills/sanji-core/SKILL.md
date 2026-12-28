---
name: sanji-core
description: 仅适用于已使用 Sanji 的项目或用户明确要求使用 Sanji 的任务。遇到“接着上次做”“之前为什么这么定”等请求，或需要查历史决策、比较方案、查待确认项、反馈方案或找已有调研、放置产物、记录决定或准备交接时读本文。无关任务和普通文件操作无需加载。
metadata:
  version: "2.0"
---

# Sanji 接手与检索

DSH 优先用原生工具，参数传 JSON。Codex 等外部 Agent 用 [CLI 对照与示例](references/cli.md)，每条命令用 `--root` 指定同一账本的绝对数据根。项目指定的根优先，默认用工作区的 `.sanji`。没有可用工具时说明缺少什么，不手改 `entity.yaml` 或 `view.json`。

DSH 跟随会话当前的本地工作目录。切换 checkout 后，用 `sanji_list` 核对新根和实体，CLI 也要同步切换。工作目录未确认、位于远程主机或两端指向不同账本时先停写。

| 需求 | 从哪里开始 |
|---|---|
| 已知 ID，继续工作 | `sanji_handoff { id }`。先看交接后新增的决定和资料改动，再按返回的目录、入口读原文。未设入口时看候选 `INDEX.md`。已有文件先读再改。 |
| 只有主题，找旧方案、调研或决策 | `sanji_context { query: "项目 关键词" }`。结合项目和维护范围选中成果，继续工作再用 `sanji_handoff`。方向变化时按最终成果复查归属。 |
| 查待核实事项 | `sanji_context { pending: true, id }`，可加 `query`，跨实体时省略 ID。包括尚未被取代的等待和标注过的假设，按原文核实是否仍在等待。结果截断时按提示分别查 wait 和 progress 历史。 |
| 只想浏览清单 | `sanji_list { brief: true, compact: true }`。带关键词时可用 `scope` 单查实体 `entity`、路径 `file` 或事件 `event`。 |
| 核对历史依据 | 事件原文用 `sanji_status { id, eventId }`。正文用 `sanji_search { id, query }`，按路径和行号局部阅读。历史记录只作参考，扫描不完整时缩小范围或直接读原文。 |

**旧命名目录只读。** 常规清单和写入使用 `YYYY-MM/DD/YYYYMMDD-N/`，日期须匹配。`sanji_context` 不指定 ID 时也查旧命名目录。命中旧资料后，后续 `context`、`list`、`handoff`、`status`、`search` 都保留 `named: true`，CLI 加 `--named`，避免读到现行目录里的同 ID 实体。

## 成果归属与协作

- 实体是可独立接手和维护的责任单元，不绑会话。同一个成果的迭代、修正和换手沿用原 ID。只有独立的责任成果才新建实体，派一个 Agent 本身不是新建理由。
- 明确是新成果时直接用 `sanji_init { name }`，无需先搜或分类。后续写入显式传 `id`。写入超时先核对状态再重试。
- 分工时给出 ID、实体绝对路径、入口、目标、依据文件和授权写入范围。共享正文或交接文件由一人合并。调度、消息和提醒使用宿主工具。
- 可按需跨实体检索，命中和摘要不授予访问权限。按用户授权和宿主权限读原件，不要越界改别人的目录或账本。

## 工具速查

| 工具 | 做什么 | 什么时候用 |
|---|---|---|
| `sanji_init` | 建实体：一次只给 `name` 就得到一个 id、时间目录与账本；可选 project、scope（项目与维护范围）、`entry`（入口）及 `scaffold: true`（模板） | 为一个独立责任成果开实体 |
| `sanji_context` | {query?, pending?, id?, named?, limit?}，默认 8 条 | 主题必填，查结论、决定、用户意见和脚本。`pending: true` 仅查待核实项，主题可省略 |
| `sanji_revise` | {id, path, state, by?, targetId?}，路径相对各实体 | 更新索引状态。reference 可指向吸收研究的 current 正文，superseded 可指向替代正文。by 给出目标路径，targetId 默认本实体 |
| `sanji_list` | compact 精简各组，brief 精简清单。带 query 默认查 entity、file、event，每组最多 3 项。单组支持 limit 和 offset | 定位实体、文件和账本事件 |
| `sanji_handoff` | {id}，先核对交接后的决定与资料改动，再读 HANDOFF.md，空模板回退到账本摘要 | 接手和换手 |
| `sanji_search` | {query, id} 或 {query, all: true}，可带 limit、offset、compact。默认跳过 work/，includeWork: true 可包括它 | 搜 Markdown 正文，按路径和行号局部阅读 |
| `sanji_scaffold` | {id}，补齐缺少的目录和模板 | 已有实体保留原文件 |
| `sanji_doc` | {id, title, research?, state?}，创建带日期的 Markdown 并追加索引 | 新文档或调研 |
| `sanji_doctor` | {id}，省略 ID 检查全库 | 只读检查入口、索引、失效链接和状态冲突 |
| `sanji_status` | {id, eventId?, limit?, since?, kind?} | 查入口和账本。每类取最新一条未取代的摘要，最多 100 字。普通进展、意见和假设分列。用 eventId 核对原文，或用 limit、since、kind 查历史 |
| `sanji_note` | 往账本记一条陈述：`{id, kind: goal\|decision\|wait\|progress, text, origin?, supersedes?}` | 目标变了 / 做了取舍 / 在等什么 / 验证到哪一级 |
| `sanji_update` | 改元数据：`{id, name?, project?, scope?, entry?, status?, reason}`（reason 必填；status 只有 active/closed；closed 只能显式重开为 active） | 改名 / 设入口 / 了结 / 重开 |

`sanji_mark` 仅兼容旧调用。`sanji_update` 改字段，`sanji_note` 只追加陈述。`supersedes` 只能引用同实体更早的 note。未被取代的决定仍须核对是否适用。

## 一轮怎么走

① 接手时定位成果，有待核实提示就按 ID 查 `pending`。收到面板引用先核对数据根、现行或旧目录、实体 ID，再按事件 ID 查原文或按路径读对应文档。引用和历史意见仅用于定位，按用户本次反馈处理。

② 重要选择在实施前说明建议、依据和影响。实质性备选用简表按相同维度比较，标明推荐项、代价和未验证项。需要用户拍板时，用宿主可用的选择交互（DSH 可用 `ask_user_question`），允许补充意见。已授权的可调整细节直接推进，交付时补充变化和未确认的假设。

复杂方案在 `docs/` 维护一份对比正文，账本留结论、理由和用反引号包住的相对路径（如 `docs/导出方案--20250110.md`）。用户反馈改变取舍时同步修订。

只在目标、取舍或验证范围有重要变化时记 `sanji_note`。`decision` 可标 `origin: user / project / ai`（用户明确确认、项目约束、AI 选择）。影响后续的意见和暂定假设用 `progress` 分别标 `feedback / assumption`。建议、已有实现和未反对均不代表确认。解决后用 `supersedes` 显式取代已失效的假设或等待，保留仍适用的意见。

③ 交接：给出入口、真实文件路径、用途和本轮授权，写清已验证范围与未完成项。

④ 只在卡住时走。用 `sanji_note { id, kind: 'wait', text: '在等什么' }` 记录并告知相关人。

⑤ 只在整件事收尾时走。用 `sanji_update { id, status: 'closed', reason: '…' }`。

交接是这一轮的终点，不是整件事的终点。后续还有工作就别关掉它。`closed` 管的是整件事，做完了，或者不做了才关闭。需要重开时用 `sanji_update { id, status: 'active', reason: '…' }`。

## 产物落点与 INDEX.md

- 正式文档放 `docs/`，调研证据和旧方案放 `research/`，文件名用 `<主题>--<YYYYMMDD>.md`。可复用脚本放 `scripts/`，可选 `scripts/INDEX.md` 说明用途、环境、输入输出与副作用。
- 一次性脚本、截图、日志和草稿放对应实体的 `work/`，按需创建。默认检索跳过该目录，排查草稿才加 `includeWork: true` 或 CLI 的 `--include-work`。
- `docs/` 和 `research/` 各用 `INDEX.md` 记录阅读顺序、当前结论和替代关系，别抄文件清单。用 `- [current] [标题](./文件名.md)` 标注当前结论。参考用 `reference`，已取代用 `superseded`，未确认用 `unknown`。用 `sanji_revise` 更新状态，保留证据原文。实体关闭不改变文档状态。
- 阶段切换时先记必要的决定或进展，再更新实体根的 `HANDOFF.md`，保留目标、结论、并行事项、阻塞、下一步和关键资料。账本更新较晚时用 `sanji_status` 复核。需要提取后续行动时，在普通进展中另起一行写「下一步：具体行动」。

详见 [产物、索引、授权和分工](references/practices.md)。

## 按需参考

- [账本字段、note 粒度与等待判据](references/entity.md)
- [多实体协作与交接流程](references/workflow.md)
- [常见错误](references/common-errors.md)
