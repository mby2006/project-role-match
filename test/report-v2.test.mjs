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
    evidence: [
      { path: "bookings.mjs", startLine: 2 },
      { path: "bookings.mjs", startLine: 6 },
      { path: "schema.sql", startLine: 5 },
    ],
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
    name: "a first-person claim in a source bullet",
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
