# Project Role Match

把手上的项目源码对照目标岗位或招聘 JD，产出一份可直接用于投递和技术面试的**证据化作战包**：30 秒决策卡、岗位要求逐条对照、可复制的简历 bullet、1/3/5 分钟讲稿与追问树，以及按项目证据生成的**八股/知识地图**和**交互式练习页**。还能反过来回答「这个项目适合投什么岗」、横向对比多个 JD 与多个项目、比较两次报告的进步。每条说法附源码引用，未被证实的个人贡献、量化成绩与运行效果只列为待核实，不代写。

输入 JSON 顶层 `schemaVersion` 控制报告形态：`"2"`（推荐）生成上述作战包；缺省或 `"1"` 生成旧版「岗位匹配总览 → 知识点详解 → 待核实」源码报告，仅为兼容历史输入保留。只有岗位名称、没有 JD 时也能用：技能会生成一份标注为「AI 生成的通用岗位画像」的基准逐条对照，并提示补充真实 JD 复核。

## 先看一份真实项目报告

[查看 acadeME 完整报告](examples/academe-report.md)。acadeME 是缅因大学计算机科学毕业设计。这份报告追踪如何根据会话分数选择下一题，以及如何按标签加载题目和答案。报告的 4 个必备关键词都能在可复制的简历条目里找到，性能实测则进入补强清单。每条源码链接指向固定提交。报告采用通用校招岗位画像，个人分工和运行效果留给项目成员确认。 [上游项目](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/README.md) · [MIT 许可证](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/LICENSE) · [报告输入](examples/academe-report.json)

内层 [`project-role-match/`](project-role-match/) 是按 [Agent Skills 开放规范](https://agentskills.io/specification) 打包的完整 Skill。能读取源码的智能体可以执行分析。具备终端访问权限和 Node.js 20+ 时，可以用随包 CLI 复核引用并写入报告。

## 使用

安装 Skill 后，在智能体中打开**想分析的项目**，发送下面这条指令。

> 用 project-role-match 分析当前项目。我想投后端开发岗，请根据源码找出最适合在面试里讲的亮点，把报告保存到项目里。

有 JD 时直接贴原文。Claude Code 也可以用 `/project-role-match`，Codex 可以用 `$project-role-match`。报告默认保存到目标项目的 `.project-role-match/YYYY-MM-DD-岗位.md`、同名 `.html`、`.receipt.json` 门禁回执，完整版有可练问题时还会生成同名的 `.drill.html` 练习页；同日同岗位重复分析时所有产物追加同一序号。HTML 是可直接打开的独立文件，不依赖网络，支持浅色/深色主题和折叠问答。报告里的相对源码链接可以随项目一起移动。

### 直接读取 Skill

临时使用时，可以让智能体直接读取内层 [`SKILL.md`](project-role-match/SKILL.md)，按其中的流程分析目标项目。聊天助手也可以使用这份说明，将 `SKILL.md` 和目标项目中需要分析的源码一起提供给它，并附上岗位名称或 JD。只有聊天输出权限时，报告会在对话里以 Markdown 返回，证据范围限于助手实际读到的文件。

## 安装到项目

从目标项目根目录执行。已发布到 GitHub，可直接从仓库地址安装：

```sh
npx skills add https://github.com/mby2006/project-role-match/tree/main/project-role-match --skill project-role-match --copy
```

本地开发时，把源路径替换为仓库内层 `project-role-match` 目录的绝对路径：

```sh
npx skills add "<本地仓库>/project-role-match" --skill project-role-match --copy
```

Skill 本身要求 Node.js 20+；`skills` 安装器当前要求 Node.js 22.20+。可以用 `--agent` 指定工具，也可以重复这个选项安装到多个工具。例如在上述命令后加 `--agent claude-code --agent opencode`。常见取值还有 `cursor`、`github-copilot`、`gemini-cli` 和 `codex`。跨项目使用时加 `--global`。[安装器用法与 Node.js 要求](https://github.com/vercel-labs/skills#install-a-skill) · [工具及安装目录](https://github.com/vercel-labs/skills/blob/main/docs/agents.md)

离线时，把整个内层 `project-role-match` 目录复制到所用工具的项目级 Skill 目录。例如 Claude Code 使用 `.claude/skills/`，Codex 和 OpenCode 可以使用 `.agents/skills/`。复制后可以运行 `node "<已安装的 Skill>/bin/project-role-match.mjs" doctor` 检查文档与资源文件（SKILL.md、LICENSE、两份 references）是否齐全。`bin/` 下的模块由启动时的 import 加载，缺任何一个都会直接报 `ERR_MODULE_NOT_FOUND`，不会静默通过；所以安装时请复制整个目录，不要只挑文件。也可以把 [`llms.txt`](llms.txt) 交给智能体，请它按你指定的工具和安装范围操作。

## 本地试跑

从此仓库根目录执行。示例输入对应一个预约模块，可看到重复预约如何通过数据库约束处理。

```sh
node project-role-match/bin/project-role-match.mjs write --root examples/booking --input examples/booking-report.json --quality strict
npm test
```

运行后用浏览器打开 `examples/booking/.project-role-match/` 下生成的 `.html`，可以看到带目录、深浅色主题和折叠问答的报告；同目录的 `.receipt.json` 记录本次门禁结果和两个报告文件的 SHA-256。

`write` 支持分两步交付。加 `--stage card` 只生成决策卡版：决策卡、岗位逐条对照和待核实，**不下钻**（项目做法、分析、面试讲法、主问题都不渲染，一屏能看完），也**不要求**讲稿、简历 bullet 与追问树，文件名带 `-card` 后缀，门禁为五道（少 `deliverables`）。确认方向和亮点之后，用默认的 `--stage full` 补完整交付物；两份产物并存，可以直接对比。首次分析大项目时，这一步能省掉「为了出全套而反复修讲稿字段」的时间。

`--stage brief` 另出一页**面试速查卡**：项目名/角色/技术栈一行（取自 `project`）、行动建议、每个亮点一句话与最多两条来自不同文件的证据（Markdown 和 HTML 均按实现、接入、运行、入口的顺序选取）、该亮点的主问题与答法（含「不会时怎么答」）、最多两条可能被追问的问题、整体「答不上来时」的说法、**不要主动展开**（`avoid`）与**被问到要如实说明**（`gaps`）分列、通用画像时的岗位基准警示。主问题与完整版同口径，不因为「速查」就只留问题不留答案。文件名带 `-brief` 后缀，单栏大字号、可打印，完整版 20KB 在候场时翻不动，这一页才是临场会看的。`brief` 也能基于决策卡级数据生成（没有追问时不显示追问清单，主问题照常输出；没填 `project` 时不硬凑项目信息）。

`check` 与 `write` 使用同样的引用检查和质量门禁。`check` 只返回检查结果，`write` 额外生成同名 `.md`、`.html` 和 `.receipt.json` 并返回三个文件路径，`verify` 用回执复核产物是否被改动。**纯聊天交付时用 `check --format markdown` 直接拿报告正文**，不必自己重渲染；**`--include-excerpts`** 让每条引用附带 1–3 行已核对摘录（Markdown 围栏、HTML 折叠），默认关闭——打开后报告内嵌源码，分享前先确认没有凭据。加 `--json-errors` 时，失败信息以 `{"ok":false,"code","field","message"}` 的 JSON 写到 stderr，`field` 直接给出出错的字段路径（如 `matches[0].pitch`），便于程序化修补；不加则是人类可读文本加一行中文指引。输入字段说明见 [报告输入格式](project-role-match/references/report-input.md)。

要优先补齐项目缺口时，用 `--stage improve` 单独生成补强计划。示例包含数据库迁移、并发压测和服务启动验证，每条都列出文件、改动、验证命令、指标、预计耗时和验收标准。

```sh
node project-role-match/bin/project-role-match.mjs write --root examples/booking --input examples/booking-interviewpack-report.json --stage improve --quality strict
```

## 练面试与选项目

完整版报告多出两件事，都可以单独用：

**练面试**：`knowledgeMap` 按索引、事务隔离、锁、缓存、MQ 五类整理「八股/知识地图」，每个主题都标清本项目是已证实、部分证实还是只有通用原理——没做过缓存就写「未证实」，页面上也只让你讲原理，不许往项目上靠。填写的问题会进入 `.drill.html`：题目默认遮住答案，自己讲一遍再点开对照，然后自评「会 / 模糊 / 不会」，进度存在浏览器本地，下次打开只练没过的；支持按状态和题型筛选、一键重置。追问树支持 2–3 层（`parentFollowup`），报告按父子顺序缩进并标 `L2`/`L3`；每档讲稿标题会显示**预计时长与字数**（中文按 240 字/分钟），超目标 20% 会提示。

**选项目 / 多岗位**：`roleFit` 回答「这个项目适合投什么岗」，`strong` 必须有实现层证据；`targets` 把多个 JD 放在同一份证据上逐条判级，输出覆盖度对比表；`portfolio` 汇总多个项目，回答「简历先放哪个、哪个配哪个方向」。这三块只汇总，不跨仓库核对源码，报告里会写明边界。

改完项目想确认进步时用 `compare`。它读两份回执，给出必备项和加分项的证据覆盖、层级变化、亮点增减与待解决项。同一 JD 内编号和要求文本都匹配才比较升降级，改用同一编号填写另一条要求时会分别显示移除和新增。

```sh
node project-role-match/bin/project-role-match.mjs compare \
  --root examples/booking \
  --before .project-role-match/2026-11-20-Java-后端工程师.receipt.json \
  --after  .project-role-match/2026-12-03-Java-后端工程师.receipt.json
```

## 复盘与交接

每次 `write` 除了报告、HTML、回执（完整版还有 drill 页），还会存一份同名的 `.input.json`——就是这次分析用的原始输入，含当时的 git 提交号与未提交改动数。半年后想复现判断、换人接手、或者核对「当时为什么说这条是未证实」，看它比看报告直接。输入里可能有口述原话，对外分享前先检查。

```sh
# 这个项目分析过哪些岗位，哪版覆盖最好
node project-role-match/bin/project-role-match.mjs list --root .

# 源码改过了？旧报告直接失效，别再拿去投
node project-role-match/bin/project-role-match.mjs verify \
  --root . --receipt .project-role-match/<报告名>.receipt.json \
  --check-sources --fail-on-stale
```

`verify --check-sources` 默认只报告引用失效；加 `--fail-on-stale`（隐含 `--check-sources`）后，只要有引用对不上就 `ok: false`、退出码 1，可以放进 CI 或投递前的最后一步。`list` 只读回执不读源码，所以快，但也只回答「当时结论是什么」，不回答「现在还对不对」。

## 没有终端也能用

- **纯聊天**：`check --format markdown` 直接吐出报告正文，和 `.md` 同一份字节。
- **连 CLI 都没有**：[`references/chat-only.md`](project-role-match/references/chat-only.md) 里有一段可直接粘进 ChatGPT 的提示词模板（含占位符、引用要求和四段结构），以及一份不依赖 CLI 的自检清单。
- **不想让模型现编岗位要求**：[`role-baselines.json`](project-role-match/references/role-baselines.json) 收好了 Java 后端、前端、AI 应用、数据分析、测试开发五套通用画像，每套 8–12 项、must/plus 分开。用 `baseline --role java-backend` 取，别名（「前端」「测试」）也认。

```sh
node project-role-match/bin/project-role-match.mjs baseline --role java-backend --format markdown
```

通用画像始终是 AI 生成的基准、不是真实 JD；拿到条目后仍要按项目源码逐条补 `level` 和 `evidenceRefs`。

## 示例

新报告可以先用 `--init` 生成待填 JSON。省略 `--stage` 时生成决策卡模板。加 `--output` 创建新文件，省略它则输出 JSON 到终端。生成的 `$schema` 指向安装包内与所选阶段对应的 Schema，编辑器可以补全字段并提示结构错误。

```sh
node project-role-match/bin/project-role-match.mjs --init --stage card --output report.json
node project-role-match/bin/project-role-match.mjs check --root "<目标仓库>" --input report.json --stage card --quality strict
```

先把模板里的 TODO 换成实际分析和源码摘录。字段、枚举和组合结构见 [JSON Schema](project-role-match/references/report-input.schema.json)。逐行源码核对、引用是否可解析、证据层级是否支撑结论由 CLI 继续检查。

v2 HTML 完整版支持复制整段简历、单条 bullet 及每档讲稿。主打亮点可从侧栏直接跳转，决策卡和完整版按 JD 匹配度筛选。打印或保存 PDF 时包含所有 JD 条目并自动展开折叠内容。

| 目录 | 目标岗位 | 演示内容 |
|---|---|---|
| `examples/booking` | 后端开发 | 数据库唯一约束、重复请求处理和返回已有记录 |
| `examples/search` | 前端开发 | 输入防抖、AbortController 请求取消、组合框可访问性 |
| `examples/rag` | AI 应用开发 | 重叠切分、检索阈值、模型调用重试和离线评测 |
| `examples/booking` + `booking-interviewpack-report.json` | Java 后端工程师（无 JD） | schemaVersion 2 作战包：通用岗位画像、逐条对照、简历 bullet、分时长讲稿与三层追问树、岗位适配/多 JD 对比/portfolio、五类八股地图与练习页 |

每个目录包含可引用的源码，仓库根目录有对应的 `*-report.json` 报告输入。前三套是旧版（`=1`）示例，第四套是 `=2` 作战包示例（只有岗位名称、无 JD），四套都通过 strict 门禁并各有 Markdown、HTML 和回执的 golden 基线。换一个示例试跑：

```sh
node project-role-match/bin/project-role-match.mjs write --root examples/search --input examples/search-report.json --quality strict
node project-role-match/bin/project-role-match.mjs write --root examples/booking --input examples/booking-interviewpack-report.json --quality strict
```

## 质量门禁

### schemaVersion 1（兼容模式）

`--quality standard`（默认）把结构问题作为警告；`--quality strict` 在写入前阻止以下问题：

- 知识点缺少 `category`，或缺少 `analysis` 中的执行流程、设计取舍、适用边界
- 每个知识点少于 3 道面试追问（超过 5 道只提示，不阻止）
- 分类覆盖不足：未声明 `coverage` 时，至少覆盖 `min(3, 知识点数)` 个不同技术领域；声明 `coverage` 后，每个领域都必须有对应知识点，或写入待核实事项并包含领域名称

标题重复在两种模式下都会被拒绝。岗位本身只涉及较少领域时，用 `coverage` 显式声明即可通过 strict。此模式的输出（Markdown、HTML、回执、`quality`）已冻结，不再新增门禁或警告，以保证历史输入与基线不变。

### schemaVersion 2（作战包）

`jd.items[]`、`candidate` 三项和交付物字段在门禁与写文件前进行**输入校验**。缺少必填字段时以非零退出码报错并指出字段。`decision.highlights` 中的匹配点必填 `pitch`、`scripts` 和 `scriptRefs`，其他匹配点可省略这三个字段。`scripts` 与 `scriptRefs` 须同时提供或同时省略。`schemaVersion` 本身不写入回执或 `quality`。

**结构约束**要求量化数字挂在带来源与口径的指标条目上，第一人称贡献来自你确认过的条目，前三档匹配度由引用层级确定，明确未实现须有证据或说明（脚本回填 `status`）。**每条源码引用必须声明证据层级**（`entry` 入口 / `implementation` 实现 / `integration` 接入 / `runtime` 运行），脚本按层级确定性判定匹配度：`verified` 要求引用里同时有实现和接入或运行证据，`partial` 要求有实现且缺少接入、运行证据，**只读到路由注册或接口定义一行的「已证实」会被直接拒绝**——这是这份报告和普通 AI 报告的分界线。**行动建议**（`decision.action`）是必填项，必须在「现在投 / 先补再投 / 换方向」里选一个并给出可执行的下一步；选「现在投」时至少要有一条必备要求已证实或部分证实，**填写亮点时至少一个要挂在这样的必备项上**，否则输入校验直接报错——不允许结论和证据打架，也不允许拿加分项当主推。**层标签不是形容词**：`source` 的 bullet 至少一条源码引用，`user-confirmed` 的 bullet 至少一条 `contribution`/`metrics` 引用；源码层 bullet 只写源码行为，量化成绩放在用户确认层。`user-confirmed` 的 `text`、`result` 和讲稿出现量化表述时须引用指标；「我主要负责」等个人贡献表述须引用 `contribution`。报告在成果型 bullet 下展示量化来源与口径，在引用 `contribution` 的 bullet 下展示原话和来源类型，上传文档无原话时展示确认条目。标为缺口的条目只进「待核实」，不进决策卡或讲稿。未提供真实 JD 时，AI 生成的通用岗位画像会被明确标注来源，并在报告中提示补充 JD 后复核。

`scriptRefs` 必须包含 `1min`、`3min`、`5min` 三个键，每段至少引用一条源码证据、贡献或指标。使用「我负责」等贡献表述时，该段必须引用 `contribution`。Markdown 和 HTML 均会在每段讲稿下展示「依据」。

待核实事项在 v2 里按三档呈现：**现在就该补**（必备项的 `unverified`/`not-implemented`）、**有余力再补**（加分项的同类缺口）、**面试时说明即可**（`gaps` 里的自由文本）。前两档由 `jd.items[]` 的 `priority` + `level` 自动推导，不需要手填级别——所以真正的硬缺口要写进 `jd.items[]`，`gaps` 只放没有对应岗位要求的边界。

岗位要求下钻按 JD 条目 id 组织，每条挂「项目做法 → 执行流程 → 设计取舍 → 适用边界 → 源码证据 → 面试讲法 → 面试追问与答题要点」七项：`matches[].interview` 和 `questions[]` 的答案会跟着下钻一起出现在报告里，而不是只留在输入 JSON。**每条要求的证据块只列它自己的 `evidenceRefs`**，该亮点的其余证据单独标为「该亮点的其他证据」；同一份证据被多条要求引用时，完整下钻只在首次出现处展开，其余条目写「详见 JD-01」并列出本条引用，避免同一段分析刷屏，也避免读者把整个亮点的证据都算到一条要求头上。没被任何要求引用的匹配点会落到「其他匹配点」小节兜底。主问题可补 `whenUnknown` 写「不会时怎么答」，Markdown 与 HTML 都会展示；答案里的通用原理按证据契约标注，不计入本项目证据。

Markdown 报告的**决策卡置顶**（标题下一行只放项目名与版本），岗位基准与检查范围后置，开头给一行目录；JD 下钻用 `###` 条目 + `####` 小标题，层级不再断档。v2 会自动把 git HEAD 与未提交改动数写进「版本」，非 git 仓库则跳过。**5 分钟讲稿支持分段**（`{ opening, implementation, tradeoffs, limits, verification }`：开场/实现/取舍/边界/验证），长稿建议分段练；整段字符串仍兼容。

**简历项目经历（可直接复制）**放在「求职交付物」开头。Markdown 纯文本块和 HTML 一键复制共用项目名称、类型、角色、时间、技术栈、仓库和 bullet。检查结果、来源与口径在复制块之外。把真实 JD 的必备关键词写入 `jd.items[].keywords`，报告会标出每个词命中的 bullet 编号和未覆盖项。写作检查会提示超出 20–80 字和以「负责」「参与」「使用」开头的条目。

**补强清单**读取 `jd.items[].remediation` 以及 `gaps` 对象里的 `remediation`。完整版显示已填写的方案。独立的 `improve` 阶段要求每条部分证实、未证实、明确未实现的岗位要求，以及每条其他待核实事项都有方案。HTML 可逐项勾选，Markdown 以任务列表呈现。

追问树的条目可以带 `trigger`——讲稿里会引出这个追问的原句片段。填了之后，报告会在讲稿对应位置标〔追问N〕、在该档讲稿下列出「可能被追问」清单，追问树里也标出打断点。`trigger` 必须逐字出现在某一档讲稿里，否则输入校验直接报错；不填则追问只留在追问树中。这让讲稿从「背一段独白」变成「知道哪儿会被打断、接哪条答案」。简历 bullet 的 `text`、`result`、讲稿正文、`matches[].interview` 或追问答案在归一化空白和大小写后命中 `candidate.avoid`，以及 `layer=source` 的 bullet 填写 `result`，都会在 standard 和 strict 下直接报错。`finding`（项目做法）不受此限——描述实现时可能需要提到该模块。

v2 按阶段启用 `jd-evidence`、`deliverables`、`resume` 和 `practice`。

- 主 JD 和所有目标 JD 的要求都计入回执的 `jd-evidence` 门禁。`verified` / `partial` 须有源码证据，缺失时在输入校验阶段直接报错。`unverified` / `not-implemented` 须有源码证据或非空的 `note`，两者均缺失时 standard 给警告，strict 报错。
- 每条主打亮点须有至少 2 处不同位置的源码证据，按 `path:startLine` 去重。证据不足时 standard 给警告，strict 报错。
- 主打亮点缺少简历 bullet 或追问树时，standard 给警告允许写入，strict 报错。证据只有 1 处不算达标，strict 会拦下。
- 有主打亮点的完整版记录 `resume` 门禁。已证实或部分证实的必备项缺少已声明的关键词时，standard 给警告，strict 报错。写作问题、未配置关键词和待补证据的缺词项均给提示。
- `practice` 管练面试：主打亮点的主问题缺 `whenUnknown`、`knowledgeMap` 缺索引/事务隔离/锁/缓存/MQ 任一类且没在 `gaps` 说明，strict 报错；追问树只有一层、讲稿预计时长超出目标 20%、完全没填 `knowledgeMap` 只给警告。`checked`/`total` 统计有兜底说法的主问题数，另附 `whenUnknown`、`followupDepth`、`knowledge` 明细。

每次 `write` 都会落盘 `<报告名>.receipt.json`，记录门禁状态、`errors`、`warnings`、统计摘要、逐条岗位结论（`compare` 的数据源）、分析时的 `git` 基线，以及 Markdown/HTML（完整版还有 drill 页和 `.input.json`）的路径、SHA-256 和字节数。下方是 v1 的回执示例。

```json
{
  "schema": "project-role-match.receipt/1",
  "tool": { "name": "project-role-match", "version": "<version>" },
  "ok": true,
  "quality": {
    "profile": "strict",
    "ok": true,
    "gates": [
      { "id": "citations", "status": "pass", "checked": 3, "total": 3 },
      { "id": "structure", "status": "pass", "checked": 1, "total": 1 },
      { "id": "questions", "status": "pass", "checked": 1, "total": 1 },
      { "id": "coverage", "status": "pass", "mode": "declared" }
    ],
    "errors": [],
    "warnings": []
  },
  "artifacts": {
    "markdown": { "path": ".project-role-match/....md", "sha256": "...", "bytes": 2637 },
    "html": { "path": ".project-role-match/....html", "sha256": "...", "bytes": 16797 }
  }
}
```

`check` 不写文件，但在 JSON 中返回同样的门禁结果（`quality`）。

生成后可以随时校验回执：

```sh
node project-role-match/bin/project-role-match.mjs verify --root "<项目根目录>" --receipt "<项目根目录>/.project-role-match/<报告名>.receipt.json"
```

成功时返回每个产物的 `status: "match"`、预期/实际 SHA-256 和字节数（老回执没有 drill 页就跳过）；文件缺失、被修改、路径越界或 schema 不匹配时返回非零退出码并列出具体原因。

加上 `--check-sources` 会同时复核**源码是否还和报告对得上**：v2 回执里记录了每条引用的 `path`、行区间和摘录哈希，`verify` 用当前源码重算比对，输出 `sources.ok`、`checked` 和 `stale[]`（`mismatch` 行错位或内容被改、`missing` 文件已删、`outside` 越出项目）。这一项**只报告不阻断**，整体 `ok` 仍为 `true`，因为源码变动通常意味着该重跑报告，而不是报告被篡改。v1 回执不记录引用快照，会返回 `checked: 0` 和一条说明。

所有产物的路径均须以 `.project-role-match/` 开头，解析后的文件也须位于项目根目录的该子目录下。

## 测试

`npm test` 运行以下测试组。

- `test/cli.test.mjs`：CLI 行为、安装后副本、引用校验、质量门禁、回执与 `verify`
- `test/evidence.test.mjs`：v2 证据 ID 生成、证据索引合并与引用类型解析的纯函数单测
- `test/report-v2.test.mjs`：直接测试 v2 输入校验、证据引用解析、交付物装配和来源标注
- `test/report-quality.test.mjs`：直接测试 v1/v2 门禁、standard/strict 的分级与计数，以及非阻断警告
- `test/drill.test.mjs`：练习页的题目抽取、两层/三层追问顺序、遮答案与本地进度、HTML 转义
- `test/compare.test.mjs`：两次回执的层级变化、降级/移除识别、旧回执拒绝与双份渲染
- `test/baselines.test.mjs`：五套通用画像的条目数、must/plus 分布、id 与别名唯一性
- `test/report-contract.test.mjs`：阶段模板、Schema 与 CLI 的结构边界、报告字段落位
- `test/golden.test.mjs`：对 `booking`、`search`、`rag`、`booking-interviewpack` 四个示例重新生成报告，逐字节比对 Markdown/HTML，并比对规范化后的回执
- `test/frozen.test.mjs`：用 `test/frozen-v1.json` 校验九件 v1 基线的 SHA-256，并测试刷新守卫
- `test/metadata.test.mjs`：Skill 的 fallback 版本与 `package.json` 一致，`package.json` 的许可证与 `LICENSE` 一致
- `test/release-prepare.test.mjs`：隔离仓库中的正常发版准备、部分写入与逐文件回滚故障

回执比对前会检查 `tool.version` 和 `generatedAt` 的格式，再把这两个值与产物文件名开头的日期替换为占位符。路径的其余部分、字节数和哈希仍严格比较。golden 失败时会给出差异与刷新命令。

有意修改 v2 报告格式、HTML 样式或回执内容后，单独刷新 v2 示例基线：

```sh
npm run test:update-golden -- booking-interviewpack
```

省略示例名时默认只刷新 v2 基线，v1 的三套基线由哈希清单校验。用 `npm run test:update-golden -- --dry-run` 预览更新范围。`--force-v1` 仅用于已批准的 v1 变更，此时须手动更新哈希清单并审查差异。只想跑 golden 测试时用 `npm run test:golden`。

## 发版

日常提交不需要改版本号。准备发版时运行：

```sh
npm run release:prepare -- patch   # 或 minor / major / 0.5.0
```

脚本会检查工作区是否干净，然后：

- 同步更新 `package.json`、`project-role-match/bin/version.mjs` 和内层 `project-role-match/SKILL.md` 的 frontmatter `version`
- 在 [`docs/CHANGELOG.md`](docs/CHANGELOG.md) 顶部插入一条带日期的版本条目
- 运行完整测试。写入或测试失败时逐个恢复本次触及的文件，并报告原始错误及未恢复的路径。

脚本不会自动提交、打 tag 或推送。检查 CHANGELOG 后，按脚本输出的命令提交、打 tag 并推送：

```sh
git add package.json project-role-match/bin/version.mjs project-role-match/SKILL.md docs/CHANGELOG.md
git commit -m "chore: release v0.5.0"
git tag v0.5.0
git push && git push --tags
```

## 仓库结构

版本记录和审查材料见[项目文档](docs/README.md)。

```text
project-role-match/
├── LICENSE                      # MIT
├── README.md
├── SKILL.md                     # 指向可安装的 Skill
├── llms.txt
├── package.json
├── docs/                        # 版本变更日志与审查材料
├── project-role-match/          # 可独立安装的 Skill 目录
│   ├── LICENSE                  # MIT，随 Skill 一起分发
│   ├── SKILL.md
│   ├── bin/                     # 引用与回执校验、质量门禁、渲染、练习页、对比
│   └── references/              # 输入契约、证据契约、纯聊天材料、通用岗位画像
├── examples/                   # 后端/前端/AI 示例与报告输入（含 =2 作战包示例）
├── scripts/                    # golden 基线更新与发版准备脚本
└── test/                       # CLI、门禁、回执、元数据与 golden 输出测试
    └── golden/                 # 固定输入的 Markdown/HTML/回执基线
```

## License

[MIT](LICENSE) © 2026 mby
