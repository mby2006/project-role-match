import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { evaluateReportQuality } from "../project-role-match/bin/report-quality.mjs";
import { buildStudyData, validateStudyInput } from "../project-role-match/bin/report-study.mjs";
import { buildV2Data, validateV2Input } from "../project-role-match/bin/report-v2.mjs";

const root = await realpath(fileURLToPath(new URL("../examples/booking/", import.meta.url)));
const fixture = JSON.parse(await readFile(new URL("../examples/booking-study-report.json", import.meta.url)));

async function evaluate(profile, mutate = () => {}) {
  const input = structuredClone(fixture);
  mutate(input);
  const report = { matches: input.matches, gaps: input.gaps };
  const stage = "study";
  const v2 = buildV2Data(report, validateV2Input(input, report, { stage, version: 3 }));
  v2.study = buildStudyData(report, await validateStudyInput(input, report, { root, v2 }));
  return evaluateReportQuality({ input, report, profile, v2, schemaVersion: "3", stage });
}

test("strict study accepts the fixture without interview deliverable gates", async () => {
  const quality = await evaluate("strict");
  assert.deepEqual(quality.errors, []);
  assert.equal(quality.ok, true);
  assert.deepEqual(quality.gates.slice(3).map(({ id }) => id), ["jd-evidence", "learnability", "study-depth", "knowledge"]);
});

for (const [name, mutate, gate, message] of [
  ["short route", (input) => input.readingRoute.forEach((stop) => { stop.minutes = 5; }), "learnability", /minutes/],
  ["shallow goal", (input) => { input.readingRoute[0].goal = "读代码"; }, "study-depth", /readingRoute\[0\]\.goal/],
  ["insufficient tracks", (input) => input.knowledgeMap.forEach((topic) => { topic.track = "SQL"; }), "knowledge", /track/],
  ["missing practice target", (input) => { input.matches[0].ownership.target = "L3"; }, "learnability", /ownership\.target/],
]) {
  test(`${name} warns under standard and fails under strict`, async () => {
    for (const profile of ["standard", "strict"]) {
      const quality = await evaluate(profile, mutate);
      const result = quality.gates.find(({ id }) => id === gate);
      assert.equal(quality.ok, profile === "standard");
      assert.ok(result.issues.some(({ message: issue }) => message.test(issue)));
      assert.equal(result.status, profile === "standard" ? "warn" : "fail");
    }
  });
}

test("placeholders are hard errors and repeated sentences are warnings in both profiles", async () => {
  for (const profile of ["standard", "strict"]) {
    const quality = await evaluate(profile, (input) => {
      input.readingRoute[1].title = "这里是 TBD";
      const repeated = "这是需要定位到字段和代码才能解释清楚的重复描述";
      input.readingRoute.slice(0, 3).forEach((stop) => { stop.goal = repeated; });
    });
    assert.ok(quality.errors.some((message) => /readingRoute\[1\]\.title.*占位符/.test(message)));
    assert.ok(quality.warnings.some((message) => /readingRoute\[0\]\.goal.*同一句/.test(message)));
  }
});
