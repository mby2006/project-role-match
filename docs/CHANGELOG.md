# Changelog

All notable changes to this project are documented in this file.

## [Unreleased]

### Changed

- 主打亮点的每道主问题在 strict 下必须写 `whenUnknown`（其他匹配点只警告）：面试官最先问的题答不上来时，整套讲稿就断了。`whenUnknown` 与追问树同口径渲染。
- 完整版 `write` 从三个产物变成四个（多一个 `-drill.html`），回执的 `artifacts` 增加 `drill`，`verify` 一并校验；老回执没有该项时跳过而不是判失败。
- v2 evidence now declares a layer (`entry` / `implementation` / `integration` / `runtime`) and the match level is validated against it: `verified` needs implementation plus integration or runtime, `partial` needs implementation, and an entry-only citation can no longer be reported as 已证实. The booking example was corrected accordingly (JD-01 verified with entry + handler + router mounting, JD-02 partial because nothing shows the schema applied) and a `server.mjs` fixture was added for the wiring evidence.
- 「不要主动展开」（`avoid`）与「被问到要如实说明」（`gaps`）正式分开：之前两者被并成「不要讲的点」，同一句话在一处叫你别说、在另一处叫你主动披露。`gaps` 现在只出现在待核实事项（速查卡里单列一节）。岗位基准的标签不再在报告里重复两次，决策卡也不再和 `gaps` 重复。
- `--stage card` no longer renders the full drill-down: the card stays a one-screen preview of conclusion, requirement table and gaps.
- Brief stage picks implementation-layer evidence (up to two citations from different files) instead of the first citation, which used to point at the route-registration line.
- Each requirement's evidence block lists only its own `evidenceRefs`; the rest of the highlight's citations move to 「该亮点的其他证据」 so the reader cannot mistake them for that requirement's support.
- `--stage brief` now carries each highlight's main questions with answers and their "when unknown" fallback, same wording as the full pack, instead of listing follow-up questions only. It also shows a project line (name / role / stack) taken from `project`, omitted when the block is missing.

### Added

- `write` 把这次用的原始输入存成同名 `.input.json`，回执记录 `artifacts.input` 与分析时的 `git { head, dirty }`；复盘、交接和复现判断不用再拼一遍 JSON，输入被改或删除时 `verify` 会失败。
- `list --root <项目根目录>` 扫描回执，输出时间、岗位、项目、阶段、必备/加分覆盖、亮点数、门禁状态与产物存在情况；`--format markdown` 可直接贴进聊天。
- `verify --check-sources --fail-on-stale`：有引用对不上当前工作树时输出 `ok: false`、列出失效位置并以退出码 1 结束，可放进 CI 或投递前的最后一道检查；默认行为不变，仍只报告不阻断。
- `references/chat-only.md`：可直接粘进 ChatGPT 的提示词模板（占位符 + 引用要求 + 四段结构）和一份不依赖 CLI 的交付前自检清单，列出「只有入口不算已实现」「没跑过别说跑了」等必查项。
- `references/role-baselines.json` 与 `baseline` 子命令：Java 后端、前端、AI 应用、数据分析、测试开发五套通用岗位画像，每套 8–12 项、must/plus 分开；`baseline --role java-backend` 直接取，别名（「前端」「测试」）也认。画像只给条目和优先级，`level`/`evidenceRefs` 仍须按源码判定。
- `knowledgeMap`: 按索引 / 事务隔离 / 锁 / 缓存 / MQ 五类生成的「八股/知识地图」。每个主题标注本项目证据深度（已证实 / 部分证实 / 未证实），没有证据的主题在报告里明说「通用八股」；五类缺哪类必须在 `gaps` 里交代，否则 `practice` 门禁拦截。
- `-drill.html` 交互式练习页（仅完整版）：主问题、追问树、知识地图题摊平成卡片，默认遮答案，自评「会 / 模糊 / 不会」存在浏览器 `localStorage`，支持状态/题型筛选、进度统计和一键重置。单文件、零外部请求。
- 追问树支持 2–3 层：`followups[].parentFollowup` 指向前一条追问，报告按父子顺序缩进并标 `L2`/`L3`；第四层和指向自身/后续条目会报错。
- 每档讲稿显示预计时长与字数（中文按 240 字/分钟），5 分钟分段稿逐段标注；超出目标时长 20% 在 `practice` 门禁提示。
- `roleFit`: 项目优先的「这个项目适合投什么岗」，`strong` 必须有实现层证据，`weak` 用来明确劝退。
- `targets`: 多 JD 对比。每个目标带自己的要求清单，与当前 JD 共用同一份证据索引判级，输出覆盖度对比表与必备缺口。
- `portfolio`: 多项目 portfolio 汇总，标注「其他项目未在本仓库核对源码」。
- `compare` 子命令：读两份回执，输出必备/加分项的层级变化（提升/下降/新增/移除）、覆盖数、亮点增减、证据量与「仍未解决」，产物带 `-compare` 后缀。回执因此新增 `jd`/`coverage`/`highlights`/`project` 快照。
- `practice` 门禁：主打亮点主问题缺 `whenUnknown`、知识地图缺核心主题在 strict 下报错；追问树只有一层、讲稿超时、没填知识地图只警告。
- `--format markdown` on `check` prints the rendered report body, so chat-only delivery uses the same bytes the gates approved instead of re-rendering.
- `--include-excerpts` embeds 1–3 validated source lines per citation (Markdown fences, collapsible HTML details). Off by default; when on, the report carries source code and should be reviewed before sharing.
- The five-minute script can be a segmented object (`opening`/`implementation`/`tradeoffs`/`limits`/`verification`) so it can be rehearsed piece by piece; the plain string stays supported and `trigger` may sit in any segment.
- Markdown reports open with a one-line table of contents and put the decision card first; requirement drill-down now uses `###` items with `####` sub-blocks instead of skipping a heading level.
- v2 reports append the git HEAD and uncommitted-change count to the `revision` line (skipped outside a git checkout).
- Optional `project` object (`name`/`kind`/`role`/`period`/`stack`/`repo`) and a 「简历项目经历（可直接复制）」 block: clean bullets plus project metadata, with provenance and quotes moved into a collapsed 「核查版」; the HTML report has a one-click copy button.

### Fixed

- Layer labels can no longer be cosmetic: a `source` resume bullet needs at least one source citation, and a `user-confirmed` bullet needs at least one `contribution`/`metrics` reference. Both used to pass with zero evidence while still printing 源码可证 / 用户确认.
- Quantified claims are checked wherever they appear, not just in `result`: numbers in a bullet's `text` or in any script require `metricsRefs` / a metric reference for that duration, so `30%` or `QPS 1200` can no longer ride along uncited.
- The first-person guard now covers 参与、优化、完成、维护、协助、重构、改造、部署、迁移、接入 and similar verbs, not just 设计/做/实现/写/负责/开发/主导/搭建.
- `apply` additionally requires at least one headline highlight to be backed by a verified or partial must-have requirement, so a minor must item can no longer carry a highlight that only satisfies a bonus item.
- v2 reports now render `matches[].interview` and `matches[].questions[].answer` under the requirement drill-down instead of validating them and then dropping them. Previously the input was required, the quality gate counted the three questions, yet neither Markdown nor HTML showed them.
- Drill-down is expanded once per match: later requirements that cite the same evidence say "详见 JD-01" instead of repeating the whole analysis. Matches not cited by any requirement get a fallback section so their interview notes cannot disappear.
- `questions[].whenUnknown` is accepted and rendered as "不会时怎么答", matching the follow-up tree; answers carry a note that general principles are not project evidence.

## [0.6.0]

### Added

- `schemaVersion: "3"` 与 `--stage study` 生成项目学习包，包含判档、项目档案、亮点、阅读路线、练习、知识地图、学习计划和岗位适配。
- 新增源码符号校验、掌握层级、`learnability` / `study-depth` / `knowledge` 门禁，以及一个能在 strict 下通过的预约示例和三份 golden。
- 独立 HTML 支持按报告保存阅读和练习勾选状态。学习包回执记录档次与学习摘要，`list` 展示档次和阅读站点数。

### Changed

- 首次分析以 `study` 为第一交付，确认亮点后再按岗位生成 `full`。v3 默认 `study`，`full` 要求输入完整学习块。
- 学习包按项目命名，完整版按岗位命名。v3 知识地图使用自由 track。

### Compatibility

- v1 九件冻结产物与 v2 三件 golden 保持原有字节。旧回执继续支持 `verify` 与原有的对比规则。
- `card`、`brief`、`improve` 的阶段渲染继续走原有路径。CLI 继续支持 Node.js 20+，运行时零 npm 依赖。

## [0.5.0] - 2026-11-20

### Added

- `schemaVersion: "2"` evidence-backed interview pack: 30-second decision card, requirement-by-requirement match table (with evidence drill-down), resume bullets, 1/3/5-minute scripts and follow-up trees. Set `schemaVersion: "2"` in the input JSON to opt in; it is the recommended default for new reports.
- Generic role baseline when only a job title is given (`jd.source: "role-baseline"`), explicitly labelled as AI-generated and not the user's JD, with a prompt to supply the real JD.
- Structural no-fabrication guards for v2: quantified results must reference a `candidate.metrics[]` id; `source`-layer deliverables cannot carry first-person claims; match status is derived from `jd.items[].level` via a fixed mapping and cannot be hand-set.
- v2 field-level validation before the quality gates (non-zero exit, no files, nothing in `quality`/receipt/stdout). `schemaVersion` never enters the receipt or stdout.
- Fourth golden fixture (`booking-interviewpack`) and CLI tests for v2 dual-mode behaviour.

### Changed

- `SKILL.md` repositioned from a source-match report to an interview-ready evidence pack, with explicit trigger/non-trigger conditions and Node 20+ caveat.
- Documentation (README, CLAUDE.md, llms.txt, report-input.md, evidence-contract.md) updated for the two schema versions.

### Compatibility

- `schemaVersion: "1"` (the default when the field is absent) is fully frozen: legacy rendering, quality gates and all nine existing golden baselines are byte-for-byte unchanged.

## [0.4.0] - 2026-11-13

### Added

- Source-backed role match reports in Markdown and standalone HTML.
- Citation verification, strict quality gates, gate receipts, and artifact verification.
- Installable Agent Skill packaging with an evidence contract.
- Backend, frontend, and AI examples with golden output tests.
- MIT license.
