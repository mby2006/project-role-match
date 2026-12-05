import assert from "node:assert/strict";
import { readFile, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { studyCoverageChecks, validateStudyInput } from "../project-role-match/bin/report-study.mjs";
import { validateV2Input } from "../project-role-match/bin/report-v2.mjs";

const root = await realpath(fileURLToPath(new URL("../examples/booking/", import.meta.url)));
const fixture = JSON.parse(await readFile(new URL("../examples/booking-study-report.json", import.meta.url)));

async function validate(mutate = () => {}) {
  const input = structuredClone(fixture);
  mutate(input);
  const report = { matches: input.matches };
  const v2 = validateV2Input(input, report, { stage: "study", version: 3 });
  return validateStudyInput(input, report, { root, v2 });
}

const invalid = [
  ["missing field", (input) => delete input.projectProfile, "projectProfile"],
  ["missing module path", (input) => { input.projectProfile.modules[0].paths = ["missing.mjs"]; }, "projectProfile.modules[0].paths[0]"],
  ["missing symbol", (input) => { input.readingRoute[0].symbols = ["rerank"]; }, "readingRoute[0].symbols[0]", /rerank.*bookings\.mjs/],
  ["nonconsecutive order", (input) => { input.readingRoute[1].order = 3; }, "readingRoute[1].order"],
  ["cycle", (input) => { input.exercises[0].dependsOn = ["EX2"]; }, "exercises[1].dependsOn[2]"],
  ["incorrect tier", (input) => { input.projectProfile.verdict.tier = "A"; }, "projectProfile.verdict.tier", /rubric.*C/],
  ["insufficient role directions", (input) => input.roleFit.roles.pop(), "roleFit.roles"],
  ["missing track", (input) => delete input.knowledgeMap[0].track, "knowledgeMap[0].track"],
  ["unknown reading reference", (input) => { input.knowledgeMap[0].readThis = ["R99"]; }, "knowledgeMap[0].readThis[0]"],
  ["invalid entry line", (input) => { input.projectProfile.modules[0].entry = "bookings.mjs:999"; }, "projectProfile.modules[0].entry"],
];
for (const [name, mutate, field, message] of invalid) {
  test(`study validation rejects ${name}`, async () => {
    await assert.rejects(validate(mutate), (error) => {
      assert.equal(error.field, field);
      if (message) assert.match(error.message, message);
      return true;
    });
  });
}

test("study validation preserves the supported example and computes C", async () => {
  const study = await validate();
  assert.equal(study.projectProfile.verdict.tier, "C");
  assert.equal(study.matchesByTitle.get(fixture.matches[0].title).ownership.target, "L2");
  assert.ok(studyCoverageChecks(study).every(({ passes }) => passes));
});

for (const [name, mutate, message] of [
  ["highlight without reading stop", (input) => input.readingRoute.forEach((stop) => { stop.highlightRefs = []; }), /decision\.highlights\[0\].*readingRoute/],
  ["plan missing a stop", (input) => input.studyPlan.days[1].items.shift(), /studyPlan.*R2/],
  ["target without matching exercise", (input) => { input.matches[0].ownership.target = "L3"; }, /ownership\.target.*L3/],
]) {
  test(`study coverage detects ${name}`, async () => {
    const checks = studyCoverageChecks(await validate(mutate));
    assert.ok(checks.some((check) => !check.passes && message.test(check.message)));
  });
}
