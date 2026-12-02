import assert from "node:assert/strict";
import test from "node:test";
import { evaluateReportQuality } from "../project-role-match/bin/report-quality.mjs";

const citation = { path: "a.mjs", startLine: 1 };

function qualityFixture() {
  return {
    input: { matches: [{ category: "C" }] },
    report: {
      matches: [{
        title: "A",
        category: "C",
        analysis: { flow: "f", tradeoffs: "t", limits: "l" },
        questions: [
          { question: "Q1", answer: "A1" },
          { question: "Q2", answer: "A2" },
          { question: "Q3", answer: "A3" },
        ],
        evidence: [citation, { path: "a.mjs", startLine: 2 }],
      }],
      gaps: [],
    },
    coverage: ["C"],
  };
}

function v2Fixture(profile) {
  return {
    ...qualityFixture(),
    profile,
    schemaVersion: "2",
    v2: {
      jdItems: [{ id: "JD-1", level: "verified", refs: [citation], note: "" }],
      decision: { highlights: ["A"] },
      deliverablesByTitle: new Map([["A", { resumeBullets: [{}], followups: [{}] }]]),
    },
  };
}

test("v1 quality evaluates only structure, questions and coverage", () => {
  const quality = evaluateReportQuality({
    ...qualityFixture(),
    profile: "strict",
    schemaVersion: "1",
    v2: null,
  });

  assert.equal(quality.ok, true);
  assert.deepEqual(quality.gates.map(({ id }) => id), ["structure", "questions", "coverage"]);
  assert.deepEqual(quality.errors, []);
  assert.deepEqual(quality.warnings, []);
});

test("v2 strict quality passes all five gates and checks the JD item and highlight", () => {
  const quality = evaluateReportQuality(v2Fixture("strict"));

  assert.equal(quality.ok, true);
  assert.deepEqual(quality.gates.map(({ id }) => id), [
    "structure", "questions", "coverage", "jd-evidence", "deliverables",
  ]);
  assert.deepEqual(quality.gates.slice(3), [
    { id: "jd-evidence", status: "pass", checked: 1, total: 1, issues: [] },
    { id: "deliverables", status: "pass", checked: 1, total: 1, issues: [] },
  ]);
  assert.deepEqual(quality.errors, []);
  assert.deepEqual(quality.warnings, []);
});

for (const [profile, status, severity] of [
  ["standard", "warn", "warning"],
  ["strict", "fail", "error"],
]) {
  const strict = profile === "strict";

  test(`v2 ${profile} quality flags an unverified JD item without evidence or a note`, () => {
    const fixture = v2Fixture(profile);
    fixture.v2.jdItems[0] = { id: "JD-1", level: "unverified", refs: [], note: "" };
    const quality = evaluateReportQuality(fixture);
    const message = "jd item JD-1 (unverified) has neither a source reference nor a gap note; add evidence or explain the gap in note (jd-evidence)";

    assert.equal(quality.ok, !strict);
    assert.deepEqual(quality.gates.find(({ id }) => id === "jd-evidence"), {
      id: "jd-evidence", status, checked: 0, total: 1, issues: [{ severity, message }],
    });
    assert.deepEqual(quality.errors, strict ? [message] : []);
    assert.deepEqual(quality.warnings, strict ? [] : [message]);
  });

  test(`v2 ${profile} quality flags a highlight with only one source citation`, () => {
    const fixture = v2Fixture(profile);
    fixture.report.matches[0].evidence = [citation];
    const quality = evaluateReportQuality(fixture);
    const message = 'highlight "A" has 1 distinct source citation; at least 2 distinct source citations required (deliverables)';

    assert.equal(quality.ok, !strict);
    assert.deepEqual(quality.gates.find(({ id }) => id === "deliverables"), {
      id: "deliverables", status, checked: 0, total: 1, issues: [{ severity, message }],
    });
    assert.deepEqual(quality.errors, strict ? [message] : []);
    assert.deepEqual(quality.warnings, strict ? [] : [message]);
  });

  test(`v2 ${profile} quality ${strict ? "blocks" : "warns about"} missing bullets and followups`, () => {
    const fixture = v2Fixture(profile);
    fixture.v2.deliverablesByTitle.set("A", { resumeBullets: [], followups: [] });
    const quality = evaluateReportQuality(fixture);
    const messages = [
      'highlight "A" has no resume bullet; the pack promises one per highlight (deliverables)',
      'highlight "A" has no followup tree; the pack promises one per highlight (deliverables)',
    ];

    assert.equal(quality.ok, !strict);
    assert.deepEqual(quality.gates.find(({ id }) => id === "deliverables"), {
      id: "deliverables",
      status,
      checked: 1,
      total: 1,
      issues: messages.map((message) => ({ severity, message })),
    });
    assert.deepEqual(quality.errors, strict ? messages : []);
    assert.deepEqual(quality.warnings, strict ? [] : messages);
  });
}
