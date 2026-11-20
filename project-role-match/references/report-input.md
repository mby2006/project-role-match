# 报告输入格式

传入一个 UTF-8 JSON 对象。`--input` 接受文件路径，`--input -` 从标准输入读取。

输入用顶层 `schemaVersion` 区分两代格式：

- `"1"`（缺省，不写该字段即视为 1）：旧版源码匹配报告，输出「岗位匹配总览 → 知识点详解 → 待核实」。只为兼容历史输入保留，标注 deprecated。
- `"2"`：证据化面试作战包，输出「决策卡 → 岗位要求逐条对照 → 求职交付物 → 待核实」。**新报告一律使用 2**。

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
- `coverage` 可省略，声明本次应覆盖的技术领域。声明后 strict 要求每个领域出现在某条匹配的 `category`，或写入 `gaps` 并包含该领域名称。
- `path` 用项目根目录相对路径、`/` 分隔；`startLine` 从 1 开始；`excerpt` 为连续完整源码行，保留缩进，可用 `\n` 表示多行。CLI 统一换行后逐行比较。
- `finding` 和 `interview` 保持在证据能支持的范围。

## schemaVersion 2（推荐，证据化作战包）

在顶层写 `"schemaVersion": "2"`，并**补全下列必填字段**。校验在进入质量门禁之前完成：字段缺失、引用对不上、匹配度与证据层级矛盾、量化数字无来源，都会直接报错、非零退出、不写文件。

### 顶层新增字段

| 字段 | 类型 | 必填 | 说明 |
|---|---|---|---|
| `schemaVersion` | `"2"` | 是 | 显式声明，不靠字段推断 |
| `jd` | 对象 | 是 | 岗位要求清单，见下 |
| `candidate` | 对象 | 是 | 求职者上下文，三项必填但值可为空数组 |
| `decision` | 对象 | 是 | 决策卡数据源，见下 |

**`jd`**（岗位基准）：

- `source`：`"user-provided"`（用户给了 JD 原文）或 `"role-baseline"`（只有岗位名称，AI 生成的通用岗位画像）。**`role-baseline` 时 `label` 必须写明这是 AI 生成的通用基准、非用户提供的 JD。**
- `label`：字符串，展示在报告上的来源标签，如「目标公司 JD」或「Java 后端通用岗位画像（AI 生成，待用户核对）」。
- `items`：数组，至少 1 条，每条：
  - `id`：唯一标识，如 `JD-01`。
  - `text`：要求原文，单行。
  - `priority`：`"must"`（必备）或 `"plus"`（加分）。
  - `level`：`"verified"`｜`"partial"`｜`"unverified"`｜`"not-implemented"` —— 证据覆盖层级，由模型依据源码判定。**模型不填 `status`；脚本按下方映射表回填 `status`。** 若输入自带 `status` 且与映射结果不一致，报错。
  - `evidenceRefs`：字符串数组，指向 `matches[].evidence[].id`，可为空。
  - `note`：可选说明。

映射表（固定常量，脚本执行）：`verified→已证实`、`partial→部分证实`、`unverified→未证实`、`not-implemented→明确未实现`。`unverified` 与 `not-implemented` 的条目会被脚本并入 `gaps`。

**`candidate`**（三项字段必须存在，值可为空数组；空值触发降级）：

- `level`：`"campus"`｜`"experienced"`｜`"unknown"`。
- `contribution`：数组，用户口述经转录并确认的个人贡献。每项 `{ "id": "contrib-1", "text": "我编写了唯一约束迁移脚本", "quote": "原话", "source": "chat"|"uploaded-doc" }`。`source` 为 `chat` 时须带 `quote`。
- `metrics`：数组，量化事实。每项 `{ "id": "metric-1", "label": "QPS", "value": "1200", "source": "自报"|"<可定位记录>", "measurement": "场景/口径/基准" }`。`source` 与 `measurement` 必填。
- `avoid`：数组，不想讲的内容。每项 `{ "id": "avoid-1", "text": "未上线的支付模块" }`。`avoid` 只作裁剪约束，不作事实来源。
- `rounds`：可选字符串数组，面试轮次，用于分组追问，如 `["一面·技术", "二面·项目深挖"]`。

**`decision`**（决策卡）：

- `conclusion`：匹配结论字符串。
- `highlights`：1–3 个主打亮点，每个必须是某个 `matches[].title`。不足 3 个写实际数量，禁止虚构。
- `pitch`：一句话介绍。
- `suitableRoles`：适合投什么岗。

### matches[] 在 v1 基础上新增

- `evidence[]` 每项新增 `id`（稳定引用标识，格式 `path:startLine`，由脚本确定性生成，模型无需填写）。
- `pitch`：一句话介绍（用于决策卡下钻）。
- `scripts`：`{ "1min": "...", "3min": "...", "5min": "..." }` 三个键必填，分时长讲稿。
- `resumeBullets`：数组，每项：
  - `text`：bullet 正文。
  - `layer`：`"source"`（源码可证）或 `"user-confirmed"`（用户确认）。
  - `evidenceRefs`：字符串数组，指向 `evidence[].id` 或 `contribution[].id` / `metrics[].id`。
  - `kind`：`"result"`（成果型）或 `"behavior"`（行为型）。`kind=result` 时 `result` 必填。
  - `result`：可选，量化结果文本；出现量化数字时必须在此，并配 `metricsRefs` 指向 `candidate.metrics[]` 条目 id。
  - `metricsRefs`：可选字符串数组。
  - 硬约束：`layer=source` 的 `text` 不得含「我/本人/团队」主语、不得含量化结果；`layer=user-confirmed` 的量化数字必须回指 `metricsRefs` 且条目存在；`kind=result` 但无 `metricsRefs` 时报「数据由用户自报，面试前请准备口径说明」提示。
- `followups`：数组（追问树），每项 `{ "parentIndex": 0, "question": "...", "answer": "...", "whenUnknown": "不会时怎么答" }`，`parentIndex` 落在 `questions` 下标范围内。

`matches` 的公共字段（`title`/`category`/`requirement`/`finding`/`analysis`/`interview`/`questions`/`evidence`）要求与 v1 相同。`gaps` 必填（`matches` 为空时至少 1 条）。

### 通用岗位画像（无 JD 时）

只有岗位名称时，`jd.source` 填 `"role-baseline"`，`jd.label` 必须标明 AI 生成、非用户 JD。报告会在决策卡和待核实事项里提示补充真实 JD 复核。不得把通用画像条目写成用户公司的实际要求。

## 质量门禁

`--quality standard`（默认）把结构问题作为警告；`--quality strict` 在写入前阻止以下问题：

- 知识点缺少 `category`，或缺少 `analysis` 中的 `flow`、`tradeoffs`、`limits`
- 每个知识点少于 3 道面试追问（超过 5 道只提示，不阻止）
- 分类覆盖不足：未声明 `coverage` 时至少覆盖 `min(3, 知识点数)` 个领域；声明后每个领域必须有对应知识点或写入 `gaps`

标题重复在两种模式下都会拒绝。schemaVersion 2 的字段级校验在门禁之前独立进行，不进 `quality`、不进回执。引用校验或门禁失败时返回非零退出码，不写文件。

## 输出

`check` 校验输入与源码，`write` 校验通过后保存同名 Markdown、独立 HTML 和门禁回执。成功时标准输出为 JSON，含 `ok`、`matches`、`citations`、`quality`；写入时另含 `path`（Markdown）、`htmlPath`、`receiptPath`。`quality` 含 `profile`、`ok`、`gates`、`errors`、`warnings`。失败时返回非零退出码并输出原因。`schemaVersion` 不出现在 stdout 与回执中。

### 回执

回执文件为 `<报告名>.receipt.json`，与报告使用同一序号。主要内容：

- `schema`、`tool`、`generatedAt`、`ok`
- `role`、`basis`、`scope`、`revision`、`declaredCoverage`
- `summary`：`matches`、`citations`、`questions`、`categories`、`gaps`
- `quality`：`profile`、`ok`、`gates`、`errors`、`warnings`；`gates` 依次为 `citations`、`structure`、`questions`、`coverage`，每项含 `status`（`pass`/`warn`/`fail`）、自己的计数和 `issues`
- `artifacts`：Markdown 和 HTML 的 `path`（项目根目录相对路径）、`sha256`、`bytes`

回执只在 `write` 成功时写入；`check` 不写文件但返回同样的 `quality` 对象。

### 校验回执

`verify --root <项目根目录> --receipt <回执路径|->` 读取回执，重新计算 Markdown 和 HTML 的 SHA-256 与字节数，并检查回执 schema、产物是否缺失及路径边界。成功时输出每个产物的 `status: "match"`、预期/实际哈希和字节数；文件缺失、被修改、路径越界或 schema 不匹配时返回非零退出码并列出原因。`--receipt -` 从标准输入读取回执。
