# Node.js 后端开发（校招） · 面试作战包

**项目**　acadeME（缅因大学计算机科学毕业设计）　**版本**　git 745c6ad

**目录**　[30 秒决策卡](#30-秒决策卡) · [岗位基准](#岗位基准与检查范围) · [逐条对照](#岗位要求逐条对照) · [证据下钻](#岗位要求下钻) · [求职交付物](#求职交付物) · [待核实](#待核实事项) · [补强清单](#补强清单)

## 30 秒决策卡

**行动建议**　现在可以投

可作为申请偏接口与数据处理的 Node.js 后端校招岗位的项目样例。

**下一步**　先讲会话分数到查询条件的调用链，再补标签查询的规模化验证。

**匹配结论**　后端入口、会话状态和数据库查询都有可复查的实现，适合说明业务规则如何落实到接口和查询条件。

**候选人定位**　校招（讲稿与 bullet 的侧重点按此调整）

**要求覆盖**　必备 2 条：已证实 2；加分 1 条：未证实 1

**主打亮点**

- **会话分数驱动下一题难度**　从 Express 入口到会话分数，再到 Sequelize 的难度区间，串起一次跨请求状态变化。
- **按测验标签复用题目与答案**　从标签过滤、题目及答案的关联加载，一直讲到返回数组的规模边界。

**一句话介绍**　acadeME 的测验接口用会话分数调整下一题难度，题库接口按标签汇总可复用的题目。

**适合岗位**　Node.js 后端校招、以 HTTP 接口与数据库交互为主的全栈校招岗位。

**不要主动展开（你声明不想讲的）**

- 无。

## 岗位基准与检查范围

**岗位基准**　Node.js 后端校招通用岗位画像（AI 生成） · 通用岗位画像

> 这不是目标公司的真实 JD：当前基准由 AI 依据岗位名称生成，建议补充 JD 后复核。

**判断依据**　对照 Node.js 后端校招通用岗位画像，分析缅因大学计算机科学毕业设计 acadeME 的公开源码，固定在提交 745c6adff40c0b33071e9da904f16142a485fea0。岗位画像由 AI 生成。

**检查范围**　核对题目选择、标签检索、Express 路由挂载与相关测试用例。结论限于当前提交的源码。

## 岗位要求逐条对照

| 编号 | 要求 | 优先级 | 匹配度 | 证据引用 |
| --- | --- | --- | --- | --- |
| JD-01 | 能够设计 HTTP 接口并管理请求之间的会话状态 | 必备 | 已证实 | api/index.js:62、api/routes/quiz.js:199、api/routes/quiz.js:224、api/routes/quiz.js:249、api/routes/quiz.js:302、api/routes/quiz.js:305、server.js:95 |
| JD-02 | 能够编写数据库查询并组织关联数据 | 必备 | 已证实 | api/index.js:65、api/routes/quiz.js:46、api/routes/quiz.js:53、api/routes/quiz.js:62、server.js:95 |
| JD-03 | 能用基准测试说明数据库查询的延迟和数据规模边界 | 加分 | 未证实 | api/__tests__/routes/quiz.spec.js:10 |

## 岗位要求下钻

### JD-01　能够设计 HTTP 接口并管理请求之间的会话状态

**匹配度**　已证实　**优先级**　必备

**说明**　路由已挂载，答题分数存入 Session 后影响下次查询的难度区间。

**证据来源**　会话分数驱动下一题难度

**类别**　接口与会话状态　**对应岗位要求**　能够从 HTTP 入口追踪跨请求状态、分支更新和后续读取。

- [api/index.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/index.js#L62-L64)（第 62–64 行） · 入口
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L199-L200)（第 199–200 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L224)（第 224 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L249-L251)（第 249–251 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L302)（第 302 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L305)（第 305 行） · 实现
- [server.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/server.js#L95)（第 95 行） · 接入

#### 项目做法

开始测验时把测验对象与初始分数写入会话。校验答案时按当前题目难度加分或扣分，取下一题时再将该分数换算成难度区间。

#### 执行流程

开始测验、校验答案、取题使用不同路由，共享 req.session.quiz。取题处理器查询所选测验和难度区间，并把选中的题目写回会话。

#### 设计取舍

服务器会话保留当前答题进度，读写集中在同一处。跨设备恢复、会话过期和并发答题需要另外定义状态策略。

#### 适用边界

当前查询按测验和难度区间过滤。已答题列表虽然存在，读到的查询条件没有使用它排除已有题目。

#### 面试讲法

按开始测验、校验答案和再次取题的顺序讲。用分数进入查询条件的代码说明业务规则怎样改变返回数据。

#### 面试追问与答题要点

> 主问题通常是面试官最先问的。答案先讲本项目源码能证实的行为，再讲通用原理；标注为「通用原理」的部分不计入本项目证据，也不写进简历。

**1. 一次答题怎样影响下一题？**

答案校验根据题目难度更新会话分数。取题处理器读取该分数，对换算后的难度窗口执行查询。

不会时：先定位分数更新和难度区间读取的两处代码，再解释上下界。

**2. 会话里保存了什么？**

测验对象、分数、当前题目，以及取题时维护的题号和已答题列表。

不会时：只列能指到代码的字段，未核实的生命周期单独说明。

**3. 能保证远程请求不会取到重复题吗？**

查询读取测验标识和题目难度，读到的条件没有用已答题列表过滤。

不会时：先讲清当前查询条件，再提出同一会话连续取题的验证思路。

**证据来源**　按测验标签复用题目与答案

**类别**　数据库查询　**对应岗位要求**　能够说明多表关联查询的输入、输出及规模变化的影响。

- [server.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/server.js#L95)（第 95 行） · 接入

**该亮点的其他证据**

- [api/index.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/index.js#L65)（第 65 行） · 入口
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L46-L49)（第 46–49 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L53-L56)（第 53–56 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L62)（第 62 行） · 实现
- [api/__tests__/routes/quiz.spec.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/__tests__/routes/quiz.spec.js#L10-L11)（第 10–11 行） · 运行

#### 项目做法

推荐接口拆分标签并转为小写，以包含条件筛选测验，关联加载题目和答案，再汇总为题目列表。

#### 执行流程

Express 路由把查询参数交给处理器，处理器构造标签条件。Sequelize 加载 Quiz、Question 与 Answer，最后返回题目数组。

#### 设计取舍

在查询中声明关联，处理器只需整理返回结构。命中数据增加时，加载的关联实体和响应体也可能增长。

#### 适用边界

当前分支没有明确的分页、排序和题目去重策略。源码能说明加载路径，单靠查询语句无法估算延迟。

#### 面试讲法

从一组标签讲到查询条件、关联实体和返回数组，再把性能问题落到可测的请求场景上。

#### 面试追问与答题要点

> 主问题通常是面试官最先问的。答案先讲本项目源码能证实的行为，再讲通用原理；标注为「通用原理」的部分不计入本项目证据，也不写进简历。

**1. 接口返回的是测验还是题目？**

从测验查询开始，加载题目和答案，再把命中测验里的题目列表合并返回。

不会时：分别指出 findAll 的查询模型与最后 concat 的数组。

**2. 查询为什么还加载答案？**

推荐列表需要携带题目关联的答案。处理器可以直接返回查询得到的题目对象。

不会时：先说明当前 include 的关系，具体执行计划留给验证。

**3. 怎样评估标签命中变多后的表现？**

固定标签和请求条件，增加命中测验数量，记录响应大小、返回行数和接口延迟。

不会时：先说明测试覆盖了响应结构，再给出可复现的测量口径。

### JD-02　能够编写数据库查询并组织关联数据

**匹配度**　已证实　**优先级**　必备

**说明**　Express 已挂载推荐入口，处理器按标签过滤，关联加载题目和答案。

**证据来源**　详见 JD-01「会话分数驱动下一题难度」（同一份证据只展开一次）；本条引用：api/index.js:65、api/routes/quiz.js:46、api/routes/quiz.js:53、api/routes/quiz.js:62、server.js:95

**证据来源**　详见 JD-01「按测验标签复用题目与答案」（同一份证据只展开一次）；本条引用：api/index.js:65、api/routes/quiz.js:46、api/routes/quiz.js:53、api/routes/quiz.js:62、server.js:95

### JD-03　能用基准测试说明数据库查询的延迟和数据规模边界

**匹配度**　未证实　**优先级**　加分

**说明**　当前用例覆盖响应数组和题目字段，审阅范围内没有延迟或数据规模记录。

**证据来源**　详见 JD-01「按测验标签复用题目与答案」（同一份证据只展开一次）；本条引用：api/__tests__/routes/quiz.spec.js:10

## 求职交付物

### 简历项目经历（可直接复制）

~~~text
项目：acadeME（缅因大学计算机科学毕业设计）
技术栈：Node.js、Express、Sequelize、PostgreSQL
仓库：https://github.com/jakemmarsh/acadeME

- 将测验分数与当前进度维护在会话状态中，按答题结果更新分数，并据此查询下一道题目难度。
- 以测验为起点实现标签查询与题目、答案的关联加载，将命中测验的题目汇总为可复用的推荐列表。
~~~

#### 核查版（来源与口径，不要粘进简历）

- 将测验分数与当前进度维护在会话状态中，按答题结果更新分数，并据此查询下一道题目难度。
  依据：api/routes/quiz.js:199、api/routes/quiz.js:224、api/routes/quiz.js:249、api/routes/quiz.js:302、api/routes/quiz.js:305
  （源码可证；行为型）
- 以测验为起点实现标签查询与题目、答案的关联加载，将命中测验的题目汇总为可复用的推荐列表。
  依据：api/routes/quiz.js:46、api/routes/quiz.js:53、api/routes/quiz.js:62
  （源码可证；行为型）

#### 写作检查

所有条目均通过长度和开头检查。

#### 必备关键词覆盖

- **JD-01**　会话状态（第 1 条）；题目难度（第 1 条）
- **JD-02**　标签查询（第 2 条）；关联加载（第 2 条）

### 1. 会话分数驱动下一题难度

从 Express 入口到会话分数，再到 Sequelize 的难度区间，串起一次跨请求状态变化。

#### 分时长讲稿

讲稿中的〔追问N〕是可能被打断的位置，答案见下方追问树第 N 条。

**1 分钟**（预计 20 秒 · 约 78 字）

开始测验把测验对象写入会话。提交答案时按当前题目难度调整分数，取题接口再用更新后的分数决定查询范围。这条调用链把 HTTP 入口、会话状态和数据库条件串在一起。

依据：api/routes/quiz.js:199、api/routes/quiz.js:224、api/routes/quiz.js:249、api/routes/quiz.js:302

**3 分钟**（预计 21 秒 · 约 83 字）

先从三个 Express 路由讲。开始测验把当前测验放进 Session。答案校验按题目难度加分或扣分，下次获取题目按分数计算查询区间。会话负责保存进度，查询负责限定候选。

依据：api/routes/quiz.js:199、api/routes/quiz.js:224、api/routes/quiz.js:249、api/routes/quiz.js:302

**5 分钟**（预计 43 秒 · 约 170 字）

**开场**（约 6 秒）

场景是根据本轮答题表现挑选下一道难度合适的题。

**实现**（约 10 秒）

定位开始测验、检查答案与取题三个路由，说明分数从初始化、写入到查询过滤的顺序。

**取舍**（约 11 秒）

会话状态让短流程的读写集中在服务器端。长期持久化则取决于进度生命周期与多端恢复需求。

**边界**（约 7 秒）

已答题列表不等于排除条件〔追问1〕。还需要验证区间为空时的接口反馈。

**验证**（约 9 秒）

用固定难度题集和同一会话分别提交正确与错误答案，断言后续取题符合预期区间。

依据：api/routes/quiz.js:199、api/routes/quiz.js:224、api/routes/quiz.js:249、api/routes/quiz.js:302

#### 追问树

- 〔1〕追问（承接：能保证远程请求不会取到重复题吗？）（打断点：已答题列表不等于排除条件）：如果要保证同一轮不出重复题，怎么验证？
  - 答：让同一会话连续取题，记录返回 ID，并验证候选查询会排除已答题。
  - 不会时：先分清会话记录和查询过滤各自负责的行为。

#### 证据

- [api/index.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/index.js#L62-L64)（第 62–64 行） · 入口
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L199-L200)（第 199–200 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L224)（第 224 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L249-L251)（第 249–251 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L302)（第 302 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L305)（第 305 行） · 实现
- [server.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/server.js#L95)（第 95 行） · 接入

### 2. 按测验标签复用题目与答案

从标签过滤、题目及答案的关联加载，一直讲到返回数组的规模边界。

#### 分时长讲稿

讲稿中的〔追问N〕是可能被打断的位置，答案见下方追问树第 N 条。

**1 分钟**（预计 12 秒 · 约 48 字）

先把标签拆分并转换为小写，再用包含条件筛选测验。查询同时加载题目和答案，最后整理并返回题目列表。

依据：api/routes/quiz.js:46、api/routes/quiz.js:53、api/routes/quiz.js:62、api/__tests__/routes/quiz.spec.js:10

**3 分钟**（预计 20 秒 · 约 81 字）

请求提供标签字符串。处理器规范大小写，从测验层筛选候选，题目和答案通过关联查询加载，最后合并题目列表。已有测试覆盖响应类型和字段，延迟仍需要在不同数据规模下验证。

依据：api/routes/quiz.js:46、api/routes/quiz.js:53、api/routes/quiz.js:62、api/__tests__/routes/quiz.spec.js:10

**5 分钟**（预计 38 秒 · 约 150 字）

**开场**（约 7 秒）

把问题描述成题库复用：已有测验的标签提供推荐候选范围。

**实现**（约 6 秒）

依次讲路由、标签包含条件、关联载入和题目数组返回。

**取舍**（约 7 秒）

关联查询方便复用返回结构。命中数据越多，响应体越需要控制〔追问1〕。

**边界**（约 9 秒）

顺序、去重和分页需要单独验证，不能从包含查询推断已经限制了返回规模。

**验证**（约 9 秒）

固定标签，增加测验与题目数量，反复查询并记录耗时、行数和返回体字节数。

依据：api/routes/quiz.js:46、api/routes/quiz.js:53、api/routes/quiz.js:62、api/__tests__/routes/quiz.spec.js:10

#### 追问树

- 〔1〕追问（承接：怎样评估标签命中变多后的表现？）（打断点：命中数据越多，响应体越需要控制）：如果加分页，在哪一层划分页边界？
  - 答：明确客户端按测验还是题目翻页。本接口返回题目，按题目分页需稳定的排序和页边界。
  - 不会时：先说当前 API 的返回实体，再说明需要确认分页语义。

#### 证据

- [api/index.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/index.js#L65)（第 65 行） · 入口
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L46-L49)（第 46–49 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L53-L56)（第 53–56 行） · 实现
- [api/routes/quiz.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/routes/quiz.js#L62)（第 62 行） · 实现
- [api/__tests__/routes/quiz.spec.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/api/__tests__/routes/quiz.spec.js#L10-L11)（第 10–11 行） · 运行
- [server.js](https://github.com/jakemmarsh/acadeME/blob/745c6adff40c0b33071e9da904f16142a485fea0/server.js#L95)（第 95 行） · 接入

## 待核实事项

### 有余力再补（加分项还没有证据）

- **JD-03　能用基准测试说明数据库查询的延迟和数据规模边界**：未证实。补上证据前，面试时按「未验证」说明，不宣称已实现。

### 面试时说明即可（主动披露的边界）

- 本例展示公开学生项目的源码分析，项目成员分工和运行效果没有作归因。

## 补强清单

### 加分要求

- [ ] **JD-03 能用基准测试说明数据库查询的延迟和数据规模边界（未证实）**
  - 现有缺口：当前用例覆盖响应数组和题目字段，审阅范围内没有延迟或数据规模记录。
  - **修改文件**
    - `benchmarks/quiz-suggestions.mjs`
    - `benchmarks/quiz-suggestions.md`
  - **改动与验证场景**　在固定种子数据的两种规模下，使用同一组标签请求推荐接口，分别测量串行与并发查询。
  - **运行命令**　`node benchmarks/quiz-suggestions.mjs`
  - **记录指标**　数据规模、命中测验数、返回题数、响应体字节数、P95 延迟和错误率
  - **预计耗时**　半天至一天
  - **完成标准**　保存两档数据规模下的预热口径、请求配置和原始结果，能解释响应大小和延迟如何变化。
