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

test("compare renders the same story in Markdown and HTML", () => {
  const comparison = buildComparison(before, after);
  const markdown = renderCompareMarkdown(comparison);
  assert.match(markdown, /# 两次报告对比 · Java 后端工程师/);
  assert.match(markdown, /\| JD-01 \| 接口设计 \| 未证实 \| 已证实 \| ↑ 明显提升 \|/);
  assert.match(markdown, /这次仍未解决[\s\S]*JD-04/);
  assert.match(markdown, /不重新核对源码/);

  const html = renderCompareHtml(comparison);
  assert.match(html, /<title>两次报告对比 · Java 后端工程师<\/title>/);
  assert.match(html, /data-kind="upgraded"/);
  assert.match(html, /class="headline"/);
  assert.doesNotMatch(html, /https?:\/\//);
});
