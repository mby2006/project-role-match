import {
  buildEvidenceIndex, collectBulletProvenance, EvidenceRefError, resolveEvidenceRefs,
} from "./report-evidence.mjs";

const v2Levels = new Set(["verified", "partial", "unverified", "not-implemented"]);
const v2StatusByLevel = {
  verified: "已证实",
  partial: "部分证实",
  unverified: "未证实",
  "not-implemented": "明确未实现",
};
const v2Priorities = new Set(["must", "plus"]);
const v2CandidateLevels = new Set(["campus", "experienced", "unknown"]);
const v2Layers = new Set(["source", "user-confirmed", "gap"]);
const v2Kinds = new Set(["result", "behavior"]);
const scriptKeys = ["1min", "3min", "5min"];
const firstPersonClaim = /(?:我|本人|我们|团队)(?:设计|做|实现|写|负责|开发|主导|搭建)/;

function v2Error(message) {
  throw new Error(`schemaVersion 2 input error: ${message}`);
}

function resolveV2Refs(...args) {
  try {
    return resolveEvidenceRefs(...args);
  } catch (error) {
    if (error instanceof EvidenceRefError) v2Error(error.message);
    throw error;
  }
}

function v2Text(value, name, { singleLine = false } = {}) {
  if (typeof value !== "string" || !value.trim() || (singleLine && /[\r\n]/.test(value))) {
    v2Error(`${name} must be a non-empty ${singleLine ? "single-line " : ""}string.`);
  }
  return value.trim();
}

function v2Array(value, name, min = 0) {
  if (!Array.isArray(value) || value.length < min) {
    v2Error(`${name} must be an array with at least ${min} item(s).`);
  }
  return value;
}

function v2Enum(value, allowed, name) {
  if (!allowed.has(value)) {
    v2Error(`${name} must be one of ${[...allowed].join(", ")}; got ${JSON.stringify(value)}.`);
  }
  return value;
}

function normalizeAvoidText(text) {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

// Validate v2 fields and resolve references against the normalized report.
function validateV2Input(input, report) {
  const jd = input.jd;
  if (!jd || typeof jd !== "object" || Array.isArray(jd)) v2Error("jd is required and must be an object.");
  const jdSource = v2Enum(v2Text(jd.source, "jd.source"), new Set(["user-provided", "role-baseline"]), "jd.source");
  const jdLabel = v2Text(jd.label, "jd.label");
  const rawJdItems = v2Array(jd.items, "jd.items", 1);
  const seenJdIds = new Set();
  const jdItems = rawJdItems.map((raw, index) => {
    const field = `jd.items[${index}]`;
    const id = v2Text(raw?.id, `${field}.id`, { singleLine: true });
    if (seenJdIds.has(id)) v2Error(`${field}.id duplicates ${JSON.stringify(id)}; use a unique id.`);
    seenJdIds.add(id);
    const text = v2Text(raw.text, `${field}.text`, { singleLine: true });
    const priority = v2Enum(v2Text(raw.priority, `${field}.priority`), v2Priorities, `${field}.priority`);
    const level = v2Enum(v2Text(raw.level, `${field}.level`), v2Levels, `${field}.level`);
    const status = v2StatusByLevel[level];
    if (raw.status !== undefined && raw.status !== status) {
      v2Error(`${field}.status must not be hand-set; level ${JSON.stringify(level)} maps to ${JSON.stringify(status)}. Remove status or correct level.`);
    }
    const evidenceRefs = v2Array(raw.evidenceRefs ?? [], `${field}.evidenceRefs`);
    const note = raw.note === undefined ? "" : v2Text(raw.note, `${field}.note`);
    return { id, text, priority, level, status, evidenceRefs, note };
  });

  const candidate = input.candidate;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    v2Error("candidate is required and must be an object.");
  }
  const cLevel = v2Enum(v2Text(candidate.level, "candidate.level"), v2CandidateLevels, "candidate.level");
  const contribution = v2Array(candidate.contribution, "candidate.contribution").map((raw, index) => {
    const field = `candidate.contribution[${index}]`;
    const id = v2Text(raw?.id, `${field}.id`, { singleLine: true });
    if (!id.startsWith("contrib-")) v2Error(`${field}.id must start with "contrib-".`);
    const text = v2Text(raw.text, `${field}.text`);
    const source = v2Enum(v2Text(raw.source, `${field}.source`), new Set(["chat", "uploaded-doc"]), `${field}.source`);
    const quote = source === "chat"
      ? v2Text(raw.quote, `${field}.quote`)
      : (raw.quote === undefined ? "" : v2Text(raw.quote, `${field}.quote`));
    return { id, text, source, quote };
  });
  const metrics = v2Array(candidate.metrics, "candidate.metrics").map((raw, index) => {
    const field = `candidate.metrics[${index}]`;
    const id = v2Text(raw?.id, `${field}.id`, { singleLine: true });
    if (!id.startsWith("metric-")) v2Error(`${field}.id must start with "metric-".`);
    return {
      id,
      label: v2Text(raw.label, `${field}.label`, { singleLine: true }),
      value: v2Text(raw.value, `${field}.value`, { singleLine: true }),
      source: v2Text(raw.source, `${field}.source`, { singleLine: true }),
      measurement: v2Text(raw.measurement, `${field}.measurement`),
    };
  });
  const avoid = v2Array(candidate.avoid, "candidate.avoid").map((raw, index) => {
    const field = `candidate.avoid[${index}]`;
    const id = v2Text(raw?.id, `${field}.id`, { singleLine: true });
    if (!id.startsWith("avoid-")) v2Error(`${field}.id must start with "avoid-".`);
    return { id, text: v2Text(raw.text, `${field}.text`, { singleLine: true }) };
  });
  const avoidTerms = avoid.map(({ text }) => ({ text, normalized: normalizeAvoidText(text) }));
  const checkAvoid = (text, field) => {
    const normalized = normalizeAvoidText(text);
    const match = avoidTerms.find((term) => normalized.includes(term.normalized));
    if (match) v2Error(`${field} contains excluded candidate.avoid text ${JSON.stringify(match.text)}.`);
  };
  const decision = input.decision;
  if (!decision || typeof decision !== "object" || Array.isArray(decision)) {
    v2Error("decision is required and must be an object.");
  }
  const decisionData = {
    conclusion: v2Text(decision.conclusion, "decision.conclusion"),
    pitch: v2Text(decision.pitch, "decision.pitch"),
    suitableRoles: v2Text(decision.suitableRoles, "decision.suitableRoles"),
    highlights: v2Array(decision.highlights, "decision.highlights", 1).map(
      (raw, index) => v2Text(raw, `decision.highlights[${index}]`, { singleLine: true }),
    ),
  };
  if (decisionData.highlights.length > 3) v2Error("decision.highlights must contain at most 3 items.");

  const rawMatches = v2Array(input.matches, "matches");
  const knownTitles = new Set(rawMatches.map((match, index) => v2Text(match?.title, `matches[${index}].title`, { singleLine: true })));
  const highlightTitles = new Set();
  for (const [index, highlight] of decisionData.highlights.entries()) {
    if (highlightTitles.has(highlight)) {
      v2Error(`decision.highlights[${index}] duplicates ${JSON.stringify(highlight)}; list each highlight once.`);
    }
    highlightTitles.add(highlight);
    if (!knownTitles.has(highlight)) {
      v2Error(`decision.highlights contains ${JSON.stringify(highlight)} which is not any matches[].title.`);
    }
  }

  const sourceIndex = buildEvidenceIndex(report.matches);
  const kindsById = new Map();
  for (const { id } of contribution) kindsById.set(id, "contribution");
  for (const { id } of metrics) kindsById.set(id, "metric");
  for (const id of sourceIndex.keys()) kindsById.set(id, "source");
  const deliverableKinds = new Set(["source", "contribution", "metric"]);
  const jdKinds = new Set(["source"]);

  const deliverables = rawMatches.map((match, index) => {
    const field = `matches[${index}]`;
    const title = v2Text(match.title, `${field}.title`, { singleLine: true });
    const isHighlight = highlightTitles.has(title);
    const { pitch, scripts, scriptRefs: rawScriptRefs } = match;
    if (isHighlight || pitch !== undefined) v2Text(pitch, `${field}.pitch`);

    let scriptRefs;
    if (isHighlight || scripts !== undefined || rawScriptRefs !== undefined) {
      if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) {
        v2Error(`${field}.scripts is required and must be an object with 1min/3min/5min for highlights or when scriptRefs is provided.`);
      }
      for (const key of scriptKeys) v2Text(scripts[key], `${field}.scripts.${key}`);

      const refsField = `${field}.scriptRefs`;
      if (!rawScriptRefs || typeof rawScriptRefs !== "object" || Array.isArray(rawScriptRefs)) {
        v2Error(`${refsField} is required and must be an object with 1min/3min/5min when scripts is provided.`);
      }
      for (const key of Object.keys(rawScriptRefs)) {
        if (!scriptKeys.includes(key)) {
          v2Error(`${refsField} contains unexpected key ${JSON.stringify(key)}; use only 1min/3min/5min.`);
        }
      }
      scriptRefs = {};
      for (const key of scriptKeys) {
        const refPath = `${refsField}.${key}`;
        const refs = resolveV2Refs(
          v2Array(rawScriptRefs[key], refPath, 1), kindsById, sourceIndex, deliverableKinds, refPath,
        );
        const scriptField = `${field}.scripts.${key}`;
        if (firstPersonClaim.test(scripts[key]) && !refs.some(({ kind }) => kind === "contribution")) {
          v2Error(`${scriptField} uses a first-person contributor claim; add a contribution reference to ${refPath} or use third person.`);
        }
        checkAvoid(scripts[key], scriptField);
        scriptRefs[key] = refs;
      }
    }

    const resumeBullets = v2Array(match.resumeBullets ?? [], `${field}.resumeBullets`);
    resumeBullets.forEach((raw, bulletIndex) => {
      const bf = `${field}.resumeBullets[${bulletIndex}]`;
      const text = v2Text(raw?.text, `${bf}.text`);
      const layer = v2Enum(v2Text(raw.layer, `${bf}.layer`), v2Layers, `${bf}.layer`);
      const kind = v2Enum(v2Text(raw.kind, `${bf}.kind`), v2Kinds, `${bf}.kind`);
      if (layer === "gap") v2Error(`${bf}.layer must not be "gap"; gap items belong in gaps.`);
      resolveV2Refs(
        v2Array(raw.evidenceRefs ?? [], `${bf}.evidenceRefs`),
        kindsById, sourceIndex, deliverableKinds, `${bf}.evidenceRefs`,
      );
      const result = raw.result === undefined ? "" : v2Text(raw.result, `${bf}.result`);
      if (layer === "source" && result) v2Error(`${bf}.result must be omitted when layer is "source".`);
      checkAvoid(text, `${bf}.text`);
      checkAvoid(result, `${bf}.result`);
      const metricsRefs = v2Array(raw.metricsRefs ?? [], `${bf}.metricsRefs`).map(
        (ref, ri) => v2Text(ref, `${bf}.metricsRefs[${ri}]`, { singleLine: true }),
      );
      for (const ref of metricsRefs) {
        if (!metrics.some((metric) => metric.id === ref)) {
          v2Error(`${bf}.metricsRefs contains ${JSON.stringify(ref)} which is not a candidate.metrics[] id.`);
        }
      }
      if (kind === "result") {
        if (!result) v2Error(`${bf}.kind is "result" but result is empty; add a quantified result or switch kind to "behavior".`);
        if (!metricsRefs.length) v2Error(`${bf}.kind is "result" but metricsRefs is empty; link a metrics id or switch to "behavior".`);
      }
      if (layer === "source" && firstPersonClaim.test(text)) {
        v2Error(`${bf}.layer is "source" but text uses a first-person contributor claim; use third person or move to "user-confirmed".`);
      }
    });

    const questionCount = v2Array(match.questions ?? [], `${field}.questions`).length;
    const followups = v2Array(match.followups ?? [], `${field}.followups`);
    followups.forEach((raw, followupIndex) => {
      const ff = `${field}.followups[${followupIndex}]`;
      const parentIndex = raw?.parentIndex;
      if (!Number.isSafeInteger(parentIndex) || parentIndex < 0 || parentIndex >= questionCount) {
        v2Error(`${ff}.parentIndex must index into ${field}.questions (0..${Math.max(0, questionCount - 1)}); got ${JSON.stringify(parentIndex)}.`);
      }
      v2Text(raw.question, `${ff}.question`, { singleLine: true });
      v2Text(raw.answer, `${ff}.answer`);
      if (raw.whenUnknown !== undefined) v2Text(raw.whenUnknown, `${ff}.whenUnknown`);
    });
    return { pitch, scripts, scriptRefs, resumeBullets, followups };
  });
  const resolvedJdItems = jdItems.map(({ evidenceRefs, ...item }, index) => {
    const field = `jd.items[${index}].evidenceRefs`;
    const refs = resolveV2Refs(evidenceRefs, kindsById, sourceIndex, jdKinds, field);
    if ((item.level === "verified" || item.level === "partial") && !refs.length) {
      v2Error(`${field} requires at least one source evidence reference for level "${item.level}".`);
    }
    const linkedTitles = new Set(refs.flatMap((ref) => ref.matchTitles));
    const matchTitles = report.matches.filter(({ title }) => linkedTitles.has(title)).map(({ title }) => title);
    return { ...item, refs, matchTitles };
  });

  return {
    jdSource, jdLabel, jdItems: resolvedJdItems, cLevel, contribution, metrics, avoid,
    decision: decisionData, deliverables,
  };
}

const contributionSourceLabels = { chat: "对话", "uploaded-doc": "上传文档" };

function formatBulletProvenance({ metrics, contributions }) {
  const singleLine = (value) => String(value).replace(/\s+/g, " ").trim();
  return [
    ...metrics.map(({ label, value, source, measurement }) =>
      `量化来源（${label}）：${value} ｜ 来源：${source} ｜ 口径：${singleLine(measurement)}`,
    ),
    ...contributions.map(({ quote, text, source }) => {
      const detail = quote ? `已确认原话：「${singleLine(quote)}」` : `已确认条目：${singleLine(text)}`;
      return `${detail}（${contributionSourceLabels[source]}）`;
    }),
  ];
}

// Assemble render data from validated input + normalized report.
function buildV2Data(report, { deliverables, ...validated }) {
  if (report.matches.length !== deliverables.length) {
    throw new Error("Expected one set of v2 deliverables per report match.");
  }
  const metricsById = new Map(validated.metrics.map((metric) => [metric.id, metric]));
  const contributionsById = new Map(validated.contribution.map((item) => [item.id, item]));
  const deliverablesByTitle = new Map(report.matches.map(({ title, questions }, index) => {
    const { resumeBullets, ...data } = deliverables[index];
    const bullets = resumeBullets.map((bullet) => ({
      ...bullet,
      provenance: formatBulletProvenance(collectBulletProvenance(bullet, metricsById, contributionsById)),
    }));
    return [title, { ...data, questions, resumeBullets: bullets }];
  }));
  return { ...validated, deliverablesByTitle, gaps: report.gaps };
}

export { validateV2Input, buildV2Data, formatBulletProvenance };
