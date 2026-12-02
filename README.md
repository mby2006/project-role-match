# Project Role Match

把手上的项目源码对照目标岗位或招聘 JD，产出一份可直接用于投递和技术面试的**证据化作战包**：30 秒决策卡、岗位要求逐条对照、可复制的简历 bullet、1/3/5 分钟讲稿与追问树。每条说法附源码引用，未被证实的个人贡献、量化成绩与运行效果只列为待核实，不代写。

输入 JSON 顶层 `schemaVersion` 控制报告形态：`"2"`（推荐）生成上述作战包；缺省或 `"1"` 生成旧版「岗位匹配总览 → 知识点详解 → 待核实」源码报告，仅为兼容历史输入保留。只有岗位名称、没有 JD 时也能用：技能会生成一份标注为「AI 生成的通用岗位画像」的基准逐条对照，并提示补充真实 JD 复核。

内层 [`project-role-match/`](project-role-match/) 是按 [Agent Skills 开放规范](https://agentskills.io/specification) 打包的完整 Skill。能读取源码的智能体可以执行分析。具备终端访问权限和 Node.js 20+ 时，可以用随包 CLI 复核引用并写入报告。

## 使用

安装 Skill 后，在智能体中打开**想分析的项目**，发送下面这条指令。

> 用 project-role-match 分析当前项目。我想投后端开发岗，请根据源码找出最适合在面试里讲的亮点，把报告保存到项目里。

有 JD 时直接贴原文。Claude Code 也可以用 `/project-role-match`，Codex 可以用 `$project-role-match`。报告默认保存到目标项目的 `.project-role-match/YYYY-MM-DD-岗位.md`、同名 `.html` 和 `.receipt.json` 门禁回执，同日同岗位重复分析时三者追加同一序号。HTML 是可直接打开的独立文件，不依赖网络，支持浅色/深色主题和折叠问答。报告里的相对源码链接可以随项目一起移动。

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

离线时，把整个内层 `project-role-match` 目录复制到所用工具的项目级 Skill 目录。例如 Claude Code 使用 `.claude/skills/`，Codex 和 OpenCode 可以使用 `.agents/skills/`。复制后可以运行 `node "<已安装的 Skill>/bin/project-role-match.mjs" doctor` 检查文件是否齐全。也可以把 [`llms.txt`](llms.txt) 交给智能体，请它按你指定的工具和安装范围操作。

## 本地试跑

从此仓库根目录执行。示例输入对应一个预约模块，可看到重复预约如何通过数据库约束处理。

```sh
node project-role-match/bin/project-role-match.mjs write --root examples/booking --input examples/booking-report.json --quality strict
npm test
```

运行后用浏览器打开 `examples/booking/.project-role-match/` 下生成的 `.html`，可以看到带目录、深浅色主题和折叠问答的报告；同目录的 `.receipt.json` 记录本次门禁结果和两个报告文件的 SHA-256。

`check` 与 `write` 使用同样的引用检查和质量门禁。`check` 只返回检查结果，`write` 额外生成同名 `.md`、`.html` 和 `.receipt.json` 并返回三个文件路径，`verify` 用回执复核产物是否被改动。输入字段说明见 [报告输入格式](project-role-match/references/report-input.md)。

## 示例

| 目录 | 目标岗位 | 演示内容 |
|---|---|---|
| `examples/booking` | 后端开发 | 数据库唯一约束、重复请求处理和返回已有记录 |
| `examples/search` | 前端开发 | 输入防抖、AbortController 请求取消、组合框可访问性 |
| `examples/rag` | AI 应用开发 | 重叠切分、检索阈值、模型调用重试和离线评测 |
| `examples/booking` + `booking-interviewpack-report.json` | Java 后端工程师（无 JD） | schemaVersion 2 作战包：通用岗位画像、逐条对照、简历 bullet、分时长讲稿与追问树 |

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

**结构约束**要求量化数字挂在带来源与口径的指标条目上，第一人称贡献来自你确认过的条目，匹配度由证据等级四档自动推导（模型不能自填 `status`）。报告在成果型 bullet 下展示量化来源与口径，在引用 `contribution` 的 bullet 下展示原话和来源类型，上传文档无原话时展示确认条目。标为缺口的条目只进「待核实」，不进决策卡或讲稿。未提供真实 JD 时，AI 生成的通用岗位画像会被明确标注来源，并在报告中提示补充 JD 后复核。

`scriptRefs` 必须包含 `1min`、`3min`、`5min` 三个键，每段至少引用一条源码证据、贡献或指标。使用「我负责」等贡献表述时，该段必须引用 `contribution`。Markdown 和 HTML 均会在每段讲稿下展示「依据」。简历 bullet 的 `text`、`result` 或讲稿正文在归一化空白和大小写后命中 `candidate.avoid`，以及 `layer=source` 的 bullet 填写 `result`，都会在 standard 和 strict 下直接报错。

v2 在四道通用 gate 之外追加 `jd-evidence` 和 `deliverables`：

- 每条岗位要求必须有结论。`verified` / `partial` 须有源码证据，缺失时在输入校验阶段直接报错。`unverified` / `not-implemented` 须有源码证据或非空的 `note`，两者均缺失时 standard 给警告，strict 报错。
- 每条主打亮点须有至少 2 处不同位置的源码证据，按 `path:startLine` 去重。证据不足时 standard 给警告，strict 报错。
- 主打亮点缺少简历 bullet 或追问树时，两种模式均给警告，允许写入。

每次 `write` 都会落盘 `<报告名>.receipt.json`，记录门禁状态、`errors`、`warnings`、统计摘要，以及 Markdown/HTML 的路径、SHA-256 和字节数。v1 记录四道 gate（引用、结构、追问、覆盖），v2 记录六道。下方是 v1 的回执示例，v2 在 `coverage` 之后追加 `jd-evidence` 和 `deliverables`。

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

成功时返回两个产物的 `status: "match"`、预期/实际 SHA-256 和字节数；文件缺失、被修改、路径越界或 schema 不匹配时返回非零退出码并列出具体原因。

两个产物的路径均须以 `.project-role-match/` 开头，解析后的文件也须位于项目根目录的该子目录下。

## 测试

`npm test` 运行七组测试：

- `test/cli.test.mjs`：CLI 行为、安装后副本、引用校验、质量门禁、回执与 `verify`
- `test/evidence.test.mjs`：v2 证据 ID 生成、证据索引合并与引用类型解析的纯函数单测
- `test/report-v2.test.mjs`：直接测试 v2 输入校验、证据引用解析、交付物装配和来源标注
- `test/report-quality.test.mjs`：直接测试 v1/v2 门禁、standard/strict 的分级与计数，以及非阻断警告
- `test/golden.test.mjs`：对 `booking`、`search`、`rag`、`booking-interviewpack` 四个示例重新生成报告，逐字节比对 Markdown/HTML，并比对规范化后的回执
- `test/frozen.test.mjs`：用 `test/frozen-v1.json` 校验九件 v1 基线的 SHA-256，并测试刷新守卫
- `test/metadata.test.mjs`：Skill 的 fallback 版本与 `package.json` 一致，`package.json` 的许可证与 `LICENSE` 一致

回执在比对前会把 `tool.version`、`generatedAt` 和产物文件名中的日期替换为占位符，避免时间相关字段导致基线漂移。golden 失败时会给出第一处差异行和对应的刷新命令。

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

- 同步更新 `package.json` 和 `project-role-match/bin/version.mjs`
- 在 `CHANGELOG.md` 顶部插入一条带日期的版本条目
- 运行完整测试；失败时自动恢复这三个文件

脚本不会自动提交、打 tag 或推送。检查 CHANGELOG 后，按脚本输出的命令提交、打 tag 并推送：

```sh
git add package.json project-role-match/bin/version.mjs CHANGELOG.md
git commit -m "chore: release v0.5.0"
git tag v0.5.0
git push && git push --tags
```

## 仓库结构

```text
project-role-match/
├── CHANGELOG.md
├── LICENSE                      # MIT
├── README.md
├── SKILL.md                     # 指向可安装的 Skill
├── llms.txt
├── package.json
├── project-role-match/          # 可独立安装的 Skill 目录
│   ├── LICENSE                  # MIT，随 Skill 一起分发
│   ├── SKILL.md
│   ├── bin/                     # 引用与回执校验、质量门禁、Markdown/HTML 渲染
│   └── references/
├── examples/                   # 后端/前端/AI 示例与报告输入（含 =2 作战包示例）
├── scripts/                    # golden 基线更新与发版准备脚本
└── test/                       # CLI、门禁、回执、元数据与 golden 输出测试
    └── golden/                 # 固定输入的 Markdown/HTML/回执基线
```

## License

[MIT](LICENSE) © 2026 mby
