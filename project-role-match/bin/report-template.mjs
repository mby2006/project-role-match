import { rubricCriteria } from "./report-study.mjs";

export const reportInputSchema = new URL("../references/report-input.schema.json", import.meta.url);

export function buildInputTemplate(stage) {
  const path = "TODO/source-file.ext";
  const requirement = {
    id: "JD-01",
    text: "TODO 填入一条可用源码核对的岗位要求",
    priority: "must",
    level: "unverified",
    note: "TODO 写明当前证据或缺口，核实后更新 level 与 evidenceRefs",
  };
  const input = {
    $schema: reportInputSchema.href + "#/$defs/" + stage,
    schemaVersion: stage === "study" ? "3" : "2",
    role: "TODO 目标岗位",
    basis: "TODO 写明岗位要求来源和核对依据",
    scope: "TODO 写明实际检查的目录和模块",
    jd: { source: "user-provided", label: "TODO 真实 JD 的来源标签", items: [requirement] },
    matches: [],
    gaps: [],
  };

  if (stage === "improve") {
    requirement.remediation = {
      files: [path],
      changes: ["TODO 写出要补的实现、测试、压测或迁移"],
      commands: ["TODO 填写从项目根目录可运行的验证命令"],
      metrics: ["TODO 写出要测量的指标与统计口径"],
      estimate: "TODO 预计耗时",
      done: ["TODO 写出验收条件与应保留的证据"],
    };
    return input;
  }

  const title = "TODO 填写已核实的亮点标题";
  input.candidate = { level: "unknown", contribution: [], metrics: [], avoid: [] };
  input.decision = {
    action: { type: "improve", summary: "TODO 一句话行动建议", nextStep: "TODO 写出可执行的下一步" },
    conclusion: "TODO 结合证据给出匹配结论",
    highlights: [title],
    pitch: "TODO 一句话介绍项目",
    suitableRoles: "TODO 适合投递的岗位方向",
  };
  const match = {
    title,
    category: "TODO 亮点类别",
    requirement: "TODO 本亮点对应的岗位要求",
    finding: "TODO 描述源码能证实的项目做法",
    analysis: {
      flow: "TODO 写出入口到关键实现的调用顺序",
      tradeoffs: "TODO 写出实际设计取舍",
      limits: "TODO 写出证据能支持的边界",
    },
    interview: "TODO 基于上述证据写一段面试讲法",
    questions: ["执行流程", "设计取舍", "适用边界"].map((topic) => ({
      question: "TODO 围绕" + topic + "写一个面试问题",
      answer: "TODO 按源码回答",
      whenUnknown: "TODO 写出答不上来时如何说明边界",
    })),
    evidence: [{ path, startLine: 1, excerpt: "TODO 逐行照录已核对的源码片段", layer: "implementation" }],
    pitch: "TODO 用一句话概括这个亮点",
  };
  input.matches.push(match);

  if (stage === "study") {
    const todo = "TODO 按已核对的源码填写";
    const refs = [path + ":1"];
    match.analysis.alternatives = todo;
    match.analysis.failureModes = [todo, todo];
    match.ownership = { current: "L0", target: "L2", claimable: todo, blockedBy: [] };
    input.project = { name: "TODO 项目名" };
    input.projectProfile = {
      summary: todo, kind: todo, stack: [todo],
      modules: [1, 2, 3].map((n) => ({
        id: "M" + n, name: todo, paths: [path], responsibility: todo,
        entry: refs[0], core: true, readOrder: n,
      })),
      flows: [1, 2].map((n) => ({
        id: "F" + n, name: todo, steps: Array.from({ length: 3 }, () => ({ text: todo, ref: refs[0] })),
        observable: todo, breaksIf: [todo],
      })),
      ignore: [{ paths: [path], reason: todo }],
      shortfalls: [{ text: todo, impact: todo }],
      verdict: {
        rubric: Object.keys(rubricCriteria).map((id) => ({ id, met: false, evidenceRefs: [], note: todo })),
        tier: "D", why: todo, bestAngle: todo, weakestAngle: todo,
      },
    };
    input.readingRoute = [1, 2, 3, 4].map((n) => ({
      id: "R" + n, order: n, title: todo, files: [path], symbols: [todo], goal: todo,
      lookFor: [todo, todo], checkpoint: [todo], minutes: 25, highlightRefs: [title], evidenceRefs: refs,
    }));
    input.exercises = [1, 2].map((n) => ({
      id: "EX" + n, title: todo, level: "L" + n, linkedHighlights: [title], dependsOn: ["R" + n],
      steps: [todo, todo, todo], files: [path], commands: [todo], acceptance: [todo, todo],
      deliverable: "docs/experiments/ex" + n + ".md", minutes: 30, risk: todo,
    }));
    input.studyPlan = {
      totalDays: 3, hoursPerDay: 2,
      days: [["R1", "R2"], ["R3", "EX1"], ["R4", "EX2"]].map((items, index) => ({
        day: index + 1, theme: todo, items, deliverable: todo, hours: 2,
      })),
      milestones: [{ at: "day 3", canNow: todo }],
    };
    input.roleFit = { roles: [1, 2].map((n) => ({
      role: "TODO 方向 " + n, fit: "weak", why: todo, gaps: [todo], evidenceRefs: [],
    })) };
    input.knowledgeMap = Array.from({ length: 6 }, (_, index) => ({
      track: "TODO 方向 " + (1 + index % 3), topic: "TODO 主题 " + (index + 1),
      level: "unverified", evidenceRefs: [], projectHook: todo, points: [todo],
      questions: [], readThis: ["R1"], note: todo,
    }));
  }

  if (stage === "full") {
    const refs = [path + ":1"];
    match.scripts = {
      "1min": "TODO 概括场景、方案和结果",
      "3min": "TODO 展开调用链与权衡",
      "5min": { opening: "TODO 场景", implementation: "TODO 实现", tradeoffs: "TODO 取舍", limits: "TODO 边界", verification: "TODO 验证方式" },
    };
    match.scriptRefs = { "1min": refs, "3min": refs, "5min": refs };
    match.resumeBullets = [{ text: "TODO 写出可证实的动作、实现和结果", layer: "source", kind: "behavior", evidenceRefs: refs }];
    match.followups = [{
      parentIndex: 0,
      question: "TODO 从主问题延伸一个追问",
      answer: "TODO 基于源码回答",
      whenUnknown: "TODO 写出答不上来时的应对",
    }];
  }
  return input;
}
