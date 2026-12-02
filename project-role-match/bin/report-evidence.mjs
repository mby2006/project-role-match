export class EvidenceRefError extends Error {
  constructor(message) {
    super(message);
    this.name = "EvidenceRefError";
  }
}

export function evidenceId(citation) {
  return `${citation.path}:${citation.startLine}`;
}

export function buildEvidenceIndex(matches) {
  const index = new Map();
  for (const { title, evidence } of matches) {
    for (const citation of evidence) {
      const id = evidenceId(citation);
      if (!index.has(id)) index.set(id, { id, citations: [], matchTitles: new Set() });
      const entry = index.get(id);
      entry.citations.push(citation);
      entry.matchTitles.add(title);
    }
  }
  for (const entry of index.values()) entry.matchTitles = [...entry.matchTitles];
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
