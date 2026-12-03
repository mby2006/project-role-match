#!/usr/bin/env node

import { readFileSync } from "node:fs";
import { lstat, mkdir, open, readFile, readdir, realpath, stat, unlink, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { execFile } from "node:child_process";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { parseArgs, promisify } from "node:util";
import { renderReportHtml, renderReportHtmlBrief, renderReportHtmlImprove, renderReportHtmlV2 } from "./report-html.mjs";
import { evidenceId } from "./report-evidence.mjs";
import { evaluateReportQuality } from "./report-quality.mjs";
import { buildReceipt, verifyReceipt } from "./report-receipt.mjs";
import { buildV2Data, remediationDetails, validateV2Gaps, validateV2Input } from "./report-v2.mjs";
import { describeKeywordCoverage } from "./report-resume.mjs";
import { estimateSpeech, formatDuration, paceLabel } from "./report-pace.mjs";
import { buildDrill, renderDrillHtml } from "./report-drill.mjs";
import { buildComparison, renderCompareHtml, renderCompareMarkdown } from "./report-compare.mjs";
import { orderFollowups } from "./report-followups.mjs";
import { fallbackToolVersion } from "./version.mjs";
import { buildInputTemplate, reportInputSchema } from "./report-template.mjs";

const reportDirectory = ".project-role-match";
const reportStages = ["card", "full", "brief", "improve"];
const excludedDirectories = new Set([reportDirectory, ".git"]);
let jsonErrorsEnabled = false;
const execFileAsync = promisify(execFile);

// revision 是自由文本，容易写成「本次检查的是工作区文件」这种没信息量的内容。
// v2 自动补上 HEAD 和未提交改动数；不是 git 仓库时静默跳过，不影响离线使用。
async function detectGitRevision(root) {
  try {
    const [head, status] = await Promise.all([
      execFileAsync("git", ["-C", root, "rev-parse", "--short", "HEAD"], { timeout: 3000 }),
      execFileAsync("git", ["-C", root, "status", "--porcelain"], { timeout: 3000 }),
    ]);
    const commit = head.stdout.trim();
    if (!commit) return null;
    const dirty = status.stdout.split("\n").filter(Boolean).length;
    // 结构化存一份（回执与 list 要用），同时保留给人看的一行文本。
    return { head: commit, dirty, text: `${commit}${dirty ? `（${dirty} 处未提交改动）` : ""}` };
  } catch {
    return null;
  }
}

const usage = `Usage:
  node project-role-match.mjs --version | -v
  node project-role-match.mjs doctor
  node project-role-match.mjs --init [--stage card|full|brief|improve] [--output <report.json|->]
  node project-role-match.mjs check --root <project-root> --input <report.json|-> [--quality standard|strict] [--stage card|full|brief|improve] [--format json|markdown] [--include-excerpts] [--json-errors]
  node project-role-match.mjs write --root <project-root> --input <report.json|-> [--quality standard|strict] [--stage card|full|brief|improve] [--include-excerpts] [--json-errors]
  node project-role-match.mjs verify --root <project-root> --receipt <receipt.json|-> [--check-sources]
  node project-role-match.mjs compare --root <project-root> --before <receipt.json> --after <receipt.json> [--format json|markdown]
  node project-role-match.mjs list --root <project-root> [--format json|markdown]
  node project-role-match.mjs baseline [--role <id|alias>] [--format json|markdown]`;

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
  // 记录摘录内容的哈希，供 verify --check-sources 检测源码后续变更；同时保留摘录原文，
  // 供 --include-excerpts 渲染（已逐行核对，不必二次读盘）。
  const excerptSha256 = createHash("sha256").update(normalizeLines(excerpt)).digest("hex");
  return { path, href, startLine, endLine, excerptSha256, excerpt: normalizeLines(excerpt) };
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

// 在讲稿原句后插入〔追问N〕，把“背稿”变成“知道哪里会被打断”。
function markScriptBreaks(text, followups) {
  let marked = text;
  followups.forEach((followup, index) => {
    if (!followup?.trigger) return;
    const position = marked.indexOf(followup.trigger);
    if (position === -1) return;
    const end = position + followup.trigger.length;
    marked = `${marked.slice(0, end)}〔追问${index + 1}〕${marked.slice(end)}`;
  });
  return marked;
}

// 证据层级只影响「已证实」的判断依据，渲染时也让读者看见这条引用证明了什么。
const evidenceLayerLabels = {
  entry: "入口",
  implementation: "实现",
  integration: "接入",
  runtime: "运行",
};

function formatCitationLines(citations) {
  return citations.map((citation) => {
    const label = citation.path.replaceAll("[", "\\[").replaceAll("]", "\\]");
    const layer = citation.layer ? ` · ${evidenceLayerLabels[citation.layer] ?? citation.layer}` : "";
    return `- [${label}](../${citation.href})（${citationLine(citation)}）${layer}`;
  }).join("\n");
}

// 主问题通常是面试官最先问的三道；答案按证据契约先讲源码行为、后讲通用原理。
function renderMainQuestions(questions) {
  const note = "> 主问题通常是面试官最先问的。答案先讲本项目源码能证实的行为，再讲通用原理；标注为「通用原理」的部分不计入本项目证据，也不写进简历。";
  const items = questions.map((entry, index) => {
    const parts = [`**${index + 1}. ${entry.question}**`, entry.answer];
    if (entry.whenUnknown) parts.push(`不会时：${entry.whenUnknown}`);
    return parts.join("\n\n");
  });
  return [note, ...items].join("\n\n");
}

// 5 分钟讲稿可按「开场/实现/取舍/边界/验证」分段，便于逐段练；也兼容整段字符串。
const scriptSegmentLabels = {
  opening: "开场",
  implementation: "实现",
  tradeoffs: "取舍",
  limits: "边界",
  verification: "验证",
};
const scriptSegmentKeys = Object.keys(scriptSegmentLabels);

function isSegmentObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

// 把一档讲稿摊平成纯文本列表，供打断点匹配、第一人称校验和整体计数使用。
function scriptTextsOf(value) {
  return isSegmentObject(value)
    ? scriptSegmentKeys.map((key) => value[key]).filter((text) => typeof text === "string")
    : [value];
}

const fenceLanguages = {
  js: "js", mjs: "js", cjs: "js", jsx: "jsx", ts: "ts", tsx: "tsx",
  py: "py", java: "java", kt: "kotlin", go: "go", rs: "rust",
  sql: "sql", sh: "sh", bash: "sh", yml: "yaml", yaml: "yaml", json: "json",
};

function fenceLanguage(path) {
  const extension = path.split(".").pop()?.toLowerCase() ?? "";
  return fenceLanguages[extension] ?? "";
}

// 摘录已经逐行核对过，这里只截前 3 行，避免报告被大段代码撑开。
function excerptLines(citation, max = 3) {
  const lines = citation.excerpt.split("\n");
  return lines.length > max ? [...lines.slice(0, max), "…"] : lines;
}

function renderExcerptBlocks(citations) {
  return citations.map((citation) => {
    const layer = citation.layer ? ` · ${evidenceLayerLabels[citation.layer] ?? citation.layer}` : "";
    const body = excerptLines(citation).join("\n");
    return `**${citation.path}:${citation.startLine}**${layer}\n\n~~~${fenceLanguage(citation.path)}\n${body}\n~~~`;
  }).join("\n\n");
}

function renderScriptBody(value, followups) {
  if (!isSegmentObject(value)) return markScriptBreaks(value, followups);
  return scriptSegmentKeys
    .filter((key) => value[key])
    .map((key) => {
      const pace = formatDuration(estimateSpeech(value[key]).seconds);
      return `**${scriptSegmentLabels[key]}**（约 ${pace}）\n\n${markScriptBreaks(value[key], followups)}`;
    })
    .join("\n\n");
}

// 每档讲稿的预计时长与字数：学生据此判断「1 分钟」档是不是讲成了 3 分钟。
function scriptPaceLabel(value) {
  return paceLabel(scriptTextsOf(value).join(""));
}

const knowledgeCategoryOrder = ["index", "transaction", "lock", "cache", "mq", "concurrency", "api", "other"];

function renderKnowledgeMapMarkdown(knowledgeMap, knowledgeCoverage) {
  const coverage = knowledgeCoverage
    .map(({ label, covered }) => `${label}${covered ? " ✓" : "（本项目无证据）"}`)
    .join(" · ");
  const groups = knowledgeCategoryOrder
    .map((category) => ({
      category,
      items: knowledgeMap.filter((item) => item.category === category),
    }))
    .filter((group) => group.items.length);
  const blocks = groups.map((group) => {
    const items = group.items.map((item) => {
      const refs = item.refs.length ? item.refs.map((ref) => ref.id).join("、") : "—";
      const lines = [
        `#### ${item.topic}`,
        `**本项目证据**　${item.status}　**引用**　${refs}`,
        `**项目里的落点**　${item.projectHook}`,
        `**要点**\n\n${item.points.map((point) => `- ${point}`).join("\n")}`,
      ];
      if (item.note) lines.push(`**缺口**　${item.note}`);
      if (item.questions.length) {
        lines.push(`**可能被问**\n\n${item.questions.map((entry, index) => {
          const parts = [`**${index + 1}. ${entry.question}**`, entry.answer];
          if (entry.whenUnknown) parts.push(`不会时：${entry.whenUnknown}`);
          return parts.join("\n\n");
        }).join("\n\n")}`);
      }
      return lines.join("\n\n");
    });
    return [`### ${group.items[0].categoryLabel}`, ...items].join("\n\n");
  });
  const note = "> 标「已证实 / 部分证实」的按本项目源码讲；标「未证实」的是通用八股，只讲原理，不要往项目上靠。";
  return [`**五类覆盖**　${coverage}`, note, ...blocks].join("\n\n");
}

function renderRoleFitMarkdown(roleFit) {
  const lines = roleFit.roles.map((entry) => {
    const refs = entry.refs.length ? entry.refs.map((ref) => ref.id).join("、") : "—";
    const gaps = entry.gaps.length ? `\n  - 短板：${entry.gaps.join("；")}` : "";
    return `- **${entry.role}**（${entry.fitLabel}）：${entry.why}${gaps}\n  - 依据：${refs}`;
  });
  return [
    roleFit.note || "> 按本项目源码的证据强度判断，不是按岗位热度；「强」至少有一条实现层证据。",
    lines.join("\n"),
  ].join("\n\n");
}

function renderTargetsMarkdown(targets, currentCoverage, currentSource, stage) {
  const row = (label, source, coverage, verdict) => {
    const must = coverage.must;
    const plus = coverage.plus;
    const evidenced = must.verified + must.partial;
    const plusEvidenced = plus.verified + plus.partial;
    const cells = [
      label,
      source === "user-provided" ? "真实 JD" : "通用画像",
      must.total ? `${evidenced}/${must.total}` : "—",
      plus.total ? `${plusEvidenced}/${plus.total}` : "—",
      verdict,
    ];
    return `| ${cells.map((cell) => String(cell).replaceAll("|", "\\|")).join(" | ")} |`;
  };
  const rows = [
    row("本次基准", currentSource, currentCoverage, "见决策卡"),
    ...targets.map((target) => {
      const missing = target.items.filter((item) => item.priority === "must" && (item.level === "unverified" || item.level === "not-implemented"));
      const auto = missing.length ? `补 ${missing.length} 条必备` : "必备项有证据";
      return row(target.label, target.source, target.coverage, target.verdict || auto);
    }),
  ];
  const gaps = targets.map((target) => {
    const missing = target.items.filter((item) => item.priority === "must" && (item.level === "unverified" || item.level === "not-implemented"));
    if (!missing.length) return "";
    return `- **${target.id} ${target.label}** 还缺：${missing.map((item) => `${item.id} ${item.text}`).join("；")}`;
  }).filter(Boolean);
  const details = stage === "full" ? targets.flatMap((target) => [
    "",
    `#### ${target.id} ${target.label} · 逐条对照`,
    "",
    ...target.items.map((item) => {
      const refs = item.refs.map(({ id }) => id).join("、");
      return `- **${item.id}** ${item.text} · ${item.priority === "must" ? "必备" : "加分"} · ${item.status}${refs ? ` · 依据：${refs}` : ""}${item.note ? `\n  - ${item.note.replaceAll("\n", "\n    ")}` : ""}`;
    }),
  ]) : [];
  return [
    "| 目标 | 来源 | 必备项有证据 | 加分项有证据 | 结论 |",
    "| --- | --- | --- | --- | --- |",
    ...rows,
    "",
    "> 多个目标都按同一份源码证据逐条判级，对比的是覆盖度而不是印象。",
    ...(gaps.length ? ["", "**必备缺口**", ...gaps] : []),
    ...details,
  ].join("\n");
}

function renderPortfolioMarkdown(portfolio, project, roleFit) {
  const current = project
    ? `- **${project.name}**（本次核对）${project.role ? `｜${project.role}` : ""}${project.period ? `｜${project.period}` : ""}\n  - 一句话：见决策卡「一句话介绍」\n  - 技术栈：${project.stack.join("、") || "—"}`
    : "";
  const others = portfolio.projects.map((entry) => {
    const meta = [entry.role, entry.period].filter(Boolean).join("｜");
    const bestFor = entry.bestFor.length
      ? entry.bestFor.join("、")
      : (roleFit?.roles.filter((role) => role.fit !== "weak").map((role) => role.role).join("、") || "—");
    return `- **${entry.name}**${meta ? `｜${meta}` : ""}\n  - 一句话：${entry.headline}\n  - 技术栈：${entry.stack.join("、") || "—"}\n  - 适合：${bestFor}${entry.note ? `\n  - 备注：${entry.note}` : ""}`;
  });
  const blocks = [
    "> 只有本次报告核对了当前项目源码；其他项目是汇总信息，投递前请各自再跑一遍。",
    ...(portfolio.note ? [portfolio.note] : []),
    [current, ...others].filter(Boolean).join("\n"),
  ];
  return blocks.join("\n\n");
}


function markdownText(value) {
  return value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char])
    .replace(/[\\\x60*_[\]~|!]/g, "\\$&").replace(/\s+/gu, " ");
}

function markdownCode(value) {
  const fence = String.fromCharCode(96).repeat(1 + Math.max(0, ...(value.match(/\x60+/g) ?? []).map((run) => run.length)));
  return fence.length > 1 ? `${fence} ${value} ${fence}` : `${fence}${value}${fence}`;
}

function renderImprovementChecklist(groups) {
  if (!groups.length) return "当前检查范围内没有待补强的缺口。";
  return groups.map(({ title, items }) => {
    const tasks = items.map(({ id, text, status, note, remediation }) => {
      const heading = id ? `${id} ${text}（${status}）` : text;
      return [
        `- [ ] **${markdownText(heading)}**`,
        ...(note ? [`  - 现有缺口：${markdownText(note)}`] : []),
        ...remediationDetails(remediation).map(({ label, values, code }) => {
          const display = values.map(code ? markdownCode : markdownText);
          return display.length === 1
            ? `  - **${label}**　${display[0]}`
            : [`  - **${label}**`, ...display.map((line) => `    - ${line}`)].join("\n");
        }),
      ].join("\n");
    });
    return `### ${title}\n\n${tasks.join("\n\n")}`;
  }).join("\n\n");
}

function renderMarkdownImprove(report, v2) {
  return [
    `# ${markdownText(report.role)} · 项目补强计划`,
    ...(v2.project ? [`**项目**　${markdownText(v2.project.name)}`] : []),
    `**岗位基准**　${markdownText(v2.jdLabel)}`,
    ...(v2.jdSource === "role-baseline" ? ["> 此计划基于 AI 生成的通用岗位画像。拿到真实 JD 后可重新核对。"] : []),
    `**检查范围**　${markdownText(report.scope)}`,
    "## 补强清单",
    renderImprovementChecklist(v2.improvementGroups),
  ].join("\n\n") + "\n";
}

function renderMarkdownV2(report, v2, options = {}) {
  const { includeExcerpts = false } = options;
  const citationsByTitle = new Map(report.matches.map((match) => [match.title, match.evidence]));
  const matchByTitle = new Map(report.matches.map((match) => [match.title, match]));

  const highlightItems = v2.decision.highlights.map((title) => {
    const { pitch } = v2.deliverablesByTitle.get(title);
    return `- **${title}**${pitch ? `　${pitch.replaceAll("\n", "\n  ")}` : ""}`;
  });
  const avoidItems = v2.avoid.map((item) => `- ${item.text}`);

  const cell = (value) => String(value).replaceAll("|", "\\|");
  const jdRows = v2.jdItems.map((item) => {
    const refs = item.refs.length ? item.refs.map((ref) => ref.id).join("、") : "—";
    const cells = [item.id, item.text, item.priority === "must" ? "必备" : "加分", item.status, refs];
    return `| ${cells.map(cell).join(" | ")} |`;
  });

  // 同一份证据常被多条岗位要求引用。完整下钻（含面试讲法与主问题答案）只在首次出现处展开，
  // 其余条目用「详见 JD-xx」交叉引用，避免同一段分析重复渲染。
  const firstJdByTitle = new Map();
  for (const item of v2.jdItems) {
    for (const title of item.matchTitles) {
      if (!firstJdByTitle.has(title)) firstJdByTitle.set(title, item.id);
    }
  }
  const expandedTitles = new Set();

  const matchDetail = (title, item) => {
    const firstJd = firstJdByTitle.get(title);
    const match = matchByTitle.get(title);
    // 每条岗位要求只列自己的 evidenceRefs；同一亮点的其余证据单独归到「其他证据」，不混在一条要求下。
    const ownIds = new Set((item?.refs ?? []).map((ref) => ref.id));
    const own = item ? match.evidence.filter((citation) => ownIds.has(evidenceId(citation))) : match.evidence;
    const others = item ? match.evidence.filter((citation) => !ownIds.has(evidenceId(citation))) : [];
    if (expandedTitles.has(title)) {
      const ownList = ownIds.size ? `；本条引用：${[...ownIds].join("、")}` : "";
      return [`**证据来源**　详见 ${firstJd}「${title}」（同一份证据只展开一次）${ownList}`];
    }
    expandedTitles.add(title);
    const parts = [
      `**证据来源**　${title}`,
      `**类别**　${match.category}　**对应岗位要求**　${match.requirement}`,
      formatCitationLines(own) || "—",
    ];
    if (others.length) parts.push("**该亮点的其他证据**", formatCitationLines(others));
    parts.push(`#### 项目做法\n\n${match.finding}`);
    if (match.analysis) {
      parts.push(
        `#### 执行流程\n\n${match.analysis.flow}`,
        `#### 设计取舍\n\n${match.analysis.tradeoffs}`,
        `#### 适用边界\n\n${match.analysis.limits}`,
      );
    }
    parts.push(`#### 面试讲法\n\n${match.interview}`);
    if (match.questions?.length) {
      parts.push(`#### 面试追问与答题要点\n\n${renderMainQuestions(match.questions)}`);
    }
    if (includeExcerpts && own.length) parts.push(`#### 源码摘录\n\n${renderExcerptBlocks(own)}`);
    return parts;
  };

  const jdDetails = v2.stage === "card" ? [] : v2.jdItems.map((item) => {
    const head = `### ${item.id}　${item.text}`;
    const parts = [head, `**匹配度**　${item.status}　**优先级**　${item.priority === "must" ? "必备" : "加分"}`];
    if (item.note) parts.push(`**说明**　${item.note}`);
    for (const title of item.matchTitles) parts.push(...matchDetail(title, item));
    if (!item.matchTitles.length) parts.push("**证据来源**　无命中证据，见待核实事项。");
    return parts.join("\n\n");
  });

  // 兜底：有匹配点没被任何岗位要求引用时，它的面试讲法与主问题答案在这里展开，不静默丢失。
  const referencedTitles = new Set(firstJdByTitle.keys());
  const orphanMatches = v2.stage === "card"
    ? []
    : report.matches.filter(({ title }) => !referencedTitles.has(title));
  const orphanSections = orphanMatches.length
    ? [
        "**其他匹配点（未被岗位要求直接引用）**",
        ...orphanMatches.map(({ title }) => {
          const [, ...rest] = matchDetail(title);
          return [`### ${title}`, ...rest].join("\n\n");
        }),
      ]
    : [];

  const deliverables = v2.stage === "card" ? [] : v2.decision.highlights.map((title, index) => {
    const data = v2.deliverablesByTitle.get(title);
    const parts = [`### ${index + 1}. ${title}`];
    if (data?.pitch) parts.push(data.pitch);
    if (data?.scripts) {
      const hasBreaks = (data.followups ?? []).some((followup) => followup?.trigger);
      const scripts = [1, 3, 5].map((minutes) => {
        const key = `${minutes}min`;
        const refs = data.scriptRefs[key].map(({ id }) => id).join("、");
        const body = renderScriptBody(data.scripts[key], data.followups ?? []);
        return `**${minutes} 分钟**（${scriptPaceLabel(data.scripts[key])}）\n\n${body}\n\n依据：${refs}`;
      });
      const hint = hasBreaks ? "讲稿中的〔追问N〕是可能被打断的位置，答案见下方追问树第 N 条。\n\n" : "";
      parts.push(`#### 分时长讲稿\n\n${hint}${scripts.join("\n\n")}`);
    }
    if (data?.followups?.length) {
      parts.push(`#### 追问树\n\n${orderFollowups(data.followups).map((followup) => {
        const depth = followup.depth ?? 1;
        const indent = "  ".repeat(depth - 1);
        // 第二层以后承接的是上一条追问，不是主问题；层级要显式标出来，否则树被压平。
        const parent = depth > 1
          ? followup.parentQuestion
          : (data.questions?.[followup.parentIndex]?.question ?? "主问题");
        const layerTag = depth > 1 ? `L${depth} ` : "";
        const breakNote = followup.trigger ? `（打断点：${followup.trigger}）` : "";
        return `${indent}- 〔${followup.index + 1}〕${layerTag}追问（承接：${parent}）${breakNote}：${followup.question}\n${indent}  - 答：${followup.answer}${followup.whenUnknown ? `\n${indent}  - 不会时：${followup.whenUnknown}` : ""}`;
      }).join("\n")}`);
    }
    parts.push(`#### 证据\n\n${formatCitationLines(citationsByTitle.get(title) ?? []) || "—"}`);
    return parts.join("\n\n");
  });

  // 项目优先的岗位适配、多 JD 对比、多项目 portfolio 都属于决策卡的一部分：方向没定之前先看这三块。
  const roleFitSection = v2.roleFit ? ["## 这个项目适合投什么岗", renderRoleFitMarkdown(v2.roleFit)] : [];
  const targetsSection = v2.targets?.length
    ? ["## 多 JD 对比", renderTargetsMarkdown(v2.targets, v2.jdCoverage, v2.jdSource, v2.stage)]
    : [];
  const portfolioSection = v2.portfolio
    ? ["## 多项目 portfolio", renderPortfolioMarkdown(v2.portfolio, v2.project, v2.roleFit)]
    : [];
  // 八股/知识地图是练面试的内容，不是决策依据：只在完整版出现。
  const knowledgeSection = v2.knowledgeMap?.length && v2.stage !== "card"
    ? [
        "## 八股/知识地图",
        renderKnowledgeMapMarkdown(v2.knowledgeMap, v2.knowledgeCoverage),
        "> 同名报告的 `-drill.html` 是交互式练习页：遮答案、自评会/模糊/不会，进度存在浏览器本地。",
      ]
    : [];

  // 简历项目经历：干净 bullet 单独成段可直接复制，来源/口径/原话下沉到「核查版」。
  const resumeSection = (() => {
    const resume = v2.resume;
    if (!resume) return [];
    const { bullets: resumeBullets, writing, keywords, plain } = resume;
    if (!resumeBullets.length && !keywords.length) return [];
    const audit = resumeBullets.map((bullet) => {
      const layer = bullet.layer === "user-confirmed" ? "用户确认" : "源码可证";
      const result = bullet.result ? `\n  量化结果：${bullet.result}` : "";
      const provenance = bullet.provenance.map((line) => `\n  ${line}`).join("");
      const refs = bullet.evidenceRefs?.length ? `\n  依据：${bullet.evidenceRefs.join("、")}` : "";
      return `- ${bullet.text}${result}${provenance}${refs}\n  （${layer}；${bullet.kind === "result" ? "成果型" : "行为型"}）`;
    });
    const fence = "~".repeat(Math.max(3, 1 + Math.max(0, ...(plain.match(/~+/g) ?? []).map((run) => run.length))));
    return [
      "### 简历项目经历（可直接复制）",
      ...(resumeBullets.length && !resume.meta.length ? ["> 未提供项目信息，可在 `project` 中补充。"] : []),
      ...(resumeBullets.length
        ? [`${fence}text\n${plain}\n${fence}`, "#### 核查版（来源与口径，不要粘进简历）", audit.join("\n")]
        : ["当前没有可复制的简历条目。"]),
      ...(resumeBullets.length ? ["#### 写作检查", writing.map(({ number, issues }) =>
        `- 第 ${number} 条：${issues.join("；")}`).join("\n") || "所有条目均通过长度和开头检查。"] : []),
      ...(keywords.length ? ["#### 必备关键词覆盖", keywords.map((item) =>
        `- **${markdownText(item.id)}**　${markdownText(describeKeywordCoverage(item))}`).join("\n")] : []),
    ];
  })();
  const improvement = v2.stage === "full" && v2.improvementGroups.length
    ? renderImprovementChecklist(v2.improvementGroups)
    : "";

  const unverified = v2.jdItems.filter((item) => item.status === "未证实" || item.status === "明确未实现");
  const describeMissing = (item) =>
    `- **${item.id}　${item.text}**：${item.status}。补上证据前，面试时按「未验证」说明，不宣称已实现。`;
  // 缺口分级：必备项没证据是硬伤，加分项可以缓，自由文本缺口属于主动披露的边界。
  const gapGroups = [
    {
      key: "must",
      title: "现在就该补（必备项还没有证据）",
      items: unverified.filter((item) => item.priority === "must").map(describeMissing),
    },
    {
      key: "plus",
      title: "有余力再补（加分项还没有证据）",
      items: unverified.filter((item) => item.priority === "plus").map(describeMissing),
    },
    {
      key: "free",
      title: "面试时说明即可（主动披露的边界）",
      items: report.gaps.map((gap) => `- ${gap.replaceAll("\n", "\n  ")}`),
    },
  ].filter((group) => group.items.length);
  const gapSections = gapGroups.map((group) => `### ${group.title}\n\n${group.items.join("\n")}`);
  const baselineNotice = v2.jdSource === "role-baseline"
    ? "> 这不是目标公司的真实 JD：当前基准由 AI 依据岗位名称生成，建议补充 JD 后复核。"
    : "";

  // 决策卡置顶；项目与版本只占一行，岗位基准后置，避免首屏被来源说明占满。
  const headerMeta = [
    v2.project ? `**项目**　${v2.project.name}${v2.project.kind ? `（${v2.project.kind}）` : ""}` : "",
    report.revision ? `**版本**　${report.revision}` : "",
  ].filter(Boolean).join("　");
  const tocEntries = [
    ["30 秒决策卡", "#30-秒决策卡"],
    ["岗位基准", "#岗位基准与检查范围"],
    ...(roleFitSection.length ? [["适合投什么岗", "#这个项目适合投什么岗"]] : []),
    ...(targetsSection.length ? [["多 JD 对比", "#多-jd-对比"]] : []),
    ...(portfolioSection.length ? [["portfolio", "#多项目-portfolio"]] : []),
    ["逐条对照", "#岗位要求逐条对照"],
    ...(v2.stage === "card" ? [] : [["证据下钻", "#岗位要求下钻"]]),
    ...(deliverables.length || resumeSection.length ? [["求职交付物", "#求职交付物"]] : []),
    ...(knowledgeSection.length ? [["八股/知识地图", "#八股知识地图"]] : []),
    ...(gapSections.length ? [["待核实", "#待核实事项"]] : []),
    ...(improvement ? [["补强清单", "#补强清单"]] : []),
  ];
  const toc = `**目录**　${tocEntries.map(([label, href]) => `[${label}](${href})`).join(" · ")}`;

  return [
    `# ${report.role} · 面试作战包`,
    ...(headerMeta ? [headerMeta] : []),
    toc,
    "## 30 秒决策卡",
    `**行动建议**　${v2.decision.action.label}${v2.decision.action.horizon ? `（约 ${v2.decision.action.horizon}）` : ""}`,
    v2.decision.action.summary,
    `**下一步**　${v2.decision.action.nextStep}`,
    `**匹配结论**　${v2.decision.conclusion}`,
    `**候选人定位**　${v2.cLevelLabel}（讲稿与 bullet 的侧重点按此调整）`,
    `**要求覆盖**　${v2.coverageDetail}`,
    `**主打亮点**\n\n${highlightItems.join("\n") || "- 暂无证据充分的主打亮点（不足 3 个按实际数量列出）。"}`,
    `**一句话介绍**　${v2.decision.pitch}`,
    `**适合岗位**　${v2.decision.suitableRoles}`,
    `**不要主动展开（你声明不想讲的）**\n\n${avoidItems.join("\n") || "- 无。"}`,
    "## 岗位基准与检查范围",
    `**岗位基准**　${v2.jdLabel} · ${v2.jdSource === "user-provided" ? "真实 JD" : "通用岗位画像"}`,
    ...(baselineNotice ? [baselineNotice] : []),
    `**判断依据**　${report.basis}`,
    `**检查范围**　${report.scope}`,
    ...roleFitSection,
    ...targetsSection,
    ...portfolioSection,
    "## 岗位要求逐条对照",
    [
      "| 编号 | 要求 | 优先级 | 匹配度 | 证据引用 |",
      "| --- | --- | --- | --- | --- |",
      ...jdRows,
    ].join("\n"),
    ...(v2.stage === "card"
      ? ["> 决策卡阶段只给结论与对照。证据下钻、面试讲法与主问题在完整版（`--stage full`）里。"]
      : ["## 岗位要求下钻", ...jdDetails, ...orphanSections]),
    ...(deliverables.length || resumeSection.length
      ? ["## 求职交付物", ...resumeSection, ...deliverables]
      : []),
    ...knowledgeSection,
    ...(gapSections.length ? [`## 待核实事项\n\n${gapSections.join("\n\n")}`] : []),
    ...(improvement ? ["## 补强清单", improvement] : []),
  ].join("\n\n") + "\n";
}

// 候场看证据要挑对地方：优先实现层，其次接入/运行，入口行最后；两条取自不同文件。
const briefLayerPriority = { implementation: 0, integration: 1, runtime: 2, entry: 3 };

function pickBriefCitations(match) {
  if (!match?.evidence?.length) return [];
  const ranked = [...match.evidence].sort(
    (a, b) => (briefLayerPriority[a.layer] ?? 9) - (briefLayerPriority[b.layer] ?? 9),
  );
  const picked = [];
  for (const citation of ranked) {
    if (picked.length === 2) break;
    if (picked.some((item) => item.path === citation.path)) continue;
    picked.push(citation);
  }
  return picked;
}

// 面试前 10 分钟用的一页速查：只保留行动、亮点、主问题、追问与边界。
function renderMarkdownBrief(report, v2) {
  const matchByTitle = new Map(report.matches.map((match) => [match.title, match]));
  const action = v2.decision.action;

  const blocks = v2.decision.highlights.map((title, index) => {
    const match = matchByTitle.get(title);
    const data = v2.deliverablesByTitle.get(title);
    const lines = [`### ${index + 1}. ${title}`];
    if (data?.pitch) lines.push(data.pitch);
    const citations = pickBriefCitations(match);
    if (citations.length) {
      lines.push(`证据：${citations.map((citation) => `${citation.path}:${citation.startLine}（${evidenceLayerLabels[citation.layer] ?? "证据"}）`).join(" · ")}`);
    }
    // 主问题与完整版同口径：面试官最先问的三道，答案先源码行为、后通用原理，答不上来时给兜底。
    if (data?.questions?.length) {
      lines.push(`**主问题**\n\n${data.questions.map((entry, questionIndex) => {
        const parts = [`**${questionIndex + 1}. ${entry.question}**`, entry.answer];
        if (entry.whenUnknown) parts.push(`不会时：${entry.whenUnknown}`);
        return parts.join("\n\n");
      }).join("\n\n")}`);
    }
    const followups = (data?.followups ?? []).slice(0, 2);
    if (followups.length) {
      lines.push(`**可能被追问**\n\n${followups.map((followup) => `- ${followup.question}`).join("\n")}`);
    }
    return lines.join("\n\n");
  });

  // avoid 是「你不想讲的」，gaps 是「被问到要如实说的」——两件事不能混成一句「别说」。
  const avoidItems = v2.avoid.slice(0, 4).map((item) => `- ${item.text}`);
  const gapItems = report.gaps.slice(0, 3).map((gap) => `- ${gap.replaceAll("\n", " ")}`);
  // 候场时先确认「我在讲哪个项目、我是什么角色」，信息全部取自可选的 project。
  const projectLine = v2.project
    ? [
        `**项目**　${v2.project.name}${v2.project.kind ? `（${v2.project.kind}）` : ""}`,
        v2.project.role ? `**角色**　${v2.project.role}` : "",
        v2.project.stack.length ? `**技术栈**　${v2.project.stack.join("、")}` : "",
      ].filter(Boolean).join("　")
    : "";
  const fallbacks = v2.decision.highlights
    .flatMap((title) => v2.deliverablesByTitle.get(title)?.followups ?? [])
    .filter((followup) => followup.whenUnknown)
    .slice(0, 4)
    .map((followup) => `- ${followup.question}\n  → ${followup.whenUnknown}`);
  const baselineNote = v2.jdSource === "role-baseline"
    ? "> 岗位基准不是真实 JD：由 AI 依据岗位名称生成，建议补充目标公司 JD 后复核。"
    : "";

  return [
    `# ${report.role} · 面试速查卡`,
    "> 一页看完。完整讲稿、逐条对照和证据见同目录的完整版报告。",
    ...(projectLine ? [projectLine] : []),
    `**${action.label}**　${action.summary}`,
    `下一步：${action.nextStep}`,
    ...(v2.decision.highlights.length
      ? ["## 亮点（每个 30 秒）", ...blocks]
      : ["## 亮点\n\n本次没有证据充分的主打亮点，面试时按「待核实」的口径说明边界。"]),
    ...(avoidItems.length ? [`## 不要主动展开\n\n${avoidItems.join("\n")}`] : []),
    ...(gapItems.length ? [`## 被问到要如实说明\n\n${gapItems.join("\n")}`] : []),
    ...(fallbacks.length ? [`## 答不上来时\n\n${fallbacks.join("\n")}`] : []),
    ...(baselineNote ? [baselineNote] : []),
  ].join("\n\n") + "\n";
}

async function buildReport(input, root, profile, schemaVersion = "1", stage = "full", options = {}) {
  const improve = stage === "improve";
  const role = requiredText(input?.role, "role", { singleLine: true });
  const basis = requiredText(input.basis, "basis");
  const scope = requiredText(input.scope, "scope");
  const revision = input.revision === undefined ? "" : requiredText(input.revision, "revision");
  const rawMatches = requireArray(input.matches, "matches", 0);
  const rawGaps = requireArray(input.gaps, "gaps", rawMatches.length || improve ? 0 : 1);
  const v2Gaps = schemaVersion === "2" ? validateV2Gaps(rawGaps, stage) : null;
  const gaps = v2Gaps
    ? v2Gaps.map(({ text }) => text)
    : rawGaps.map((gap, index) => requiredText(gap, `gaps[${index}]`));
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
    const requirement = improve ? "" : requiredText(match.requirement, `${field}.requirement`);
    const finding = improve ? "" : requiredText(match.finding, `${field}.finding`);
    const interview = improve ? "" : requiredText(match.interview, `${field}.interview`);
    const category = match.category === undefined
      ? "项目实现"
      : requiredText(match.category, `${field}.category`, { singleLine: true });
    const analysis = improve || match.analysis === undefined ? null : {
      flow: requiredText(match.analysis?.flow, `${field}.analysis.flow`),
      tradeoffs: requiredText(match.analysis?.tradeoffs, `${field}.analysis.tradeoffs`),
      limits: requiredText(match.analysis?.limits, `${field}.analysis.limits`),
    };
    const questions = requireArray(improve ? [] : match.questions ?? [], `${field}.questions`, 0).map(
      (entry, questionIndex) => {
        const questionField = `${field}.questions[${questionIndex}]`;
        return {
          question: requiredText(entry?.question, `${questionField}.question`, { singleLine: true }),
          answer: requiredText(entry.answer, `${questionField}.answer`),
          // 主问题的「不会时怎么答」可省略；给了就一并渲染，与追问树同一口径。
          whenUnknown: entry.whenUnknown === undefined
            ? ""
            : requiredText(entry.whenUnknown, `${questionField}.whenUnknown`),
        };
      },
    );
    const evidence = [];
    for (const [citationIndex, citation] of requireArray(match.evidence, `${field}.evidence`, 1).entries()) {
      const verified = await verifyCitation(citation, root, sources);
      // v2 要求每条引用声明证据层级（入口/实现/接入/运行）；v1 不读该字段，留空即忽略。
      const layer = citation?.layer === undefined
        ? ""
        : requiredText(citation.layer, `${field}.evidence[${citationIndex}].layer`, { singleLine: true });
      evidence.push({ ...verified, layer });
    }
    citations += evidence.length;
    if (!topicsByCategory.has(category)) topicsByCategory.set(category, []);
    topicsByCategory.get(category).push(title);
    matches.push({ title, category, requirement, finding, analysis, evidence, interview, questions });
  }

  // 多项目并行时，光看岗位名分不清是哪份源码；v2 自动带上 git HEAD 与未提交改动数。
  // v1 分支保持冻结：不裁剪标点、不追加上下文。
  const git = schemaVersion === "2" ? await detectGitRevision(root) : null;
  const revisionText = schemaVersion === "2"
    ? [revision.replace(/[。.]\s*$/, ""), git ? `git ${git.text}` : ""].filter(Boolean).join(" · ")
    : revision;

  const report = {
    role,
    basis,
    scope,
    revision: revisionText,
    summary: [...topicsByCategory].map(([category, titles]) => ({ category, titles })),
    matches,
    gaps,
  };
  const validated = schemaVersion === "2" ? validateV2Input(input, report, { stage, gaps: v2Gaps }) : null;
  const v2 = validated ? buildV2Data(report, validated) : null;
  const quality = evaluateReportQuality({ input, report, coverage, profile, schemaVersion, v2, stage });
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
  // drill 与报告同名，链接要能在渲染时写死；文件名统一由 reportBaseName 生成，
  // 保存时再加 -2 这类同名序号（HTML 里的脚本会按当前地址再校正一次）。
  const artifactBase = reportBaseName(role, stage);
  const renderOptions = { ...options, drillHref: `${artifactBase}.drill.html` };
  // 练面试页只在完整版产出：card/brief/improve 都不带讲稿与知识地图。
  const drill = v2 && v2.stage === "full" ? buildDrill(report, v2) : null;
  const hasDrill = Boolean(drill?.items.length);
  return {
    role,
    reportData: report,
    coverage,
    git,
    artifactBase,
    markdown: improve ? renderMarkdownImprove(report, v2) : v2
      ? (v2.stage === "brief" ? renderMarkdownBrief(report, v2) : renderMarkdownV2(report, v2, renderOptions))
      : renderMarkdown(report),
    html: improve ? renderReportHtmlImprove(report, v2) : v2
      ? (v2.stage === "brief" ? renderReportHtmlBrief(report, v2) : renderReportHtmlV2(report, v2, renderOptions))
      : renderReportHtml(report),
    drillHtml: hasDrill ? renderDrillHtml(report, v2, drill) : "",
    drillItems: hasDrill ? drill.items.length : 0,
    // 原始输入要一起落盘：半年后想复现或核对当时的判断，只看报告不够。
    // v1 产物完全冻结（九件 golden 锁字节），所以只给 v2 存输入。
    inputJson: schemaVersion === "2" ? (options.inputJson ?? "") : "",
    schemaVersion,
    stage,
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
    if (packageJson.name === "project-role-match" && typeof packageJson.version === "string") {
      return packageJson.version;
    }
  } catch {
    // Installed copies may not have the repository's package.json.
  }
  return fallbackToolVersion;
}

// 报告与 drill 共用同一个文件名前缀；渲染时要用它拼 drill 链接，保存时用它落盘。
function reportBaseName(role, stage) {
  const date = new Intl.DateTimeFormat("sv-SE").format(new Date());
  const slug = [...role.normalize("NFKC").replace(/[^\p{L}\p{N}]+/gu, "-").replace(/^-+|-+$/g, "")]
    .slice(0, 48).join("") || "report";
  const stageSuffix = stage === "full" ? "" : `-${stage}`;
  return `${date}-${slug}${stageSuffix}`;
}

async function saveReport(root, report, toolVersion) {
  const directory = join(root, reportDirectory);
  await mkdir(directory, { recursive: true });
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error(`${reportDirectory} must be a regular directory in the project root.`);
  }
  const base = report.artifactBase ?? reportBaseName(report.role, report.stage);
  // drill 页只在完整版产出；v1、card、brief、improve 都不带。
  const hasDrill = Boolean(report.drillHtml);
  const hasInput = Boolean(report.inputJson);

  for (let index = 1; ; index += 1) {
    const suffix = index === 1 ? "" : `-${index}`;
    const paths = {
      markdownPath: join(directory, `${base}${suffix}.md`),
      htmlPath: join(directory, `${base}${suffix}.html`),
      ...(hasDrill ? { drillPath: join(directory, `${base}${suffix}.drill.html`) } : {}),
      ...(hasInput ? { inputPath: join(directory, `${base}${suffix}.input.json`) } : {}),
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
      let next = 2;
      if (hasDrill) {
        await reserved[next].file.writeFile(report.drillHtml, "utf8");
        next += 1;
      }
      if (hasInput) {
        await reserved[next].file.writeFile(report.inputJson, "utf8");
        next += 1;
      }
      await reserved[next].file.writeFile(receiptContent, "utf8");
      await Promise.allSettled(reserved.map(({ file }) => file.close()));
      return {
        path: paths.markdownPath,
        htmlPath: paths.htmlPath,
        ...(paths.drillPath ? { drillPath: paths.drillPath } : {}),
        ...(paths.inputPath ? { inputPath: paths.inputPath } : {}),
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

// 对比报告只落 Markdown 与 HTML 两份：它是派生视图，不是可回执校验的原始报告。
async function saveComparison(root, comparison, markdown, html) {
  const directory = join(root, reportDirectory);
  await mkdir(directory, { recursive: true });
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error(`${reportDirectory} must be a regular directory in the project root.`);
  }
  const base = reportBaseName(comparison.after.role || comparison.before.role, "compare");
  for (let index = 1; ; index += 1) {
    const suffix = index === 1 ? "" : `-${index}`;
    const paths = {
      markdownPath: join(directory, `${base}${suffix}.md`),
      htmlPath: join(directory, `${base}${suffix}.html`),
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
      await reserved[0].file.writeFile(markdown, "utf8");
      await reserved[1].file.writeFile(html, "utf8");
      await Promise.allSettled(reserved.map(({ file }) => file.close()));
      return { path: paths.markdownPath, htmlPath: paths.htmlPath };
    } catch (error) {
      await Promise.allSettled(reserved.map(({ file }) => file.close()));
      await Promise.allSettled(reserved.map(({ path }) => unlink(path)));
      throw error;
    }
  }
}

// ---------------------------------------------------------------------------
// 复盘：列出目录里所有回执；纯聊天与通用画像都靠文件，不进报告输入校验。
// ---------------------------------------------------------------------------

const coverageLabels = {
  verified: "已证实", partial: "部分证实", unverified: "未证实", "not-implemented": "未实现",
};

function bucketFromLevels(items) {
  const bucket = { total: 0, verified: 0, partial: 0, unverified: 0, "not-implemented": 0 };
  for (const { level } of items) {
    if (bucket[level] === undefined) continue;
    bucket.total += 1;
    bucket[level] += 1;
  }
  return bucket;
}

function summarizeBucket(bucket) {
  if (!bucket || !bucket.total) return "—";
  const evidenced = bucket.verified + bucket.partial;
  const gaps = bucket.unverified + bucket["not-implemented"];
  return gaps ? `${evidenced}/${bucket.total}（缺 ${gaps}）` : `${evidenced}/${bucket.total}`;
}

// 列表只读回执，不读源码：想确认引用是否还对得上，用 verify --check-sources。
async function listReceipts(root) {
  const directory = join(root, reportDirectory);
  let entries;
  try {
    entries = await readdir(directory);
  } catch (error) {
    if (error.code === "ENOENT") return [];
    throw error;
  }
  const rows = [];
  for (const name of entries.filter((entry) => entry.endsWith(".receipt.json")).sort()) {
    const path = join(directory, name);
    try {
      const receipt = JSON.parse(normalizeLines(await readFile(path, "utf8")));
      const items = Array.isArray(receipt.jd?.items) ? receipt.jd.items : [];
      const must = receipt.coverage?.must ?? bucketFromLevels(items.filter((item) => item.priority === "must"));
      const plus = receipt.coverage?.plus ?? bucketFromLevels(items.filter((item) => item.priority === "plus"));
      rows.push({
        receipt: relative(root, path).split(sep).join("/"),
        generatedAt: receipt.generatedAt ?? "",
        role: receipt.role ?? "",
        project: receipt.project?.name ?? "",
        stage: receipt.stage ?? "full",
        must: summarizeBucket(must),
        plus: summarizeBucket(plus),
        highlights: Array.isArray(receipt.highlights) ? receipt.highlights.length : 0,
        quality: receipt.quality?.ok === true ? "通过" : "未通过",
        warnings: receipt.quality?.warnings?.length ?? 0,
        git: receipt.git?.head ?? "",
        dirty: receipt.git?.dirty ?? 0,
        markdown: receipt.artifacts?.markdown?.path ?? "",
        drill: receipt.artifacts?.drill?.path ?? "",
        input: receipt.artifacts?.input?.path ?? "",
      });
    } catch (error) {
      rows.push({ receipt: relative(root, path).split(sep).join("/"), error: error.message });
    }
  }
  return rows.sort((a, b) => String(b.generatedAt).localeCompare(String(a.generatedAt)));
}

function renderListMarkdown(rows) {
  if (!rows.length) return "目录里还没有回执。先跑一次 `write --quality strict`。\n";
  const lines = [
    "| 时间 | 岗位 | 项目 | 阶段 | 必备 | 加分 | 亮点 | 门禁 |",
    "| --- | --- | --- | --- | --- | --- | --- | --- |",
    ...rows.map((row) => (row.error
      ? `| — | （无法读取） | — | — | — | — | — | ${row.error} |`
      : `| ${row.generatedAt.slice(0, 16).replace("T", " ")} | ${row.role} | ${row.project || "—"} | ${row.stage} | ${row.must} | ${row.plus} | ${row.highlights} | ${row.quality}${row.warnings ? `（${row.warnings} 条提示）` : ""} |`)),
    "",
    "> 列表只读回执，不重新核对源码；确认引用是否仍然有效用 `verify --check-sources --fail-on-stale`。",
  ];
  return `${lines.join("\n")}\n`;
}

async function loadRoleBaselines() {
  const text = await readFile(new URL("../references/role-baselines.json", import.meta.url), "utf8");
  return JSON.parse(text);
}

function resolveBaseline(baselines, key) {
  const target = String(key).normalize("NFKC").toLowerCase().replace(/\s+/g, "");
  return baselines.roles.find((role) => role.id === target
    || (role.aliases ?? []).some((alias) => alias.normalize("NFKC").toLowerCase().replace(/\s+/g, "") === target));
}

function renderBaselineMarkdown(role, note) {
  const must = role.items.filter((item) => item.priority === "must");
  const plus = role.items.filter((item) => item.priority === "plus");
  const section = (label, items) => [
    `**${label}（${items.length}）**`,
    ...items.map((item) => `- [ ] ${item.id}　${item.text}`),
  ].join("\n");
  return [
    `# ${role.label}`,
    `> ${note}`,
    section("必备", must),
    ...(plus.length ? [section("加分", plus)] : []),
    "> 拿到条目后按项目源码逐条补 `level`、`evidenceRefs`（必要时 `note`），再写进 `jd.items[]`；缺 `level` 会被字段校验拦下。",
    "",
  ].join("\n\n");
}

async function main([command, ...args]) {
  if (!command || command === "--help" || command === "-h") {
    console.log(usage);
    return;
  }
  if ((command === "--version" || command === "-v") && args.length === 0) {
    console.log(await resolveToolVersion());
    return;
  }
  if (command === "--init") {
    const { values } = parseArgs({
      args,
      options: { stage: { type: "string" }, output: { type: "string" } },
    });
    const stage = values.stage ?? "card";
    if (!reportStages.includes(stage)) throw new Error(usage);
    const json = JSON.stringify(buildInputTemplate(stage), null, 2) + "\n";
    if (values.output && values.output !== "-") {
      const path = resolve(values.output);
      await writeFile(path, json, { encoding: "utf8", flag: "wx" });
      console.log(JSON.stringify({ ok: true, path, stage }));
    } else {
      process.stdout.write(json);
    }
    return;
  }
  if (command === "doctor" && args.length === 0) {
    // bin/ 模块由本文件的静态 import 兜底：缺任何一个都会在启动阶段失败，
    // 所以这里只需检查不被 import 覆盖的文档与资源文件。
    const checked = [
      "../SKILL.md",
      "../LICENSE",
      "../references/report-input.md",
      "../references/evidence-contract.md",
      "../references/chat-only.md",
      "../references/role-baselines.json",
      "../references/report-input.schema.json",
    ];
    for (const relativePath of checked) {
      await readFile(new URL(relativePath, import.meta.url));
    }
    console.log(JSON.stringify({
      ok: true,
      node: process.versions.node,
      checked: checked.map((item) => item.replace("../", "")),
      note: "bin/ 模块在启动时由 import 加载，缺失会直接报 ERR_MODULE_NOT_FOUND",
    }));
    return;
  }
  if (command === "verify") {
    const { values } = parseArgs({
      args,
      options: {
        root: { type: "string" },
        receipt: { type: "string" },
        "check-sources": { type: "boolean" },
        "fail-on-stale": { type: "boolean" },
      },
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
    // --fail-on-stale 隐含 --check-sources：想让源码变更变成失败，就得先比对源码。
    const failOnStale = values["fail-on-stale"] === true;
    const verified = await verifyReceipt({
      root,
      receipt,
      checkSources: values["check-sources"] === true || failOnStale,
    });
    const stale = Boolean(verified.sources && !verified.sources.ok);
    console.log(JSON.stringify({
      ...verified,
      ok: failOnStale ? !stale : verified.ok,
      receipt: values.receipt,
      tool: receipt.tool,
      generatedAt: receipt.generatedAt,
    }));
    if (failOnStale && stale) {
      const paths = verified.sources.stale.map(({ path, startLine }) => `${path}:${startLine ?? "?"}`).join(", ");
      console.error(`project-role-match: ${verified.sources.stale.length} citation(s) no longer match the working tree (${paths}); regenerate the report before relying on it.`);
      process.exitCode = 1;
    }
    return;
  }
  if (command === "compare") {
    const { values } = parseArgs({
      args,
      options: {
        root: { type: "string" },
        before: { type: "string" },
        after: { type: "string" },
        format: { type: "string" },
      },
    });
    if (!values.root || !values.before || !values.after) throw new Error(usage);
    const format = values.format ?? "json";
    if (format !== "json" && format !== "markdown") {
      throw new Error('--format must be "json" or "markdown".');
    }
    const root = await realpath(values.root);
    if (!(await stat(root)).isDirectory()) throw new Error("--root must point to a project directory.");
    const readReceipt = async (path, label) => {
      const text = await readFile(path, "utf8").catch((error) => {
        if (error.code === "ENOENT") throw new Error(`${label} receipt does not exist: ${path}`);
        throw error;
      });
      try {
        return JSON.parse(normalizeLines(text));
      } catch (error) {
        throw new Error(`${label} receipt is not valid JSON: ${error.message}`);
      }
    };
    const before = await readReceipt(values.before, "before");
    const after = await readReceipt(values.after, "after");
    const comparison = buildComparison(before, after);
    const markdown = renderCompareMarkdown(comparison);
    if (format === "markdown") {
      process.stdout.write(markdown);
      return;
    }
    const saved = await saveComparison(root, comparison, markdown, renderCompareHtml(comparison));
    console.log(JSON.stringify({
      ok: true,
      path: saved.path,
      htmlPath: saved.htmlPath,
      headline: comparison.headline,
      mustChanges: comparison.mustChanges.filter(({ kind }) => kind !== "same").length,
      added: comparison.changes.filter(({ kind }) => kind === "added").length,
      upgraded: comparison.mustImproved.length,
      regressed: comparison.mustRegressed.length,
      remaining: comparison.remaining.length,
    }));
    return;
  }
  if (command === "list") {
    const { values } = parseArgs({
      args,
      options: { root: { type: "string" }, format: { type: "string" } },
    });
    if (!values.root) throw new Error(usage);
    const format = values.format ?? "json";
    if (format !== "json" && format !== "markdown") {
      throw new Error('--format must be "json" or "markdown".');
    }
    const root = await realpath(values.root);
    if (!(await stat(root)).isDirectory()) throw new Error("--root must point to a project directory.");
    const rows = await listReceipts(root);
    if (format === "markdown") {
      process.stdout.write(renderListMarkdown(rows));
      return;
    }
    console.log(JSON.stringify({ ok: true, directory: reportDirectory, count: rows.length, reports: rows }));
    return;
  }
  if (command === "baseline") {
    const { values } = parseArgs({
      args,
      options: { role: { type: "string" }, format: { type: "string" } },
    });
    const format = values.format ?? "json";
    if (format !== "json" && format !== "markdown") {
      throw new Error('--format must be "json" or "markdown".');
    }
    const baselines = await loadRoleBaselines();
    if (!values.role) {
      if (format === "markdown") {
        const rows = baselines.roles.map((role) =>
          `| ${role.id} | ${role.label} | ${role.items.length} | ${(role.aliases ?? []).join("、")} |`);
        process.stdout.write([
          "| id | 岗位 | 条目 | 别名 |",
          "| --- | --- | --- | --- |",
          ...rows,
          "",
          `> ${baselines.note}`,
          "",
        ].join("\n"));
        return;
      }
      console.log(JSON.stringify({
        ok: true,
        note: baselines.note,
        roles: baselines.roles.map(({ id, label, aliases, items }) => ({ id, label, aliases, items: items.length })),
      }));
      return;
    }
    const role = resolveBaseline(baselines, values.role);
    if (!role) {
      throw new Error(`Unknown role baseline: ${JSON.stringify(values.role)}. Available: ${baselines.roles.map(({ id }) => id).join(", ")}`);
    }
    if (format === "markdown") {
      process.stdout.write(renderBaselineMarkdown(role, baselines.note));
      return;
    }
    console.log(JSON.stringify({
      ok: true,
      id: role.id,
      label: role.label,
      source: "role-baseline",
      note: baselines.note,
      items: role.items,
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
      stage: { type: "string" },
      format: { type: "string" },
      "include-excerpts": { type: "boolean" },
      "json-errors": { type: "boolean" },
    },
  });
  jsonErrorsEnabled = values["json-errors"] === true;
  if (!values.root || !values.input) throw new Error(usage);
  const profile = values.quality ?? "standard";
  if (profile !== "standard" && profile !== "strict") {
    throw new Error('--quality must be "standard" or "strict".');
  }
  const format = values.format ?? "json";
  if (format !== "json" && format !== "markdown") {
    throw new Error('--format must be "json" or "markdown".');
  }
  if (format === "markdown" && command === "write") {
    throw new Error('--format markdown is only supported with check; write still reports JSON paths.');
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
  const stage = values.stage ?? "full";
  if (!reportStages.includes(stage)) {
    throw new Error('--stage must be "card", "full", "brief" or "improve".');
  }
  if (stage !== "full" && schemaVersion !== "2") {
    throw new Error(`--stage ${stage} requires "schemaVersion": "2" in the input.`);
  }
  const report = await buildReport(parsed, root, profile, schemaVersion, stage, {
    includeExcerpts: values["include-excerpts"] === true,
    inputJson: `${JSON.stringify(parsed, null, 2)}\n`,
  });
  if (format === "markdown") {
    // 纯聊天交付时直接用 check 拿正文，避免 Agent 自己重渲染后与校验结果不一致。
    process.stdout.write(report.markdown);
    return;
  }
  const saved = command === "write"
    ? await saveReport(root, report, await resolveToolVersion())
    : {};
  console.log(JSON.stringify({
    ok: true,
    path: saved.path,
    htmlPath: saved.htmlPath,
    ...(saved.drillPath ? { drillPath: saved.drillPath, drillItems: report.drillItems } : {}),
    ...(saved.inputPath ? { inputPath: saved.inputPath } : {}),
    receiptPath: saved.receiptPath,
    matches: report.matches,
    citations: report.citations,
    quality: report.quality,
  }));
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  if (jsonErrorsEnabled) {
    console.error(JSON.stringify({
      ok: false,
      code: error.code ?? "ERROR",
      field: error.field ?? null,
      message: error.message,
    }));
  } else {
    console.error(`project-role-match: ${error.message}`);
    console.error("提示：字段含义见 references/report-input.md；常见报错的中文修法见该文档「常见报错对照」一节。");
  }
  process.exitCode = 1;
}
