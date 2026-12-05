# 报告输入格式

传入一个 UTF-8 JSON 对象。`--input` 接受文件路径，`--input -` 从标准输入读取。

输入用顶层 `schemaVersion` 区分三代格式：

- `"1"`（缺省，不写该字段即视为 1）：旧版源码匹配报告，输出「岗位匹配总览 → 知识点详解 → 待核实」。只为兼容历史输入保留，标注 deprecated。
- `"2"`：证据化面试作战包，包含岗位对照、求职交付物和待核实事项。
- `"3"`：项目学习包，默认 `study`；显式 `full` 时在学习包基础上追加岗位投递材料。

## schemaVersion 1（旧版，deprecated）

示例结构如下。

```json
{
  "role": "后端开发",
  "basis": "按后端开发岗的通用职责分析。",
  "scope": "预约项目的接口入口与数据库定义。",
  "revision": "本次检查的是工作区文件。",
  "coverage": ["数据库与数据一致性"],
  "matches": [
    {
      "title": "防止重复预约",
      "category": "数据库与数据一致性",
      "requirement": "数据库约束与请求重试",
      "finding": "数据库约束限制同一用户对同一时段只产生一条预约。",
      "analysis": {
        "flow": "预约接口把用户和时段写入数据库，由组合唯一约束拦截重复记录。",
        "tradeoffs": "把重复判断放在数据库，多个请求处理器共享同一条约束。",
        "limits": "只覆盖同一用户和同一时段，无法证明一个时段只能被一人预约。"
      },
      "interview": "可以讲客户端重试时，数据库如何限制重复记录。",
      "questions": [
        {
          "question": "为什么不先查询再插入？",
          "answer": "查询和写入之间可能被其他请求插入，唯一约束才能在并发下保证结果。"
        },
        {
          "question": "唯一约束覆盖了哪些列？",
          "answer": "用户和时段的组合，而不是时段单独唯一。"
        },
        {
          "question": "如何验证重复请求的行为？",
          "answer": "并发提交相同用户和时段，断言最终只有一行。"
        }
      ],
      "evidence": [
        {
          "path": "schema.sql",
          "startLine": 5,
          "excerpt": "  UNIQUE (user_id, slot_id)"
        }
      ]
    }
  ],
  "gaps": ["并发行为尚未通过运行验证。"]
}
```

- `revision` 可省略，其他顶层字段必填。`scope` 写明实际检查的项目和模块。有 Git 时在 `revision` 记录提交号及相关未提交改动。
- `matches` 按岗位相关性排序，每条至少有一个证据。`matches` 为空时 `gaps` 至少解释一个缺口。
- 每条匹配填写 `category`（技术领域）、`analysis`（`flow`、`tradeoffs`、`limits` 三个字符串）和 `questions`（`question`、`answer` 对象数组）。旧输入可省略这三个字段，但 strict 门禁会拒绝。
- `coverage` 可省略，声明本次应覆盖的技术领域。声明后 strict 要求每个领域出现在某条匹配的 `category`，或写入 `gaps` 并包含该领域名称。`matches` 为空（项目与岗位完全对不上）时省略 `coverage`，把应覆盖的领域名写进 `gaps`。
- `path` 用项目根目录相对路径、`/` 分隔；`startLine` 从 1 开始；`excerpt` 为连续完整源码行，保留缩进，可用 `\n` 表示多行。CLI 统一换行后逐行比较。
- `finding` 和 `interview` 保持在证据能支持的范围。

## schemaVersion 2（证据化作战包）

先运行 `node project-role-match.mjs --init --stage card --output report.json`，从可补全的模板起步。支持 `card`、`brief`、`full` 和 `improve`。`--init` 默认输出 `card` 模板，v2 报告生成默认使用 `full`。模板中的 `$schema` 是本机安装目录的文件链接，所链接的 [JSON Schema](report-input.schema.json) 描述字段、枚举和结构。报告跨机器迁移时可以更新该链接或省略 `$schema`。所有真实源码引用、匹配度和严格模式的规则仍由 `check` 或 `write` 校验。

在顶层写 `"schemaVersion": "2"`，并**补全下列必填字段**。校验在进入质量门禁之前完成：字段缺失、引用对不上、匹配度与证据层级矛盾、量化数字无来源，都会直接报错、非零退出、不写文件。

### 顶层新增字段

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `schemaVersion` | `"2"` | 是 | 显式声明，不靠字段推断 |
| `jd` | 对象 | 是 | 岗位要求清单，见下 |
| `candidate` | 对象 | 是，`improve` 可省略 | 求职者上下文，三项必填但值可为空数组 |
| `project` | 对象 | 否 | 简历项目经历的项目信息，见下；建议填，缺省时该段只剩 bullet |
| `roleFit` | 对象 | 否 | 项目优先的「这个项目适合投什么岗」，见下 |
| `targets` | 数组 | 否 | 多 JD 对比，最多 4 个目标，见下 |
| `portfolio` | 对象 | 否 | 多项目 portfolio 汇总，见下 |
| `knowledgeMap` | 数组 | 否 | 八股/知识地图，五类核心主题，见下 |
| `decision` | 对象 | 是，`improve` 可省略 | 决策卡数据源，见下 |

**`jd`**（岗位基准）：

- `source`：`"user-provided"`（用户给了 JD 原文）或 `"role-baseline"`（只有岗位名称，AI 生成的通用岗位画像）。**`role-baseline` 时 `label` 必须写明这是 AI 生成的通用基准、非用户提供的 JD。**
- `label`：字符串，展示在报告上的来源标签，如「目标公司 JD」或「Java 后端通用岗位画像（AI 生成，待用户核对）」。
- `items`：数组，至少 1 条，每条：
  - `id`：唯一标识，如 `JD-01`。
  - `text`：要求原文，单行。
  - `priority`：`"must"`（必备）或 `"plus"`（加分）。
  - `level`：`verified` 对应实现加接入或运行，`partial` 对应有实现且缺少接入和运行，`unverified` 对应缺少实现。CLI 按实际引用推导这三档，并要求输入值一致。`not-implemented` 单独判断，用证据或说明支撑结论。`status` 由脚本回填，输入附带的值须与映射一致。
  - `evidenceRefs`：只接受 `matches[].evidence[]` 中的源码证据 ID，格式为 `path:startLine`。ID 由脚本根据引用的路径和起始行号生成，模型应按该规则引用已有证据，不得自造 ID。`verified` 和 `partial` 至少需要一条；`unverified` 和 `not-implemented` 可留空，但留空时须在 `note` 写明缺口（strict 门禁会检查）。
  - `note`：可选说明；`unverified` / `not-implemented` 且 `evidenceRefs` 为空时须填写缺口说明。
  - `keywords`：非空单行字符串数组。写简历时为每条必备要求提取实际 JD 关键词。每个词应至少出现在一条可复制的 bullet 正文中，不同词可以落在不同条目。历史输入可省略，回执会标记未配置。
  - `remediation`：补强方案，适用于 `partial`、`unverified`、`not-implemented`。字段见下方「补强清单」。

映射表（固定常量，脚本执行）：`verified→已证实`、`partial→部分证实`、`unverified→未证实`、`not-implemented→明确未实现`。`unverified` 与 `not-implemented` 的条目会被脚本并入 `gaps`。

**`candidate`**（三项字段必须存在，值可为空数组；空值触发降级）：

- `level`：`"campus"`（校招）｜`"experienced"`（社招）｜`"unknown"`。决定讲稿与 bullet 的侧重点（校招讲思路与学习、社招讲问题与取舍），并作为「候选人定位」显示在决策卡；填 `unknown` 时用中性表述。
- `contribution`：数组，用户口述经转录并确认的个人贡献。每项 `{ "id": "contrib-1", "text": "我编写了唯一约束迁移脚本", "quote": "原话", "source": "chat"|"uploaded-doc" }`。`source` 为 `chat` 时须带 `quote`。报告在引用该条目的 bullet 下显示原话和来源类型，上传文档无原话时显示 `text`。
- `metrics`：数组，量化事实。每项 `{ "id": "metric-1", "label": "QPS", "value": "1200", "source": "自报"|"<可定位记录>", "measurement": "场景/口径/基准" }`。`source` 与 `measurement` 必填。报告在引用该指标的 bullet 下显示 `label`、`value`、`source` 和 `measurement`。
- `contribution` 和 `metrics` 的 ID 各自唯一，重复时报出首次与重复声明的字段路径。
- `avoid`：数组，不想讲的内容。每项填写 `{ "text": "未上线的支付模块" }`。可保留已有的 `id`，省略时按顺序生成。`avoid` 只作裁剪约束，不作事实来源。`text` 请写具体短语（建议 2 字以上），过短或过于通用的词会命中正常表述。

**`project`**（可选，简历项目经历的项目信息）：

- `name`（必填，给了 `project` 就必须有）：项目名，如「预约样例 bookings」。
- `kind`（可选）：项目性质，如「课程项目」「实习项目」「个人项目」。
- `role`（可选）：你的角色，如「后端开发（独立完成）」。
- `period`（可选）：时间，如「2026.03–2026.06」。
- `stack`（可选）：技术栈字符串数组，如 `["Node.js", "Express", "PostgreSQL"]`。
- `repo`（可选）：仓库地址，按原文展示，报告不会把它变成外链。

Agent 从项目清单和 Git remote 读取可核实的项目信息，角色、时间和个人职责以用户确认的材料为准。未知字段可省略。Markdown 纯文本块和 HTML 复制按钮共用同一份项目名、类型、角色、时间、技术栈、仓库和 bullet。证据与检查结果在复制块之后。

**`roleFit`**（项目优先：这个项目适合投什么岗，可选）：

| 字段 | 必填 | 说明 |
|---|---|---|
| `note` | 否 | 判定口径说明，缺省用「按本项目源码的证据强度判断」 |
| `roles` | 是 | 1–6 个方向，每项 `{ role, fit, why, gaps[], evidenceRefs[] }` |

- `fit`：`"strong"`（强）｜`"medium"`（中）｜`"weak"`（弱）。**`strong` 的 `evidenceRefs` 至少要有一条 `implementation` 层引用**，只读到入口最多写 `medium`；`medium` 至少一条源码引用；`weak` 可以不挂引用，用来明确劝退。
- `why` 写证据支撑的判断，`gaps` 写这个方向的短板。方向名不得重复。

**`targets`**（多 JD 对比，可选，最多 4 个）：

每个目标为 `{ id, label, source, verdict?, items[] }`，`source` 为 `"user-provided"` 或 `"role-baseline"`。`items` 使用与主 JD 相同的证据索引、档位规则和 `jd-evidence` 门禁。`verdict` 选填，缺省时按必备项缺口生成结论。当前 `jd` 作为「本次基准」进入对比表。

**`portfolio`**（多项目 portfolio，可选）：

`{ note?, projects[] }`，提供 `portfolio` 时须填写 1–8 个项目。每项为 `{ name, role?, period?, headline, stack?[], bestFor?[], note? }`，项目名须唯一。当前项目作为「本次核对」排在最前，其余项目以汇总信息显示。

**`knowledgeMap`**（八股/知识地图，可选）：

数组，每个主题：

- `topic`：主题名，单行、不重复，如「组合唯一约束与索引」。
- `category`：`"index"`（索引）｜`"transaction"`（事务隔离）｜`"lock"`（锁）｜`"cache"`（缓存）｜`"mq"`（MQ）｜`"concurrency"`｜`"api"`｜`"other"`。**前五类是核心主题**，提供 `knowledgeMap` 时每类都要么有主题、要么在 `gaps` 里出现对应中文名（「索引」「事务隔离」「锁」「缓存」「MQ」），否则 strict 下 `practice` 门禁报错。
- `level`：本项目对该主题的证据深度，前三档按 JD 条目的相同规则推导。项目缺少缓存实现证据时写 `unverified`。
- `evidenceRefs`：源码证据 ID；`unverified` / `not-implemented` 且没有引用时必须写 `note` 说明项目缺什么。
- `projectHook`：单行，这个主题在项目里的落点（没做过就写「本项目没有缓存层」）。
- `points`：1–8 条要点，每条单行。
- `questions`：0–3 道练习题，`{ question, answer, whenUnknown? }`，与主问题同口径。

这份数据用于报告里的「八股/知识地图」区块，其中的问题也会进入 `.drill.html` 练习页。练习卡显示知识题的证据状态，`unverified` 显示为「通用八股 · 未证实」。展开主问题的答案可以查看 `path:startLine` 格式的源码引用。

**`decision`**（决策卡）：

- `action`（必填）：行动建议，回答「所以呢」，比 `conclusion` 更重要。
  - `type`：`"apply"`（现在可以投）/ `"improve"`（先补再投）/ `"switch"`（建议换方向）。
  - `summary`：一句话判断，如「现在可以投，但别把高并发当卖点」。
  - `nextStep`：具体下一步动作，必填。不要写「继续努力」这类无法执行的话。
  - `horizon`（可选）：大概需要多久，如「1 天」「2 周」。
  - **一致性校验**。`apply` 总是要求至少一条 `verified` 或 `partial` 的 `must` 项。`decision.highlights` 可为空。填写亮点时，至少一个亮点必须出现在此类必备项的 `evidenceRefs` 所关联的匹配点里。
- `conclusion`：匹配结论字符串。
- `highlights`：0–3 个主打亮点，每个必须是某个 `matches[].title`，且不得重复。不足 3 个写实际数量，禁止虚构；**项目与岗位完全对不上时可传空数组**，此时报告不生成求职交付物章节，匹配结论与缺口语义由 `conclusion`、`jd.items[]`、`gaps` 承担。
- `pitch`：一句话介绍。
- `suitableRoles`：适合投什么岗。

### matches[] 在 v1 基础上新增

`decision.highlights` 中的匹配点必填 `pitch`、`scripts` 和 `scriptRefs`。其他匹配点可省略这三个字段，`scripts` 与 `scriptRefs` 须同时提供或同时省略。

- `evidence[]` 每项新增 `id`（稳定引用标识，格式 `path:startLine`，由脚本确定性生成，模型无需填写）和 **`layer`（必填）**：`"entry"`（路由注册、导出函数、CLI 命令、事件处理器）、`"implementation"`（关键分支、数据读写、错误处理、DDL）、`"integration"`（启动注册、路由挂载、迁移、环境配置）、`"runtime"`（测试、基准记录、日志、部署配置）。层级决定岗位要求能写到哪一档匹配度，报告会在每条引用后标出层级。
- 同一个 `path:startLine` 可以在多个匹配点复用。证据索引会合并相同记录并保留所有关联匹配点。层级、范围或摘录冲突时会报出两处定义的位置。
- 引用和补强方案中的路径均以 `/` 分隔。每段须非空，禁止 `.`、`..` 与大小写不限的 `.git`、`.project-role-match` 段。CLI 另核对源码文件的真实位置、是否存在及摘录内容。
- `pitch`：一句话介绍（用于决策卡下钻）。
- `scripts`：`{ "1min": "...", "3min": "...", "5min": "..." }` 三个键必填，分时长讲稿。**讲稿正文里的量化数字同样要挂指标**：某档讲稿出现百分比、QPS、次数等量化表述时，该档 `scriptRefs` 必须至少有一条 `candidate.metrics[]` 引用，否则报错。**`5min` 还可以写成对象**：`{ "opening": "...", "implementation": "...", "tradeoffs": "...", "limits": "...", "verification": "..." }`（开场/实现/取舍/边界/验证），至少一段、每段非空，其他键名会报错。分段只影响渲染，`scriptRefs.5min` 仍是一组引用；`trigger` 可落在任意一段。
- `scriptRefs`：对象，键必须恰好为 `1min`、`3min`、`5min`。每个键对应至少含一条引用的字符串数组，可引用源码证据 ID（`path:startLine`）、`candidate.contribution[].id`（`contrib-*`）或 `candidate.metrics[].id`（`metric-*`）。讲稿中出现「我负责」「团队实现」等贡献表述时，该段必须引用至少一条 `contribution`。Markdown 和 HTML 均在讲稿正文后展示「依据」。
- `resumeBullets`：数组，每项（**层标签必须有对应证据，不能只当形容词**）：
  - `text`：纯文本 bullet 正文，直接填写一句项目描述。CLI 将换行和连续空白合并为一个空格。
  - `layer`：`"source"`（源码可证）或 `"user-confirmed"`（用户确认）。`source` 的 `evidenceRefs` 至少要有一条源码引用；`user-confirmed` 至少要有一条 `candidate.contribution[]` 或 `candidate.metrics[]` id。缺了直接报错——「源码可证」不能空口说，「用户确认」不能没有你确认过的那条。
  - `evidenceRefs`：字符串数组，可引用源码证据 ID（`path:startLine`）、`candidate.contribution[].id` 或 `candidate.metrics[].id`。
  - `kind`：`"result"`（成果型）或 `"behavior"`（行为型）。`kind=result` 时 `result` 必填。
  - `result`：可选，填写量化结果。`user-confirmed` 条目的 `text` 或 `result` 出现量化表述时，`metricsRefs` 必须引用已有的 `candidate.metrics[]`。全角数字、大小写混合的 `Qps` 和「三成」等中文比例按同一规则检查。讲稿时长或无单位编号可直接填写。
  - `metricsRefs`：可选字符串数组。
  - `layer=source` 时，`text` 只描述源码行为，量化成果及个人贡献须使用 `user-confirmed`，`result` 须省略。`user-confirmed` 的 `text` 或 `result` 声明个人职责时，`evidenceRefs` 须含 `candidate.contribution[]` 的 ID。`kind=result` 须使用 `user-confirmed`，并在 `metricsRefs` 中引用已有指标。
- `followups`：数组（追问树），每项 `{ "parentIndex": 0, "question": "...", "answer": "...", "whenUnknown": "不会时怎么答" }`，`parentIndex` 落在 `questions` 下标范围内。
  - **支持 2–3 层**：再给 `parentFollowup`（整数，指向同一数组里**更早**的一条追问），这条追问就挂在它下面，承接文案换成上一条追问。层级最多三层（主问题 → 追问 → 追问的追问 → 第三层追问），第四层直接报错；`parentFollowup` 必须小于自身下标，指向自己或后面的条目会报错。子追问继承祖先的 `parentIndex`，所以讲稿打断点、速查卡分组都不用改。渲染时按父子顺序展开并标 `L2`/`L3`，输入数组顺序不必是树顺序。
  - `trigger`（可选）：讲稿里会引出这个追问的原句片段，必须**逐字出现在某一档 `scripts` 中**（校验会核对，不在讲稿里直接报错）。填了之后，报告在讲稿该处标〔追问N〕、在该档讲稿下列出「可能被追问」清单，追问树里也会标出对应打断点。建议取不含 `**`、反引号等格式标记的连续句子，便于精确定位。
- `questions[].whenUnknown`（可选，主打亮点在 strict 下必填）：主问题的「不会时怎么答」。渲染在「面试追问与答题要点」每条答案下方，与追问树同口径。主问题答案先讲本项目源码能证实的行为，再讲通用原理；通用原理须显式标注「通用原理」，报告也会提示这部分不计入项目证据。主打亮点的任一主问题缺这个字段，`practice` 门禁在 strict 下报错、standard 下警告；其他匹配点只警告。

`matches` 的公共字段（`title`/`category`/`requirement`/`finding`/`analysis`/`interview`/`questions`/`evidence`）要求与 v1 相同。v2 里这些字段不是附录：`interview` 与 `questions[].answer` 会和 `analysis` 一起挂在该匹配点首次出现的那条岗位要求下；后续引用同一证据的要求只写「详见 JD-01」。所以主问题答案是必看内容，不是可选装饰——`questions` 少于 3 道在 strict 下会被拦。`gaps` 必填（`matches` 为空时至少 1 条）。

`gaps` 在 v2 渲染时归入「面试时说明即可」一档；`jd.items[]` 里 `unverified` / `not-implemented` 的条目会按 `priority` 自动分到「现在就该补」（必备）和「有余力再补」（加分）。所以**硬缺口要写进 `jd.items[]`**，`gaps` 只放没有对应岗位要求的边界（接入、运行结果、个人职责），同一件事不要两处都写。

### 补强清单

把方案写到对应的 `jd.items[].remediation`。没有对应岗位要求的缺口可在 `gaps` 中写成 `{"text":"待核实事项","remediation":{...}}`。完整版会渲染已填写的方案，同时兼容旧版字符串 `gaps`。`improve` 阶段要求每个非 `verified` 的 JD 条目和每条 `gaps` 都有方案。

| 字段 | 类型 | 要写的内容 |
| --- | --- | --- |
| `files` | 非空字符串数组 | 要改动、新增或用于记录证据的项目相对文件路径 |
| `changes` | 非空字符串数组 | 具体实现、测试用例、压测场景或迁移步骤 |
| `commands` | 非空字符串数组 | 从目标项目根目录运行的验证命令，按执行顺序排列 |
| `metrics` | 非空字符串数组 | 需要实测并记录的指标及口径 |
| `estimate` | 非空单行字符串 | 预计耗时，例如「半天」 |
| `done` | 非空字符串数组 | 可验证的验收条件，例如断言、阈值、需保存的结果 |

数组元素须为非空单行字符串。拟新增文件允许当前不存在。命令、验收阈值和时间均作为计划展示。

简历 bullet 的 `text`、`result`、任一段 `scripts` 正文、`matches[].interview`，以及 `questions[].answer`、`followups[].answer` 包含 `candidate.avoid[].text` 时，输入校验会指出字段路径和命中的原文。比较前会合并连续空白、去除首尾空白并转为小写。上述约束在 standard 和 strict 下均为硬错误。

### 通用岗位画像（无 JD 时）

只有岗位名称时，`jd.source` 填 `"role-baseline"`，`jd.label` 必须标明 AI 生成、非用户 JD。报告会在决策卡和待核实事项里提示补充真实 JD 复核。不得把通用画像条目写成用户公司的实际要求。

现成条目在 [`role-baselines.json`](role-baselines.json)：Java 后端（`java-backend`）、前端（`frontend`）、AI 应用（`ai-app`）、数据分析（`data-analysis`）、测试开发（`qa`），每套 8–12 项、must/plus 分开。用 `baseline --role <id|别名>` 直接取（`--format markdown` 输出可勾选清单），取到条目后**仍要按项目源码逐条补 `level`、`evidenceRefs`、`note`**，不能把通用画像直接当成已核对的结论。

### 最小可运行示例（v2）

下面这份输入配合 `examples/booking/` 可以直接跑通 `--quality strict`，字段是 v2 的下限：1 个匹配点、3 处不同位置的证据（入口 / 实现 / 接入，缺接入就只能写 `partial`）、3 道追问、1 条行为型 bullet、1 条追问、1 段讲稿三档，外加可选的 `project`。从零写报告时先照抄结构，再把 `path`/`startLine`/`excerpt` 换成自己项目里**真实读到**的内容（`excerpt` 逐行匹配、保留缩进），最后用 `check` 验证。

```json
{
  "schemaVersion": "2",
  "role": "后端开发",
  "basis": "按岗位要求逐条核对预约模块源码。",
  "scope": "预约接口入口、数据库约束与应用挂载。",
  "jd": {
    "source": "user-provided",
    "label": "目标公司 JD",
    "items": [
      { "id": "JD-01", "text": "熟悉数据库唯一约束与并发写入", "priority": "must",
        "level": "verified", "evidenceRefs": ["schema.sql:5", "server.mjs:8"] }
    ]
  },
  "candidate": { "level": "campus", "contribution": [], "metrics": [], "avoid": [] },
  "project": {
    "name": "预约样例",
    "role": "后端开发",
    "stack": ["Node.js", "PostgreSQL"]
  },
  "decision": {
    "action": {
      "type": "apply",
      "summary": "现在可以投后端岗，主打数据库约束这条真证据。",
      "nextStep": "面试时说清唯一约束如何兜住并发重复写入；被问到压测就如实说明未做。"
    },
    "conclusion": "核心要求有源码证据，可投后端岗。",
    "highlights": ["防止重复预约"],
    "pitch": "用数据库唯一约束保证预约一致性的后端项目。",
    "suitableRoles": "后端开发"
  },
  "matches": [
    {
      "title": "防止重复预约",
      "category": "数据库与数据一致性",
      "requirement": "JD-01 数据库唯一约束与并发写入",
      "finding": "预约接口写入时由组合唯一约束拦截重复记录。",
      "analysis": {
        "flow": "POST /bookings 写入用户和时段，数据库按组合唯一约束判重。",
        "tradeoffs": "把并发正确性交给数据库，而不是先查后插。",
        "limits": "只覆盖同一用户同一时段，不能限制时段被别人占用。"
      },
      "interview": "讲清先查后插在并发下失效、唯一约束如何兜底。",
      "questions": [
        { "question": "为什么不先查询再插入？", "answer": "查询与写入之间可能被其他请求插入，唯一约束才能在并发下保证结果。", "whenUnknown": "记不清并发细节时，就说清「先查后插拦不住重复，所以约束放在数据库层」。" },
        { "question": "唯一约束覆盖哪些列？", "answer": "用户与时段的组合，而不是时段单独唯一。" },
        { "question": "如何验证重复请求？", "answer": "并发提交相同用户和时段，断言最终只有一行。" }
      ],
      "evidence": [
        { "path": "bookings.mjs", "startLine": 2, "layer": "entry", "excerpt": "  router.post(\"/bookings\", async (request, response) => {" },
        { "path": "schema.sql", "startLine": 5, "layer": "implementation", "excerpt": "  UNIQUE (user_id, slot_id)" },
        { "path": "server.mjs", "startLine": 8, "layer": "integration", "excerpt": "  registerBookings(router, db);\n  app.use(\"/api\", router);" }
      ],
      "pitch": "组合唯一约束解决重复预约。",
      "scripts": {
        "1min": "预约接口写入时用组合唯一约束判重，重复请求只会留下一行。",
        "3min": "从 POST /bookings 的写入路径讲起，说明唯一约束在数据库层拦截重复预约，并解释先查后插在并发下的失效场景。",
        "5min": "在前述基础上补充错误分支与边界：只覆盖同一用户同一时段，跨时段冲突需要额外设计。"
      },
      "scriptRefs": {
        "1min": ["schema.sql:5"],
        "3min": ["bookings.mjs:2", "schema.sql:5"],
        "5min": ["bookings.mjs:2", "schema.sql:5"]
      },
      "resumeBullets": [
        { "text": "用组合唯一约束防止重复预约，避免并发下的重复写入。", "layer": "source", "kind": "behavior", "evidenceRefs": ["schema.sql:5"] }
      ],
      "followups": [
        { "parentIndex": 0, "question": "分库分表后唯一约束还成立吗？", "answer": "需要让同一用户的时段落在同一分片，否则约束失效。", "whenUnknown": "如实说明未做分片，不展开。" }
      ]
    }
  ],
  "gaps": ["并发压测未执行，重复请求的实际行为未运行验证。"]
}
```

## schemaVersion 3（项目学习包）

`schemaVersion: "3"`（也可用数字 `3`）默认进入 `study`。学习包按项目出一份；复制这份输入并补投递字段后，可显式选 `--stage full` 按岗位生成作战包。`study` 和 `full` 均要求完整学习块。`card`、`brief`、`improve` 复用 v2 的阶段校验与渲染，跳过学习块。无真实 JD 时仍填写 `jd`，用 `role-baseline` 并注明来源。

~~~sh
node project-role-match/bin/project-role-match.mjs --init --stage study --output report.json
node project-role-match/bin/project-role-match.mjs write --root examples/booking --input examples/booking-study-report.json --stage study --quality strict
~~~

模板用 TODO 指出需填写的内容。填写后用 `check --stage study --quality strict` 核对，示例可直接运行。编辑器使用 `#/$defs/study` 检查输入形状，路径、摘录、引用关系、证据与门禁由 CLI 检查。

### 字段

| 字段 | 内容与校验 |
|---|---|
| `projectProfile.summary/kind/stack` | 单段摘要、项目类型与 1–12 项技术；摘要最多 600 个 Unicode 码点，strict 至少 80 个 |
| `projectProfile.modules[]` | `id` 为唯一 `M*`，填写 `name`、`responsibility`、`core`、连续 `readOrder`、1–8 条存在的 `paths`；可选 `entry` 为真实 `path:startLine`；strict 要求 3–12 个模块 |
| `projectProfile.flows[]` | `id` 为唯一 `F*`，填写 `name`、`steps[]{text,ref?}`、`observable`、1–4 条 `breaksIf`；strict 要求 2–5 条链路、每条 3–10 步 |
| `projectProfile.ignore[]` / `shortfalls[]` | `{paths,reason}` 说明跳过的文件或目录，`{text,impact}` 说明短板及面试影响；strict 每组至少 1 条 |
| `projectProfile.verdict` | 固定顺序的 `rubric[{id,met,evidenceRefs?,note?}]`、`tier`、`why`、`bestAngle`、`weakestAngle`；后两个字段各至少 12 个码点 |
| `readingRoute[]` | 唯一 `R*` ID、连续 `order`、`title`、1–6 个存在的普通文件 `files`、1–8 个逐一命中的 `symbols`、`goal`、`lookFor`、`checkpoint`、`minutes`（5–180）、`highlightRefs`、可选 `evidenceRefs` |
| `exercises[]` | 唯一 `EX*` ID、`title`、`level`（L1–L4）、1–3 条 `linkedHighlights`、无环 `dependsOn`、2–8 步 `steps`、可选 `files`、1–6 条 `commands`、1–5 条 `acceptance`、`deliverable` 项目相对路径、`minutes`（15–480）、可选 `risk` |
| `studyPlan` | `totalDays`（3–14）、`hoursPerDay`、连续 `days[]{day,theme,items,deliverable,hours}`、1–3 个 `milestones[]{at,canNow}`（日期写成 `day 3`） |
| `matches[].analysis` / `ownership` | 主打亮点必填 `alternatives` 与 1–4 条 `failureModes`，另填 `ownership{current,target,claimable,blockedBy?}`，目标层级须不低于当前层级。其他匹配点可提供这些扩展 |
| `knowledgeMap[]` | 自由单行 `track` 取代固定分类；保留 v2 的 `topic/level/projectHook/points/evidenceRefs/questions/note`，可选 `readThis` 引用已有 `R*` |
| `roleFit.roles[]` | 至少两个方向，继续使用 v2 的证据规则；`strong` 须挂实现层引用 |

`readingRoute[].symbols` 按大小写敏感子串校验，每个符号至少命中本阅读站的一个文件。模块路径和跳过清单可使用目录。连字符等证据标识应以实际源码为准，所有证据 ID 使用 `path:startLine` 并指向在 `matches[].evidence[]` 中核实过的引用。练习依赖和计划内容引用现有的 `R*`、`EX*`；阅读和练习引用的亮点使用 `matches[].title`。练习产出允许指向尚未建立的文件。

### 八项判档

顺序为 `core-mechanism`、`failure-handling`、`tests`、`measurable`、`structure`、`operability`、`docs`、`real-data`，依次核对核心机制、失败处理、自动化测试、可复跑测量、结构、可运维性、文档、真实数据。`met=true` 需要已核实的源码证据 ID，`met=false` 要写 `note`。脚本按命中数量计算可讲深度（A 为 6–8 项，B 为 4–5 项，C 为 2–3 项，D 为 0–1 项）。`tier` 须与计算值一致，`why` 说明扣分项，`bestAngle` 给出可从源码展开的角度。

### 填写与校验对照

| 错误位置 | 修法 |
|---|---|
| `projectProfile.modules[0].paths[0]` | 核实根目录和真实路径，使用 `/` 分隔 |
| `readingRoute[0].symbols[0]` | 在本站文件中查找符号原文，或改用确实包含该符号的普通文件 |
| `projectProfile.verdict.tier` | 按报错给出的计算档次修正，只有拿到对应证据才调整 `met` |
| `studyPlan.days[].items` | 把报错点名的站点或练习安排进某一天 |
| `matches[0].ownership.target` | 为同一亮点补一项达到目标层级的练习，或把目标调到现有练习可支撑的层级 |
| `knowledgeMap[0].track` | 填写一个适合本项目的主题方向，按需参考 [建议 track](study-tracks.json) |

## 质量门禁

`--quality standard`（默认）把结构问题作为警告；`--quality strict` 在写入前阻止以下问题：

- 知识点缺少 `category`，或缺少 `analysis` 中的 `flow`、`tradeoffs`、`limits`
- 每个知识点少于 3 道面试追问（超过 5 道只提示，不阻止）
- 分类覆盖不足：未声明 `coverage` 时至少覆盖 `min(3, 知识点数)` 个领域；声明后每个领域必须有对应知识点或写入 `gaps`

标题重复在两种模式下都会拒绝。schemaVersion 2 的字段级校验在引用核对之后、门禁之前独立进行，不进 `quality`、不进回执。引用校验或门禁失败时返回非零退出码，不写文件。

schemaVersion 2 按报告阶段启用额外门禁。

- `jd-evidence` 覆盖主 JD 与所有目标 JD。前三档与实际引用层级不符时，前置校验直接报错。`unverified` 和 `not-implemented` 须有至少一条源码引用或非空的 `note`。两者均缺失时，standard 记录警告，strict 拒绝写入。目标 JD 的问题带 `targets[i].items[j]` 路径。回执中的 `checked` 和 `total` 均包含主 JD 和目标 JD。
- `deliverables` 只检查 `decision.highlights` 中的主打亮点。每条亮点须有至少 2 处不同位置的源码引用，按 `path:startLine` 去重。证据不足时 standard 给警告，strict 报错。缺少简历 bullet 或追问树时，standard 给警告、strict 报错。`checked` 只统计证据数量达标的亮点，`total` 是主打亮点总数。
- `resume` 在有主打亮点的完整版启用。长度建议 20–80 字，按 Unicode 码点计数，空白不计。超出范围或以「负责」「参与」「使用」开头时提示改写。关键词匹配忽略大小写、全半角和连续空白，英语词按词边界匹配。只统计复制块中的 bullet 正文，元数据、核查版和非主打亮点的 bullet 不计。已证实或部分证实的必备项缺词时，standard 提示、strict 拦截。未配置关键词或缺少项目证据的未覆盖项在两种模式下均提示。
- `practice` 在完整版启用，管练面试的四件事：主打亮点的主问题缺 `whenUnknown`（strict 报错，其他匹配点只警告）；`knowledgeMap` 缺索引/事务隔离/锁/缓存/MQ 任一类且没在 `gaps` 写明（strict 报错）；追问树只有一层、讲稿预计时长超出目标 20%、完全没填 `knowledgeMap`（只警告）。`checked` 是有兜底说法的主问题数，`total` 是主问题总数；另附 `whenUnknown`、`followupDepth`、`knowledge` 三个明细。

v3 学习包和完整版增加三道门禁，按 `standard` 警告、`strict` 拦截处理。路径、符号、字段类型和引用等契约错误在两种模式下都直接报错。

- `learnability` 检查档案下限、阅读站数与 90 分钟阅读总量、每条主打亮点的站点和练习覆盖、L1 与 L2+、目标掌握层级、计划全覆盖与总工时偏差 ≤30%，以及知识主题覆盖。阅读站数下限为 `max(4, min(20, modules.length, highlights.length × 2))`，练习下限为 `max(2, highlights.length)`。
- `study-depth` 检查摘要至少 80 字、判档理由至少 60 字；主打亮点四项分析各至少 40 字、两种失败模式；每站目标至少 20 字、两条观察点、一条自测；每练习三步、至少一条命令和两条验收。占位符在两种模式下均报错；规范化后的长句出现超过两次只给提示。
- `knowledge` 要求至少六个主题、三个 track，`verified/partial` 有源码证据，`unverified/not-implemented` 有说明；每个主题要有 `readThis` 或 `note`。v3 完整版的 `practice` 保留主问题退路、追问层数和讲稿时长检查。

## 输出

`check` 校验输入与源码，`write` 校验通过后保存同名 Markdown、独立 HTML 和门禁回执。完整版包含可练问题时会生成同名 `.drill.html` 练习页。用生成的文件名打开报告时，HTML 里的练习入口会指向同目录、同序号的练习页。成功时标准输出为 JSON，含 `ok`、`matches`、`citations`、`quality`；写入时另含 `path`（Markdown）、`htmlPath`、`receiptPath`，有练习页时加 `drillPath` 与 `drillItems`，v2 和 v3 的非学习包阶段另含 `inputPath`（原始输入）。`quality` 含 `profile`、`ok`、`gates`、`errors`、`warnings`。失败时返回非零退出码并输出原因。`schemaVersion` 不出现在 stdout 与回执中。

**`check --format markdown`** 直接输出报告正文（与 `.md` 同源），供纯聊天交付使用，避免 Agent 自己重渲染后与校验结果不一致；`--format json` 是默认值，只允许 `json`/`markdown`，`write` 不接受 `markdown`。

**`--include-excerpts`**（check/write 均可）让每条证据引用附带 1–3 行已逐行核对过的源码摘录：Markdown 用 `~~~` 围栏，HTML 用可折叠的 `<details>`。默认关闭；打开后报告会内嵌源码，对外分享前先确认没有凭据或敏感代码。

`check` 和 `write` 加 `--json-errors` 时，stderr 在失败时输出一行 JSON，参数解析失败也使用这个格式。字段校验错误示例为 `{"ok":false,"code":"V2_INPUT","field":"matches[0].pitch","message":"..."}`。没有具体字段时 `field` 为 `null`。`code` 保留已有的错误码，例如 `ERR_PARSE_ARGS_UNKNOWN_OPTION`，其余错误使用 `ERROR`。省略该选项时，stderr 输出人类可读文本和中文指引。

### 两次报告对比（`compare`）

```sh
node "<Skill目录>/bin/project-role-match.mjs" compare \
  --root "<项目根目录>" --before "<旧回执>" --after "<新回执>" [--format json|markdown]
```

读两份 `write` 产生的回执，逐条比较岗位要求的层级变化（提升/下降/新增/移除）、必备与加分项的覆盖数、亮点增减、证据量与「仍未解决」。输出写到 `.project-role-match/`，文件名带 `-compare` 后缀；只产出 `.md` 与 `.html`，不写回执——它是派生视图，不是新的分析结论。`--format markdown` 直接打印正文，便于聊天交付。

`compare` 先核对两份回执的 JD 来源和标签。两份回执均填写岗位名称时，岗位也须一致，通用岗位画像始终要求两份回执都有岗位名称。只有同一 JD 中编号和要求文本均相符的条目才计算升降级。复用编号但改了要求文本时，旧要求显示为「移除」，新要求显示为「新增」。Markdown 和 HTML 均汇总必备项、加分项各自的有证据条数与总数，正文用「上次」「这次」及 JD 标签或岗位名称标识两份报告。

回执提供的 `summary.citations` 和 `summary.matches` 须为非负安全整数。缺省时按 `0` 处理，提供无效值时在写入对比产物前报错。

对比依赖回执里的 `jd.items`：**旧版回执没有这一块，会直接报错**，重新跑一次报告再比。对比不重读源码，源码是否仍然对得上用 `verify --check-sources`。

### 分阶段交付（`--stage`）

`--stage card` 只输出决策卡版：决策卡、岗位要求逐条对照、待核实，**不渲染下钻**（项目做法/分析/面试讲法/主问题都不出现），一屏能看完；也**不要求** `scripts`/`scriptRefs`/`resumeBullets`/`followups`，门禁跳过 `deliverables`（共五道）。此时 `decision.highlights` 仍需 `pitch`（一句话亮点），否则决策卡只有标题。产物文件名带 `-card` 后缀，回执记录 `"stage": "card"`。

`--stage brief` 输出一页面试速查卡：项目名/角色/技术栈一行（取自 `project`，未填则不显示）、行动建议、每个亮点一句话与最多两条来自不同文件的证据、该亮点的**主问题与答法**（`questions[]`，含 `whenUnknown` 的「不会时怎么答」，与完整版同口径）、最多两个可能被追问的问题、「答不上来时」的说法（取自 `followups[].whenUnknown`）、**不要主动展开**（`avoid`）与**被问到要如实说明**（`gaps`）分列、通用画像时的岗位基准警示。文件名带 `-brief`，门禁同样跳过 `deliverables`；`followups` 缺失时只是不显示追问区块，不报错，主问题照常输出。

速查卡的 Markdown 和 HTML 都显示证据路径、起始行号和层级。选取顺序为实现、接入、运行、入口，同层按输入顺序选取。

`--stage improve` 输出专门的补强清单，按必备要求、加分要求、其他待核实事项排序。支持 `check --format markdown`，`write` 产物带 `-improve` 后缀。输入保留 `role`、`basis`、`scope`、`jd`、`matches`、`gaps`；匹配点只需 `title` 和 `evidence`。`candidate`、`decision` 和面试交付物可以省略。此阶段校验引用、匹配点标题唯一性、JD 证据和补强字段。

`--stage study` 要求 v3，产出按项目名命名的 `YYYY-MM-DD-项目名-学习包.md`、`.html`、`.receipt.json`。岗位下钻和知识地图照常显示；学习包阶段跳过简历、讲稿、追问树和独立练习页。

`--stage full` 按岗位名生成完整作战包，是 v1/v2 默认阶段。v3 需要显式指定 `full`，在学习包章节后追加简历和讲稿。v1 只允许 `full`，v2 支持除 `study` 外的四个阶段。

### 回执

回执文件为 `<报告名>.receipt.json`，与报告使用同一序号。主要内容：

- `schema`、`tool`、`generatedAt`、`ok`
- `role`、`basis`、`scope`、`revision`、`declaredCoverage`
- `summary`：`matches`、`citations`、`questions`、`categories`、`gaps`
- `jd`（v2）：`source`、`label` 与逐条 `{ id, text, priority, level }`。**这是 `compare` 的输入**：只记结论不记源码，所以对比不需要重读仓库。
- `coverage`（v2）：必备/加分项的已证实、部分证实、未证实、未实现计数。
- `highlights`（v2）：主打亮点标题；`project`（v2）：项目名/角色/时间。
- `quality` 含 `profile`、`ok`、`gates`、`errors`、`warnings`。v1 的 `gates` 依次为 `citations`、`structure`、`questions`、`coverage`。v2 按阶段启用上文列出的门禁。每项含 `status`（`pass`/`warn`/`fail`）、自己的计数和 `issues`。
- `artifacts`：Markdown、HTML、（完整版）drill 页与 `.input.json` 的 `path`（项目根目录相对路径）、`sha256`、`bytes`。v1 只记前两项。
- `git`（v2，能检测到时）：`head`（短提交号）与 `dirty`（未提交改动数）。分析时的代码基线，配合 `sources[]` 判断报告是否过期。

`write` 在报告目录内创建 `.pending-<报告名>/` 独占序号，写完并关闭全部暂存文件后，再用硬链接逐个发布到正式路径，最后发布回执。这样每个正式文件在出现时已写完，回执出现时整组文件已发布。`compare` 用同一机制，Markdown 先发布，HTML 最后发布。输出所在文件系统须支持同卷硬链接。

进程中断后，`list` 会显示保留的暂存目录。再次运行原命令会另选序号。确认原进程已退出后，可核查旧序号的结果。若正式回执存在并通过 `verify`，可保留正式文件并清理该序号的暂存目录。若回执缺失，只清理确认与暂存文件为同一硬链接的正式产物和暂存目录。对比报告以正式 Markdown 和 HTML 都存在且对应暂存文件为准。若 CLI 报告清理失败，错误会包含原始失败和未清理的路径。

v3 回执记录 `stage`。学习包和 v3 完整版额外记录 `study` 摘要，含 `tier`、`modules`、`flows`、`readingStops`、`readingMinutes`、`exercises`、`planDays` 和 `knowledgeTopics`。`list --format markdown` 显示档次和阅读站点。`verify --check-sources` 继续核对回执记录的证据摘录。

### 校验回执

`verify --root <项目根目录> --receipt <回执路径|->` 读取回执，重新计算 Markdown 和 HTML 的 SHA-256 与字节数，并检查回执 schema、产物是否缺失及路径边界。成功时输出每个产物的 `status: "match"`、预期/实际哈希和字节数；文件缺失、被修改、路径越界或 schema 不匹配时返回非零退出码并列出原因。`--receipt -` 从标准输入读取回执。

追加 `--check-sources` 会按回执里的 `sources[]` 重算每条引用的摘录哈希，输出 `sources: { ok, checked, stale[] }`。初检和复验均要求引用指向项目中的普通文件。`stale` 的 `status` 可为 `mismatch`（行错位或内容改变）、`missing`（文件已丢失）、`not-file`（例如路径变成目录）、`unreadable`（读取失败）、`outside`（真实路径越出项目或进入 `.git`、`.project-role-match`）、`invalid-path` 或 `invalid-lines`（回执中的引用异常）。普通复验发现失效引用时，`sources.ok` 为 `false`，整体 `ok` 仍为 `true`。v1 回执没有 `sources`，返回 `checked: 0` 和说明。

**`--fail-on-stale`**（隐含 `--check-sources`）把源码变更变成失败：有任一失效引用时输出 `ok: false`、列出失效的 `path:startLine`、以退出码 1 结束，stderr 给出「重新生成报告」的提示。适合投递前或 CI 里当最后一道闸。`.input.json` 被删或改动同样会让 `verify` 失败。

所有产物的相对路径均须以 `.project-role-match/` 开头，解析后的文件也须位于该目录下。

### 列出历史报告（`list`）

`list --root <项目根目录> [--format json|markdown]` 按生成时间倒序列出 `.project-role-match/` 下的回执。JSON 中的 `artifactStatus` 分别记录 `markdown`、`drill`、`input` 的状态。`present` 表示确认存在，`missing` 表示回执记录了文件但文件已丢失，`not-generated` 表示该次未记录对应产物。其他状态为 `invalid-path`、`outside`、`not-file` 和 `unreadable`。现有路径字段只在 `present` 时返回路径，其余情况返回空字符串。Markdown 表格显示相同状态的中文标签。

JSON 的 `pending` 和 Markdown 的暂存目录清单会列出正在写入或需要检查的目录。`list` 只读取回执并检查文件状态。用 `verify` 核对产物内容，用 `verify --check-sources` 复核引用。

## 常见报错对照

CLI 的报错主体是英文（便于跨语言环境检索），下表给出中文含义与修法。字段细节以上文各节为准。

| 报错片段 | 中文含义 | 修法 |
|---|---|---|
| `must be a non-empty string` | 字段为空或不是字符串 | 填非空文本；标 `single-line` 的字段不能含换行 |
| `must be an array with at least N item(s)` | 数组条目不足 | 补齐条目，如每处证据至少 1 条 |
| `is not any matches[].title` | `highlights` 写了不存在的标题 | 改成 `matches` 里已有的 `title`，逐字一致（含空格） |
| `duplicates` | 标题或 id 重复 | 换成唯一值 |
| `Source file does not exist` | 引用的源码路径不存在 | 用项目根目录相对路径、`/` 分隔，并确认文件真实存在 |
| `Source excerpt does not match` | 摘录与源码不一致 | 回到源码按原样复制（保留缩进），不要为了迁就结论改摘录 |
| `Invalid project-relative source path` | 路径非法 | 去掉盘符与反斜杠，禁止 `..`，改成 `src/app.ts` 形式 |
| `references unknown id` | 引用了不存在的证据 id | id 由脚本按 `path:startLine` 生成，只能引用已出现在 `evidence[]` 里的位置 |
| `requires at least one source evidence` | `verified`/`partial` 却没有源码证据 | 补 `evidenceRefs`，或把 `level` 降为 `unverified` 并写 `note` |
| `contain no "implementation" layer citation` | 只引入口行就写「已证实/部分证实」 | 把处理器、SQL、DDL 等关键行为行加成 `layer: "implementation"`，或降级为 `unverified` |
| `cites no "integration" or "runtime" evidence` | 有实现但没证明接进去或跑过 | 补启动注册/路由挂载/迁移（`integration`）或测试/基准（`runtime`），或改成 `partial` |
| `evidence[i].layer must be one of` | 漏写或写错证据层级 | 每条 `evidence[]` 必填 `layer`：`entry`/`implementation`/`integration`/`runtime` |
| `project.name must be a non-empty` | 给了 `project` 却没有项目名 | 补 `project.name`，或整块删掉 |
| `has no resume bullet` / `has no followup tree` | 主打亮点缺交付物 | 补 `resumeBullets`/`followups`；strict 下阻断，standard 仅警告 |
| `must not be hand-set` | 手填了 `status` | 只填 `level`，`status` 由脚本按映射表回填 |
| `first-person contributor claim` | `source` 层出现第一人称贡献表述（我/本人/我们/团队 + 参与、设计、实现、优化、完成、维护、协助等） | 改第三人称，或移到 `user-confirmed` 并补 `contribution` |
| `layer is "source" but evidenceRefs contains no source citation` | 标了「源码可证」却没有源码引用 | 补 `file:line`，或把标签改成 `user-confirmed` 并挂确认条目 |
| `layer is "user-confirmed" but evidenceRefs contains no candidate.contribution` | 标了「用户确认」却没有确认过的条目 | 挂 `contrib-*` / `metric-*`，或降级为 `source` |
| `contains a quantified claim but metricsRefs is empty` | 正文或 result 里写了数字却没来源 | 把数字挪进 `candidate.metrics[]` 并挂 id，或改成定性描述 |
| `mentions a quantified result but ... contains no metric reference` | 讲稿报了数字，`scriptRefs` 里没有指标 | 给该档补 `metric-*`，或删掉数字 |
| `none of decision.highlights ... is backed by a verified or partial must-have` | 建议「现在投」，但亮点只挂在加分项上 | 把亮点挂到已证实/部分证实的必备项，或改成 `improve` |
| `metricsRefs is empty` | 成果型 bullet 没有量化来源 | 补 `metricsRefs` 指向 `candidate.metrics[]`，或改 `kind=behavior` |
| `contains excluded candidate.avoid text` | 命中了“不想讲”的内容 | 删掉该表述，或调整 `candidate.avoid` |
| `parentFollowup must reference an earlier followup index` | 子追问指向了自己或后面的条目 | 改成更早的下标（0 起），顺序按「父在前、子在后」排 |
| `nests 4 levels deep` | 追问树超过三层 | 把第四层并进第三层的答案里，树最多三层 |
| `knowledgeMap[i].note is required when level is "unverified"` | 没证据的主题也没写缺口 | 补 `note`（如「本项目未使用缓存」）或补源码引用 |
| `knowledgeMap[i].category must be one of` | 分类拼错 | 只能是 index/transaction/lock/cache/mq/concurrency/api/other |
| `fit is "strong" but evidenceRefs contain no "implementation" layer citation` | 「强」方向只有入口证据 | 补处理器/DDL 等实现层引用，或降为 `medium` |
| `carries no jd.items`（compare） | 旧回执没有逐条结论 | 用当前版本重跑一次报告，再对比新旧回执 |
| `Quality gate failed (strict)` | 质量门禁未通过 | 按下方逐条 `- ` 提示定位；只想先出稿可用 `--quality standard` |
| `ERR_MODULE_NOT_FOUND` | 安装不完整，`bin/` 少了模块 | 重新复制整个 `project-role-match/` 目录，不要只挑文件 |
