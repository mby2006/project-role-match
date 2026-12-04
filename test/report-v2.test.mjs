import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildV2Data, formatBulletProvenance, validateV2Input,
} from "../project-role-match/bin/report-v2.mjs";
import { orderFollowups } from "../project-role-match/bin/report-followups.mjs";

const example = JSON.parse(readFileSync(
  new URL("../examples/booking-interviewpack-report.json", import.meta.url),
  "utf8",
));
const report = {
  matches: [{
    title: "防止重复预约",
    evidence: example.matches[0].evidence.map(({ path, startLine, layer }) => ({ path, startLine, layer })),
    questions: example.matches[0].questions,
  }],
  gaps: example.gaps,
};

const invalidInputs = [
  {
    name: "an unknown JD evidence reference",
    mutate: (input) => { input.jd.items[0].evidenceRefs = ["missing.mjs:1"]; },
    error: /unknown id/,
  },
  {
    name: "a metric used as JD evidence",
    mutate: (input) => { input.jd.items[0].evidenceRefs = ["metric-1"]; },
    error: /of type metric/,
  },
  {
    name: "a verified JD item without source evidence",
    mutate: (input) => { input.jd.items[0].evidenceRefs = []; },
    error: /requires at least one source evidence/,
  },
  {
    name: "a verified JD item backed only by an entry citation",
    mutate: (input) => { input.jd.items[0].evidenceRefs = ["bookings.mjs:2"]; },
    error: /jd\.items\[0\]\.level is "verified" but its evidenceRefs contain no "implementation" layer citation/,
  },
  {
    name: "a verified JD item without wiring or runtime evidence",
    mutate: (input) => { input.jd.items[0].evidenceRefs = ["bookings.mjs:2", "bookings.mjs:3"]; },
    error: /cites no "integration" or "runtime" evidence/,
  },
  {
    name: "a partial JD item backed only by an entry citation",
    mutate: (input) => {
      input.jd.items[1].evidenceRefs = ["bookings.mjs:2"];
      input.jd.items[1].note = "只读到路由注册";
    },
    error: /jd\.items\[1\]\.level is "partial" but its evidenceRefs contain no "implementation" layer citation/,
  },
  {
    name: "an evidence citation without a layer",
    mutate: (input) => { delete input.matches[0].evidence[0].layer; },
    error: /matches\[0\]\.evidence\[0\]\.layer must be a non-empty single-line string/,
  },
  {
    name: "an unknown evidence layer",
    mutate: (input) => { input.matches[0].evidence[0].layer = "runtime-ish"; },
    error: /matches\[0\]\.evidence\[0\]\.layer must be one of entry, implementation, integration, runtime/,
  },
  {
    name: "an unknown 5-minute script segment",
    mutate: (input) => { input.matches[0].scripts["5min"].summary = "多出来的一段"; },
    error: /matches\[0\]\.scripts\.5min contains unexpected key "summary"/,
  },
  {
    name: "an empty 5-minute script segment object",
    mutate: (input) => { input.matches[0].scripts["5min"] = {}; },
    error: /matches\[0\]\.scripts\.5min must be a non-empty string or an object with/,
  },
  {
    name: "a blank 5-minute script segment",
    mutate: (input) => { input.matches[0].scripts["5min"].opening = "  "; },
    error: /matches\[0\]\.scripts\.5min\.opening must be a non-empty string/,
  },
  {
    name: "a project block without a name",
    mutate: (input) => { delete input.project.name; },
    error: /project\.name must be a non-empty single-line string/,
  },
  {
    name: "a project stack entry that is not text",
    mutate: (input) => { input.project.stack = ["Node.js", 42]; },
    error: /project\.stack\[1\] must be a non-empty single-line string/,
  },
  {
    name: "an apply action when no must-have requirement is evidenced",
    mutate: (input) => {
      for (const item of input.jd.items) {
        if (item.priority === "must") {
          item.level = "unverified";
          item.evidenceRefs = [];
          item.note = "源码未覆盖该要求";
        }
      }
    },
    error: /no must-have JD item is verified or partial/,
  },
  {
    name: "an apply action on a JD with only optional requirements and no highlights",
    mutate: (input) => {
      for (const item of input.jd.items) item.priority = "plus";
      input.decision.highlights = [];
    },
    error: /no must-have JD item is verified or partial/,
  },
  {
    name: "a main JD item marked partial despite citing implementation and integration",
    mutate: (input) => { input.jd.items[0].level = "partial"; },
    error: /jd\.items\[0\]\.level is "partial" but its evidenceRefs support "verified"/,
  },
  {
    name: "a knowledge topic marked unverified despite citing implementation",
    mutate: (input) => { input.knowledgeMap[0].level = "unverified"; },
    error: /knowledgeMap\[0\]\.level is "unverified" but its evidenceRefs support "partial"/,
  },
  {
    name: "a target JD requirement marked unverified despite citing implementation and integration",
    mutate: (input) => { input.targets[0].items[0].level = "unverified"; },
    error: /targets\[0\]\.items\[0\]\.level is "unverified" but its evidenceRefs support "verified"/,
  },
  {
    name: "a missing decision action",
    mutate: (input) => { delete input.decision.action; },
    error: /decision\.action is required/,
  },
  {
    name: "an unknown action type",
    mutate: (input) => { input.decision.action.type = "maybe"; },
    error: /decision\.action\.type must be one of apply, improve, switch/,
  },
  {
    name: "an action without a next step",
    mutate: (input) => { input.decision.action.nextStep = "  "; },
    error: /decision\.action\.nextStep must be a non-empty string/,
  },
  {
    name: "a duplicate decision highlight",
    mutate: (input) => { input.decision.highlights.push(input.decision.highlights[0]); },
    error: /duplicates/,
  },
  {
    name: "a result bullet without metric references",
    mutate: (input) => { input.matches[0].resumeBullets[1].metricsRefs = []; },
    error: /metricsRefs is empty/,
  },
  {
    name: "a source bullet without any source citation",
    mutate: (input) => { input.matches[0].resumeBullets[0].evidenceRefs = ["contrib-1"]; },
    error: /matches\[0\]\.resumeBullets\[0\]\.layer is "source" but evidenceRefs contains no source citation/,
  },
  {
    name: "a user-confirmed bullet with no contribution or metric",
    mutate: (input) => { input.matches[0].resumeBullets[1].evidenceRefs = ["schema.sql:5"]; },
    error: /matches\[0\]\.resumeBullets\[1\]\.layer is "user-confirmed" but evidenceRefs contains no candidate\.contribution/,
  },
  {
    name: "quantified results in a source bullet even with a metric reference",
    mutate: (input) => {
      const bullet = input.matches[0].resumeBullets[0];
      bullet.text = "用组合唯一约束处理重复预约，重复预约从 3 次/日降到 0。";
      bullet.metricsRefs = ["metric-1"];
    },
    error: /matches\[0\]\.resumeBullets\[0\]\.text contains a quantified claim but layer is "source"/,
  },
  {
    name: "a user-confirmed bullet claiming duties with a metric as its only candidate evidence",
    mutate: (input) => {
      const bullet = input.matches[0].resumeBullets[1];
      bullet.text = "主要负责预约表唯一约束迁移。";
      bullet.evidenceRefs = ["metric-1"];
    },
    error: /matches\[0\]\.resumeBullets\[1\]\.text uses a first-person contributor claim; add a candidate\.contribution/,
  },
  {
    name: "a personal claim in a bullet result backed by a metric alone",
    mutate: (input) => {
      const bullet = input.matches[0].resumeBullets[1];
      bullet.text = "预约重复率下降了三成。";
      bullet.result = "我在项目中主要负责优化，预约重复率下降了三成。";
      bullet.evidenceRefs = ["metric-1"];
    },
    error: /matches\[0\]\.resumeBullets\[1\]\.result uses a first-person contributor claim/,
  },
  {
    name: "reused contribution IDs with different quotes",
    mutate: (input) => {
      const sources = input.candidate.contribution;
      sources.push({ ...sources[0], quote: "另一处确认原话" });
    },
    error: /candidate\.contribution\[1\]\.id duplicates "contrib-1" first declared at candidate\.contribution\[0\]\.id/,
  },
  {
    name: "reused metric IDs with different measurement methods",
    mutate: (input) => {
      const sources = input.candidate.metrics;
      sources.push({ ...sources[0], measurement: "不同测量口径" });
    },
    error: /candidate\.metrics\[1\]\.id duplicates "metric-1" first declared at candidate\.metrics\[0\]\.id/,
  },
  {
    name: "a script that quotes a number without a metric reference",
    mutate: (input) => { input.matches[0].scripts["1min"] = "把写入路径压到 QPS 1200，重复率降到 0%。"; },
    error: /matches\[0\]\.scripts\.1min mentions a quantified result but matches\[0\]\.scriptRefs\.1min contains no metric reference/,
  },
  {
    name: "a first-person claim in a source bullet",
    mutate: (input) => { input.matches[0].resumeBullets[0].text = "我参与实现了预约接口。"; },
    error: /matches\[0\]\.resumeBullets\[0\]\.layer is "source" but text uses a first-person contributor claim/,
  },
  {
    name: "a first-person claim with an unlisted verb",
    mutate: (input) => { input.matches[0].resumeBullets[0].text = "我实现了预约接口。"; },
    error: /first-person contributor claim/,
  },
  {
    name: "a decision highlight without a matching title",
    mutate: (input) => { input.decision.highlights = ["未列出的亮点"]; },
    error: /not any matches/,
  },
  {
    name: "a highlight without a pitch",
    mutate: (input) => { delete input.matches[0].pitch; },
    error: /matches\[0\]\.pitch must be a non-empty string/,
  },
  {
    name: "a highlight without scripts or scriptRefs",
    mutate: (input) => {
      delete input.matches[0].scripts;
      delete input.matches[0].scriptRefs;
    },
    error: /matches\[0\]\.scripts is required/,
  },
  {
    name: "scripts without scriptRefs on a non-highlight",
    mutate: (input) => { input.matches.push({ title: "预约细节", scripts: input.matches[0].scripts }); },
    error: /matches\[1\]\.scriptRefs is required.*when scripts is provided/,
  },
  {
    name: "scriptRefs without scripts on a non-highlight",
    mutate: (input) => { input.matches.push({ title: "预约细节", scriptRefs: input.matches[0].scriptRefs }); },
    error: /matches\[1\]\.scripts is required.*when scriptRefs is provided/,
  },
  {
    name: "missing scriptRefs",
    mutate: (input) => { delete input.matches[0].scriptRefs; },
    error: /matches\[0\]\.scriptRefs is required and must be an object/,
  },
  {
    name: "an array for scriptRefs",
    mutate: (input) => { input.matches[0].scriptRefs = []; },
    error: /matches\[0\]\.scriptRefs is required and must be an object/,
  },
  {
    name: "a missing scriptRefs key",
    mutate: (input) => { delete input.matches[0].scriptRefs["3min"]; },
    error: /matches\[0\]\.scriptRefs\.3min must be an array/,
  },
  {
    name: "an extra scriptRefs key",
    mutate: (input) => { input.matches[0].scriptRefs["10min"] = ["bookings.mjs:2"]; },
    error: /matches\[0\]\.scriptRefs contains unexpected key "10min"/,
  },
  {
    name: "an empty script reference array",
    mutate: (input) => { input.matches[0].scriptRefs["5min"] = []; },
    error: /matches\[0\]\.scriptRefs\.5min must be an array with at least 1 item/,
  },
  {
    name: "an unknown script reference",
    mutate: (input) => { input.matches[0].scriptRefs["1min"] = ["missing.mjs:1"]; },
    error: /matches\[0\]\.scriptRefs\.1min\[0\] references unknown id "missing\.mjs:1"/,
  },
  {
    name: "a blank script reference",
    mutate: (input) => { input.matches[0].scriptRefs["1min"] = [" "]; },
    error: /matches\[0\]\.scriptRefs\.1min\[0\] must be a non-empty single-line string/,
  },
  {
    name: "a first-person script claim without a contribution for that duration",
    mutate: (input) => {
      input.matches[0].scripts["1min"] = "我负责预约写入。";
      input.matches[0].scriptRefs["1min"].push("metric-1");
      input.matches[0].scriptRefs["3min"].push("contrib-1");
    },
    error: /matches\[0\]\.scripts\.1min uses a first-person contributor claim; add a contribution reference to matches\[0\]\.scriptRefs\.1min/,
  },
  {
    name: "avoid text in a resume bullet",
    mutate: (input) => {
      input.candidate.avoid[0].text = "  PAY\t API  ";
      input.matches[0].resumeBullets[0].text = "预约系统包含 pay\n  api。";
    },
    error: /matches\[0\]\.resumeBullets\[0\]\.text contains excluded candidate\.avoid text "PAY\\t API"/,
  },
  {
    name: "avoid text in a resume bullet result",
    mutate: (input) => { input.matches[0].resumeBullets[1].result = "尚未上线的支付模块耗时减少。"; },
    error: /matches\[0\]\.resumeBullets\[1\]\.result contains excluded candidate\.avoid text "尚未上线的支付模块"/,
  },
  {
    name: "avoid text in a script",
    mutate: (input) => { input.matches[0].scripts["3min"] = "样例包括尚未上线的支付模块。"; },
    error: /matches\[0\]\.scripts\.3min contains excluded candidate\.avoid text "尚未上线的支付模块"/,
  },
  {
    name: "avoid text in an interview explanation",
    mutate: (input) => { input.matches[0].interview = "可以讲尚未上线的支付模块是怎么设计的。"; },
    error: /matches\[0\]\.interview contains excluded candidate\.avoid text/,
  },
  {
    name: "avoid text in a question answer",
    mutate: (input) => { input.matches[0].questions[0].answer = "尚未上线的支付模块就是这样做。"; },
    error: /matches\[0\]\.questions\[0\]\.answer contains excluded candidate\.avoid text/,
  },
  {
    name: "an empty whenUnknown on a main question",
    mutate: (input) => { input.matches[0].questions[0].whenUnknown = "  "; },
    error: /matches\[0\]\.questions\[0\]\.whenUnknown must be a non-empty string/,
  },
  {
    name: "avoid text in a followup answer",
    mutate: (input) => { input.matches[0].followups[0].answer = "可以参考尚未上线的支付模块。"; },
    error: /matches\[0\]\.followups\[0\]\.answer contains excluded candidate\.avoid text/,
  },
  {
    name: "a followup trigger that is absent from every script",
    mutate: (input) => { input.matches[0].followups[0].trigger = "这句话不在讲稿里"; },
    error: /matches\[0\]\.followups\[0\]\.trigger must appear verbatim in one of matches\[0\]\.scripts/,
  },
  {
    name: "an empty followup trigger",
    mutate: (input) => { input.matches[0].followups[0].trigger = "  "; },
    error: /matches\[0\]\.followups\[0\]\.trigger must be a non-empty single-line string/,
  },
  {
    name: "a result on a source-layer behavior bullet",
    mutate: (input) => { input.matches[0].resumeBullets[0].result = "重复预约从 3 次/日降到 0"; },
    error: /matches\[0\]\.resumeBullets\[0\]\.result must be omitted when layer is "source"/,
  },
  {
    name: "a followup nested deeper than three levels",
    mutate: (input) => {
      const followups = input.matches[0].followups;
      followups.push({ parentFollowup: followups.length - 1, question: "那再往下问一层？", answer: "树只到第三层。" });
    },
    error: /nests 4 levels deep; the followup tree supports at most 3 levels/,
  },
  {
    name: "a followup whose parent is itself",
    mutate: (input) => { input.matches[0].followups[0].parentFollowup = 0; },
    error: /matches\[0\]\.followups\[0\]\.parentFollowup must reference an earlier followup index/,
  },
  {
    name: "a knowledge topic with an unknown category",
    mutate: (input) => { input.knowledgeMap[0].category = "dns"; },
    error: /knowledgeMap\[0\]\.category must be one of/,
  },
  {
    name: "a duplicate knowledge topic",
    mutate: (input) => { input.knowledgeMap.push(structuredClone(input.knowledgeMap[0])); },
    error: /knowledgeMap\[5\]\.topic duplicates/,
  },
  {
    name: "an unverified knowledge topic without a gap note",
    mutate: (input) => { delete input.knowledgeMap[2].note; },
    error: /knowledgeMap\[2\]\.note is required when level is "unverified"/,
  },
  {
    name: "a verified knowledge topic backed only by its entry line",
    mutate: (input) => {
      input.knowledgeMap[0].level = "verified";
      input.knowledgeMap[0].evidenceRefs = ["bookings.mjs:2"];
    },
    error: /knowledgeMap\[0\]\.level is "verified" but its evidenceRefs contain no "implementation" layer citation/,
  },
  {
    name: "a strong role fit without implementation evidence",
    mutate: (input) => { input.roleFit.roles[0].evidenceRefs = ["bookings.mjs:2"]; },
    error: /roleFit\.roles\[0\]\.fit is "strong" but evidenceRefs contain no "implementation" layer citation/,
  },
  {
    name: "a medium role fit without any evidence",
    mutate: (input) => { input.roleFit.roles[1].evidenceRefs = []; },
    error: /roleFit\.roles\[1\]\.evidenceRefs requires at least one source evidence reference for fit "medium"/,
  },
  {
    name: "a duplicate requirement id inside one comparison target",
    mutate: (input) => { input.targets[0].items[1].id = input.targets[0].items[0].id; },
    error: /targets\[0\]\.items\[1\]\.id duplicates/,
  },
  {
    name: "a comparison target citing an unknown source",
    mutate: (input) => { input.targets[0].items[0].evidenceRefs = ["missing.mjs:9"]; },
    error: /targets\[0\]\.items\[0\]\.evidenceRefs\[0\] references unknown id/,
  },
  {
    name: "a comparison target with a hand-set status",
    mutate: (input) => { input.targets[1].items[0].status = "已证实"; },
    error: /targets\[1\]\.items\[0\]\.status must not be hand-set/,
  },
  {
    name: "a duplicate portfolio project name",
    mutate: (input) => { input.portfolio.projects.push(structuredClone(input.portfolio.projects[0])); },
    error: /portfolio\.projects\[2\]\.name duplicates/,
  },
];

for (const { name, mutate, error } of invalidInputs) {
  test(`validateV2Input rejects ${name}`, () => {
    const input = structuredClone(example);
    mutate(input);
    assert.throws(() => validateV2Input(input, report), error);
  });
}

test("v2 accepts a segmented 5-minute script and matches triggers across segments", () => {
  const input = structuredClone(example);
  const followup = input.matches[0].followups[0];
  followup.trigger = "不需要各自实现分布式锁";
  const validated = validateV2Input(input, report);
  const { deliverablesByTitle } = buildV2Data(report, validated);
  const script = deliverablesByTitle.get("防止重复预约").scripts["5min"];
  assert.deepEqual(Object.keys(script), ["opening", "implementation", "tradeoffs", "limits", "verification"]);
  assert.match(script.tradeoffs, /分布式锁/);
});

test("v2 resolves JD evidence and assembles both provenance sources for a result bullet", () => {
  const validated = validateV2Input(structuredClone(example), report);
  const item = validated.jdItems[0];
  assert.equal(item.refs[0].id, "bookings.mjs:2");
  assert.deepEqual(item.matchTitles, ["防止重复预约"]);

  const { deliverablesByTitle } = buildV2Data(report, validated);
  const { provenance } = deliverablesByTitle.get("防止重复预约").resumeBullets[1];
  assert.equal(provenance.length, 2);
  assert.match(provenance[0], /量化来源（重复预约数）/);
  assert.match(provenance[1], /已确认原话/);
});

test("v2 accepts a non-highlight without pitch, scripts or scriptRefs", () => {
  const input = structuredClone(example);
  const title = "预约细节";
  const { evidence, questions } = input.matches[0];
  input.matches.push({ title, evidence, questions });
  const normalized = { ...report, matches: [...report.matches, { ...report.matches[0], title }] };
  const validated = validateV2Input(input, normalized);
  assert.deepEqual(validated.deliverables[1], {
    pitch: undefined, scripts: undefined, scriptRefs: undefined, resumeBullets: [], followups: [],
  });
});

test("v2 permits apply with no highlights when a must-have is evidenced", () => {
  const input = structuredClone(example);
  input.decision.highlights = [];
  for (const match of input.matches) {
    delete match.pitch;
    delete match.scripts;
    delete match.scriptRefs;
    delete match.resumeBullets;
    delete match.followups;
  }
  const validated = validateV2Input(input, report);
  assert.equal(validated.decision.action.type, "apply");
  assert.deepEqual(validated.decision.highlights, []);
});

test("v2 requires a metric for full-width, Chinese and mixed-case quantitative claims", () => {
  for (const phrase of [
    "重复率下降３０％", "重复率降低三成", "每秒三百次", "达到 Qps 1200", "延迟降到三秒",
    "错误率降到百分之三", "请求数增加三个", "每秒增加三个请求", "失败次数从三次降到一次", "平均延迟由三秒降到一秒",
    "构建时间缩短到三秒", "故障恢复时间缩短到 2 分钟", "全量同步时间降至一小时",
  ]) {
    const input = structuredClone(example);
    const match = input.matches[0];
    match.scripts["1min"] = phrase;
    assert.throws(() => validateV2Input(input, report), /scripts\.1min mentions a quantified result/);
    match.scriptRefs["1min"].push("metric-1");
    assert.doesNotThrow(() => validateV2Input(input, report));
  }
});

test("v2 rejects a measured duration in a source bullet", () => {
  const input = structuredClone(example);
  input.matches[0].resumeBullets[0].text = "构建时间缩短到三秒。";
  assert.throws(() => validateV2Input(input, report), /resumeBullets\[0\]\.text contains a quantified claim/);
});

test("v2 accepts structural counts in a source bullet and a script without a metric", () => {
  for (const text of [
    "预约接口增加一个字段，用于返回预约记录 ID。",
    "预约接口增加 2 个字段，用于携带用户和时段。",
    "处理器减少一层嵌套，直接返回已有预约。",
  ]) {
    const input = structuredClone(example);
    const match = input.matches[0];
    match.resumeBullets[0].text = text;
    match.scripts["1min"] = text;
    assert.doesNotThrow(() => validateV2Input(input, report), text);
  }
});

test("v2 allows script durations and unitless numbers without a metric", () => {
  const input = structuredClone(example);
  input.matches[0].scripts["1min"] = `将内容缩短到 3 分钟讲稿。保留三分钟练习，记录编号 ${"7".repeat(30000)}。`;
  assert.doesNotThrow(() => validateV2Input(input, report));
});

test("v2 uses metrics for quantities and contribution records for personal duties", () => {
  const input = structuredClone(example);
  const match = input.matches[0];
  const result = match.resumeBullets[1];
  result.text = "重复预约次数下降三成。";
  result.evidenceRefs = ["metric-1"];
  assert.doesNotThrow(() => validateV2Input(input, report));

  match.scripts["1min"] = "我主要负责预约接口。";
  match.scriptRefs["1min"].push("metric-1");
  assert.throws(() => validateV2Input(input, report), /scripts\.1min uses a first-person contributor claim/);
  match.scriptRefs["1min"].push("contrib-1");
  assert.doesNotThrow(() => validateV2Input(input, report));
});

test("v2 keeps typed script references from the complete example in render data", () => {
  const validated = validateV2Input(structuredClone(example), report);
  const { deliverablesByTitle } = buildV2Data(report, validated);
  const { scriptRefs } = deliverablesByTitle.get("防止重复预约");
  assert.deepEqual(Object.keys(scriptRefs), ["1min", "3min", "5min"]);
  for (const refs of Object.values(scriptRefs)) {
    assert.deepEqual(refs.map(({ id, kind }) => [id, kind]), [
      ["bookings.mjs:2", "source"], ["bookings.mjs:6", "source"], ["schema.sql:5", "source"],
    ]);
  }
});

test("v2 accepts a first-person script with a contribution reference in the same duration", () => {
  const input = structuredClone(example);
  input.matches[0].scripts["1min"] = "我写了预约表的唯一约束迁移脚本。";
  input.matches[0].scriptRefs["1min"].push("contrib-1", "metric-1");
  const { deliverables } = validateV2Input(input, report);
  assert.deepEqual(deliverables[0].scriptRefs["1min"].slice(-2), [
    { id: "contrib-1", kind: "contribution" }, { id: "metric-1", kind: "metric" },
  ]);
});

test("formatBulletProvenance folds multiline metric measurements onto one line", () => {
  const metrics = [{
    label: "重复预约数",
    value: "0 次/日",
    source: "自报",
    measurement: "  本地测试\r\n\t人工统计  ",
  }];
  assert.deepEqual(formatBulletProvenance({ metrics, contributions: [] }), [
    "量化来源（重复预约数）：0 次/日 ｜ 来源：自报 ｜ 口径：本地测试 人工统计",
  ]);
});

test("formatBulletProvenance uses the confirmed quote for chat contributions", () => {
  const contributions = [{ source: "chat", text: "预约表迁移", quote: "迁移脚本是我写的" }];
  assert.deepEqual(formatBulletProvenance({ metrics: [], contributions }), [
    "已确认原话：「迁移脚本是我写的」（对话）",
  ]);
});

test("formatBulletProvenance falls back to the confirmed entry for unquoted uploads", () => {
  const contributions = [{ source: "uploaded-doc", text: "编写预约表迁移脚本" }];
  assert.deepEqual(formatBulletProvenance({ metrics: [], contributions }), [
    "已确认条目：编写预约表迁移脚本（上传文档）",
  ]);
});

test("formatBulletProvenance returns an empty list when there are no sources", () => {
  assert.deepEqual(formatBulletProvenance({ metrics: [], contributions: [] }), []);
});

test("v2 normalizes a followup tree down to the third level", () => {
  const validated = validateV2Input(structuredClone(example), report);
  const followups = validated.deliverables[0].followups;
  assert.deepEqual(followups.map(({ depth }) => depth), [1, 1, 2, 3]);
  // 子追问继承祖先的主问题下标，旧渲染逻辑不用改；承接文案换成上一条追问。
  assert.equal(followups[2].parentFollowup, 0);
  assert.equal(followups[2].parentIndex, 0);
  assert.equal(followups[3].parentQuestion, followups[2].question);
});

test("v2 assembles the knowledge map with the five core categories", () => {
  const validated = validateV2Input(structuredClone(example), report);
  assert.deepEqual(validated.knowledgeMap.map(({ category }) => category), [
    "index", "transaction", "lock", "cache", "mq",
  ]);
  assert.ok(validated.knowledgeCoverage.every(({ covered }) => covered));
  assert.deepEqual(validated.knowledgeMap.map(({ status }) => status), [
    "部分证实", "部分证实", "未证实", "未证实", "未证实",
  ]);
});

test("v2 assembles role fit, comparison targets and the portfolio", () => {
  const validated = validateV2Input(structuredClone(example), report);
  assert.deepEqual(validated.roleFit.roles.map(({ fitLabel }) => fitLabel), ["强", "中", "弱"]);
  assert.deepEqual(validated.targets.map(({ id }) => id), ["T1", "T2"]);
  // 对比目标的覆盖度按自己的 items 聚合，不借用当前 JD 的分级。
  assert.deepEqual(validated.targets[0].coverage.must, {
    total: 2, verified: 1, partial: 0, unverified: 1, "not-implemented": 0,
  });
  assert.equal(validated.portfolio.projects.length, 2);
  assert.deepEqual(validated.portfolio.projects[0].bestFor, ["Java 后端", "校招后端"]);
});

test("orderFollowups returns a pre-order tree and keeps the original indexes", () => {
  const followups = [
    { question: "A", depth: 1, parentFollowup: null },
    { question: "B", depth: 1, parentFollowup: null },
    { question: "A-1", depth: 2, parentFollowup: 0 },
    { question: "A-1-1", depth: 3, parentFollowup: 2 },
  ];
  assert.deepEqual(orderFollowups(followups).map(({ question, index }) => `${question}#${index}`), [
    "A#0", "A-1#2", "A-1-1#3", "B#1",
  ]);
});
