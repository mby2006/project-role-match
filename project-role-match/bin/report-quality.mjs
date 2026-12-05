import { studyCoverageChecks, studyLength } from "./report-study.mjs";
import { evidenceId } from "./report-evidence.mjs";
import { estimateSpeech, formatDuration } from "./report-pace.mjs";

const minimumQuestions = 3;
const maximumQuestions = 5;
const recommendedCategories = 3;

export function evaluateReportQuality({ input, report, coverage, profile, schemaVersion, v2, stage = "full" }) {
  if (profile !== "standard" && profile !== "strict") {
    throw new Error('--quality must be "standard" or "strict".');
  }
  const strict = profile === "strict";
  const requiresInterview = stage !== "improve";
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
      if (!requiresInterview) gates.structure.checked += 1;
    } else {
      record(
        gates.structure,
        "error",
        `matches[${index}] duplicates the title of matches[${firstIndex}]: ${JSON.stringify(match.title)} (structure)`,
      );
    }
  });

  (requiresInterview ? report.matches : []).forEach((match, index) => {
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
  if (requiresInterview && coverage !== undefined) {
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
  } else if (requiresInterview && report.matches.length) {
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

  const qualityGates = requiresInterview ? [gates.structure, gates.questions, gates.coverage] : [gates.structure];
  if (Number(schemaVersion) >= 2) {
    const requirements = v2.jdItems.map((item) => ({ item, label: `jd item ${item.id}` }));
    for (const [targetIndex, target] of (v2.targets ?? []).entries()) {
      for (const [itemIndex, item] of target.items.entries()) {
        requirements.push({ item, label: `targets[${targetIndex}].items[${itemIndex}] (${item.id})` });
      }
    }
    const jdEvidence = {
      id: "jd-evidence",
      status: "pass",
      checked: 0,
      total: requirements.length,
      issues: [],
    };
    for (const { item: { level, refs, note }, label } of requirements) {
      const requiresSource = level === "verified" || level === "partial";
      if (refs?.length || (!requiresSource && note?.trim())) {
        jdEvidence.checked += 1;
      } else {
        const fix = requiresSource
          ? "has no source reference; add source evidence"
          : "has neither a source reference nor a gap note; add evidence or explain the gap in note";
        record(jdEvidence, severity, `${label} (${level}) ${fix} (jd-evidence)`);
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
      if (v2.resume) {
        const { writing, keywords, bullets } = v2.resume;
        const resume = {
          id: "resume",
          status: "pass",
          checked: bullets.length - writing.length,
          total: bullets.length,
          mustKeywords: {
            covered: keywords.flatMap(({ terms }) => terms).filter((term) => term.bullets.length).length,
            total: keywords.flatMap(({ terms }) => terms).length,
            unconfigured: keywords.filter(({ terms }) => !terms.length).length,
          },
          issues: [],
        };
        for (const { number, issues } of writing) {
          for (const issue of issues) record(resume, "warning", `简历第 ${number} 条：${issue} (resume)`);
        }
        for (const { id, evidenced, terms } of keywords) {
          if (!terms.length) {
            record(resume, "warning", `${id} 未配置必备关键词，请填写 jd.items[].keywords (resume)`);
          }
          for (const { keyword, bullets } of terms) {
            if (!bullets.length) {
              const fix = evidenced ? "在有证据支撑的简历条目中覆盖该词" : "补充项目证据后再写入简历";
              record(resume, evidenced ? severity : "warning", `${id} 的必备关键词「${keyword}」未覆盖：${fix} (resume)`);
            }
          }
        }
        qualityGates.push(resume);
      }

      // 练面试门禁：主问题要有兜底说法、追问树能练到第二层、核心八股五类都有交代、讲稿别超时太多。
      const practice = {
        id: "practice",
        status: "pass",
        checked: 0,
        total: 0,
        whenUnknown: { answered: 0, total: 0 },
        followupDepth: { max: 0, nestedHighlights: 0 },
        knowledge: null,
        issues: [],
      };
      for (const { title, questions } of report.matches) {
        const isHighlight = v2.decision.highlights.includes(title);
        for (const entry of questions) {
          practice.total += 1;
          practice.whenUnknown.total += 1;
          if (entry.whenUnknown?.trim()) {
            practice.checked += 1;
            practice.whenUnknown.answered += 1;
          } else {
            // 主打亮点的主问题必须有兜底：面试官最先问的题答不上来，整套讲稿就断了。
            record(
              practice,
              isHighlight ? severity : "warning",
              `match ${JSON.stringify(title)} 的主问题「${entry.question}」缺 whenUnknown；补一句「不会时怎么答」 (practice)`,
            );
          }
        }
      }
      for (const title of v2.decision.highlights) {
        const data = v2.deliverablesByTitle.get(title);
        const followups = data?.followups ?? [];
        const maxDepth = followups.reduce((depth, item) => Math.max(depth, item.depth ?? 1), 0);
        practice.followupDepth.max = Math.max(practice.followupDepth.max, maxDepth);
        if (maxDepth > 1) practice.followupDepth.nestedHighlights += 1;
        if (followups.length >= 2 && maxDepth <= 1) {
          record(
            practice,
            "warning",
            `highlight ${JSON.stringify(title)} 的追问树只有一层；用 parentFollowup 接 1–2 条「追问的追问」，练到第二、三层 (practice)`,
          );
        }
        if (data?.scripts) {
          for (const [key, targetSeconds] of [["1min", 60], ["3min", 180], ["5min", 300]]) {
            const value = data.scripts[key];
            const text = typeof value === "string"
              ? value
              : Object.values(value ?? {}).filter((part) => typeof part === "string").join("");
            const seconds = estimateSpeech(text).seconds;
            if (seconds > targetSeconds * 1.2) {
              record(
                practice,
                "warning",
                `highlight ${JSON.stringify(title)} 的 ${key} 讲稿预计 ${formatDuration(seconds)}，超出目标 ${targetSeconds / 60} 分钟 20% 以上；删冗余句或换更长的一档 (practice)`,
              );
            }
          }
        }
      }
      if (!v2.study) {
        if (v2.knowledgeMap?.length) {
          const disclosed = report.gaps.join("\n");
          const knowledgeCoverage = v2.knowledgeCoverage ?? [];
          const missing = knowledgeCoverage.filter(
            ({ covered, label }) => !covered && !disclosed.includes(label),
          );
          practice.knowledge = {
            topics: v2.knowledgeMap.length,
            covered: knowledgeCoverage.filter(({ covered }) => covered).length,
            missing: missing.map(({ label }) => label),
          };
          if (missing.length) {
            record(
              practice,
              severity,
              `knowledgeMap 缺少核心主题：${missing.map(({ label }) => label).join("、")}；补主题，或在 gaps 里写明本项目没涉及 (practice)`,
            );
          }
        } else {
          record(practice, "warning", "未提供 knowledgeMap：索引、事务隔离、锁、缓存、MQ 五类八股没有练习题 (practice)");
        }
      }
      qualityGates.push(practice);
    }
  }

  if (v2?.study) qualityGates.push(...evaluateStudyQuality(input, v2.study, record, severity));

  return {
    profile,
    ok: errors.length === 0,
    errors,
    warnings,
    gates: qualityGates,
  };
}

function knowledgeChecks(knowledgeMap) {
  const checks = [
    { passes: knowledgeMap.length >= 6, message: "knowledgeMap 至少填写 6 个项目知识主题。" },
    { passes: new Set(knowledgeMap.map(({ track }) => track)).size >= 3, message: "knowledgeMap[].track 至少涵盖 3 个方向。" },
  ];
  knowledgeMap.forEach(({ level, readThis, note, refs }, i) => {
    const prefix = `knowledgeMap[${i}]`;
    if (level === "verified" || level === "partial") {
      checks.push({ passes: refs.length > 0, message: `${prefix}.evidenceRefs 请引用已核对的源码证据。` });
    } else {
      checks.push({ passes: Boolean(note), message: `${prefix}.note 请说明项目缺少什么证据或实现。` });
    }
    checks.push({
      passes: readThis.length > 0 || Boolean(note),
      message: `${prefix}.readThis 请引用阅读站点，或在 note 说明知识边界。`,
    });
  });
  return checks;
}

function evaluateStudyQuality(input, study, record, severity) {
  function gate(id, checks) {
    const result = { id, status: "pass", checked: 0, total: checks.length, issues: [] };
    for (const { passes, message, level } of checks) {
      if (passes) result.checked += 1;
      else record(result, level ?? severity, `${message} (${id})`);
    }
    return result;
  }
  const knowledge = knowledgeChecks(study.knowledgeMap);
  const learnability = gate("learnability", [...studyCoverageChecks(study), ...knowledge]);
  const { projectProfile, highlights, matchesByTitle, readingRoute, exercises } = study;
  const checks = [];
  const min = (field, length, count, unit) => checks.push({
    passes: length >= count,
    message: `${field} 至少填写 ${count} ${unit}，请补足具体的项目内容。`,
  });
  min("projectProfile.summary", studyLength(projectProfile.summary), 80, "字");
  min("projectProfile.verdict.why", studyLength(projectProfile.verdict.why), 60, "字");
  for (const title of highlights) {
    const { analysis, index } = matchesByTitle.get(title);
    for (const field of ["flow", "tradeoffs", "limits", "alternatives"]) {
      min(`matches[${index}].analysis.${field}`, studyLength(analysis[field]), 40, "字");
    }
    min(`matches[${index}].analysis.failureModes`, analysis.failureModes.length, 2, "项");
  }
  readingRoute.forEach(({ goal, lookFor, checkpoint }, i) => {
    min(`readingRoute[${i}].goal`, studyLength(goal), 20, "字");
    min(`readingRoute[${i}].lookFor`, lookFor.length, 2, "项");
    min(`readingRoute[${i}].checkpoint`, checkpoint.length, 1, "项");
  });
  exercises.forEach(({ steps, acceptance, commands }, i) => {
    min(`exercises[${i}].steps`, steps.length, 3, "项");
    min(`exercises[${i}].acceptance`, acceptance.length, 2, "项");
    min(`exercises[${i}].commands`, commands.length, 1, "项");
  });
  const placeholders = /\b(?:TODO|TBD|N\/A)\b|待补充|待填写|待确认|同上|^\s*(?:\.{3}|…)\s*$/iu;
  const sentences = new Map();
  function scan(value, field) {
    if (typeof value === "string") {
      checks.push({ passes: !placeholders.test(value), level: "error", message: `${field} 含占位符，请写明真实内容。` });
      for (const segment of value.normalize("NFKC").toLowerCase().split(/[。！？!?；;\n]|\.(?=\s|$)/u)) {
        const sentence = segment.replace(/\s+/gu, "").trim();
        if (studyLength(sentence) < 20) continue;
        if (!sentences.has(sentence)) sentences.set(sentence, []);
        sentences.get(sentence).push(field);
      }
    } else if (Array.isArray(value)) {
      value.forEach((item, i) => scan(item, `${field}[${i}]`));
    } else if (value && typeof value === "object") {
      for (const [key, item] of Object.entries(value)) {
        if (key !== "$schema") scan(item, field ? `${field}.${key}` : key);
      }
    }
  }
  scan(input, "");
  for (const fields of sentences.values()) {
    if (fields.length > 2) checks.push({
      passes: false, level: "warning",
      message: `${[...new Set(fields)].join("、")} 同一句出现 ${fields.length} 次，请合并重复内容。`,
    });
  }
  return [learnability, gate("study-depth", checks), gate("knowledge", knowledge)];
}
