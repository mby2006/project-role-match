export class EvidenceRefError extends Error {
  constructor(message) {
    super(message);
    this.name = "EvidenceRefError";
  }
}

export function evidenceId(citation) {
  return `${citation.path}:${citation.startLine}`;
}

export const evidenceLayerLabels = {
  entry: "入口",
  implementation: "实现",
  integration: "接入",
  runtime: "运行",
};

const briefLayerPriority = { implementation: 0, integration: 1, runtime: 2, entry: 3 };

export function formatBriefEvidence(evidence = []) {
  const ranked = [...evidence].sort(
    (a, b) => (briefLayerPriority[a.layer] ?? 9) - (briefLayerPriority[b.layer] ?? 9),
  );
  const sources = new Map();
  for (const citation of ranked) {
    if (sources.has(citation.path)) continue;
    sources.set(citation.path, `${evidenceId(citation)}（${evidenceLayerLabels[citation.layer] ?? "证据"}）`);
    if (sources.size === 2) break;
  }
  return [...sources.values()].join(" · ");
}

export function buildEvidenceIndex(matches) {
  const index = new Map();
  for (const [matchIndex, { title, evidence }] of matches.entries()) {
    for (const [citationIndex, citation] of evidence.entries()) {
      const id = evidenceId(citation);
      const field = `matches[${matchIndex}].evidence[${citationIndex}]`;
      const entry = index.get(id);
      if (!entry) {
        index.set(id, { citations: [citation], matchTitles: new Set([title]), field });
        continue;
      }
      const [first] = entry.citations;
      if (citation.layer !== first.layer) {
        throw new EvidenceRefError(`${field}.layer conflicts with ${entry.field}.layer for source evidence ID ${JSON.stringify(id)}; use the same layer for the same citation.`);
      }
      if (citation.endLine !== first.endLine || citation.excerpt !== first.excerpt) {
        throw new EvidenceRefError(`${field}.excerpt conflicts with ${entry.field}.excerpt for source evidence ID ${JSON.stringify(id)}; use the same line range and excerpt for the same citation.`);
      }
      entry.matchTitles.add(title);
    }
  }
  for (const [id, { citations, matchTitles }] of index) {
    index.set(id, { id, citations, matchTitles: [...matchTitles] });
  }
  return index;
}

export function resolveEvidenceRefs(refs, kindsById, sourceIndex, allowedKinds, field) {
  const expected = `expected reference type: ${[...allowedKinds].join(" or ")}.`;
  return refs.map((ref, index) => {
    const path = `${field}[${index}]`;
    if (typeof ref !== "string" || !ref.trim() || /[\r\n]/.test(ref)) {
      throw new EvidenceRefError(`${path} must be a non-empty single-line string; ${expected}`);
    }
    const id = ref.trim();
    const kind = kindsById.get(id);
    if (!kind) throw new EvidenceRefError(`${path} references unknown id ${JSON.stringify(id)}; ${expected}`);
    if (!allowedKinds.has(kind)) {
      throw new EvidenceRefError(`${path} references ${JSON.stringify(id)} of type ${kind}; ${expected}`);
    }
    return kind === "source" ? { kind, ...sourceIndex.get(id) } : { id, kind };
  });
}

export function collectBulletProvenance(bullet, metricsById, contributionsById) {
  const evidenceIds = new Set((bullet.evidenceRefs ?? []).map((ref) => ref.trim()));
  const metricIds = new Set([
    ...(bullet.metricsRefs ?? []).map((ref) => ref.trim()),
    ...evidenceIds,
  ]);
  return {
    metrics: [...metricIds].map((id) => metricsById.get(id)).filter(Boolean),
    contributions: [...evidenceIds].map((id) => contributionsById.get(id)).filter(Boolean),
  };
}
