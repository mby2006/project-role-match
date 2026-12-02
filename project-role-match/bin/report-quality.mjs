import { evidenceId } from "./report-evidence.mjs";

const minimumQuestions = 3;
const maximumQuestions = 5;
const recommendedCategories = 3;

export function evaluateReportQuality({ input, report, coverage, profile, schemaVersion, v2, stage = "full" }) {
  if (profile !== "standard" && profile !== "strict") {
    throw new Error('--quality must be "standard" or "strict".');
  }
  const strict = profile === "strict";
  const errors = [];
  const warnings = [];
  const severity = strict ? "error" : "warning";
  const gates = {
    structure: {
      id: "structure",
      status: "pass",
      checked: 0,
      total: report.matches.length,
      issues: [],
    },
    questions: {
      id: "questions",
      status: "pass",
      checked: 0,
      total: report.matches.length,
      minimumPerMatch: minimumQuestions,
      totalQuestions: 0,
      issues: [],
    },
    coverage: {
      id: "coverage",
      status: "pass",
      mode: coverage === undefined ? "distinct-categories" : "declared",
      expected: coverage ?? null,
      covered: [],
      issues: [],
    },
  };

  const record = (gate, issueSeverity, message) => {
    gate.issues.push({ severity: issueSeverity, message });
    if (issueSeverity === "error") {
      errors.push(message);
      gate.status = "fail";
    } else {
      warnings.push(message);
      if (gate.status === "pass") gate.status = "warn";
    }
  };

  const titles = new Map();
  report.matches.forEach((match, index) => {
    const firstIndex = titles.get(match.title);
    if (firstIndex === undefined) {
      titles.set(match.title, index);
    } else {
      record(
        gates.structure,
        "error",
        `matches[${index}] duplicates the title of matches[${firstIndex}]: ${JSON.stringify(match.title)} (structure)`,
      );
    }
  });

  report.matches.forEach((match, index) => {
    const raw = input.matches[index];
    let complete = true;
    if (raw.category === undefined) {
      record(
        gates.structure,
        severity,
        `matches[${index}] is missing category; the report falls back to "项目实现" (structure)`,
      );
      complete = false;
    }
    if (match.analysis === null) {
      record(
        gates.structure,
        severity,
        `matches[${index}] is missing analysis with flow, tradeoffs and limits (structure)`,
      );
      complete = false;
    }
    if (complete) gates.structure.checked += 1;

    gates.questions.totalQuestions += match.questions.length;
    if (match.questions.length < minimumQuestions) {
      record(
        gates.questions,
        severity,
        `matches[${index}] has ${match.questions.length} interview questions; at least ${minimumQuestions} required (questions)`,
      );
    } else {
      gates.questions.checked += 1;
      if (match.questions.length > maximumQuestions) {
        record(
          gates.questions,
          "warning",
          `matches[${index}] has ${match.questions.length} interview questions; ${minimumQuestions}–${maximumQuestions} keeps the report focused (questions)`,
        );
      }
    }
  });

  const categories = new Set(report.matches.map((match) => match.category));
  if (coverage !== undefined) {
    const disclosed = report.gaps.join("\n");
    for (const item of coverage) {
      if (categories.has(item) || disclosed.includes(item)) {
        gates.coverage.covered.push(item);
      } else {
        record(
          gates.coverage,
          severity,
          `declared coverage ${JSON.stringify(item)} is not represented by any match category and is not disclosed in gaps (coverage)`,
        );
      }
    }
  } else if (report.matches.length) {
    const expected = Math.min(recommendedCategories, report.matches.length);
    gates.coverage.expected = expected;
    gates.coverage.covered = [...categories];
    if (categories.size < expected) {
      record(
        gates.coverage,
        severity,
        `report covers ${categories.size} distinct categories; expected at least ${expected}. Declare "coverage" if the role spans fewer areas (coverage)`,
      );
    }
  }

  const qualityGates = [gates.structure, gates.questions, gates.coverage];
  if (schemaVersion === "2") {
    const jdEvidence = {
      id: "jd-evidence",
      status: "pass",
      checked: 0,
      total: v2.jdItems.length,
      issues: [],
    };
    for (const { id, level, refs, note } of v2.jdItems) {
      const requiresSource = level === "verified" || level === "partial";
      if (refs?.length || (!requiresSource && note?.trim())) {
        jdEvidence.checked += 1;
      } else {
        const fix = requiresSource
          ? "has no source reference; add source evidence"
          : "has neither a source reference nor a gap note; add evidence or explain the gap in note";
        record(jdEvidence, severity, `jd item ${id} (${level}) ${fix} (jd-evidence)`);
      }
    }

    qualityGates.push(jdEvidence);

    // 决策卡与速查卡不承载求职交付物，跳过对应门禁；证据质量仍由 citations 与 jd-evidence 把关。
    if (stage === "full") {
      const deliverables = {
        id: "deliverables",
        status: "pass",
        checked: 0,
        total: v2.decision.highlights.length,
        issues: [],
      };
      for (const title of v2.decision.highlights) {
        const match = report.matches.find((item) => item.title === title);
        const { resumeBullets, followups } = v2.deliverablesByTitle.get(title);
        const count = new Set(match.evidence.map(evidenceId)).size;
        const highlight = `highlight ${JSON.stringify(title)}`;
        if (count < 2) {
          const noun = count === 1 ? "citation" : "citations";
          record(deliverables, severity, `${highlight} has ${count} distinct source ${noun}; at least 2 distinct source citations required (deliverables)`);
        } else {
          deliverables.checked += 1;
        }
        if (!resumeBullets.length) {
          record(deliverables, severity, `${highlight} has no resume bullet; the pack promises one per highlight (deliverables)`);
        }
        if (!followups.length) {
          record(deliverables, severity, `${highlight} has no followup tree; the pack promises one per highlight (deliverables)`);
        }
      }
      qualityGates.push(deliverables);
    }
  }

  return {
    profile,
    ok: errors.length === 0,
    errors,
    warnings,
    gates: qualityGates,
  };
}
