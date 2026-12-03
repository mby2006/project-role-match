import assert from "node:assert/strict";
import test from "node:test";
import {
  buildEvidenceIndex, collectBulletProvenance, evidenceId, resolveEvidenceRefs,
} from "../project-role-match/bin/report-evidence.mjs";

const citation = { path: "src/bookings.mjs", startLine: 6 };
const sourceId = "src/bookings.mjs:6";

test("evidence ids use the source path and starting line", () => {
  assert.equal(evidenceId(citation), sourceId);
});

test("evidence index folds identical citations and keeps all their match titles in report order", () => {
  const index = buildEvidenceIndex([
    { title: "First", evidence: [citation, citation] },
    { title: "Second", evidence: [{ ...citation }] },
  ]);
  assert.deepEqual(index.get(sourceId), {
    id: sourceId,
    citations: [citation],
    matchTitles: ["First", "Second"],
  });
});

test("reference resolution enforces allowed kinds and preserves input order and duplicates", () => {
  const index = buildEvidenceIndex([{ title: "First", evidence: [citation] }]);
  const kinds = new Map([[sourceId, "source"], ["contrib-1", "contribution"], ["metric-1", "metric"]]);
  const sourceOnly = new Set(["source"]);
  const allKinds = new Set(["source", "contribution", "metric"]);
  const field = "jd.items[0].evidenceRefs";
  assert.throws(
    () => resolveEvidenceRefs(["metric-1"], kinds, index, sourceOnly, field),
    /jd\.items\[0\]\.evidenceRefs\[0\].*metric.*source/i,
  );
  assert.throws(
    () => resolveEvidenceRefs(["nope.mjs:1"], kinds, index, sourceOnly, field),
    /jd\.items\[0\]\.evidenceRefs\[0\].*unknown.*source/i,
  );
  const refs = resolveEvidenceRefs(["metric-1", sourceId, "contrib-1", sourceId], kinds, index, allKinds, "bullet.evidenceRefs");
  const source = { kind: "source", ...index.get(sourceId) };
  assert.deepEqual(refs, [ { id: "metric-1", kind: "metric" }, source, { id: "contrib-1", kind: "contribution" }, source ]);
});

test("bullet provenance deduplicates references and preserves their order", () => {
  const firstMetric = { id: "metric-1" };
  const secondMetric = { id: "metric-2" };
  const thirdMetric = { id: "metric-3" };
  const firstContribution = { id: "contrib-1" };
  const secondContribution = { id: "contrib-2" };
  const metrics = new Map([firstMetric, secondMetric, thirdMetric].map((item) => [item.id, item]));
  const contributions = new Map([firstContribution, secondContribution].map((item) => [item.id, item]));
  const bullet = {
    metricsRefs: [" metric-2 ", "metric-1", "metric-2"],
    evidenceRefs: ["metric-3", "contrib-2", "metric-1", "contrib-1", " contrib-2 ", "metric-3"],
  };
  assert.deepEqual(collectBulletProvenance(bullet, metrics, contributions), {
    metrics: [secondMetric, firstMetric, thirdMetric],
    contributions: [secondContribution, firstContribution],
  });
});

test("bullet provenance skips unknown, source, and unreferenced entries", () => {
  const metrics = new Map([["metric-1", { id: "metric-1" }]]);
  const contributions = new Map([["contrib-1", { id: "contrib-1" }]]);
  const bullet = { metricsRefs: ["unknown-metric", "contrib-1"], evidenceRefs: [sourceId, "unknown-evidence"] };
  assert.deepEqual(collectBulletProvenance(bullet, metrics, contributions), { metrics: [], contributions: [] });
});
