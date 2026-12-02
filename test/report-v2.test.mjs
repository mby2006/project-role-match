import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  buildV2Data, formatBulletProvenance, validateV2Input,
} from "../project-role-match/bin/report-v2.mjs";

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
    name: "a behavior bullet that smuggles in a quantified number",
    mutate: (input) => { input.matches[0].resumeBullets[0].text = "用组合唯一约束处理重复预约，重复预约从 3 次/日降到 0。"; },
    error: /matches\[0\]\.resumeBullets\[0\]\.text contains a quantified claim but metricsRefs is empty/,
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

test("v2 accepts an empty highlight list when nothing matches the role", () => {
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
  assert.deepEqual(validated.decision.highlights, []);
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
