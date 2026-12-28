# Codex 与外部 Agent 的 Sanji CLI

先用 `sanji help` 确认可用命令。数据根指向项目的 .sanji 本身。同一账本始终使用同一个绝对路径。跟随 DSH 切换到另一个 checkout 时，先核对新数据根，再更新 `$root` 和实体 ID，不自动向上查找。下面是 PowerShell 示例，替换根和 ID 后执行。只有查询需求时只运行读命令。

## 新会话

```powershell
$root = 'C:/Example/Notebook/.sanji'
$id = '20250110-1'
sanji context '项目 主题' --limit 6 --root $root
sanji list --brief --compact --root $root
sanji handoff $id --root $root
sanji status $id --root $root
sanji context --pending --id $id --root $root
sanji context '导出' --pending --root $root
sanji status $id --event-id '<引用中的事件 ID>' --root $root
sanji search '入口' --id $id --root $root
sanji search '入口' --all --limit 5 --root $root
sanji doctor $id --root $root
```

只有主题时先用 context。提示扫描不完整时，指定 ID 复查或按路径读原文。多个词用空格隔开，可由项目、实体名、维护范围、路径和原文联合匹配。默认也查旧命名资料，限制 --id 时默认查现行，加 --named 只查旧目录。单条证据只供定位，按路径和行号核对。list 和 search 加 --compact 节省上下文，search 默认排除 work/，排查草稿才加 --include-work。

有 ID 时跳过全库发现，直接用 handoff 和 search --id。handoff 优先读阶段交接，status 核附件校验本。需要单条原文时加 `--event-id`。按名称或路径查用 `sanji list '关键词' --scope file --root $root`，单条账本记录用 `--scope event`，实体用 `--scope entity`。lookup 是 list 的别名。正文搜索的 --all 包括已结束实体，未标注文档按 unknown 处理。不要根据实体状态推断文档有效性。

方案反馈先看引用中的绝对数据根、目录来源、实体及事件 ID，切换根或引用旧目录时尤其要复核。普通 `context` 也查未取代的用户意见。`--pending` 单查未取代的等待和标明的暂定假设，主题可省，旧记录按 `status` 或 `list --scope event` 核实。每条意见或假设只在有长期价值时记录。交接摘要分别保留普通进展、意见和假设，只有普通进展中的「下一步」用于提取行动。结果截断时按提示在原实体查 `wait` 和 `progress` 历史，每类最多取最近 200 条，可能包括已取代记录。

## 按需写入

同一成果沿用原 ID。下面每行都是独立示例。若执行 init，先把返回的 ID 赋给 $id，再对它操作。

```powershell
sanji init '新成果' --project '项目名' --scope '长期维护范围' --scaffold --entry docs/INDEX.md --root $root
sanji scaffold $id --root $root
sanji doc $id '交互方案' --state current --root $root
sanji doc $id '可行性实测' --research --root $root
sanji note $id progress '已验证导出，移动端待复查' --root $root
sanji note $id progress '导出文件暂按 UTF-8 无 BOM 处理，需确认兼容性' --origin assumption --root $root
sanji note $id progress '用户希望导出兼容旧版表格软件' --origin feedback --root $root
sanji note $id decision '用户确认导出 UTF-8 BOM，兼容现有表格。详见 `docs/导出方案--20250110.md`' --origin user --supersedes '<被取代的假设事件 ID>' --root $root
sanji update $id --entry docs/INDEX.md --reason '统一从阅读顺序接手' --root $root
```

scaffold 只补缺失模板。doc 创建后写入正文，已有文件直接修订。交付文档默认 unknown，调研默认 reference。状态写入对应 INDEX.md，使用 revise。阶段切换时先记必要的 note，再更新 HANDOFF.md。只有整件事结束才用 update 加 `--status closed` 和 `--reason`。CLI 没有 mark 子命令。

退出码 0 表示命令完成，doctor 的异常列在正文中。1 是执行失败，2 是用法错误。失败先读 stderr，部分创建成功时按提示补齐，避免重复新建。

## 维护知识归属

用 update --project 或 --scope 配合 --reason 修改归属，填 none 清除。list 的 --scope 仍然表示查询组。保留研究原文，先写好并确认正式文档，再从调研或旧方案指向它。下面路径均相对各自实体，替换为实际值。

```powershell
sanji revise $id 'docs/现行.md' --state current --root $root
sanji revise $id 'docs/旧稿.md' --state superseded --by 'docs/现行.md' --root $root
sanji revise $sourceId 'research/调研.md' --state reference --by 'docs/现行.md' --target-id $id --root $root
sanji doctor $sourceId --root $root
```

## 单独查旧命名目录

旧目录支持单、双连字符。--all 包含归档，--named 切换目录范围，两者独立。后续查询保留 --named，写命令不支持此选项。

```powershell
sanji list --named --all --brief --root $root
sanji list ".py" --named --scope file --root $root
sanji handoff $id --named --root $root
```
