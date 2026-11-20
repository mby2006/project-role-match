#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { lstat, mkdir, open, readFile, realpath, stat, unlink } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { parseArgs } from "node:util";
import { renderReportHtml, renderReportHtmlV2 } from "./report-html.mjs";
import { evaluateReportQuality } from "./report-quality.mjs";
import { buildReceipt, verifyReceipt } from "./report-receipt.mjs";
import { fallbackToolVersion } from "./version.mjs";

const reportDirectory = ".project-role-match";
const excludedDirectories = new Set([reportDirectory, ".git"]);

const usage = `Usage:
  node project-role-match.mjs doctor
  node project-role-match.mjs check --root <project-root> --input <report.json|-> [--quality standard|strict]
  node project-role-match.mjs write --root <project-root> --input <report.json|-> [--quality standard|strict]
  node project-role-match.mjs verify --root <project-root> --receipt <receipt.json|->`;

function requiredText(value, name, { singleLine = false } = {}) {
  if (typeof value !== "string" || !value.trim() || (singleLine && /[\r\n]/.test(value))) {
    throw new Error(`${name} must be a non-empty ${singleLine ? "single-line " : ""}string.`);
  }
  return value.trim();
}

function requireArray(value, name, min) {
  if (!Array.isArray(value) || value.length < min) {
    throw new Error(`${name} must be an array with at least ${min} item(s).`);
  }
  return value;
}

function normalizeLines(text) {
  return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

function allowedSegments(segments) {
  return segments.every((segment) =>
    segment && segment !== "." && segment !== ".." &&
    !excludedDirectories.has(segment.toLowerCase())
  );
}

async function verifyCitation(citation, root, sources) {
  const path = citation?.path;
  if (typeof path !== "string" || /[\\:\u0000-\u001F]/.test(path) || !allowedSegments(path.split("/"))) {
    throw new Error(`Invalid project-relative source path: ${JSON.stringify(path)}`);
  }
  const { startLine, excerpt } = citation;
  if (!Number.isSafeInteger(startLine) || startLine < 1) {
    throw new Error(`Invalid starting line for ${path}.`);
  }
  requiredText(excerpt, `Excerpt for ${path}`);
  if (!sources.has(path)) {
    const source = await realpath(join(root, path)).catch((error) => {
      if (error.code === "ENOENT") throw new Error(`Source file does not exist: ${path}`);
      throw error;
    });
    const resolvedPath = relative(root, source);
    if (isAbsolute(resolvedPath) || !allowedSegments(resolvedPath.split(sep))) {
      throw new Error(`Source file is outside the permitted project paths: ${path}`);
    }
    if (!(await stat(source)).isFile()) throw new Error(`Source path is not a file: ${path}`);
    sources.set(path, normalizeLines(await readFile(source, "utf8")).split("\n"));
  }
  const expected = normalizeLines(excerpt).split("\n");
  const endLine = startLine + expected.length - 1;
  const actual = sources.get(path).slice(startLine - 1, endLine);
  if (expected.length !== actual.length || expected.some((line, index) => line !== actual[index])) {
    throw new Error(`Source excerpt does not match ${path}:${startLine}–${endLine}.`);
  }
  const href = path.split("/").map((part) =>
    encodeURIComponent(part).replaceAll("(", "%28").replaceAll(")", "%29")
  ).join("/");
  return { path, href, startLine, endLine };
}

function citationLine(citation) {
  return citation.endLine === citation.startLine
    ? `第 ${citation.startLine} 行`
    : `第 ${citation.startLine}–${citation.endLine} 行`;
}

function renderMarkdown(report) {
  const sections = report.matches.map((match, index) => {
    const links = match.evidence.map((citation) => {
      const label = citation.path.replaceAll("[", "\\[").replaceAll("]", "\\]");
      return `- [${label}](../${citation.href})（${citationLine(citation)}）`;
    });
    const analysis = match.analysis
      ? [
          ["执行流程", match.analysis.flow],
          ["设计取舍", match.analysis.tradeoffs],
          ["适用边界", match.analysis.limits],
        ].map(([label, detail]) => `#### ${label}\n\n${detail}`)
      : [];
    const questions = match.questions.map(
      (entry, questionIndex) => `##### ${questionIndex + 1}. ${entry.question}\n\n${entry.answer}`,
    );
    return [
      `### ${index + 1}. ${match.title}`,
      `**领域**　${match.category}\n\n**对应岗位要求**　${match.requirement}`,
      `#### 项目做法\n\n${match.finding}`,
      ...analysis,
      `#### 源码证据\n\n${links.join("\n")}`,
      `#### 面试讲法\n\n${match.interview}`,
      ...(questions.length ? ["#### 面试追问与答题要点", ...questions] : []),
    ].join("\n\n");
  });
  const summary = report.matches.length
    ? report.summary.map(({ category, titles }) => `- **${category}**　${titles.join("、")}`).join("\n")
    : "在本次检查范围内，暂无证据充分的匹配点。";
  const gapItems = report.gaps.map((gap) => `- ${gap.replaceAll("\n", "\n  ")}`);
  return [
    `# ${report.role} · 项目源码匹配报告`,
    "## 岗位匹配总览",
    `**判断依据**　${report.basis}\n\n**检查范围**　${report.scope}`,
    ...(report.revision ? [`**版本**　${report.revision}`] : []),
    summary,
    ...(sections.length ? ["## 知识点详解"] : []),
    ...sections,
    ...(gapItems.length ? [`## 待核实事项\n\n${gapItems.join("\n")}`] : []),
  ].join("\n\n") + "\n";
}

// ---------------------------------------------------------------------------
// schemaVersion 2 — evidence-backed interview pack
// v1 code above is left byte-for-byte intact so the nine frozen goldens hold.
// ---------------------------------------------------------------------------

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

function v2Error(message) {
  throw new Error(`schemaVersion 2 input error: ${message}`);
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

function evidenceId(citation) {
  return `${citation.path}:${citation.startLine}`;
}

// Pure input validation. Runs BEFORE buildReport and the quality gates:
// no files written, no quality object touched, nothing added to the receipt.
function validateV2Input(input) {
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
    const evidenceRefs = v2Array(raw.evidenceRefs ?? [], `${field}.evidenceRefs`).map(
      (ref, refIndex) => v2Text(ref, `${field}.evidenceRefs[${refIndex}]`, { singleLine: true }),
    );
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
  const rounds = candidate.rounds === undefined ? [] : v2Array(candidate.rounds, "candidate.rounds").map(
    (raw, index) => v2Text(raw, `candidate.rounds[${index}]`, { singleLine: true }),
  );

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
  for (const highlight of decisionData.highlights) {
    if (!knownTitles.has(highlight)) {
      v2Error(`decision.highlights contains ${JSON.stringify(highlight)} which is not any matches[].title.`);
    }
  }

  const evidenceIds = new Set();
  for (const [index, match] of rawMatches.entries()) {
    for (const citation of v2Array(match.evidence, `matches[${index}].evidence`, 1)) {
      evidenceIds.add(evidenceId(citation));
    }
  }
  const refTargets = new Set([...evidenceIds, ...contribution.map((item) => item.id), ...metrics.map((item) => item.id)]);
  const checkRefs = (refs, name) => refs.forEach((ref) => {
    if (!refTargets.has(ref)) {
      v2Error(`${name} references unknown id ${JSON.stringify(ref)}; expected an evidence id (path:line), contrib-* or metric-*.`);
    }
  });

  for (const [index, match] of rawMatches.entries()) {
    const field = `matches[${index}]`;
    v2Text(match.pitch, `${field}.pitch`);
    const scripts = match.scripts;
    if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) {
      v2Error(`${field}.scripts is required and must be an object with 1min/3min/5min.`);
    }
    for (const key of ["1min", "3min", "5min"]) v2Text(scripts[key], `${field}.scripts.${key}`);

    v2Array(match.resumeBullets ?? [], `${field}.resumeBullets`).forEach((raw, bulletIndex) => {
      const bf = `${field}.resumeBullets[${bulletIndex}]`;
      const text = v2Text(raw?.text, `${bf}.text`);
      const layer = v2Enum(v2Text(raw.layer, `${bf}.layer`), v2Layers, `${bf}.layer`);
      const kind = v2Enum(v2Text(raw.kind, `${bf}.kind`), v2Kinds, `${bf}.kind`);
      if (layer === "gap") v2Error(`${bf}.layer must not be "gap"; gap items belong in gaps.`);
      checkRefs(
        v2Array(raw.evidenceRefs ?? [], `${bf}.evidenceRefs`).map((ref, ri) => v2Text(ref, `${bf}.evidenceRefs[${ri}]`, { singleLine: true })),
        `${bf}.evidenceRefs`,
      );
      const result = raw.result === undefined ? "" : v2Text(raw.result, `${bf}.result`);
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
        if (layer !== "user-confirmed") v2Error(`${bf} carries a quantified result; layer must be "user-confirmed" (got ${JSON.stringify(layer)}).`);
        if (!metricsRefs.length) v2Error(`${bf}.kind is "result" but metricsRefs is empty; link a metrics id or switch to "behavior".`);
      }
      if (layer === "source" && /(?:我|本人|我们|团队)(?:设计|做|实现|写|负责|开发|主导|搭建)/.test(text)) {
        v2Error(`${bf}.layer is "source" but text uses a first-person contributor claim; use third person or move to "user-confirmed".`);
      }
    });

    const questionCount = v2Array(match.questions ?? [], `${field}.questions`).length;
    v2Array(match.followups ?? [], `${field}.followups`).forEach((raw, followupIndex) => {
      const ff = `${field}.followups[${followupIndex}]`;
      const parentIndex = raw?.parentIndex;
      if (!Number.isSafeInteger(parentIndex) || parentIndex < 0 || parentIndex >= questionCount) {
        v2Error(`${ff}.parentIndex must index into ${field}.questions (0..${Math.max(0, questionCount - 1)}); got ${JSON.stringify(parentIndex)}.`);
      }
      v2Text(raw.question, `${ff}.question`, { singleLine: true });
      v2Text(raw.answer, `${ff}.answer`);
      if (raw.whenUnknown !== undefined) v2Text(raw.whenUnknown, `${ff}.whenUnknown`);
    });
  }
  for (const item of jdItems) checkRefs(item.evidenceRefs, `jd item ${item.id}.evidenceRefs`);

  return {
    jdSource, jdLabel, jdItems, cLevel, contribution, metrics, avoid, rounds,
    decision: decisionData, evidenceIds,
  };
}

// Assemble render data from validated input + normalized report.
function buildV2Data(input, report, validated) {
  const deliverablesByTitle = new Map();
  for (const match of report.matches) {
    const raw = input.matches.find((entry) => entry.title === match.title);
    deliverablesByTitle.set(match.title, {
      pitch: raw.pitch,
      scripts: raw.scripts,
      resumeBullets: raw.resumeBullets ?? [],
      followups: raw.followups ?? [],
      questions: match.questions,
    });
  }
  return { ...validated, deliverablesByTitle, gaps: report.gaps };
}

function renderMarkdownV2(report, v2) {
  const citationByTitle = new Map(report.matches.map((match) => [
    match.title,
    match.evidence.map((citation) => {
      const label = citation.path.replaceAll("[", "\\[").replaceAll("]", "\\]");
      return `- [${label}](../${citation.href})（${citationLine(citation)}）`;
    }),
  ]));
  const matchByTitle = new Map(report.matches.map((match) => [match.title, match]));

  const highlightItems = v2.decision.highlights.map((title) => {
    const data = v2.deliverablesByTitle.get(title);
    return `- **${title}**${data?.pitch ? ` — ${data.pitch}` : ""}`;
  });
  const avoidItems = [
    ...v2.avoid.map((item) => `- ${item.text}`),
    ...report.gaps.map((gap) => `- ${gap.replaceAll("\n", "\n  ")}`),
  ];

  const jdRows = v2.jdItems.map((item) => {
    const refs = item.evidenceRefs.length ? item.evidenceRefs.join("、") : "—";
    return `| ${item.id} | ${item.text} | ${item.priority === "must" ? "必备" : "加分"} | ${item.status} | ${refs} |`;
  });

  const jdDetails = v2.jdItems.map((item) => {
    const parts = [`#### ${item.id}　${item.text}`, `**匹配度**　${item.status}　**优先级**　${item.priority === "must" ? "必备" : "加分"}`];
    if (item.note) parts.push(`**说明**　${item.note}`);
    // Link evidence refs back to their match by evidence id.
    const linkedTitles = new Set();
    for (const [title, match] of matchByTitle) {
      if (match.evidence.some((citation) => item.evidenceRefs.includes(evidenceId(citation)))) linkedTitles.add(title);
    }
    for (const title of linkedTitles) {
      const match = matchByTitle.get(title);
      parts.push(`**证据来源**　${title}`);
      parts.push((citationByTitle.get(title) ?? []).join("\n"));
      const analysis = match.analysis
        ? [
            `##### 项目做法\n\n${match.finding}`,
            `##### 执行流程\n\n${match.analysis.flow}`,
            `##### 设计取舍\n\n${match.analysis.tradeoffs}`,
            `##### 适用边界\n\n${match.analysis.limits}`,
          ]
        : [`##### 项目做法\n\n${match.finding}`];
      parts.push(...analysis);
    }
    if (!linkedTitles.size) parts.push("**证据来源**　无命中证据，见待核实事项。");
    return parts.join("\n\n");
  });

  const deliverables = v2.decision.highlights.map((title, index) => {
    const data = v2.deliverablesByTitle.get(title);
    const parts = [`### ${index + 1}. ${title}`];
    if (data?.resumeBullets?.length) {
      parts.push(`#### 简历 bullet\n\n${data.resumeBullets.map((bullet) => {
        const layer = bullet.layer === "user-confirmed" ? "用户确认" : "源码可证";
        const result = bullet.result ? `\n  量化结果：${bullet.result}` : "";
        return `- ${bullet.text}${result}\n  （${layer}；${bullet.kind === "result" ? "成果型" : "行为型"}）`;
      }).join("\n")}`);
    }
    if (data?.scripts) {
      parts.push(`#### 分时长讲稿\n\n**1 分钟**\n\n${data.scripts["1min"]}\n\n**3 分钟**\n\n${data.scripts["3min"]}\n\n**5 分钟**\n\n${data.scripts["5min"]}`);
    }
    if (data?.followups?.length) {
      parts.push(`#### 追问树\n\n${data.followups.map((followup) => {
        const parent = data.questions?.[followup.parentIndex]?.question ?? "主问题";
        return `- 追问（承接：${parent}）：${followup.question}\n  - 答：${followup.answer}${followup.whenUnknown ? `\n  - 不会时：${followup.whenUnknown}` : ""}`;
      }).join("\n")}`);
    }
    parts.push(`#### 证据\n\n${(citationByTitle.get(title) ?? []).join("\n") || "—"}`);
    return parts.join("\n\n");
  });

  const unverified = v2.jdItems.filter((item) => item.status === "未证实" || item.status === "明确未实现");
  const gapItems = [
    ...report.gaps.map((gap) => `- ${gap.replaceAll("\n", "\n  ")}`),
    ...unverified.map((item) => `- 岗位要求 ${item.id}（${item.text}）：${item.status}，面试时如实说明边界，不宣称已实现。`),
  ];
  const baselineNotice = v2.jdSource === "role-baseline"
    ? ["**岗位基准说明**", v2.jdLabel, "本分析基于 AI 依据岗位名称生成的通用岗位画像，并非用户提供的真实 JD；建议补充 JD 后复核。"]
    : [];

  return [
    `# ${report.role} · 面试作战包`,
    "## 岗位基准",
    ...baselineNotice,
    `**标签**　${v2.jdLabel}`,
    `**判断依据**　${report.basis}\n\n**检查范围**　${report.scope}`,
    ...(report.revision ? [`**版本**　${report.revision}`] : []),
    "## 30 秒决策卡",
    `**匹配结论**　${v2.decision.conclusion}`,
    `**主打亮点**\n\n${highlightItems.join("\n") || "- 暂无证据充分的主打亮点（不足 3 个按实际数量列出）。"}`,
    `**一句话介绍**　${v2.decision.pitch}`,
    `**适合岗位**　${v2.decision.suitableRoles}`,
    `**不要讲的点**\n\n${avoidItems.join("\n") || "- 无。"}`,
    "## 岗位要求逐条对照",
    [
      "| 编号 | 要求 | 优先级 | 匹配度 | 证据引用 |",
      "| --- | --- | --- | --- | --- |",
      ...jdRows,
    ].join("\n"),
    "## 岗位要求下钻（证据分析）",
    ...jdDetails,
    ...(deliverables.length ? ["## 求职交付物", ...deliverables] : []),
    ...(gapItems.length ? [`## 待核实事项\n\n${gapItems.join("\n")}`] : []),
  ].join("\n\n") + "\n";
}

async function buildReport(input, root, profile, schemaVersion = "1") {
  const role = requiredText(input?.role, "role", { singleLine: true });
  const basis = requiredText(input.basis, "basis");
  const scope = requiredText(input.scope, "scope");
  const revision = input.revision === undefined ? "" : requiredText(input.revision, "revision");
  const rawMatches = requireArray(input.matches, "matches", 0);
  const gaps = requireArray(input.gaps, "gaps", rawMatches.length ? 0 : 1).map(
    (gap, index) => requiredText(gap, `gaps[${index}]`),
  );
  const coverage = input.coverage === undefined
    ? undefined
    : requireArray(input.coverage, "coverage", 1).map(
        (item, index) => requiredText(item, `coverage[${index}]`, { singleLine: true }),
      );
  if (coverage && new Set(coverage).size !== coverage.length) {
    throw new Error("coverage must not contain duplicate entries.");
  }
  const sources = new Map();
  const topicsByCategory = new Map();
  const matches = [];
  let citations = 0;

  for (const [index, match] of rawMatches.entries()) {
    const field = `matches[${index}]`;
    const title = requiredText(match?.title, `${field}.title`, { singleLine: true });
    const requirement = requiredText(match.requirement, `${field}.requirement`);
    const finding = requiredText(match.finding, `${field}.finding`);
    const interview = requiredText(match.interview, `${field}.interview`);
    const category = match.category === undefined
      ? "项目实现"
      : requiredText(match.category, `${field}.category`, { singleLine: true });
    const analysis = match.analysis === undefined ? null : {
      flow: requiredText(match.analysis?.flow, `${field}.analysis.flow`),
      tradeoffs: requiredText(match.analysis?.tradeoffs, `${field}.analysis.tradeoffs`),
      limits: requiredText(match.analysis?.limits, `${field}.analysis.limits`),
    };
    const questions = requireArray(match.questions ?? [], `${field}.questions`, 0).map(
      (entry, questionIndex) => {
        const questionField = `${field}.questions[${questionIndex}]`;
        return {
          question: requiredText(entry?.question, `${questionField}.question`, { singleLine: true }),
          answer: requiredText(entry.answer, `${questionField}.answer`),
        };
      },
    );
    const evidence = [];
    for (const citation of requireArray(match.evidence, `${field}.evidence`, 1)) {
      evidence.push(await verifyCitation(citation, root, sources));
    }
    citations += evidence.length;
    if (!topicsByCategory.has(category)) topicsByCategory.set(category, []);
    topicsByCategory.get(category).push(title);
    matches.push({ title, category, requirement, finding, analysis, evidence, interview, questions });
  }

  const report = {
    role,
    basis,
    scope,
    revision,
    summary: [...topicsByCategory].map(([category, titles]) => ({ category, titles })),
    matches,
    gaps,
  };
  const quality = evaluateReportQuality({ input, report, coverage, profile });
  if (!quality.ok) {
    throw new Error(
      [`Quality gate failed (${profile}):`, ...quality.errors.map((issue) => `- ${issue}`)].join("\n"),
    );
  }
  quality.gates.unshift({
    id: "citations",
    status: "pass",
    checked: citations,
    total: citations,
    issues: [],
  });
  const validated = schemaVersion === "2" ? validateV2Input(input) : null;
  const v2 = validated ? buildV2Data(input, report, validated) : null;
  return {
    role,
    reportData: report,
    coverage,
    markdown: v2 ? renderMarkdownV2(report, v2) : renderMarkdown(report),
    html: v2
      ? renderReportHtmlV2(report, v2)
      : renderReportHtml(report),
    schemaVersion,
    v2,
    matches: matches.length,
    citations,
    quality,
  };
}

async function resolveToolVersion() {
  try {
    const packageJson = JSON.parse(
      await readFile(new URL("../../package.json", import.meta.url), "utf8"),
    );
    return typeof packageJson.version === "string" ? packageJson.version : fallbackToolVersion;
  } catch {
    return fallbackToolVersion;
  }
}

async function saveReport(root, report, toolVersion) {
  const directory = join(root, reportDirectory);
  await mkdir(directory, { recursive: true });
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error(`${reportDirectory} must be a regular directory in the project root.`);
  }
  const date = new Intl.DateTimeFormat("sv-SE").format(new Date());
  const slug = [...report.role.normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")]
    .slice(0, 48).join("") || "report";
  const base = `${date}-${slug}`;

  for (let index = 1; ; index += 1) {
    const suffix = index === 1 ? "" : `-${index}`;
    const paths = {
      markdownPath: join(directory, `${base}${suffix}.md`),
      htmlPath: join(directory, `${base}${suffix}.html`),
      receiptPath: join(directory, `${base}${suffix}.receipt.json`),
    };
    const reserved = [];
    try {
      for (const path of Object.values(paths)) {
        reserved.push({ path, file: await open(path, "wx") });
      }
    } catch (error) {
      await Promise.allSettled(reserved.map(({ file }) => file.close()));
      await Promise.allSettled(reserved.map(({ path }) => unlink(path)));
      if (error.code === "EEXIST") continue;
      throw error;
    }
    try {
      const receipt = buildReceipt({ root, report, toolVersion, paths });
      const receiptContent = `${JSON.stringify(receipt, null, 2)}\n`;
      await reserved[0].file.writeFile(report.markdown, "utf8");
      await reserved[1].file.writeFile(report.html, "utf8");
      await reserved[2].file.writeFile(receiptContent, "utf8");
      await Promise.allSettled(reserved.map(({ file }) => file.close()));
      return {
        path: paths.markdownPath,
        htmlPath: paths.htmlPath,
        receiptPath: paths.receiptPath,
        receipt,
      };
    } catch (error) {
      await Promise.allSettled(reserved.map(({ file }) => file.close()));
      await Promise.allSettled(reserved.map(({ path }) => unlink(path)));
      throw error;
    }
  }
}

async function main([command, ...args]) {
  if (!command || command === "--help" || command === "-h") {
    console.log(usage);
    return;
  }
  if (command === "doctor" && args.length === 0) {
    await readFile(new URL("../SKILL.md", import.meta.url));
    await readFile(new URL("../LICENSE", import.meta.url));
    await readFile(new URL("../references/report-input.md", import.meta.url));
    await readFile(new URL("../references/evidence-contract.md", import.meta.url));
    console.log(JSON.stringify({ ok: true, node: process.versions.node }));
    return;
  }
  if (command === "verify") {
    const { values } = parseArgs({
      args,
      options: { root: { type: "string" }, receipt: { type: "string" } },
    });
    if (!values.root || !values.receipt) throw new Error(usage);
    const root = await realpath(values.root);
    if (!(await stat(root)).isDirectory()) throw new Error("--root must point to a project directory.");
    const receiptText = values.receipt === "-"
      ? readFileSync(0, "utf8")
      : await readFile(values.receipt, "utf8").catch((error) => {
          if (error.code === "ENOENT") {
            throw new Error(`Receipt file does not exist: ${values.receipt}`);
          }
          throw error;
        });
    let receipt;
    try {
      receipt = JSON.parse(normalizeLines(receiptText));
    } catch (error) {
      throw new Error(`Receipt is not valid JSON: ${error.message}`);
    }
    const verified = await verifyReceipt({ root, receipt });
    console.log(JSON.stringify({
      ...verified,
      receipt: values.receipt,
      tool: receipt.tool,
      generatedAt: receipt.generatedAt,
    }));
    return;
  }
  if (command !== "check" && command !== "write") throw new Error(usage);
  const { values } = parseArgs({
    args,
    options: {
      root: { type: "string" },
      input: { type: "string" },
      quality: { type: "string" },
    },
  });
  if (!values.root || !values.input) throw new Error(usage);
  const profile = values.quality ?? "standard";
  if (profile !== "standard" && profile !== "strict") {
    throw new Error('--quality must be "standard" or "strict".');
  }
  const root = await realpath(values.root);
  if (!(await stat(root)).isDirectory()) throw new Error("--root must point to a project directory.");
  const json = values.input === "-" ? readFileSync(0, "utf8") : await readFile(values.input, "utf8");
  const parsed = JSON.parse(normalizeLines(json));
  const rawVersion = parsed?.schemaVersion;
  const schemaVersion = rawVersion === undefined ? "1" : String(rawVersion);
  if (schemaVersion !== "1" && schemaVersion !== "2") {
    throw new Error(`Unsupported schemaVersion: ${JSON.stringify(rawVersion)}. Expected "1" or "2".`);
  }
  const report = await buildReport(parsed, root, profile, schemaVersion);
  const saved = command === "write"
    ? await saveReport(root, report, await resolveToolVersion())
    : {};
  console.log(JSON.stringify({
    ok: true,
    path: saved.path,
    htmlPath: saved.htmlPath,
    receiptPath: saved.receiptPath,
    matches: report.matches,
    citations: report.citations,
    quality: report.quality,
  }));
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(`project-role-match: ${error.message}`);
  process.exitCode = 1;
}
