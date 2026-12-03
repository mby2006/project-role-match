# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 项目定位

这是一个 Agent Skill 仓库：外层是分发仓库，内层 `project-role-match/` 是自包含、可安装的 Skill。它把目标岗位/JD 与项目源码对照，由智能体生成带源码证据的面试作战包；随包 Node CLI 负责引用校验、质量门禁、Markdown/HTML 渲染、门禁回执和产物校验。

输入顶层 `schemaVersion` 决定报告形态：`"2"` 生成证据化面试作战包（决策卡 → 岗位逐条对照 → 求职交付物 → 待核实），缺省或 `"1"` 生成旧版源码报告，仅为兼容历史输入保留。`=1` 的渲染、门禁与九个 golden 基线逐字节冻结，改动只能落在 `=2` 分支。

报告写入目标项目的 `.project-role-match/`，每次 `write` 产出同名的 `.md`、`.html` 和 `.receipt.json`；v2 完整版另出 `-drill.html` 练习页。该目录已被 `.gitignore` 忽略。

## 常用命令

所有命令从仓库根目录执行。没有构建、打包或 lint 步骤，CLI 是可直接运行的零依赖 Node ESM。

```sh
npm test                                  # CLI + evidence + report-v2 + report-quality + drill + compare + baselines + golden + frozen + metadata 测试
node --test test/cli.test.mjs             # 只跑 CLI 测试
node --test --test-name-pattern "strict" test/cli.test.mjs   # 只跑匹配的用例
npm run test:golden                       # 只跑四个示例的 golden 测试
npm run test:update-golden                # 只刷新非冻结基线；v1 需 --force-v1
npm run doctor                            # 检查安装后的 Skill 文件是否齐全
node project-role-match/bin/project-role-match.mjs --version  # 输出工具版本
npm run release:prepare -- patch          # 发版准备；也可 minor / major / x.y.z
```

本地跑一个示例（`check` 不写文件，`write` 写三件产物，`verify` 校验回执）：

```sh
node project-role-match/bin/project-role-match.mjs check \
  --root examples/search --input examples/search-report.json --quality strict

node project-role-match/bin/project-role-match.mjs write \
  --root examples/search --input examples/search-report.json --quality strict

node project-role-match/bin/project-role-match.mjs verify \
  --root examples/search --receipt "<write 返回的 receiptPath>"

# 两次报告对比：读两份回执，输出层级变化
node project-role-match/bin/project-role-match.mjs compare \
  --root examples/booking --before <旧回执> --after <新回执>

# 列出历史报告；取一份通用岗位画像
node project-role-match/bin/project-role-match.mjs list --root examples/booking --format markdown
node project-role-match/bin/project-role-match.mjs baseline --role java-backend --format markdown
```

## 架构

### 外层仓库 vs 内层 Skill

- 仓库根目录：README、CHANGELOG、LICENSE、`llms.txt`、测试、示例、脚本、`package.json`
- `project-role-match/`：真正被安装的 Skill，只包含 `SKILL.md`、`LICENSE`、`bin/`、`references/`
- 安装器只复制内层目录，因此 **内层代码不能依赖仓库根目录的文件**。`resolveToolVersion()` 仅在 `../../package.json` 的 `name` 为 `project-role-match` 且 `version` 为字符串时采用其版本，其余情况使用 `bin/version.mjs` 的内置版本。
- 仓库根 `package.json` 与 `bin/version.mjs` 的版本必须一致，`test/metadata.test.mjs` 会检查；`package.json` 的 license 也必须与 `LICENSE` 一致。

### CLI 流水线

`bin/project-role-match.mjs` 是唯一入口，按顺序：

1. 读取输入并识别 `schemaVersion`（缺省 `1`）
2. 校验 JSON 输入并规范化匹配点（`role/basis/scope/matches/gaps/coverage`）
3. 逐条核对引用：文件存在、路径不越界、行号从 1 开始、摘录逐行完全匹配；换行统一为 LF
4. `=2` 先做字段级校验（jd/candidate/decision/matches 新字段、证据引用命中、匹配度映射、量化数字来源），校验失败即非零退出、不写文件。随后运行质量门禁（`report-quality.mjs`）
5. 渲染 Markdown 和独立 HTML：`=1` 用冻结的 `renderMarkdown`/`renderReportHtml`，`=2` 用 `renderMarkdownV2`/`renderReportHtmlV2`
6. `write` 时用 `open(path, "wx")` 排他创建同一序号的 `.md`、`.html`、`.receipt.json`（完整版多一个 `.drill.html`，v2 另有 `.input.json`，顺序为 md → html → drill → input → receipt）；遇到重名时清理本轮已创建的文件并尝试下一组序号。占用三个文件名后，依次写入 Markdown、HTML 和回执。捕获到写入错误时，会关闭文件句柄并尝试清理本轮创建的文件。以 `write` 成功返回作为完成标志，回执文件在写入内容前就已创建。
7. `verify` 时读取回执，校验 schema、质量状态、产物路径边界、文件存在性、SHA-256 和字节数；`--fail-on-stale` 把 `--check-sources` 的失效引用升级为 `ok:false` 加退出码 1

关键设计：

- v2 字段校验与交付物装配位于 `report-v2.mjs`，可直接对纯函数执行单测。
- v2 仅要求主打亮点填写 `pitch`、`scripts` 和 `scriptRefs`，其他匹配点可省略。`scripts` 与 `scriptRefs` 成对提供。`candidate.rounds` 已移除。
- v2 证据引用在编报阶段解析为带类型的引用，JD 只接受源码证据，渲染器直接读取解析结果。**每条 `evidence[]` 必须声明 `layer`（entry/implementation/integration/runtime）**，`buildReport` 透传、`validateV2Input` 校验；`verified` 要求引用里同时有 implementation 与 integration/runtime，`partial` 只要 implementation，入口行单独存在时最多 `unverified`。示例 `examples/booking` 因此补了 `server.mjs`（路由挂载），JD-02 降为 `partial`。
- v2 每段讲稿须提供 `scriptRefs` 供报告展示「依据」，第一人称贡献表述须引用 `contribution`。简历 bullet 的 `text`、`result` 和讲稿正文命中 `candidate.avoid`，或源码层 bullet 填写 `result`，均会在前置校验中报错。**层标签必须有证据**：`source` 至少一条源码引用，`user-confirmed` 至少一条 contribution/metric；**量化数字**在 `text`、`result`、讲稿正文中出现即要求 metrics 引用（`quantifiedAfterUnit`/`quantifiedBeforeUnit` 两份白名单，刻意不含分钟/秒，避免误伤「3 分钟」）；`firstPersonClaim` 覆盖 参与/优化/完成/维护/协助 等 40 余个动词。`apply` 另要求至少一个 highlight 挂在 verified/partial 的 must 项上。
- v2 的「求职交付物」开头是「简历项目经历（可直接复制）」：可选的 `project` 对象提供项目名/角色/时间/技术栈/仓库，渲染为干净 bullet；指标来源、口径、用户确认原话和证据 id 收在折叠的「核查版」里，HTML 用 `data-copy` + `navigator.clipboard` 一键复制（`file://` 下回退 `execCommand`）。
- 下钻按 match 首次出现展开：每条要求的证据块只列自己的 `evidenceRefs`，其余进「该亮点的其他证据」；后续要求写「详见 JD-01」并附本条引用。
- `schemaVersion` 不进 `quality`、不进回执、不进 stdout；回执 schema 恒为 `project-role-match.receipt/1`。`buildReceipt` 不感知版本。
- `=1` 分支全部冻结：不加任何 warning、不改门禁、不改渲染、不改回执。新能力只能加在 `=2` 分支。
- v1 HTML 使用冻结的 `stylesV1`，v2 HTML 使用独立的 `stylesV2Base` 和 `stylesV2`。v1 的九件 golden 由 SHA-256 清单锁定。
- v2 的练面试与多岗位能力都在可选字段上：`knowledgeMap`（五类八股/知识地图）、`roleFit`、`targets`、`portfolio`，以及 `followups[].parentFollowup`（2–3 层追问）。校验与装配在 `report-v2.mjs`，渲染在 Markdown/HTML 两个渲染器，练习页在 `report-drill.mjs`。
- `report-followups.mjs` 负责把追问数组重排成父子顺序（〔n〕仍用输入下标）；`report-pace.mjs` 估算讲稿时长（240 字/分钟），只用于展示与 `practice` 警告。
- `list` 只读 `.project-role-match/*.receipt.json`，不碰源码；`baseline` 读 `references/role-baselines.json`，只输出条目与优先级，不预填 `level`。两者都不写文件。
- v2 的 `.input.json` 是原始输入的 `JSON.stringify(parsed, null, 2)` 快照；v1 分支不产出（九件 golden 锁字节）。
- `compare` 是独立子命令：读两份回执的 `jd.items` 比较层级变化，产物带 `-compare` 后缀，不写回执、不重读源码。回执因此记录 `jd`/`coverage`/`highlights`/`project`。
- `--stage` 现在有 `card`/`full`/`brief`/`improve`；`improve` 只出补强清单，`card`/`brief`/`improve` 都不产 drill 页。
- `=2` 的匹配度由 `jd.items[].level`（verified/partial/unverified/not-implemented）经固定映射表回填 `status`，模型不得手填；手填与映射不一致会报错。未证实/明确未实现的要求并入待核实。
- `--quality standard`（默认）把结构问题记为 warnings；`--quality strict` 直接阻止写入。新报告、示例和 golden 一律使用 strict。
- 门禁包括：category + analysis 完整、每个匹配点至少 3 道追问、分类覆盖（`coverage` 声明或 `min(3, 匹配点数)` 个不同领域）、标题唯一。追问超过 5 道只提示。
- v2 追加 `jd-evidence`、`deliverables`、`resume` 和 `practice`。每条岗位要求须有结论（`verified`/`partial` 须有源码证据且层级自洽，`unverified`/`not-implemented` 须有源码证据或 `note`），每条主打亮点须有至少 2 处不同位置的源码证据。这几项在 standard 下记警告，在 strict 下报错。缺少简历 bullet 或追问树在 standard 下警告、strict 下报错。`practice` 在完整版检查主问题 `whenUnknown`（strict 报错）、知识地图五类覆盖（strict 报错）、追问层数/讲稿时长/是否填知识地图（仅警告）。
- 回执 schema 为 `project-role-match.receipt/1`。v1 记录四道 gate（citations/structure/questions/coverage），v2 按阶段追加 jd-evidence/deliverables/resume/practice。两代回执均记录错误/警告、统计摘要和产物 SHA-256；v2 另存 `jd`/`coverage`/`highlights`/`project` 快照供 `compare` 使用。
- `verify` 要求回执记录的产物路径及其实际文件都位于项目根目录的 `.project-role-match/` 下。`verify` 只证明回执记录的产物未被改动；它不重新校验源码引用，也不证明回执本身不可伪造。源码变化后需要重新分析或重新 `check`。
- HTML 是单文件、零外部请求，内联 CSS/JS，支持深浅色和折叠问答；所有报告内容都做 HTML 转义。
- `check --format markdown` 直接打印 `report.markdown`，供聊天交付复用同一份渲染；`write` 拒绝该参数。`--include-excerpts` 由 `verifyCitation` 保留的 `excerpt` 原文渲染（Markdown 用 `~~~` 围栏、HTML 用 `<details class="excerpt">`），v1 分支不读。
- Markdown 结构：决策卡 → 岗位基准 → 逐条对照 → 下钻（`###` JD + `####` 七项）→ 交付物 → 待核实，开头一行目录；`--stage card` 跳过下钻与交付物。v2 的 `revision` 会追加 `git <head>（N 处未提交改动）`，v1 保持原样。
- `scripts["5min"]` 兼容字符串或 `{opening,implementation,tradeoffs,limits,verification}` 对象；`trigger` 校验会把分段摊平后再全文匹配。

### 证据与质量约定

- `references/evidence-contract.md` 定义入口/实现/接入/运行四层证据和过度声明规则。修改分析流程或报告字段时先读它。
- `references/report-input.md` 是输入 JSON 的契约；新增字段要同步 CLI 校验、渲染器、回执和文档。
- 报告内容默认中文；代码、命令和 CLI 错误信息为英文。
- 引用路径必须相对项目根目录、用 `/`，不允许 `..`、`.git`；`.project-role-match/` 不作为源码证据。

## 测试与 golden

- `test/cli.test.mjs`：CLI 行为、安装后副本、引用校验、质量门禁、并发、回执、verify、HTML 转义、`--format markdown`/`--include-excerpts`，以及 schemaVersion 2 的双模式/前置校验/来源标注
- `test/evidence.test.mjs`：v2 证据 ID 生成、证据索引合并与引用类型解析的纯函数单测
- `test/report-v2.test.mjs`：直接测试 v2 输入校验、证据引用解析、交付物装配和来源标注
- `test/report-quality.test.mjs`：直接测试 v1/v2 门禁、standard/strict 的分级与计数，以及非阻断警告
- `test/drill.test.mjs`：练习页题目抽取、三层追问顺序、遮答案与本地进度、HTML 转义
- `test/compare.test.mjs`：两次回执的层级变化、降级/移除识别、旧回执拒绝与双份渲染
- `test/baselines.test.mjs`：`references/role-baselines.json` 的条目数、must/plus 分布、id 与别名唯一性
- `test/golden.test.mjs`：对 `booking`、`search`、`rag`、`booking-interviewpack` 四个示例跑 strict，逐字节比对 Markdown/HTML，并比对规范化后的回执
- `test/frozen.test.mjs`：校验 v1 基线的 SHA-256、单字节篡改检测和刷新守卫
- `test/frozen-v1.json`：记录 `booking`、`search`、`rag` 的 Markdown、HTML 和回执共九件文件的原始字节哈希
- `test/golden-helpers.mjs`：示例注册表、临时工作区渲染、回执规范化
- 回执在 golden 中会把 `tool.version`、`generatedAt` 和产物文件名中的日期替换为占位符；报告正文和 HTML 不含时间戳
- `npm run test:update-golden` 按注册表刷新非冻结基线，默认跳过 v1。用 `npm run test:update-golden -- --dry-run` 预览，或在 `--` 后指定示例名。新增基线须独立生成并在快照之后纳入 diff 审阅。
- `--force-v1` 仅用于已批准的 v1 变更。此时须手动更新哈希清单并审查基线与清单的差异。有意修改 v2 报告文本、HTML 模板/CSS/JS 或回执内容时，刷新对应 v2 基线并审查差异。
- `.gitattributes` 强制 LF；golden 测试逐字节比较，避免 Windows CRLF 漂移

## 示例

| 目录 | 岗位 | 覆盖 |
|---|---|---|
| `examples/booking` | 后端开发 | 数据库唯一约束、重复请求 |
| `examples/search` | 前端开发 | 防抖、AbortController、可访问组合框 |
| `examples/rag` | AI 应用开发 | 切分/检索阈值、重试、离线评测 |
| `examples/booking` + `booking-interviewpack-report.json` | Java 后端工程师（无 JD） | schemaVersion 2 作战包：通用岗位画像、逐条对照、简历 bullet、讲稿与追问树 |

示例项目是报告输入的可引用 fixture，不是可运行应用。前三套是 `=1` 旧版输入，最后一套是 `=2` 作战包输入。

## 发布

- 日常改动：`npm test` → commit → push；不要手动改版本号或许可证。
- 发版：`npm run release:prepare -- <patch|minor|major|x.y.z>` 会检查工作区是否干净，同步 `package.json` 与 `bin/version.mjs`，插入 CHANGELOG 条目并运行完整测试；失败会自动恢复这三个文件。脚本不自动 commit/tag/push，按它输出的命令执行。
- 远程安装验证：
  `npx skills add https://github.com/mby2006/project-role-match/tree/main/project-role-match --skill project-role-match --copy`
- Skill 运行要求 Node 20+；`skills` 安装器要求 Node 22.20+。
