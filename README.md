# Sanji · 三季

让 AI 在项目里找到上一次工作的结论、依据和下一步。Sanji 将同一成果的文档、脚本和决定放在一个目录里，支持 DeepSeek Harness（DSH）、Codex 和其他可运行命令行的 Agent。

**[下载 DSH 插件 ZIP](https://github.com/yueyls/sanji-public/raw/refs/heads/main/downloads/Sanji-DSH-0.2.2.zip) · [发行说明](https://github.com/yueyls/sanji-public/releases/latest) · [Codex 安装](#codex) · [CLI 用法](packages/preset/skills/sanji-core/references/cli.md)**

## DSH

**Sanji v0.2.2 适用于 DSH 0.4.0-rc.1。** 使用 DSH 0.3 的用户请保留 [v0.2.0](https://github.com/yueyls/sanji-public/raw/refs/heads/main/downloads/Sanji-DSH-0.2.0.zip)。

本版支持在实体面板对比方案、引用原文并提出意见。工具、技能和实体面板可直接在普通会话中使用。同一会话切换本地工作目录后，面板、交接预览和自动刷新会跟随切换。无法确定工作目录或使用远程主机时，工具会停止写入。原有 YAML 账本无需迁移。

1. 下载 [Sanji-DSH-0.2.2.zip](https://github.com/yueyls/sanji-public/raw/refs/heads/main/downloads/Sanji-DSH-0.2.2.zip)，解压到固定目录。GitHub 自动生成的 Source code 压缩包用于开发。
2. 在「插件 → 添加插件 → 本地目录」中选择解压后的 `dsh-sanji` 文件夹。该目录内应有 `package.json`。安装后保留目录。
3. 按宿主提示加载或重启，在新会话里检查 `sanji-core` 技能和「实体」面板。旧开发版与发行版共用组件 ID，避免同时启用。

插件自带工具、技能和面板，无需单独安装 CLI。可以先请 Agent 做一次交接。

> 使用 Sanji 把这次笔记导出功能的设计和验证结果整理到一起，记录已完成的部分和下一步。

下次打开同一个工作区，试试这样问。

> 用 Sanji 查找笔记导出相关的决定，核对原文，告诉我还有哪些问题没验证。

## Codex

建议使用 Node.js 24，或 Node.js 22.23 及以上的 22.x 版本。安装 Git 和 npm 后，在 PowerShell 中运行以下命令。

```powershell
git clone https://github.com/yueyls/sanji-public.git
cd sanji-public
npm --prefix packages/core ci --ignore-scripts
npm --prefix packages/preset ci --ignore-scripts
npm --prefix packages/cli ci --ignore-scripts
node packages/cli/bin/sanji.mjs help
Push-Location packages/cli
npm link
Pop-Location
```

将 [sanji-core](packages/preset/skills/sanji-core) 整个目录复制到用户目录下的 `.agents/skills/` 中，或复制到目标项目的 `.agents/skills/` 中。已有同名技能时先核对版本。新开会话后可直接要求使用 Sanji。全局命令链接到本地源码，请保留仓库目录。

## 在项目中使用

进入你要管理的项目目录。首次使用可以建立一个成果，已有相关成果时沿用它的 ID。

```powershell
$root = Join-Path (Get-Location) '.sanji'
sanji init '笔记导出' --scaffold --entry docs/INDEX.md --root $root
$id = Read-Host '输入上一步返回的实体 ID'
sanji doc $id '导出格式' --root $root
sanji note $id decision '采用 Markdown，附件使用相对路径。' --root $root
sanji handoff $id --root $root
```

| 需求 | 命令 |
| --- | --- |
| 只有主题，查已有结论 | `sanji context "笔记 导出" --root $root` |
| 查未被取代的等待与暂定假设 | `sanji context --pending --id $id --root $root` |
| 按 ID 接手 | `sanji handoff $id --root $root` |
| 核对具体段落 | `sanji search "附件" --id $id --root $root` |
| 查看在做的工作 | `sanji list --brief --compact --root $root` |
| 检查交接资料 | `sanji doctor $id --root $root` |

## 查看方案和提出意见

在 DSH 主区或右栏展开实体，进入「方案与决策」。按关键词查决定、用户意见和已取代的记录。顶部「待核实」可直接查看仍需核对的等待和假设。

1. 请 Agent 在实施前对比重要方案，说明依据和影响。较长的对比写在 `docs/` 里，在决定中用反引号标出文档相对路径即可预览。Markdown 可切换原文。代码块外带 `![` 的行保留原文，避免自动加载外链图片。
2. 点「引用到会话」将事件或文档定位加入当前草稿，补上意见后自行发送。点「复制引用」可带到 Codex。引用含数据根和短摘录，跨项目分享前先检查。
3. 让 Agent 核对来源并记录反馈。用户确认、AI 选择和项目约束分开标注。旧账本可继续使用，未标来源的决定保留原样。

`context` 也会检索用户意见。交接时分别显示普通进展、意见和假设，只有普通进展中的「下一步」会被提取为行动。待核实结果达到上限时，按提示查询 `wait` 和 `progress` 历史，每类最多查最近 200 条，可能含已取代记录。

## 数据和协作

- 每个成果有自己的目录。正式文档放在 `docs/`，调研证据放在 `research/`，可复用脚本放在 `scripts/`，中间产物放在 `work/`。阶段切换时先记录决定和进展，再更新 `HANDOFF.md`。
- 工作资料保存在项目的 `.sanji/`。分享项目之前检查版本控制的忽略规则，避免把会话记录或内部文档一起发布。请用工具维护账本，勿手改 `entity.yaml` 和派生快照 `view.json`。
- DSH 和 CLI 指向同一绝对数据根即可共用资料。同机写命令按根依次执行，等待超过 15 秒会报告冲突。手工编辑、跨机器写入和路径别名不在协调范围内。
- 主题检索默认也查旧命名资料。命中旧资料后按 ID 读取要保留 `--named`。看到扫描不完整提示时，按 ID 缩小范围或直接查看原文。

## 从源码打包和测试

从仓库根目录执行。仅构建 DSH 插件时只需前两行。运行完整测试前还需安装上面 CLI 部分的三个包的依赖。

```powershell
npm --prefix tools ci --ignore-scripts
node tools/pack.mjs
npm --prefix packages/ui ci --ignore-scripts
node tools/embed-yaml.mjs --check
node --test "packages/*/tests/*.test.ts" tools/pack.test.mjs
```

输出目录为 `dist/dsh-sanji`，同级还有 npm 格式的插件压缩包。桌面宿主集成测试需要设置 `DSH_NODE_EXECUTABLE` 和 `DSH_INSTALL_DIR`，未配置时跳过。

## 许可证

Sanji 采用 [MIT 许可证](LICENSE)。使用、修改和分发时，请在软件副本或实质性部分中保留版权及许可声明。

面板内联了 js-yaml。其版权和 MIT 许可见 [LICENSE.js-yaml](LICENSE.js-yaml)，该文件仅适用于 js-yaml。
