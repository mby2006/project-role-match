# 代码审查任务：project-role-match（全库审计）

## 0. 任务目标

对 `C:/Users/demon/Desktop/project-role-match` 做一次**合入/发版前的全库代码审计**。
这是零依赖的 Node ESM 项目（无 build、无 lint、无类型检查），因此静态工具能兜住的东西几乎为零，全部靠这次审查。
按 `ai-code-review` 技能六阶段流程执行，但**必须按本文第 1 节限定范围**——直接跑 prescan 会失败，见警告。

## 1. 审查模式与范围（重要）

### 1.1 这不是 diff 审查

仓库工作区干净、无未提交改动，`git diff` 与 `git diff origin/main` 都是空集。
**不要用 `--base origin/main` 或 `--commit` 模式**，那会得到 0 个文件然后误判「无问题」。
本次按**全量文件审计**处理：逐个文件通读，缺陷定位到具体行号（不要求是「改动行」，但必须是文件中真实存在的行）。

### 1.2 不要直接运行 prescan.py

在仓库根目录运行 `prescan.py <root>` 会返回 **687 个文件**，其中 616 个来自 `skill-studio/`（技能工作室的历史同步快照），另有 `examples/`（报告 fixture）、`test/golden/`（逐字节基线）、`.project-role-match/`（生成产物）。
这些全部是噪音。**按下面清单手工确定审查单元**，如需脚本辅助，只对 `project-role-match/bin` 单目录跑。

### 1.3 必审清单（按优先级，共 5 批）

**批 1 · 核心入口（最高优先）**
- `project-role-match/bin/project-role-match.mjs`（1430 行）—— CLI 参数解析、输入校验、引用核对、`write` 的排他创建与回滚、`verify`、退出码

**批 2 · HTML 渲染（最大单体）**
- `project-role-match/bin/report-html.mjs`（2313 行）—— 含 v1 冻结渲染器、v2 渲染器、内联 CSS/JS

**批 3 · v2 契约与门禁**
- `project-role-match/bin/report-v2.mjs`（834 行）—— 字段校验、证据引用解析、交付物装配
- `project-role-match/bin/report-quality.mjs`（310 行）—— standard/strict 分级门禁
- `project-role-match/bin/report-receipt.mjs`（269 行）—— 回执生成与 SHA-256

**批 4 · 辅助模块**
- `report-drill.mjs`（383）、`report-compare.mjs`（283）、`report-template.mjs`（82）、`report-resume.mjs`（58）、`report-evidence.mjs`（54）、`report-followups.mjs`（44）、`report-pace.mjs`、`version.mjs`

**批 5 · 契约一致性与工程面**
- `scripts/release-prepare.mjs`（155）、`.github/workflows/test.yml`、根 `package.json`
- 测试**只审契约一致性**，不审测试代码风格：`test/cli.test.mjs`、`test/report-v2.test.mjs`、`test/report-contract.test.mjs`、`test/frozen.test.mjs`、`test/golden-helpers.mjs`
  要回答的问题是：**实现里有哪些行为分支没有被测试覆盖到？测试断言是否只断言了「没崩」而没断言「结果对」？**

### 1.4 必读文档（作为规格，不可跳过）

- `CLAUDE.md` —— 项目硬约束（第 2 节已摘录关键项，但请核对原文）
- `project-role-match/references/evidence-contract.md` —— 四层证据定义
- `project-role-match/references/report-input.md` —— 输入 JSON 契约
- `project-role-match/references/report-input.schema.json` —— schema 真身
- 判读标准：**代码与这些文档不符 = 缺陷**，文档不是免责说明。

## 2. 项目专属规则（优先级高于通用 JS 规则）

以下每条都可判定，违规即报；其中 R1–R4 违反直接算**阻断**：

- **R1 · v1 分支逐字节冻结。** `schemaVersion` 缺省或 `=1` 时走 `renderMarkdown` / `renderReportHtml` / 旧门禁。这条分支的任何渲染、告警、回执、门禁变化都是缺陷，新能力只能加在 v2 分支。检查是否存在被 v2 需求「顺带改坏」的共享函数（v1/v2 共用的 helper 最危险）。
- **R2 · 内层 Skill 必须自包含。** `project-role-match/` 内代码**不得依赖仓库根目录任何文件**（安装器只复制内层目录）。注意 `resolveToolVersion()` 对 `../../package.json` 的读取是有意的降级设计，不算违规；但其他任何跨层引用都要报。
- **R3 · 路径边界。** 引用路径必须相对项目根、用 `/`、不允许 `..` 与 `.git`，`.project-role-match/` 不得作为源码证据。请重点审：校验是在**字符串层**还是**解析后的真实路径层**做的？符号链接、Windows 盘符、UNC 路径、大小写、`C:foo` 这类相对盘符路径能否绕过？
- **R4 · 写入原子性与清理。** `write` 用 `open(path,"wx")` 排他创建 md/html/drill/input/receipt，遇重名清理本轮已建文件后试下一序号。请按真实失败时序推演：**部分创建成功后抛错、进程被中断、清理本身失败、同序号并发两个进程**，分别会留下什么状态，`verify` 会不会把残缺产物判为合格。
- **R5 · HTML 单文件、零外部请求。** 不允许出现外链 `<script src>`、`<link href>`、字体 CDN、远程图片。内联 JS 只用 `navigator.clipboard` 与 `localStorage` 且必须 try/catch。
- **R6 · 全内容 HTML 转义。** 报告内容是**不可信输入**（用户填的 JD、简历 bullet、源码摘录）。区分四种上下文分别检查：文本节点、属性值、`href` URL、`<script>` 内联。已有 `escapeHtml`，但 `href="../${...}"` 这类拼接是否有协议白名单？`citationLine()` 等直接插值处是否漏转义？
- **R7 · 前置校验失败必须「非零退出 + 不写任何文件」。** 检查是否存在先写后校验、或校验抛错被上层 catch 后仍返回成功的路径。
- **R8 · 版本与许可证一致性。** 根 `package.json.version` 必须等于 `bin/version.mjs`；`package.json.license` 必须等于 `LICENSE`。`release-prepare.mjs` 失败时必须完整回滚三个文件。
- **R9 · 报告正文与 HTML 不得含时间戳**（`generatedAt` 只进回执），否则 golden 逐字节基线会漂。

## 3. 重点攻击面（按模块，怀疑点需自行证实，不得直接当结论）

**批 1 · `project-role-match.mjs`**
- `verifyCitation`：行号 1 起始、按行完全匹配、LF 归一化的实现是否与文档一致；空摘录、超长文件、CRLF 文件、摘录含 `\n` 结尾会怎样。
- `write` 的 `reserved` 数组与回滚路径（约 944、1001、1150 行）：`finally` 里的清理是否会在「清理中抛错」时掩盖原始错误。
- 子命令分发与退出码：未知子命令、缺参数、`--format markdown` 被 `write` 拒绝、`--quality` 非法值。
- 手写参数解析的边界：重复 flag、`--x=` 空值、带空格的路径、Unix 与 Windows 分隔符混用。

**批 2 · `report-html.mjs`**
- 2313 行里 v1 与 v2 渲染器并存，**先确认哪些函数被 v1 使用**（R1），审 v2 时不要改坏 v1 的输入契约。
- 252 个模板插值点：抽查所有 `href`、`title`、`data-*`、`<script>` 内插值。
- 内联 JS：主题切换、`data-copy` 复制、`file://` 下的 `execCommand` 回退、折叠问答的事件绑定；`JSON.stringify` 嵌进 `<script>` 时是否处理了 `</script>` 与 `<!--`。
- 内联 CSS 是否有外部依赖（字体、`url()`）。

**批 3 · `report-v2.mjs` / `report-quality.mjs` / `report-receipt.mjs`**
- 匹配度映射表：模型手填 `status` 与映射不一致必须报错——检查是否存在漏判分支。
- `evidence[].layer` 四层与 `verified`/`partial`/`unverified` 的判定矩阵是否与 CLAUDE.md 第 74 行描述完全一致（我要的是逐格核对，不是「大致对」）。
- 量化数字白名单 `quantifiedAfterUnit` / `quantifiedBeforeUnit` 的正则：是否可能因回溯导致性能问题，中文数字、全角标点、`3分钟` 这类刻意放过的写法会不会被误伤。
- 门禁计数：standard 记 warning / strict 记 error 的分支是否有某条规则在 strict 下被静默跳过。

**批 5 · 测试契约**
- `test/frozen.test.mjs`：哈希清单是否真能拦住单字节篡改；`--force-v1` 守卫是否可被绕过。
- `test/golden.test.mjs` + `golden-helpers.mjs`：回执规范化（替换 version/generatedAt/文件名日期）会不会宽到把真差异也抹平。
- CI 只跑 `npm test` + `npm run doctor`，矩阵为 ubuntu/windows × node 20/22：是否存在平台相关分支（路径分隔符、换行、权限位）在某一格必然失败却没人发现。

## 4. 明确不要报

- `skill-studio/**`、`examples/**`、`test/golden/**`、`.project-role-match/**`、`质量审查报告.md` 的任何问题（不在范围内）。
- `README.md` / `CHANGELOG.md` / `llms.txt` 的文字措辞、排版、链接风格。
- 格式、缩进、import 顺序、命名偏好、注释中英文混用、可读性重构偏好。
- 测试文件的风格问题，以及「建议补更多测试」这类无具体分支指向的空泛建议。
- 仅凭函数名推测的风险（如 `*Async` 就断言并发），以及无具体触发路径的理论风险。
- 本项目是**零依赖**设计：不要建议引入 lodash/ajv/express/zod 等库来「简化」实现，这是明确的架构选择。

## 5. 分级口径（本项目专用）

- **阻断**：安全缺陷（XSS / 路径穿越 / 密钥）、数据丢失或产物损坏（R4）、v1 冻结被破坏（R1）、内层不自包含导致安装后崩溃（R2）、校验失败仍写出文件（R7）、崩溃级运行时异常（未捕获的 JSON.parse、undefined 解构）。
- **建议**：错误处理可更严、边界分支未覆盖、可实现更简单、性能隐患（有量级依据的才报）。
- **不报**：见第 4 节。

## 6. 启用对抗性审查层

本次**开启多专家背对背**（标准 3 人模式），因为存在三条互相独立的信任边界：文件系统写入、HTML 输出转义、v1 冻结契约。第一位专家固定为「功能逻辑审查官」，另两位建议为「安全与信任边界审查官」「契约一致性审查官」。
主持人按「正确性与安全 > 项目契约 > 可维护性」裁定分歧；质问官以行号定位校验为硬判据验收，定位不实直接退回。

## 7. 输出要求

- 中文；代码注释与修复示例用中文说明。
- 每条发现必须四件套齐全：`路径:行号` + 问题一句话 + **证据**（调用链/数据来源/缺失的检查，要能让读者自己验证）+ 触发条件 + 修复建议（落到具体代码）。
- 同一根因**合并为一条**并列出全部位置，不要拆成多条凑数。
- 每条发现额外标注 `批次` 与 `是否属于 R1–R9 违规`。
- 按批次（批 1 → 批 5）分节输出，每批结束时给一句该批结论；全部完成后给总表：阻断 N 条 / 建议 M 条 / 按文件分布。
- 无问题时**明说「未发现问题」**，不要为凑数编造，也不要为了显得审过而把「建议」升格成「阻断」。

## 8. 执行顺序

1. 先读 `CLAUDE.md` 与 `evidence-contract.md`，建立判读基准
2. 批 1 → 批 2 → 批 3 → 批 4 → 批 5，**每批结束立刻输出该批结论**，不要攒到最后
3. 全部完成后做一次「跨批交叉验证」：写入逻辑与渲染逻辑的证据引用路径是否同一套校验、v2 校验与 v2 渲染读的是否同一份解析结果
4. 最后输出总表与「建议后续动作」清单（哪些必须合入前修、哪些可开 issue 延后）
