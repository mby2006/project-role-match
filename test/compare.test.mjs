import assert from "node:assert/strict";
import test from "node:test";
import {
  buildComparison, renderCompareHtml, renderCompareMarkdown,
} from "../project-role-match/bin/report-compare.mjs";

function receipt({ generatedAt, items, highlights = [], citations = 5, warnings = [] }) {
  return {
    schema: "project-role-match.receipt/1",
    generatedAt,
    ok: true,
    role: "Java 后端工程师",
    revision: "git abc123",
    jd: { source: "role-baseline", label: "Java 后端通用画像", items },
    highlights,
    summary: { matches: 1, citations, questions: 3, categories: ["数据库与数据一致性"], gaps: 1 },
    quality: { profile: "strict", ok: true, gates: [], errors: [], warnings },
  };
}

const before = receipt({
  generatedAt: "2026-11-20T09:00:00.000Z",
  citations: 3,
  items: [
    { id: "JD-01", text: "接口设计", priority: "must", level: "unverified" },
    { id: "JD-02", text: "数据库约束", priority: "must", level: "partial" },
    { id: "JD-03", text: "高并发压测", priority: "plus", level: "unverified" },
  ],
});

const after = receipt({
  generatedAt: "2026-12-03T02:00:00.000Z",
  citations: 8,
  highlights: ["防止重复预约"],
  items: [
    { id: "JD-01", text: "接口设计", priority: "must", level: "verified" },
    { id: "JD-02", text: "数据库约束", priority: "must", level: "verified" },
    { id: "JD-03", text: "高并发压测", priority: "plus", level: "verified" },
    { id: "JD-04", text: "缓存设计", priority: "plus", level: "unverified" },
  ],
});

test("compare turns two receipts into per-item level changes", () => {
  const comparison = buildComparison(before, after);
  assert.equal(comparison.mustChanges.find(({ id }) => id === "JD-01").kind, "upgraded");
  assert.equal(comparison.mustChanges.find(({ id }) => id === "JD-01").kind === "upgraded", true);
  assert.equal(comparison.plusChanges.find(({ id }) => id === "JD-04").kind, "added");
  assert.deepEqual(comparison.mustImproved.map(({ id }) => id), ["JD-01", "JD-02"]);
  assert.deepEqual(comparison.remaining.map(({ id }) => id), ["JD-04"]);
  assert.deepEqual(comparison.highlightsAdded, ["防止重复预约"]);
  assert.equal(comparison.evidenceDelta, 5);
  // 头部摘要要能直接回答「上次几条必备没过、这次几条证了」。
  assert.match(comparison.headline, /必备项有证据 1\/2 → 2\/2/);
  assert.match(comparison.headline, /2 条必备项升级/);
});

test("compare downgrades and removals are called out, not hidden", () => {
  const comparison = buildComparison(after, before);
  assert.equal(comparison.mustChanges.find(({ id }) => id === "JD-01").kind, "downgraded");
  // JD-04 在 after 里是加分项，反向对比时落在 plusChanges。
  assert.equal(comparison.plusChanges.find(({ id }) => id === "JD-04").kind, "removed");
  assert.deepEqual(comparison.mustRegressed.map(({ id }) => id), ["JD-01", "JD-02"]);
  assert.deepEqual(comparison.highlightsRemoved, ["防止重复预约"]);
});

test("compare refuses receipts that carry no per-item conclusions", () => {
  const legacy = { ...before };
  delete legacy.jd;
  assert.throws(() => buildComparison(legacy, after), /carries no jd\.items/);
  assert.throws(() => buildComparison({ ...before, schema: "other/1" }, after), /unsupported receipt schema/);
});

test("compare checks that receipt summary counts are non-negative safe integers", () => {
  for (const value of ["5", "<计数>", null, -1, 1.5, Number.MAX_SAFE_INTEGER + 1, { count: 5 }]) {
    const invalid = { ...before, summary: { ...before.summary, citations: value } };
    assert.throws(() => buildComparison(invalid, after), /before receipt summary\.citations must be a non-negative safe integer/);
  }
  assert.throws(() => buildComparison(before, { ...after, summary: { ...after.summary, matches: -1 } }),
    /after receipt summary\.matches must be a non-negative safe integer/);
  assert.equal(buildComparison({ ...before, summary: {} }, after).before.citations, 0);
});

test("compare records an old requirement as removed and a new requirement as added when their ID is reused", () => {
  const changedText = structuredClone(after);
  changedText.jd.items[0].text = "缓存预热";
  const comparison = buildComparison(before, changedText);
  const reused = comparison.mustChanges.filter(({ id }) => id === "JD-01");
  assert.deepEqual(reused.map(({ text, kind }) => [text, kind]), [["接口设计", "removed"], ["缓存预热", "added"]]);
  assert.deepEqual(comparison.mustImproved.map(({ id }) => id), ["JD-02"]);
  assert.match(renderCompareMarkdown(comparison), /\| JD-01 \| 缓存预热 \| — \| 已证实 \| \+ 新增 \|/);
  assert.match(renderCompareHtml(comparison), /data-kind="removed"><td class="id">JD-01<\/td><td>接口设计<\/td>/);
});

test("compare only pairs requirements with the same JD identity", () => {
  for (const different of [
    { ...after, jd: { ...after.jd, source: "user-provided" } },
    { ...after, jd: { ...after.jd, label: "另一个岗位画像" } },
    { ...after, jd: { ...after.jd, label: "" } },
    { ...after, role: "全栈工程师" },
  ]) {
    const comparison = buildComparison(before, different);
    assert.deepEqual(comparison.mustImproved, []);
    assert.deepEqual(comparison.mustRegressed, []);
    assert.deepEqual(comparison.mustChanges.filter(({ id }) => id === "JD-01").map(({ kind }) => kind), ["removed", "added"]);
  }
  const equivalent = structuredClone(after);
  equivalent.jd.items[0].text = " 接口设计 ";
  assert.equal(buildComparison(before, equivalent).mustChanges[0].kind, "upgraded");
});

test("compare separates supplied JDs with the same label but different roles", () => {
  const suppliedBefore = { ...before, jd: { ...before.jd, source: "user-provided", label: "目标公司 JD" } };
  const suppliedAfter = { ...after, jd: { ...after.jd, source: "user-provided", label: "目标公司 JD" } };
  const comparison = buildComparison(suppliedBefore, { ...suppliedAfter, role: "Web 前端工程师" });
  const matchingId = comparison.mustChanges.filter(({ id }) => id === "JD-01");
  assert.deepEqual(matchingId.map(({ kind }) => kind), ["removed", "added"]);
  assert.deepEqual(comparison.mustImproved, []);
  assert.match(renderCompareMarkdown(comparison), /接口设计.*移除/);
  assert.match(renderCompareMarkdown(comparison), /接口设计.*新增/);

  // Repeated analyses of the same role and older receipts without a role can still be paired.
  for (const compatible of [suppliedAfter, { ...suppliedAfter, role: undefined }]) {
    assert.equal(buildComparison(suppliedBefore, compatible).mustChanges[0].kind, "upgraded");
  }
});

test("compare renders ordinary angle brackets in receipt text as text", () => {
  const plain = structuredClone(after);
  plain.role = "Java <后端> & 平台";
  plain.jd.label = "职位 <说明>";
  plain.jd.items[0].text = "处理 <查询>";
  const comparison = buildComparison(before, plain);
  for (const render of [renderCompareMarkdown, renderCompareHtml]) {
    const output = render(comparison);
    assert.match(output, /Java &lt;后端&gt; &amp; 平台/);
    assert.match(output, /职位 &lt;说明&gt;/);
    assert.match(output, /处理 &lt;查询&gt;/);
    assert.doesNotMatch(output, /<(?:后端|说明|查询)>/);
  }
});

test("comparison bodies depend on receipt labels and conclusions, independent of generatedAt", () => {
  const first = buildComparison(before, after);
  const second = buildComparison({ ...before, generatedAt: "2030-01-04T12:34:00.000Z" }, { ...after, generatedAt: "2030-01-05T00:01:00.000Z" });
  for (const render of [renderCompareMarkdown, renderCompareHtml]) {
    const body = render(first);
    assert.equal(body, render(second));
    assert.match(body, /上次.*Java 后端通用画像/);
    assert.match(body, /这次.*Java 后端通用画像/);
    assert.doesNotMatch(body, /2026-11-20|2026-12-03/);
  }
});

test("compare renders the same story in Markdown and HTML", () => {
  const comparison = buildComparison(before, after);
  const markdown = renderCompareMarkdown(comparison);
  assert.match(markdown, /# 两次报告对比 · Java 后端工程师/);
  assert.match(markdown, /\| JD-01 \| 接口设计 \| 未证实 \| 已证实 \| ↑ 明显提升 \|/);
  assert.match(markdown, /加分项有证据：0\/1 → 1\/2/);
  assert.match(markdown, /这次仍未解决[\s\S]*JD-04/);
  assert.match(markdown, /不重新核对源码/);

  const html = renderCompareHtml(comparison);
  assert.match(html, /<title>两次报告对比 · Java 后端工程师<\/title>/);
  assert.match(html, /data-kind="upgraded"/);
  assert.match(html, /class="headline"/);
  assert.match(html, /<dt>加分项有证据<\/dt><dd>0\/1 → 1\/2<\/dd>/);
  assert.doesNotMatch(html, /https?:\/\//);
});
