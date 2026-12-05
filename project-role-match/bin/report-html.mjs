import { rubricCriteria, studyStats } from "./report-study.mjs";
import { estimateSpeech, formatDuration, paceLabel } from "./report-pace.mjs";
import { evidenceLayerLabels, formatBriefEvidence } from "./report-evidence.mjs";
import { orderFollowups } from "./report-followups.mjs";
import { describeKeywordCoverage } from "./report-resume.mjs";
import { remediationDetails } from "./report-v2.mjs";

const themeStorageKey = "project-role-match-theme";

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderInline(value) {
  return escapeHtml(value)
    .replace(/`([^`\n]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
}

function renderBlock(block, renderLine) {
  const lines = block.split("\n");
  const parts = [];
  let paragraph = [];
  let list = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    parts.push(`<p>${paragraph.map(renderLine).join("<br>")}</p>`);
    paragraph = [];
  };
  const flushList = () => {
    if (!list) return;
    parts.push(
      `<${list.tag}>${list.items.map((item) => `<li>${item}</li>`).join("")}</${list.tag}>`,
    );
    list = null;
  };

  for (const line of lines) {
    const item = line.match(/^\s*(?:([-*])|(\d+)\.)\s+(.*)$/);
    if (item) {
      flushParagraph();
      const tag = item[2] ? "ol" : "ul";
      if (list && list.tag !== tag) flushList();
      if (!list) list = { tag, items: [] };
      list.items.push(renderLine(item[3]));
    } else if (list && line.trim()) {
      list.items[list.items.length - 1] += `<br>${renderLine(line.trim())}`;
    } else if (!list) {
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return parts.join("\n");
}

function renderRichText(value, renderLine = renderInline) {
  return String(value)
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n{2,}/)
    .map((block) => renderBlock(block, renderLine))
    .filter(Boolean)
    .join("\n");
}

function citationLine(citation) {
  return citation.endLine === citation.startLine
    ? `第 ${citation.startLine} 行`
    : `第 ${citation.startLine}–${citation.endLine} 行`;
}

// schemaVersion 1 专用样式，已冻结。改动会导致 v1 golden 测试失败。
const stylesV1 = `
*, *::before, *::after { box-sizing: border-box; }
:root {
  color-scheme: light;
  --bg: #f6f6f3;
  --surface: #ffffff;
  --surface-2: #f1f2ee;
  --text: #1d2126;
  --muted: #626b76;
  --border: #e1e3df;
  --border-strong: #cfd3cc;
  --accent: #0f766e;
  --accent-soft: #d9efec;
  --code-bg: #eceee9;
  --warn: #b45309;
  --warn-soft: #fdf3e3;
  --shadow: 0 1px 2px rgba(24, 30, 34, .05), 0 12px 32px rgba(24, 30, 34, .06);
  --mono: ui-monospace, SFMono-Regular, "Cascadia Code", Consolas, "Liberation Mono", monospace;
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #121516;
  --surface: #191d1f;
  --surface-2: #202527;
  --text: #e7e9e7;
  --muted: #9aa4a2;
  --border: #2b3234;
  --border-strong: #3a4244;
  --accent: #5eead4;
  --accent-soft: #123a36;
  --code-bg: #242b2d;
  --warn: #fbbf24;
  --warn-soft: #2a2316;
  --shadow: none;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #121516;
    --surface: #191d1f;
    --surface-2: #202527;
    --text: #e7e9e7;
    --muted: #9aa4a2;
    --border: #2b3234;
    --border-strong: #3a4244;
    --accent: #5eead4;
    --accent-soft: #123a36;
    --code-bg: #242b2d;
    --warn: #fbbf24;
    --warn-soft: #2a2316;
    --shadow: none;
  }
}
html { scroll-behavior: smooth; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 16px;
  line-height: 1.75;
  -webkit-font-smoothing: antialiased;
}
a { color: var(--accent); }
code {
  font-family: var(--mono);
  font-size: .9em;
  background: var(--code-bg);
  padding: .14em .38em;
  border-radius: 4px;
}
.skip {
  position: absolute;
  left: 16px;
  top: 8px;
  z-index: 30;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--surface);
  color: var(--text);
  transform: translateY(-200%);
  transition: transform .15s ease;
}
.skip:focus { transform: translateY(0); }
.layout {
  display: grid;
  grid-template-columns: 244px minmax(0, 1fr);
  gap: clamp(32px, 4vw, 64px);
  width: 100%;
  max-width: 1520px;
  margin: 0 auto;
  padding: 48px clamp(24px, 3vw, 56px) 88px;
}
.sidebar {
  position: sticky;
  top: 32px;
  align-self: start;
  max-height: calc(100vh - 64px);
  overflow: auto;
}
.brand {
  margin: 0;
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: .12em;
  text-transform: uppercase;
  color: var(--muted);
}
.brand::before {
  content: "";
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 8px;
  border-radius: 50%;
  background: var(--accent);
  vertical-align: 1px;
}
.sidebar nav {
  display: grid;
  gap: 3px;
  margin-top: 20px;
}
.sidebar nav a {
  display: flex;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 8px;
  color: var(--muted);
  text-decoration: none;
  font-size: 13.5px;
  line-height: 1.45;
}
.sidebar nav a:hover { color: var(--text); background: var(--surface-2); }
.sidebar nav a span {
  flex: none;
  padding-top: 2px;
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--accent);
}
.sidebar-note {
  margin: 24px 0 0;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 12px;
  line-height: 1.6;
}
main { min-width: 0; }
.hero {
  padding: 4px 0 28px;
  margin-bottom: 24px;
  border-bottom: 1px solid var(--border);
}
.eyebrow {
  margin: 0;
  font-family: var(--mono);
  font-size: 11.5px;
  letter-spacing: .16em;
  text-transform: uppercase;
  color: var(--accent);
}
h1 {
  margin: 10px 0 0;
  font-size: clamp(30px, 4.2vw, 46px);
  line-height: 1.12;
  letter-spacing: -.025em;
}
.hero-sub {
  margin: 12px 0 0;
  color: var(--muted);
  font-size: 14px;
}
.card {
  padding: 26px 28px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
  box-shadow: var(--shadow);
}
.overview-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.overview h2 { margin: 0; font-size: 20px; letter-spacing: -.01em; }
.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  color: var(--muted);
  font-size: 12.5px;
}
.stats strong {
  margin-right: 3px;
  color: var(--text);
  font-size: 16px;
  font-weight: 600;
}
.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 16px 24px;
  margin: 20px 0 0;
}
.facts > div {
  padding-left: 12px;
  border-left: 2px solid var(--accent-soft);
}
.facts dt {
  font-size: 11px;
  letter-spacing: .1em;
  text-transform: uppercase;
  color: var(--muted);
}
.facts dd { margin: 4px 0 0; font-size: 14px; }
.facts dd p { margin: 0; }
.summary { display: grid; gap: 10px; margin-top: 20px; }
.summary-item {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 14px;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-2);
  color: var(--text);
  text-decoration: none;
  transition: border-color .15s ease;
}
.summary-item:hover { border-color: var(--accent); }
.summary-item strong { color: var(--accent); font-size: 13.5px; }
.summary-item span { color: var(--muted); font-size: 13.5px; }
.empty { margin: 0; color: var(--muted); }
.details-heading {
  margin: 36px 0 4px;
  font-size: 12px;
  letter-spacing: .14em;
  text-transform: uppercase;
  color: var(--muted);
}
.match {
  margin-top: 20px;
  scroll-margin-top: 24px;
}
.match-head { display: flex; align-items: flex-start; gap: 16px; }
.match-index {
  flex: none;
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border: 1px solid var(--border-strong);
  border-radius: 50%;
  font-family: var(--mono);
  font-size: 13px;
  color: var(--muted);
}
.badge {
  display: inline-block;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: .03em;
}
.match h2 {
  margin: 8px 0 0;
  font-size: 22px;
  line-height: 1.3;
  letter-spacing: -.01em;
}
.requirement {
  margin: 16px 0 0;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--surface-2);
  font-size: 14px;
}
.requirement .label {
  display: inline-block;
  margin-right: 10px;
  color: var(--muted);
  font-size: 11px;
  letter-spacing: .08em;
  text-transform: uppercase;
}
.block {
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px dashed var(--border);
}
.block h3 {
  margin: 0 0 10px;
  font-size: 11.5px;
  letter-spacing: .12em;
  text-transform: uppercase;
  color: var(--muted);
  font-weight: 600;
}
.block p { margin: 0 0 10px; }
.block p:last-child { margin-bottom: 0; }
.block ul, .block ol { margin: 0 0 10px; padding-left: 1.4em; }
.block li { margin: 4px 0; }
.evidence { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.evidence li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  font-size: 14px;
}
.evidence a { color: var(--accent); text-decoration: none; font-weight: 500; }
.evidence a:hover { text-decoration: underline; text-underline-offset: 3px; }
.evidence .lines { color: var(--muted); font-size: 12.5px; }
.qa {
  margin-top: 10px;
  padding: 0 16px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-2);
}
.qa summary {
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding: 13px 0;
  list-style: none;
  cursor: pointer;
  font-size: 14.5px;
  font-weight: 500;
}
.qa summary::-webkit-details-marker { display: none; }
.qa summary::after {
  content: "+";
  margin-left: auto;
  color: var(--muted);
  font-size: 18px;
  line-height: 1;
}
.qa[open] summary::after { content: "−"; }
.qa summary .q-index {
  flex: none;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--accent);
}
.qa summary .q-text { min-width: 0; }
.qa[open] { padding-bottom: 16px; }
.qa-answer {
  margin-top: 2px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  font-size: 14px;
}
.qa-answer p:first-child { margin-top: 0; }
.gaps {
  margin-top: 24px;
  padding: 22px 24px;
  border: 0;
  border-left: 4px solid var(--warn);
  border-radius: 4px 12px 12px 4px;
  background: var(--warn-soft);
  box-shadow: none;
}
.gaps h2 { margin: 0 0 10px; font-size: 18px; }
.gaps ul { margin: 0; padding-left: 1.3em; }
.gaps li { margin: 6px 0; }
.gaps p { margin: 0; }
.footer {
  margin-top: 36px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 12px;
}
.theme-toggle {
  position: fixed;
  top: 20px;
  right: 20px;
  z-index: 20;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  box-shadow: var(--shadow);
}
.theme-toggle:hover { border-color: var(--border-strong); }
.theme-toggle .dot {
  width: 11px;
  height: 11px;
  border: 1px solid var(--text);
  border-radius: 50%;
  background: linear-gradient(90deg, var(--text) 50%, transparent 50%);
}
.theme-toggle:focus-visible, .sidebar nav a:focus-visible, .summary-item:focus-visible, .qa summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
@media (max-width: 900px) {
  .layout { grid-template-columns: 1fr; gap: 24px; padding: 28px 18px 64px; }
  .sidebar { position: static; max-height: none; }
  .sidebar nav { display: flex; flex-wrap: wrap; gap: 8px; }
  .sidebar nav a {
    padding: 6px 10px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface);
  }
  .sidebar-note { display: none; }
  .hero { padding-right: 92px; }
}
@media (max-width: 560px) {
  .card { padding: 20px; border-radius: 12px; }
  .match-head { gap: 12px; }
  .match-index { width: 36px; height: 36px; font-size: 12px; }
  .match h2 { font-size: 19px; }
  .theme-toggle { top: 12px; right: 12px; padding: 7px 10px; }
}
@media print {
  .sidebar, .theme-toggle, .skip { display: none; }
  .layout { display: block; max-width: none; padding: 0; }
  body { background: #fff; color: #000; }
  .card { border-color: #ccc; box-shadow: none; break-inside: avoid; }
  .match { break-inside: auto; }
  .gaps { background: #f7f7f7; }
  a { color: #000; }
  details:not([open]) > *:not(summary) { display: block; }
  details > summary::after { content: ""; }
}
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
}
`;

function renderSummary(report, firstMatchByCategory) {
  if (!report.matches.length) {
    return '<p class="empty">在本次检查范围内，暂无证据充分的匹配点。</p>';
  }
  return report.summary
    .map(({ category, titles }) => {
      const anchor = firstMatchByCategory.get(category);
      return `<a class="summary-item" href="#match-${anchor}"><strong>${escapeHtml(category)}</strong><span>${escapeHtml(titles.join("、"))}</span></a>`;
    })
    .join("\n");
}

function renderEvidence(evidence) {
  return evidence
    .map((citation) => {
      return `<li><a href="../${escapeHtml(citation.href)}"><code>${escapeHtml(citation.path)}</code></a><span class="lines">${citationLine(citation)}</span></li>`;
    })
    .join("\n");
}

function renderQuestions(questions) {
  if (!questions.length) return "";
  return `<section class="block">
<h3>面试追问与答题要点</h3>
${questions
  .map(
    (entry, index) => `<details class="qa">
<summary><span class="q-index">Q${index + 1}</span><span class="q-text">${renderInline(entry.question)}</span></summary>
<div class="qa-answer">${renderRichText(entry.answer)}</div>
</details>`,
  )
  .join("\n")}
</section>`;
}

function renderMatch(match, index) {
  const analysis = match.analysis
    ? `<section class="block"><h3>执行流程</h3>${renderRichText(match.analysis.flow)}</section>
<section class="block"><h3>设计取舍</h3>${renderRichText(match.analysis.tradeoffs)}</section>
<section class="block"><h3>适用边界</h3>${renderRichText(match.analysis.limits)}</section>
`
    : "";
  return `<article class="card match" id="match-${index + 1}">
<div class="match-head">
<span class="match-index">${String(index + 1).padStart(2, "0")}</span>
<div><span class="badge">${escapeHtml(match.category)}</span><h2>${escapeHtml(match.title)}</h2></div>
</div>
<p class="requirement"><span class="label">对应岗位要求</span>${renderInline(match.requirement).replaceAll("\n", "<br>")}</p>
<section class="block"><h3>项目做法</h3>${renderRichText(match.finding)}</section>
${analysis}<section class="block"><h3>源码证据</h3><ul class="evidence">${renderEvidence(match.evidence)}</ul></section>
<section class="block"><h3>面试讲法</h3>${renderRichText(match.interview)}</section>
${renderQuestions(match.questions)}
</article>`;
}

export function renderReportHtml(report) {
  const citations = report.matches.reduce((total, match) => total + match.evidence.length, 0);
  const firstMatchByCategory = new Map();
  report.matches.forEach((match, index) => {
    if (!firstMatchByCategory.has(match.category)) {
      firstMatchByCategory.set(match.category, index + 1);
    }
  });
  const toc = report.matches
    .map(
      (match, index) =>
        `<a href="#match-${index + 1}"><span>${String(index + 1).padStart(2, "0")}</span>${escapeHtml(match.title)}</a>`,
    )
    .join("\n");
  const facts = [
    ["判断依据", report.basis],
    ["检查范围", report.scope],
    ...(report.revision ? [["版本", report.revision]] : []),
  ]
    .map(([label, value]) => `<div><dt>${label}</dt><dd>${renderRichText(value)}</dd></div>`)
    .join("\n");
  const matches = report.matches.map(renderMatch).join("\n");
  const gaps = report.gaps.length
    ? `<section class="gaps" id="gaps">
<h2>待核实事项</h2>
<ul>${report.gaps.map((gap) => `<li>${renderRichText(gap)}</li>`).join("")}</ul>
</section>`
    : "";

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(report.role)} · 项目源码匹配报告</title>
<script>
try {
  const theme = localStorage.getItem("${themeStorageKey}");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {}
</script>
<style>${stylesV1}</style>
</head>
<body>
<a class="skip" href="#main">跳到正文</a>
<div class="layout">
<aside class="sidebar">
<p class="brand">project-role-match</p>
<nav aria-label="报告目录">
<a href="#overview"><span>00</span>岗位匹配总览</a>
${toc}
${gaps ? '<a href="#gaps"><span>--</span>待核实事项</a>' : ""}
</nav>
<p class="sidebar-note">${report.matches.length} 个匹配点<br>${citations} 条源码引用</p>
</aside>
<main id="main">
<header class="hero">
<p class="eyebrow">项目源码匹配报告</p>
<h1>${escapeHtml(report.role)}</h1>
<p class="hero-sub">基于源码证据的岗位匹配与面试准备报告</p>
</header>
<section class="card overview" id="overview">
<div class="overview-head">
<h2>岗位匹配总览</h2>
<div class="stats"><span><strong>${report.matches.length}</strong>匹配点</span><span><strong>${citations}</strong>条源码引用</span><span><strong>${report.gaps.length}</strong>项待核实</span></div>
</div>
<dl class="facts">
${facts}
</dl>
<div class="summary">
${renderSummary(report, firstMatchByCategory)}
</div>
</section>
${report.matches.length ? `<h2 class="details-heading">知识点详解</h2>\n${matches}` : ""}
${gaps}
<footer class="footer">由 project-role-match 生成 · 源码链接相对于本报告所在目录</footer>
</main>
</div>
<button class="theme-toggle" id="theme-toggle" type="button" aria-label="切换主题"><span class="dot" aria-hidden="true"></span><span id="theme-label">深色</span></button>
<script>
(() => {
  const root = document.documentElement;
  const button = document.getElementById("theme-toggle");
  const label = document.getElementById("theme-label");
  const current = () => root.dataset.theme || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const sync = () => {
    const dark = current() === "dark";
    label.textContent = dark ? "浅色" : "深色";
    button.setAttribute("aria-label", dark ? "切换到浅色主题" : "切换到深色主题");
  };
  button.addEventListener("click", () => {
    const next = current() === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("${themeStorageKey}", next); } catch {}
    sync();
  });
  sync();
})();
</script>
</body>
</html>
`;
}

// ---------------------------------------------------------------------------
// schemaVersion 2 — interview pack renderer (v1 renderReportHtml above untouched)
// ---------------------------------------------------------------------------

// schemaVersion 2 基础样式，可编辑。v1 使用独立的 stylesV1。
const stylesV2Base = `
*, *::before, *::after { box-sizing: border-box; }
:root {
  color-scheme: light;
  --bg: #f6f6f3;
  --surface: #ffffff;
  --surface-2: #f1f2ee;
  --text: #1d2126;
  --muted: #626b76;
  --border: #e1e3df;
  --border-strong: #cfd3cc;
  --accent: #0f766e;
  --accent-soft: #d9efec;
  --code-bg: #eceee9;
  --warn: #b45309;
  --warn-soft: #fdf3e3;
  --shadow: 0 1px 2px rgba(24, 30, 34, .05), 0 12px 32px rgba(24, 30, 34, .06);
  --mono: ui-monospace, SFMono-Regular, "Cascadia Code", Consolas, "Liberation Mono", monospace;
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #121516;
  --surface: #191d1f;
  --surface-2: #202527;
  --text: #e7e9e7;
  --muted: #9aa4a2;
  --border: #2b3234;
  --border-strong: #3a4244;
  --accent: #5eead4;
  --accent-soft: #123a36;
  --code-bg: #242b2d;
  --warn: #fbbf24;
  --warn-soft: #2a2316;
  --shadow: none;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #121516;
    --surface: #191d1f;
    --surface-2: #202527;
    --text: #e7e9e7;
    --muted: #9aa4a2;
    --border: #2b3234;
    --border-strong: #3a4244;
    --accent: #5eead4;
    --accent-soft: #123a36;
    --code-bg: #242b2d;
    --warn: #fbbf24;
    --warn-soft: #2a2316;
    --shadow: none;
  }
}
html { scroll-behavior: smooth; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--text);
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 16px;
  line-height: 1.75;
  -webkit-font-smoothing: antialiased;
}
a { color: var(--accent); }
code {
  font-family: var(--mono);
  font-size: .9em;
  background: var(--code-bg);
  padding: .14em .38em;
  border-radius: 4px;
}
.skip {
  position: absolute;
  left: 16px;
  top: 8px;
  z-index: 30;
  padding: 8px 12px;
  border-radius: 8px;
  background: var(--surface);
  color: var(--text);
  transform: translateY(-200%);
  transition: transform .15s ease;
}
.skip:focus { transform: translateY(0); }
.layout {
  display: grid;
  grid-template-columns: 244px minmax(0, 1fr);
  gap: clamp(32px, 4vw, 64px);
  width: 100%;
  max-width: 1520px;
  margin: 0 auto;
  padding: 48px clamp(24px, 3vw, 56px) 88px;
}
.sidebar {
  position: sticky;
  top: 32px;
  align-self: start;
  max-height: calc(100vh - 64px);
  overflow: auto;
}
.brand {
  margin: 0;
  font-family: var(--mono);
  font-size: 11px;
  letter-spacing: .12em;
  text-transform: uppercase;
  color: var(--muted);
}
.brand::before {
  content: "";
  display: inline-block;
  width: 8px;
  height: 8px;
  margin-right: 8px;
  border-radius: 50%;
  background: var(--accent);
  vertical-align: 1px;
}
.sidebar nav {
  display: grid;
  gap: 3px;
  margin-top: 20px;
}
.sidebar nav a {
  display: flex;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 8px;
  color: var(--muted);
  text-decoration: none;
  font-size: 13.5px;
  line-height: 1.45;
}
.sidebar nav a:hover { color: var(--text); background: var(--surface-2); }
.sidebar nav a span {
  flex: none;
  padding-top: 2px;
  font-family: var(--mono);
  font-size: 10.5px;
  color: var(--accent);
}
.sidebar-note {
  margin: 24px 0 0;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 12px;
  line-height: 1.6;
}
main { min-width: 0; }
.hero {
  padding: 4px 0 28px;
  margin-bottom: 24px;
  border-bottom: 1px solid var(--border);
}
.eyebrow {
  margin: 0;
  font-family: var(--mono);
  font-size: 11.5px;
  letter-spacing: .16em;
  text-transform: uppercase;
  color: var(--accent);
}
h1 {
  margin: 10px 0 0;
  font-size: clamp(30px, 4.2vw, 46px);
  line-height: 1.12;
  letter-spacing: -.025em;
}
.hero-sub {
  margin: 12px 0 0;
  color: var(--muted);
  font-size: 14px;
}
.card {
  padding: 26px 28px;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
  box-shadow: var(--shadow);
}
.overview-head {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
}
.overview h2 { margin: 0; font-size: 20px; letter-spacing: -.01em; }
.stats {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  color: var(--muted);
  font-size: 12.5px;
}
.stats strong {
  margin-right: 3px;
  color: var(--text);
  font-size: 16px;
  font-weight: 600;
}
.facts {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
  gap: 16px 24px;
  margin: 20px 0 0;
}
.facts > div {
  padding-left: 12px;
  border-left: 2px solid var(--accent-soft);
}
.facts dt {
  font-size: 11px;
  letter-spacing: .1em;
  text-transform: uppercase;
  color: var(--muted);
}
.facts dd { margin: 4px 0 0; font-size: 14px; }
.facts dd p { margin: 0; }
.summary { display: grid; gap: 10px; margin-top: 20px; }
.summary-item {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 4px 14px;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-2);
  color: var(--text);
  text-decoration: none;
  transition: border-color .15s ease;
}
.summary-item:hover { border-color: var(--accent); }
.summary-item strong { color: var(--accent); font-size: 13.5px; }
.summary-item span { color: var(--muted); font-size: 13.5px; }
.empty { margin: 0; color: var(--muted); }
.details-heading {
  margin: 36px 0 4px;
  font-size: 12px;
  letter-spacing: .14em;
  text-transform: uppercase;
  color: var(--muted);
}
.match {
  margin-top: 20px;
  scroll-margin-top: 24px;
}
.match-head { display: flex; align-items: flex-start; gap: 16px; }
.match-index {
  flex: none;
  display: grid;
  place-items: center;
  width: 42px;
  height: 42px;
  border: 1px solid var(--border-strong);
  border-radius: 50%;
  font-family: var(--mono);
  font-size: 13px;
  color: var(--muted);
}
.badge {
  display: inline-block;
  padding: 3px 9px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 600;
  letter-spacing: .03em;
}
.match h2 {
  margin: 8px 0 0;
  font-size: 22px;
  line-height: 1.3;
  letter-spacing: -.01em;
}
.requirement {
  margin: 16px 0 0;
  padding: 10px 14px;
  border-radius: 10px;
  background: var(--surface-2);
  font-size: 14px;
}
.requirement .label {
  display: inline-block;
  margin-right: 10px;
  color: var(--muted);
  font-size: 11px;
  letter-spacing: .08em;
  text-transform: uppercase;
}
.block {
  margin-top: 22px;
  padding-top: 18px;
  border-top: 1px dashed var(--border);
}
.block h3 {
  margin: 0 0 10px;
  font-size: 11.5px;
  letter-spacing: .12em;
  text-transform: uppercase;
  color: var(--muted);
  font-weight: 600;
}
.block p { margin: 0 0 10px; }
.block p:last-child { margin-bottom: 0; }
.block ul, .block ol { margin: 0 0 10px; padding-left: 1.4em; }
.block li { margin: 4px 0; }
.evidence { list-style: none; margin: 0; padding: 0; display: grid; gap: 8px; }
.evidence li {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 10px;
  font-size: 14px;
}
.evidence a { color: var(--accent); text-decoration: none; font-weight: 500; }
.evidence a:hover { text-decoration: underline; text-underline-offset: 3px; }
.evidence .lines { color: var(--muted); font-size: 12.5px; }
.qa {
  margin-top: 10px;
  padding: 0 16px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface-2);
}
.qa summary {
  display: flex;
  align-items: baseline;
  gap: 12px;
  padding: 13px 0;
  list-style: none;
  cursor: pointer;
  font-size: 14.5px;
  font-weight: 500;
}
.qa summary::-webkit-details-marker { display: none; }
.qa summary::after {
  content: "+";
  margin-left: auto;
  color: var(--muted);
  font-size: 18px;
  line-height: 1;
}
.qa[open] summary::after { content: "−"; }
.qa summary .q-index {
  flex: none;
  font-family: var(--mono);
  font-size: 11px;
  color: var(--accent);
}
.qa summary .q-text { min-width: 0; }
.qa[open] { padding-bottom: 16px; }
.qa-answer {
  margin-top: 2px;
  padding-top: 12px;
  border-top: 1px solid var(--border);
  font-size: 14px;
}
.qa-answer p:first-child { margin-top: 0; }
.gaps {
  margin-top: 24px;
  padding: 22px 24px;
  border: 0;
  border-left: 4px solid var(--warn);
  border-radius: 4px 12px 12px 4px;
  background: var(--warn-soft);
  box-shadow: none;
}
.gaps h2 { margin: 0 0 10px; font-size: 18px; }
.gaps ul { margin: 0; padding-left: 1.3em; }
.gaps li { margin: 6px 0; }
.gaps p { margin: 0; }
.footer {
  margin-top: 36px;
  padding-top: 16px;
  border-top: 1px solid var(--border);
  color: var(--muted);
  font-size: 12px;
}
.theme-toggle {
  position: fixed;
  top: 20px;
  right: 20px;
  z-index: 20;
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 8px 12px;
  border: 1px solid var(--border);
  border-radius: 999px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  box-shadow: var(--shadow);
}
.theme-toggle:hover { border-color: var(--border-strong); }
.theme-toggle .dot {
  width: 11px;
  height: 11px;
  border: 1px solid var(--text);
  border-radius: 50%;
  background: linear-gradient(90deg, var(--text) 50%, transparent 50%);
}
.theme-toggle:focus-visible, .sidebar nav a:focus-visible, .summary-item:focus-visible, .qa summary:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}
@media (max-width: 900px) {
  .layout { grid-template-columns: 1fr; gap: 24px; padding: 28px 18px 64px; }
  .sidebar { position: static; max-height: none; }
  .sidebar nav { display: flex; flex-wrap: wrap; gap: 8px; }
  .sidebar nav a {
    padding: 6px 10px;
    border: 1px solid var(--border);
    border-radius: 999px;
    background: var(--surface);
  }
  .sidebar-note { display: none; }
  .hero { padding-right: 92px; }
}
@media (max-width: 560px) {
  .card { padding: 20px; border-radius: 12px; }
  .match-head { gap: 12px; }
  .match-index { width: 36px; height: 36px; font-size: 12px; }
  .match h2 { font-size: 19px; }
  .theme-toggle { top: 12px; right: 12px; padding: 7px 10px; }
}
@media print {
  .sidebar, .theme-toggle, .skip { display: none; }
  .layout { display: block; max-width: none; padding: 0; }
  body { background: #fff; color: #000; }
  .card { border-color: #ccc; box-shadow: none; break-inside: avoid; }
  .match { break-inside: auto; }
  .gaps { background: #f7f7f7; }
  a { color: #000; }
  details:not([open]) > *:not(summary) { display: block; }
  details > summary::after { content: ""; }
}
@media (prefers-reduced-motion: reduce) {
  html { scroll-behavior: auto; }
}
`;

const stylesV2 = `
.decision-card {
  border-left: 4px solid var(--accent);
  background: linear-gradient(180deg, var(--accent-soft), var(--surface) 90px);
}
.decision-grid { display: grid; gap: 16px; margin-top: 18px; }
.decision-grid > div { padding-left: 12px; border-left: 2px solid var(--border-strong); }
.decision-grid dt {
  margin: 0;
  font-size: 11px;
  letter-spacing: .1em;
  text-transform: uppercase;
  color: var(--muted);
}
.decision-grid dd { margin: 4px 0 0; font-size: 14.5px; }
.highlight-list { margin: 4px 0 0; padding-left: 1.2em; }
.highlight-list li { margin: 3px 0; }
.baseline-notice {
  margin: 0 0 16px;
  padding: 12px 14px;
  border-radius: 10px;
  background: var(--warn-soft);
  border: 1px solid var(--warn);
  color: var(--warn);
  font-size: 13.5px;
}
.jd-table-wrap {
  margin-top: 18px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  overflow: auto;
}
.jd-table {
  width: 100%;
  min-width: 700px;
  border-collapse: collapse;
  table-layout: fixed;
  font-size: 13.5px;
}
.jd-table .c-id { width: 84px; }
.jd-table .c-pri { width: 78px; }
.jd-table .c-status { width: 106px; }
.jd-table .c-ref { width: 202px; }
.jd-table th {
  padding: 11px 16px;
  border-bottom: 1px solid var(--border);
  background: var(--surface-2);
  color: var(--muted);
  font-size: 11px;
  font-weight: 600;
  letter-spacing: .1em;
  text-transform: uppercase;
  text-align: left;
  white-space: nowrap;
}
.jd-table td {
  padding: 15px 16px;
  border-bottom: 1px solid var(--border);
  text-align: left;
  vertical-align: top;
  line-height: 1.6;
  overflow-wrap: anywhere;
}
.jd-table tbody tr:last-child td { border-bottom: 0; }
.jd-table tbody tr { transition: background .12s ease; }
.jd-table tbody tr:hover { background: var(--surface-2); }
.jd-table td code { white-space: normal; }
.jd-table .c-req { font-size: 14px; color: var(--text); padding-right: 24px; }
.ref-list { display: flex; flex-wrap: wrap; gap: 6px; }
.ref-list code { white-space: nowrap; font-size: 12px; }
.pri { font-size: 13px; }
.pri-bonus { color: var(--muted); }
.status {
  display: inline-block;
  padding: 2px 8px;
  border-radius: 999px;
  font-size: 12px;
  font-weight: 600;
  white-space: nowrap;
}
.status-verified { background: var(--accent-soft); color: var(--accent); }
.status-partial { background: var(--warn-soft); color: var(--warn); }
.status-unverified, .status-not-implemented { background: var(--code-bg); color: var(--muted); }
.deliverable { margin-top: 22px; }
.deliverable h3 { margin: 0 0 10px; font-size: 17px; }
.resume { margin-top: 22px; border-color: var(--accent); }
.resume h2 { margin: 0; font-size: 18px; }
.resume-meta { display: flex; flex-wrap: wrap; gap: 6px 28px; margin: 14px 0 0; }
.resume-meta > div { display: flex; gap: 8px; align-items: baseline; }
.resume-meta dt { color: var(--muted); font-size: 11px; letter-spacing: .1em; }
.resume-meta dd { margin: 0; font-size: 14px; }
.resume-period { color: var(--muted); font-size: 12.5px; }
.resume-bullets { margin: 14px 0 0; padding-left: 1.2em; }
.resume-bullets li { margin: 6px 0; }
.resume-plain { display: none; }
.audit { margin-top: 14px; }
.audit summary { cursor: pointer; color: var(--muted); font-size: 12.5px; }
.audit .bullet-list { margin-top: 10px; }
.layer {
  padding: 1px 7px;
  border: 1px solid var(--border);
  border-radius: 999px;
  color: var(--muted);
  font-size: 11px;
  letter-spacing: .04em;
}
.mini-label {
  display: inline-block;
  margin: 14px 0 4px;
  font-size: 11px;
  letter-spacing: .1em;
  text-transform: uppercase;
  color: var(--muted);
}
.bullet-list { margin: 0; padding-left: 1.2em; }
.bullet-list li { margin: 8px 0; }
.bullet-meta { color: var(--muted); font-size: 12px; }
.provenance { margin-top: 4px; color: var(--muted); font-size: 12px; line-height: 1.6; }
.provenance > div + div { margin-top: 2px; }
.script-tabs { display: grid; gap: 10px; margin-top: 6px; }
.script-block summary {
  cursor: pointer;
  font-weight: 600;
  font-size: 14px;
  padding: 8px 0;
  list-style: none;
}
.script-block summary::-webkit-details-marker { display: none; }
.script-block summary::before { content: "▸ "; color: var(--accent); }
.script-block[open] summary::before { content: "▾ "; }
.script-refs { margin-top: 6px; color: var(--muted); font-size: 12px; }
.script-seg + .script-seg { margin-top: 10px; }
.seg-label {
  display: inline-block;
  margin-right: 8px;
  padding: 0 8px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11px;
  letter-spacing: .06em;
  vertical-align: 1px;
}
.excerpt { margin-top: 8px; padding: 8px 12px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface-2); }
.excerpt summary { cursor: pointer; font-size: 12.5px; }
.excerpt pre { margin: 8px 0 0; overflow: auto; }
.excerpt pre code { display: block; padding: 8px 10px; border-radius: 6px; background: var(--code-bg); font-size: 12.5px; line-height: 1.55; }
.followup { margin: 6px 0; padding: 10px 14px; border-radius: 8px; background: var(--surface-2); font-size: 13.5px; }
.followup .parent { color: var(--muted); font-size: 12px; }
.followup .unknown { margin-top: 6px; color: var(--warn); }
.qa-hint { margin: 0 0 10px; color: var(--muted); font-size: 12.5px; line-height: 1.6; }
.qa-answer .unknown { margin-top: 8px; color: var(--warn); font-size: 13px; }
.break-point { background: var(--accent-soft); border-radius: 2px; padding: 0 1px; }
.break-point sup { margin-left: 2px; color: var(--accent); font-size: 10px; font-weight: 700; }
.break-list { margin-top: 8px; padding: 8px 12px; border-radius: 6px; background: var(--accent-soft); font-size: 12.5px; }
.break-list b { color: var(--accent); margin-right: 4px; }
.break-hint { margin-top: 6px; color: var(--muted); font-size: 12px; }
.break-note { margin-top: 6px; color: var(--accent); font-size: 12px; }
.gaps h3 { margin: 20px 0 8px; font-size: 14px; letter-spacing: .02em; }
.gaps h3:first-of-type { margin-top: 4px; }
.gaps .gap-must { color: var(--warn); }
.gaps .gap-plus, .gaps .gap-free { color: var(--muted); }
.action-card { margin: 0 0 16px; padding: 14px 16px; border-radius: 10px; border-left: 4px solid var(--accent); background: var(--surface-2); }
.action-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 10px; }
.action-tag { font-weight: 700; color: var(--accent); }
.action-horizon { color: var(--muted); font-size: 12px; }
.action-summary { margin: 8px 0 0; }
.action-step { margin: 6px 0 0; font-size: 13.5px; }
.action-step b { margin-right: 6px; color: var(--accent); }
.action-improve { border-left-color: var(--warn); }
.action-improve .action-tag, .action-improve .action-step b { color: var(--warn); }
.action-switch { border-left: 4px dashed var(--warn); }
.action-switch .action-tag, .action-switch .action-step b { color: var(--warn); }
.script-block summary .pace { margin-left: 8px; color: var(--muted); font-size: 11.5px; font-weight: 400; }
.seg-pace { margin-left: 6px; color: var(--muted); font-size: 11.5px; }
.fu-layer {
  display: inline-block;
  margin-right: 4px;
  padding: 0 6px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 10.5px;
  letter-spacing: .04em;
}
.followup.depth-2 { margin-left: 24px; border-left: 2px solid var(--accent-soft); }
.followup.depth-3 { margin-left: 48px; border-left: 2px solid var(--accent-soft); }
/* 岗位适配 / 多 JD 对比 / portfolio / 八股地图 */
.fit-grid { display: grid; gap: 14px; margin-top: 16px; }
.fit {
  padding: 14px 16px;
  border: 1px solid var(--border);
  border-left: 4px solid var(--border-strong);
  border-radius: 12px;
  background: var(--surface-2);
}
.fit-strong { border-left-color: var(--accent); }
.fit-medium { border-left-color: var(--warn); }
.fit-weak { border-left-color: var(--border-strong); }
.fit-head { display: flex; flex-wrap: wrap; gap: 10px; align-items: baseline; }
.fit-head h3 { margin: 0; font-size: 16px; }
.fit-badge {
  padding: 1px 9px;
  border-radius: 999px;
  background: var(--accent-soft);
  color: var(--accent);
  font-size: 11.5px;
  font-weight: 600;
}
.fit-medium .fit-badge { background: var(--warn-soft); color: var(--warn); }
.fit-weak .fit-badge { background: var(--code-bg); color: var(--muted); }
.fit-why { margin: 8px 0 0; font-size: 14px; }
.fit-why p { margin: 0; }
.fit-gaps { margin: 8px 0 0; padding-left: 1.2em; color: var(--muted); font-size: 13px; }
.refs { margin-top: 8px; color: var(--muted); font-size: 12px; }
.cmp-table { min-width: 620px; }
.cmp-table .c-req { width: auto; }
.cmp-table .c-pri-sm { width: 96px; }
.cmp-table .c-num { width: 116px; }
.cmp-table .c-verdict { width: 190px; }
.cmp-table tr.row-current td { background: var(--accent-soft); }
.cmp-gaps { margin: 14px 0 0; padding-left: 1.2em; color: var(--muted); font-size: 13px; }
.cmp-gaps li + li { margin-top: 4px; }
.pf-list { margin: 16px 0 0; padding: 0; list-style: none; display: grid; gap: 12px; }
.pf { padding: 14px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface-2); }
.pf.current { border-color: var(--accent); }
.pf-head { display: flex; flex-wrap: wrap; gap: 4px 12px; align-items: baseline; }
.pf-head b { font-size: 15px; }
.pf-meta { color: var(--muted); font-size: 12px; }
.pf-line { margin: 6px 0 0; font-size: 13.5px; }
.pf-note { margin: 6px 0 0; color: var(--muted); font-size: 12.5px; }
#knowledge { margin-top: 24px; }
.kn-coverage { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0 0; }
.kn-cov {
  padding: 2px 10px;
  border: 1px dashed var(--border-strong);
  border-radius: 999px;
  color: var(--muted);
  font-size: 12px;
}
.kn-cov.on { border-style: solid; border-color: var(--accent); color: var(--accent); }
.kn-group {
  margin: 22px 0 0;
  font-size: 11.5px;
  letter-spacing: .12em;
  text-transform: uppercase;
  color: var(--muted);
}
.kn-grid { display: grid; gap: 14px; margin-top: 10px; }
.kn { padding: 14px 16px; border: 1px solid var(--border); border-radius: 12px; background: var(--surface); }
.kn-head { display: flex; flex-wrap: wrap; gap: 10px; align-items: baseline; }
.kn-head h4 { margin: 0; font-size: 15.5px; }
.kn-hook { margin: 8px 0 0; color: var(--muted); font-size: 13px; }
.kn-points { margin: 8px 0 0; padding-left: 1.2em; font-size: 13.5px; }
.kn-note { margin: 8px 0 0; color: var(--warn); font-size: 12.5px; }
.kn .qa { margin-top: 8px; }
.drill-link {
  padding: 5px 14px;
  border: 1px solid var(--accent);
  border-radius: 999px;
  color: var(--accent);
  font-size: 12.5px;
  text-decoration: none;
}
.drill-link:hover { background: var(--accent-soft); }
.sidebar nav a.nav-drill { color: var(--accent); }
[data-drill-link][hidden] { display: none; }
@media (min-width: 1180px) {
  .decision-grid { grid-template-columns: 1fr 1fr; gap: 20px 32px; }
  .decision-grid > div:last-child { grid-column: 1 / -1; }
  .fit-grid { grid-template-columns: 1fr 1fr; }
  .kn-grid { grid-template-columns: 1fr 1fr; }
}
@media (max-width: 900px) {
  .jd-table { min-width: 660px; }
  .jd-table .c-id { width: 74px; }
  .jd-table .c-pri { width: 66px; }
  .jd-table .c-status { width: 86px; }
  .jd-table .c-ref { width: 134px; }
  .jd-table th, .jd-table td { padding: 12px; }
  .jd-table th { letter-spacing: .06em; }
}
@media print {
  .jd-table-wrap { overflow: visible; border: 0; border-radius: 0; }
  .jd-table { min-width: 0; }
  .jd-table th { background: #f2f2f2; }
  .decision-grid { display: block; }
  .decision-grid > div { margin-bottom: 10px; }
}
`;

const reportActionStyles = `
.report-actions, .jd-controls { display: flex; align-items: center; flex-wrap: wrap; gap: 8px 12px; margin: 12px 0; }
.report-action { min-height: 32px; padding: 4px 10px; border: 1px solid var(--border-strong); border-radius: 6px; background: var(--surface); color: var(--text); font: inherit; }
button.report-action { cursor: pointer; }
.report-action:hover { border-color: var(--accent); }
.resume-bullets .report-action { margin: 2px 0 2px 8px; }
.js-action[hidden], #jd-count[hidden], [data-jd-level][hidden] { display: none; }
#jd-count, #report-feedback { color: var(--muted); }
.script-copy { margin: 10px 0; }
.jd-table tr[id], .highlight-list li[id], .deliverable[id] { scroll-margin-top: 5rem; }
@media print {
  :root, :root[data-theme="dark"], :root:not([data-theme="light"]) {
    color-scheme: light; --surface: #fff; --surface-2: #f5f5f5; --text: #111; --muted: #444;
    --border: #ccc; --code-bg: #eee; --accent: #075b55; --accent-soft: #e9f4f2; --warn: #7d3708; --warn-soft: #fcf2e9;
  }
  .report-actions, .js-action, .jd-controls, .script-copy { display: none !important; }
  .jd-table [data-jd-level][hidden] { display: table-row; }
  .card.deliverable, .card.resume { break-inside: auto; }
  .card, .script-block, .script-seg { background: #fff; }
}
`;

const reportPrintButton = '<button class="report-action js-action" type="button" data-report-print hidden>打印 / 保存 PDF</button>';

function copyButton(source, label) {
  return `<button class="report-action js-action" type="button" data-copy="${source}" hidden>${label}</button>`;
}

const printButtonScript = `
(() => {
  const button = document.querySelector("[data-report-print]");
  if (!button) return;
  button.hidden = false;
  button.addEventListener("click", () => window.print());
  let opened = [];
  window.addEventListener("beforeprint", () => {
    opened.push(...document.querySelectorAll("main details:not([open])"));
    opened.forEach((detail) => { detail.open = true; });
  });
  window.addEventListener("afterprint", () => {
    opened.forEach((detail) => { detail.open = false; });
    opened = [];
  });
})();
`;

const reportInteractionScript = `<script>
${printButtonScript}
(() => {
  const feedback = document.getElementById("report-feedback");
  const copy = async (button) => {
    const text = document.getElementById(button.dataset.copy)?.textContent;
    if (!text || button.getAttribute("aria-disabled") === "true") return;
    const label = button.textContent;
    button.setAttribute("aria-disabled", "true");
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = document.createElement("textarea");
      area.value = text;
      area.readOnly = true;
      area.style.position = "fixed";
      area.style.opacity = "0";
      document.body.append(area);
      let copied = false;
      try {
        area.select();
        copied = document.execCommand("copy");
      } catch {} finally {
        area.remove();
        button.focus({ preventScroll: true });
      }
      if (!copied) {
        button.removeAttribute("aria-disabled");
        window.prompt("请选择并手动复制", text);
        return;
      }
    }
    feedback.textContent = "已复制到剪贴板";
    button.textContent = "已复制";
    window.setTimeout(() => {
      button.textContent = label;
      button.removeAttribute("aria-disabled");
    }, 900);
  };
  document.querySelectorAll("[data-copy]").forEach((button) => {
    button.hidden = false;
    button.addEventListener("click", () => copy(button));
  });

  const filter = document.getElementById("jd-status-filter");
  if (!filter) return;
  const count = document.getElementById("jd-count");
  const rows = [...document.querySelectorAll("[data-jd-level]")];
  const applyFilter = () => {
    let shown = 0;
    for (const row of rows) {
      row.hidden = Boolean(filter.value && row.dataset.jdLevel !== filter.value);
      if (!row.hidden) shown++;
    }
    count.textContent = "显示 " + shown + " / " + rows.length + " 条";
  };
  filter.closest(".jd-controls").hidden = false;
  filter.addEventListener("change", applyFilter);
  document.querySelectorAll("a[data-jd-row]").forEach((link) => {
    link.addEventListener("click", () => {
      const row = document.getElementById(link.dataset.jdRow);
      if (row.hidden) {
        filter.value = "";
        applyFilter();
      }
    });
  });
  applyFilter();
})();
</script>`;

const jdFilter = `<div class="jd-controls js-action" hidden>
<label for="jd-status-filter">匹配度</label>
<select class="report-action" id="jd-status-filter" aria-controls="jd-rows">
<option value="">全部</option><option value="verified">已证实</option><option value="partial">部分证实</option><option value="unverified">未证实</option><option value="not-implemented">明确未实现</option>
</select>
<span id="jd-count" role="status"></span>
</div>`;

function statusClass(status) {
  if (status === "已证实") return "status-verified";
  if (status === "部分证实") return "status-partial";
  return "status-unverified";
}

function renderEvidenceList(evidence, plainPaths = false) {
  return evidence
    .map((citation) => {
      const layer = citation.layer
        ? `<span class="layer">${escapeHtml(evidenceLayerLabels[citation.layer] ?? citation.layer)}</span>`
        : "";
      const source = plainPaths
        ? `<code>${escapeHtml(citation.path)}:${citation.startLine}</code>`
        : `<a href="../${escapeHtml(citation.href)}"><code>${escapeHtml(citation.path)}</code></a>`;
      return `<li>${source}<span class="lines">${citationLine(citation)}</span>${layer}</li>`;
    })
    .join("\n");
}

// 5 分钟讲稿可按「开场/实现/取舍/边界/验证」分段，也兼容整段字符串。
const scriptSegmentLabels = {
  opening: "开场",
  implementation: "实现",
  tradeoffs: "取舍",
  limits: "边界",
  verification: "验证",
};

function isSegmentObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function renderExcerptDetails(citations) {
  return citations.map((citation) => {
    const lines = citation.excerpt.split("\n");
    const body = lines.length > 3 ? [...lines.slice(0, 3), "…"] : lines;
    const layer = citation.layer
      ? `<span class="layer">${escapeHtml(evidenceLayerLabels[citation.layer] ?? citation.layer)}</span>`
      : "";
    return `<details class="excerpt"><summary><code>${escapeHtml(citation.path)}:${citation.startLine}</code>${layer}</summary><pre><code>${escapeHtml(body.join("\n"))}</code></pre></details>`;
  }).join("\n");
}

// Keep inline formatting as text ranges so a marker can span or split it without crossing HTML tags.
function scriptTextRuns(text, offset = 0, tags = []) {
  const runs = [];
  let cursor = offset;
  for (const match of text.matchAll(/`([^`\n]+)`|\*\*([^*\n]+)\*\*/g)) {
    const start = offset + match.index;
    if (cursor < start) runs.push({ start: cursor, end: start, tags });
    const code = match[1] !== undefined;
    runs.push(...scriptTextRuns(match[1] ?? match[2], start + (code ? 1 : 2), [...tags, code ? "code" : "strong"]));
    cursor = start + match[0].length;
  }
  const end = offset + text.length;
  if (cursor < end) runs.push({ start: cursor, end, tags });
  return runs;
}

function renderScriptText(value, followups = []) {
  const pending = new Map();
  followups.forEach(({ trigger, question }, index) => {
    if (trigger) pending.set(index, { trigger, question });
  });
  return renderRichText(value, (line) => {
    const markers = [];
    for (const [index, { trigger, question }] of pending) {
      const start = line.indexOf(trigger);
      const end = start + trigger.length;
      if (start >= 0 && !markers.some((marker) => start < marker.end && end > marker.start)) {
        markers.push({ start, end, index, question });
      }
    }
    if (!markers.length) return renderInline(line);

    const runs = scriptTextRuns(line);
    const renderRange = (start, end) => runs.map((run) => {
      const from = Math.max(start, run.start);
      const to = Math.min(end, run.end);
      if (from >= to) return "";
      return run.tags.reduceRight((text, tag) => `<${tag}>${text}</${tag}>`, escapeHtml(line.slice(from, to)));
    }).join("");

    let html = "";
    let cursor = 0;
    for (const { start, end, index, question } of markers.sort((a, b) => a.start - b.start)) {
      const phrase = renderRange(start, end);
      if (!phrase) continue;
      html += renderRange(cursor, start);
      html += `<mark class="break-point" title="可能被追问：${escapeHtml(question)}">${phrase}<sup>${index + 1}</sup></mark>`;
      pending.delete(index);
      cursor = end;
    }
    return cursor ? html + renderRange(cursor, line.length) : renderInline(line);
  });
}

// 主问题通常是面试官最先问的三道；答案按证据契约先讲源码行为、后讲通用原理。
function renderMainQuestionDetails(questions) {
  const hint = '<p class="qa-hint">主问题通常是面试官最先问的。答案先讲本项目源码能证实的行为，再讲通用原理；标注为「通用原理」的部分不计入本项目证据，也不写进简历。</p>';
  const items = questions.map((entry, index) => `<details class="qa">
<summary><span class="q-index">Q${index + 1}</span><span class="q-text">${renderInline(entry.question)}</span></summary>
<div class="qa-answer">${renderRichText(entry.answer)}${entry.whenUnknown ? `<div class="unknown">不会时：${renderInline(entry.whenUnknown)}</div>` : ""}</div>
</details>`).join("\n");
  return `${hint}\n${items}`;
}

function breakListFor(scriptText, followups) {
  const hits = followups
    .map((followup, index) => ({ followup, index }))
    .filter(({ followup }) => followup?.trigger && scriptText.includes(followup.trigger));
  if (!hits.length) return "";
  return `<div class="break-list">${hits.map(({ followup, index }) =>
    `<div><b>〔${index + 1}〕</b>可能被追问：${renderInline(followup.question)}</div>`).join("")}</div>
<div class="break-hint">讲稿里带〔n〕的句子就是这些点。</div>`;
}

const fitClass = { strong: "fit-strong", medium: "fit-medium", weak: "fit-weak" };

function renderRefsInline(refs) {
  if (!refs.length) return "";
  return `<div class="refs">依据：${refs.map((ref) => `<code>${escapeHtml(ref.id)}</code>`).join("、")}</div>`;
}

// 项目优先：先回答「这个项目能投什么岗」，再回到岗位逐条对照。
function renderRoleFitHtml(roleFit) {
  const cards = roleFit.roles.map((entry) => {
    const gaps = entry.gaps.length
      ? `<ul class="fit-gaps">${entry.gaps.map((gap) => `<li>${renderInline(gap)}</li>`).join("")}</ul>`
      : "";
    return `<article class="fit ${fitClass[entry.fit] ?? "fit-medium"}">
<div class="fit-head"><span class="fit-badge">${escapeHtml(entry.fitLabel)}</span><h3>${escapeHtml(entry.role)}</h3></div>
<div class="fit-why">${renderRichText(entry.why)}</div>${gaps}${renderRefsInline(entry.refs)}</article>`;
  }).join("\n");
  return `<section class="card" id="role-fit" style="margin-top:24px">
<div class="overview-head"><h2>这个项目适合投什么岗</h2></div>
<p class="hero-sub">${roleFit.note ? renderInline(roleFit.note) : "按本项目源码的证据强度判断，不是按岗位热度；「强」至少有一条实现层证据。"}</p>
<div class="fit-grid">${cards}</div>
</section>`;
}

const coverageCell = (bucket) => {
  if (!bucket.total) return "—";
  const evidenced = bucket.verified + bucket.partial;
  return `${evidenced}/${bucket.total}`;
};

// 多 JD 对比：同一份源码证据，对不同目标各自判级。
function renderTargetsHtml(targets, coverage, source, stage) {
  const row = (label, sourceKind, bucket, verdict, highlight = false) => `<tr${highlight ? ' class="row-current"' : ""}><td class="c-req">${renderInline(label)}</td><td><span class="pri${sourceKind === "user-provided" ? "" : " pri-bonus"}">${sourceKind === "user-provided" ? "真实 JD" : "通用画像"}</span></td><td>${coverageCell(bucket.must)}</td><td>${coverageCell(bucket.plus)}</td><td>${renderInline(verdict)}</td></tr>`;
  const rows = [
    row("本次基准", source, coverage, "见决策卡", true),
    ...targets.map((target) => {
      const missing = target.items.filter((item) => item.priority === "must" && (item.level === "unverified" || item.level === "not-implemented"));
      const auto = missing.length ? `还缺 ${missing.length} 条必备` : "必备项有证据";
      return row(target.label, target.source, target.coverage, target.verdict || auto);
    }),
  ];
  const gaps = targets.map((target) => {
    const missing = target.items.filter((item) => item.priority === "must" && (item.level === "unverified" || item.level === "not-implemented"));
    if (!missing.length) return "";
    return `<li><b>${escapeHtml(target.id)} ${escapeHtml(target.label)}</b> 还缺：${missing.map((item) => `${escapeHtml(item.id)} ${renderInline(item.text)}`).join("；")}</li>`;
  }).filter(Boolean);
  const details = stage === "full" || stage === "study" ? targets.map((target) => {
    const items = target.items.map((item) => {
      const refs = item.refs.map((ref) => `<code>${escapeHtml(ref.id)}</code>`).join("、");
      return `<li><code>${escapeHtml(item.id)}</code> ${renderInline(item.text)} · ${item.priority === "must" ? "必备" : "加分"} · ${escapeHtml(item.status)}${refs ? `<br>依据：${refs}` : ""}${item.note ? `<br>${renderInline(item.note)}` : ""}</li>`;
    }).join("");
    return `<details><summary>${escapeHtml(target.id)} ${renderInline(target.label)} · 逐条对照</summary><ul>${items}</ul></details>`;
  }).join("\n") : "";
  return `<section class="card" id="targets" style="margin-top:24px">
<div class="overview-head"><h2>多 JD 对比</h2><div class="stats"><span><strong>${targets.length}</strong>个目标</span></div></div>
<p class="hero-sub">多个目标都按同一份源码证据逐条判级，对比的是覆盖度而不是印象。</p>
<div class="jd-table-wrap"><table class="jd-table cmp-table">
<colgroup><col class="c-req"><col class="c-pri-sm"><col class="c-num"><col class="c-num"><col class="c-verdict"></colgroup>
<thead><tr><th>目标</th><th>来源</th><th>必备项有证据</th><th>加分项有证据</th><th>结论</th></tr></thead>
<tbody>${rows.join("\n")}</tbody>
</table></div>
${gaps.length ? `<ul class="cmp-gaps">${gaps.join("")}</ul>` : ""}
${details}
</section>`;
}

// 多项目 portfolio：只汇总，不跨仓库核对源码，所以必须显式声明边界。
function renderPortfolioHtml(portfolio, project, roleFit) {
  const current = project
    ? `<li class="pf current"><div class="pf-head"><b>${escapeHtml(project.name)}</b><span class="pf-meta">本次核对${project.role ? ` · ${escapeHtml(project.role)}` : ""}${project.period ? ` · ${escapeHtml(project.period)}` : ""}</span></div>
<p class="pf-line">一句话：见决策卡「一句话介绍」</p>
${project.stack.length ? `<p class="pf-line">技术栈：${escapeHtml(project.stack.join("、"))}</p>` : ""}</li>`
    : "";
  const fallbackRoles = roleFit?.roles.filter((role) => role.fit !== "weak").map((role) => role.role).join("、") ?? "";
  const items = portfolio.projects.map((entry) => {
    const meta = [entry.role, entry.period].filter(Boolean).map(escapeHtml).join(" · ");
    const bestFor = entry.bestFor.length ? entry.bestFor.join("、") : (fallbackRoles || "—");
    return `<li class="pf"><div class="pf-head"><b>${escapeHtml(entry.name)}</b>${meta ? `<span class="pf-meta">${meta}</span>` : ""}</div>
<p class="pf-line">${renderInline(entry.headline)}</p>
${entry.stack.length ? `<p class="pf-line">技术栈：${escapeHtml(entry.stack.join("、"))}</p>` : ""}
<p class="pf-line">适合：${escapeHtml(bestFor)}</p>
${entry.note ? `<p class="pf-note">${renderInline(entry.note)}</p>` : ""}</li>`;
  }).join("\n");
  return `<section class="card" id="portfolio" style="margin-top:24px">
<div class="overview-head"><h2>多项目 portfolio</h2><div class="stats"><span><strong>${portfolio.projects.length}</strong>个其他项目</span></div></div>
<p class="hero-sub">只有本次报告核对了当前项目源码；其他项目是汇总信息，投递前请各自再跑一遍。</p>
${portfolio.note ? `<p class="hero-sub">${renderInline(portfolio.note)}</p>` : ""}
<ul class="pf-list">${current}${items}</ul>
</section>`;
}

function renderKnowledgeHtml(knowledgeMap, knowledgeCoverage, hasDrill) {
  const study = knowledgeCoverage === undefined;
  const coverage = (knowledgeCoverage ?? [])
    .map(({ label, covered }) => `<span class="kn-cov${covered ? " on" : ""}">${escapeHtml(label)}${covered ? " ✓" : " · 无证据"}</span>`)
    .join("");
  const order = study ? [...new Set(knowledgeMap.map(({ track }) => track))]
    : ["index", "transaction", "lock", "cache", "mq", "concurrency", "api", "other"];
  const groups = order
    .map((category) => ({ category, items: knowledgeMap.filter((item) => (study ? item.track : item.category) === category) }))
    .filter((group) => group.items.length);
  const body = groups.map((group) => `<h3 class="kn-group">${escapeHtml(group.items[0].categoryLabel)}</h3>
<div class="kn-grid">${group.items.map((item) => `<article class="kn">
<div class="kn-head"><span class="status ${statusClass(item.status)}">${escapeHtml(item.status)}</span><h4>${escapeHtml(item.topic)}</h4></div>
<p class="kn-hook">项目里的落点：${renderInline(item.projectHook)}</p>
<ul class="kn-points">${item.points.map((point) => `<li>${renderInline(point)}</li>`).join("")}</ul>
${study && item.readThis.length ? `<p>读哪一站：${escapeHtml(item.readThis.join("、"))}</p>\n` : ""}${item.note ? `<p class="kn-note">缺口：${renderInline(item.note)}</p>` : ""}
${item.questions.map((entry, index) => `<details class="qa"><summary><span class="q-index">Q${index + 1}</span><span class="q-text">${renderInline(entry.question)}</span></summary><div class="qa-answer">${renderRichText(entry.answer)}${entry.whenUnknown ? `<div class="unknown">不会时：${renderInline(entry.whenUnknown)}</div>` : ""}</div></details>`).join("")}
${renderRefsInline(item.refs)}</article>`).join("")}</div>`).join("\n");
  const drill = hasDrill
    ? '<a class="drill-link" data-drill-link hidden>开始练习 →</a>'
    : "";
  return `<section class="card" id="knowledge">
<div class="overview-head"><h2>${study ? "知识地图" : "八股 / 知识地图"}</h2>${drill}</div>
<p class="hero-sub">标「已证实 / 部分证实」的按本项目源码讲；标「未证实」的是通用八股，只讲原理，不要往项目上靠。</p>
${study ? "" : `<div class="kn-coverage">${coverage}</div>\n`}${body}
</section>`;
}


const stylesChecklist = `
.checklist { margin-top: 24px; }
.checklist .tasks { list-style: none; padding: 0; }
.checklist .tasks > li { padding: 12px 0; border-top: 1px solid var(--border); }
.checklist label { display: flex; align-items: baseline; gap: 8px; font-weight: 700; cursor: pointer; }
.checklist label input { flex: 0 0 auto; accent-color: var(--accent); }
.checklist dl { margin: 10px 0 0 24px; }
.checklist dt { font-weight: 600; margin-top: 6px; }
.checklist dd { margin: 0; overflow-wrap: anywhere; }
.checklist dd ul { padding-inline-start: 1.25em; }
@media print { .checklist .tasks > li { break-inside: avoid; } }
`;

function renderImprovementChecklist(groups) {
  const sections = groups.map(({ title, items }) => {
    const tasks = items.map(({ id, text, status, note, remediation }) => {
      const heading = id ? `${id} ${text}（${status}）` : text;
      const details = remediationDetails(remediation).map(({ label, values, code }) => {
        const lines = values.map((value) => code ? `<code>${escapeHtml(value)}</code>` : escapeHtml(value));
        const body = lines.length === 1 ? lines[0] : `<ul>${lines.map((line) => `<li>${line}</li>`).join("")}</ul>`;
        return `<dt>${label}</dt><dd>${body}</dd>`;
      }).join("");
      return `<li><label><input type="checkbox"><span>${escapeHtml(heading)}</span></label>
<dl>${note ? `<dt>现有缺口</dt><dd>${escapeHtml(note)}</dd>` : ""}${details}</dl></li>`;
    }).join("\n");
    return `<h3>${title}</h3><ul class="tasks">${tasks}</ul>`;
  }).join("\n");
  return `<section class="card checklist" id="improvement"><h2>补强清单</h2>
${sections || "<p>当前检查范围内没有待补强的缺口。</p>"}
</section>`;
}

const drillLinkScript = String.raw`<script>
(() => {
  let name;
  try {
    name = decodeURIComponent(location.pathname.split("/").pop() || "");
  } catch {
    return;
  }
  const stem = name.match(/^\d{4}-\d{2}-\d{2}-(.+)\.html$/u)?.[1];
  if (!stem) return;

  // Slugs are capped at 48 code points and can end in a hyphen when truncated.
  const validSlug = (slug) => {
    const length = [...slug].length;
    const text = length === 48 ? slug.replace(/-$/, "") : slug;
    return length <= 48 && /^[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*$/u.test(text);
  };
  const numbered = stem.match(/^(.+)-(?:[2-9]|[1-9][0-9]+)$/u);
  if (!validSlug(stem) && !(numbered && validSlug(numbered[1]))) return;

  const target = "./" + encodeURIComponent(name.slice(0, -5) + ".drill.html");
  document.querySelectorAll("[data-drill-link]").forEach((link) => {
    link.setAttribute("href", target);
    link.hidden = false;
  });
})();
</script>`;


const stylesStudy = `
.study-section { margin-top: 24px; overflow-wrap: anywhere; }
.study-section h3 { margin-top: 22px; }
.study-section h4 { margin-bottom: 8px; }
.study-section .study-table { width: 100%; border-collapse: collapse; text-align: left; }
.study-table th, .study-table td { padding: 10px 12px; border-bottom: 1px solid var(--border); vertical-align: top; }
.study-table th { background: var(--surface-2); }
.study-section .study-table-scroll { overflow-x: auto; }
.study-section .study-facts { margin: 0; display: grid; gap: 8px; }
.study-facts > div { display: grid; grid-template-columns: minmax(6em, 1fr) 4fr; gap: 12px; }
.study-facts dt { font-weight: 700; }
.study-facts dd { margin: 0; }
.study-section .study-item { padding: 14px 0; border-top: 1px solid var(--border); }
.study-section .study-item h3 { margin: 0 0 12px; }
.study-section .study-item label { display: inline-flex; align-items: baseline; gap: 8px; cursor: pointer; }
.study-item input { accent-color: var(--accent); }
.study-section code { white-space: pre-wrap; overflow-wrap: anywhere; }
@media print { .study-item { break-inside: avoid; } }
`;

const studyProgressScript = `<script>
(() => {
  document.querySelectorAll("[data-study-progress]").forEach((box) => {
    // pathname contains the final filename, including the publication collision suffix.
    const key = "project-role-match.study:" + location.pathname + ":" + box.dataset.studyProgress;
    try { box.checked = localStorage.getItem(key) === "1"; } catch {}
    box.addEventListener("change", () => {
      try { localStorage.setItem(key, box.checked ? "1" : "0"); } catch {}
    });
  });
})();
</script>`;

function studySection(id, title, content) {
  return `<section class="card study-section" id="${id}"><h2>${title}</h2>
${content}
</section>`;
}

function studyTable(headers, rows) {
  return `<div class="study-table-scroll" tabindex="0" role="region" aria-label="${headers.join("、")}"><table class="study-table"><thead><tr>${headers.map((name) => `<th scope="col">${name}</th>`).join("")}</tr></thead>
<tbody>${rows.map((row) => `<tr>${row.map((cell) => `<td>${cell}</td>`).join("")}</tr>`).join("\n")}</tbody></table></div>`;
}

function studyFacts(entries) {
  return `<dl class="study-facts">${entries.map(([name, value]) =>
    `<div><dt>${name}</dt><dd>${value}</dd></div>`).join("")}</dl>`;
}

function studyList(items, { ordered = false, format = escapeHtml } = {}) {
  if (!items.length) return "<p>—</p>";
  const tag = ordered ? "ol" : "ul";
  return `<${tag}>${items.map((item) => `<li>${format(item)}</li>`).join("")}</${tag}>`;
}

function studyCode(text) {
  return `<code>${escapeHtml(text)}</code>`;
}

function studyRefs(items) {
  return items.map(studyCode).join("、") || "—";
}

function renderStudyProfile(profile) {
  return studySection("study-profile", "项目档案",
    `<h3>这是什么</h3><p>${escapeHtml(profile.summary)}</p>
<h3>技术栈与规模</h3><p>${escapeHtml(profile.kind)} · ${escapeHtml(profile.stack.join("、"))} · 已梳理 ${profile.modules.length} 个模块、${profile.flows.length} 条链路</p>
<h3>模块地图</h3>${studyTable(["模块", "职责", "路径", "入口", "主线"], profile.modules.map((item) => [
      escapeHtml(`${item.id} ${item.name}`), escapeHtml(item.responsibility), studyRefs(item.paths), item.entry ? studyCode(item.entry) : "—", item.core ? "是" : "否",
    ]))}
<h3>端到端链路</h3>${profile.flows.map((flow) => `<h4>${escapeHtml(`${flow.id} ${flow.name}`)}</h4>
${studyList(flow.steps, { ordered: true, format: ({ text, ref }) => escapeHtml(text) + (ref ? ` · ${studyCode(ref)}` : "") })}
${studyFacts([["可观察结果", escapeHtml(flow.observable)], ["会在哪坏", escapeHtml(flow.breaksIf.join("；"))]])}`).join("\n")}
<h3>可以跳过</h3>${studyList(profile.ignore, { format: ({ paths, reason }) => `${studyRefs(paths)} · ${escapeHtml(reason)}` })}
<h3>项目短板</h3>${studyList(profile.shortfalls, { format: ({ text, impact }) => `${escapeHtml(text)} · ${escapeHtml(impact)}` })}`);
}

function renderStudyVerdict(verdict) {
  return studySection("study-verdict", "值不值得写",
    `<p><strong>可讲深度 ${verdict.tier}</strong>　${escapeHtml(verdict.why)}</p>
${studyFacts([["最佳切入点", escapeHtml(verdict.bestAngle)], ["别讲什么", escapeHtml(verdict.weakestAngle)]])}
${studyTable(["判据", "满足", "证据", "说明"], verdict.rubric.map(({ id, met, evidenceRefs, note }) =>
      [rubricCriteria[id], met ? "是" : "否", studyRefs(evidenceRefs), escapeHtml(note) || "—"]))}`);
}

function studyItem(id, title, body) {
  return `<article class="study-item" id="study-item-${escapeHtml(id)}"><h3><label>
<input type="checkbox" data-study-progress="${escapeHtml(id)}"><span>${escapeHtml(title)}</span>
</label></h3>${body}</article>`;
}

function renderStudyRoute(readingRoute) {
  return studySection("study-route", "源码阅读路线",
    `${studyTable(["站点", "文件", "目标", "分钟"], readingRoute.map((item) => [
      `<a href="#study-item-${escapeHtml(item.id)}">${escapeHtml(`${item.id} ${item.title}`)}</a>`,
      studyRefs(item.files), escapeHtml(item.goal), item.minutes,
    ]))}
${readingRoute.map((item) => studyItem(item.id, `${item.id}　${item.title}（${item.minutes} 分钟）`,
      `${studyFacts([["文件", studyRefs(item.files)], ["符号", studyRefs(item.symbols)], ["目标", escapeHtml(item.goal)]])}
<h4>看什么</h4>${studyList(item.lookFor)}<h4>自测</h4>${studyList(item.checkpoint)}
${studyFacts([["关联亮点", escapeHtml(item.highlightRefs.join("、")) || "—"], ...(item.evidenceRefs.length ? [["证据", studyRefs(item.evidenceRefs)]] : [])])}`)).join("\n")}`);
}

function renderStudyExercises(exercises) {
  return studySection("study-exercises", "动手练习", [...exercises].sort((a, b) => a.level.localeCompare(b.level)).map((item) =>
    studyItem(item.id, `${item.level} · ${item.id}　${item.title}（${item.minutes} 分钟）`,
      `${studyFacts([["依赖", studyRefs(item.dependsOn)], ["关联亮点", escapeHtml(item.linkedHighlights.join("、"))], ...(item.files.length ? [["文件", studyRefs(item.files)]] : [])])}
<h4>步骤</h4>${studyList(item.steps, { ordered: true })}
<h4>命令</h4>${studyList(item.commands, { format: studyCode })}
<h4>验收</h4>${studyList(item.acceptance)}
${studyFacts([["产出", studyCode(item.deliverable)], ...(item.risk ? [["风险", escapeHtml(item.risk)]] : [])])}`)).join("\n"));
}

function renderStudyPlan(plan) {
  return studySection("study-plan", "学习计划", `<p>${plan.totalDays} 天，每天预计 ${plan.hoursPerDay} 小时。</p>
${studyTable(["天", "主题", "内容", "产出", "小时"], plan.days.map(({ day, theme, items, deliverable, hours }) =>
    [day, escapeHtml(theme), items.map((id) => `<a href="#study-item-${escapeHtml(id)}">${escapeHtml(id)}</a>`).join("、"), escapeHtml(deliverable), hours]))}
<h3>里程碑</h3>${studyList(plan.milestones, { format: ({ at, canNow }) => escapeHtml(`${at} · ${canNow}`) })}`);
}

function renderStudyFit(roleFit) {
  return studySection("role-fit", "岗位适配",
    `${roleFit.note ? `<p>${escapeHtml(roleFit.note)}</p>` : ""}
${studyTable(["岗位", "适配度", "理由", "短板", "证据"], roleFit.roles.map((item) =>
      [escapeHtml(item.role), escapeHtml(item.fitLabel), escapeHtml(item.why), escapeHtml(item.gaps.join("；")) || "—", studyRefs(item.refs.map(({ id }) => id))]))}`);
}

function renderStudyHighlights(v2, matchByTitle) {
  return studySection("study-highlights", "亮点清单", v2.study.highlights.map((title) => {
    const match = matchByTitle.get(title);
    const { analysis, ownership } = v2.study.matchesByTitle.get(title);
    return `<article class="study-item"><h3>${escapeHtml(title)}</h3>
${studyFacts([
      ["问题是什么", escapeHtml(match.finding)], ["常见做法", escapeHtml(analysis.alternatives)],
      ["本项目做法", escapeHtml(analysis.flow)], ["为什么难", escapeHtml(analysis.tradeoffs)],
      ["失败模式", escapeHtml(analysis.failureModes.join("；"))], ["边界", escapeHtml(analysis.limits)],
      ["源码证据", studyRefs(match.evidence.map(({ path, startLine }) => `${path}:${startLine}`))],
      ["一句话", escapeHtml(v2.deliverablesByTitle.get(title).pitch ?? "")],
      ["掌握层级", escapeHtml(`${ownership.current} → ${ownership.target} · ${ownership.claimable}`)],
      ...(ownership.blockedBy.length ? [["升级条件", escapeHtml(ownership.blockedBy.join("；"))]] : []),
    ])}</article>`;
  }).join("\n") || "<p>当前证据尚未支持主打亮点。</p>");
}

function renderStudyIntro(study) {
  const { tier, readingMinutes, planDays } = studyStats(study);
  const first = study.readingRoute[0];
  return studySection("decision", "30 秒导读", studyFacts([
    ["可讲深度", tier], ["最佳角度", escapeHtml(study.projectProfile.verdict.bestAngle)],
    ["第一站", first ? `<a href="#study-item-${escapeHtml(first.id)}">${escapeHtml(`${first.id} · ${first.title}`)}</a> · ${studyRefs(first.files)}` : "待安排"],
    ["总时长", `阅读 ${readingMinutes} 分钟 · 练习 ${study.exercises.reduce((total, item) => total + item.minutes, 0)} 分钟 · ${planDays} 天`],
  ]));
}

export function renderReportHtmlV2(report, v2, options = {}) {
  const { includeExcerpts = false, hasDrill = false } = options;
  const { study } = v2;
  const isStudyStage = v2.stage === "study";
  const citationByTitle = new Map(report.matches.map((match) => [match.title, match.evidence]));
  const matchByTitle = new Map(report.matches.map((match) => [match.title, match]));

  const highlights = v2.decision.highlights.map((title, index) => {
    const { pitch } = v2.deliverablesByTitle.get(title);
    return `<li id="highlight-${index + 1}"><strong>${escapeHtml(title)}</strong>${pitch ? `<div>${renderRichText(pitch)}</div>` : ""}</li>`;
  }).join("");
  // avoid 是「你不想讲的」，gaps 是「被问到要如实说明的」——只在待核实里出现，不能混进禁区。
  const avoid = v2.avoid.map((item) => `<li>${renderInline(item.text)}</li>`).join("");

  const jdRows = v2.jdItems.map((item, index) => {
    const refs = item.refs.length
      ? `<span class="ref-list">${item.refs.map((ref) => `<code>${escapeHtml(ref.id)}</code>`).join("")}</span>`
      : "—";
    const must = item.priority === "must";
    return `<tr id="jd-row-${index + 1}" data-jd-level="${item.level}"><td><code>${escapeHtml(item.id)}</code></td><td class="c-req">${renderInline(item.text)}</td><td><span class="pri${must ? "" : " pri-bonus"}">${must ? "必备" : "加分"}</span></td><td><span class="status ${statusClass(item.status)}">${escapeHtml(item.status)}</span></td><td>${refs}</td></tr>`;
  }).join("\n");

  // 同一份证据常被多条岗位要求引用。完整下钻（含面试讲法与主问题答案）只在首次出现处展开，
  // 其余条目用「详见 JD-xx」交叉引用，避免同一段分析重复渲染。
  const firstJdByTitle = new Map();
  for (const item of v2.jdItems) {
    for (const title of item.matchTitles) {
      if (!firstJdByTitle.has(title)) firstJdByTitle.set(title, item.id);
    }
  }
  const expandedTitles = new Set();

  const matchDetailHtml = (title, item) => {
    const firstJd = firstJdByTitle.get(title);
    const match = matchByTitle.get(title);
    // 每条岗位要求只列自己的 evidenceRefs；同一亮点的其余证据单独归到「其他证据」，不混在一条要求下。
    const ownIds = new Set((item?.refs ?? []).map((ref) => ref.id));
    const own = item ? match.evidence.filter((citation) => ownIds.has(`${citation.path}:${citation.startLine}`)) : match.evidence;
    const others = item ? match.evidence.filter((citation) => !ownIds.has(`${citation.path}:${citation.startLine}`)) : [];
    if (expandedTitles.has(title)) {
      const ownList = ownIds.size
        ? `；本条引用：${[...ownIds].map((id) => `<code>${escapeHtml(id)}</code>`).join("、")}`
        : "";
      return `<div class="block"><h3>证据来源</h3><p>详见 <a href="#jd-${escapeHtml(firstJd)}">${escapeHtml(firstJd)}</a>「${escapeHtml(title)}」（同一份证据只在首次出现处展开）${ownList}</p></div>`;
    }
    expandedTitles.add(title);
    const analysis = match.analysis
      ? `<div class="block"><h3>执行流程</h3>${renderRichText(match.analysis.flow)}</div>
<div class="block"><h3>设计取舍</h3>${renderRichText(match.analysis.tradeoffs)}</div>
<div class="block"><h3>适用边界</h3>${renderRichText(match.analysis.limits)}</div>`
      : "";
    const questions = match.questions?.length
      ? `<div class="block"><h3>面试追问与答题要点</h3>${renderMainQuestionDetails(match.questions)}</div>`
      : "";
    const excerpts = includeExcerpts && own.length
      ? `<div class="block"><h3>源码摘录</h3>${renderExcerptDetails(own)}</div>`
      : "";
    const otherEvidence = others.length
      ? `<div class="block"><h3>该亮点的其他证据</h3><ul class="evidence">${renderEvidenceList(others, Boolean(study))}</ul></div>\n`
      : "";
    return `<div class="block"><h3>证据来源：${escapeHtml(title)}</h3><p class="requirement"><span class="label">${escapeHtml(match.category)}</span>${renderInline(match.requirement)}</p><ul class="evidence">${renderEvidenceList(own, Boolean(study))}</ul></div>
${otherEvidence}<div class="block"><h3>项目做法</h3>${renderRichText(match.finding)}</div>${analysis}
<div class="block"><h3>面试讲法</h3>${renderRichText(match.interview)}</div>${questions ? `\n${questions}` : ""}${excerpts ? `\n${excerpts}` : ""}`;
  };

  // 决策卡阶段只出结论与对照：下钻、讲稿、追问都不渲染，否则 card 和 full 一样长。
  const jdDetails = v2.stage === "card" ? "" : v2.jdItems.map((item) => {
    const blocks = item.matchTitles.map((title) => matchDetailHtml(title, item)).join("\n");
    return `<article class="card match" id="jd-${escapeHtml(item.id)}">
<div class="match-head"><span class="match-index">${escapeHtml(item.id)}</span><div><span class="badge ${statusClass(item.status)}">${escapeHtml(item.status)}</span><h2>${renderInline(item.text)}</h2></div></div>
<p class="requirement"><span class="label">优先级</span>${item.priority === "must" ? "必备" : "加分"}${item.note ? `　<span class="label">说明</span>${renderInline(item.note)}` : ""}</p>
${blocks || '<div class="block"><h3>证据来源</h3><p class="empty">无命中证据，见待核实事项。</p></div>'}
</article>`;
  }).join("\n");

  // 兜底：有匹配点没被任何岗位要求引用时，它的面试讲法与主问题答案在这里展开，不静默丢失。
  const referencedTitles = new Set(firstJdByTitle.keys());
  const orphanSections = v2.stage === "card"
    ? ""
    : report.matches
      .filter(({ title }) => !referencedTitles.has(title))
      .map(({ title }) => `<article class="card match">
<div class="match-head"><div><span class="badge">其他匹配点</span><h2>${escapeHtml(title)}</h2></div></div>
${matchDetailHtml(title)}
</article>`)
      .join("\n");

  // 决策卡阶段不构造交付物：此时 scripts 可能整块缺席，无需渲染。
  const deliverables = v2.stage === "card" || isStudyStage ? "" : v2.decision.highlights.map((title, index) => {
    const data = v2.deliverablesByTitle.get(title);
    if (!data) return "";
    const scripts = [1, 3, 5].map((minutes) => {
      const key = `${minutes}min`;
      const value = data.scripts[key];
      const refs = data.scriptRefs[key].map(({ id }) => `<code>${escapeHtml(id)}</code>`).join("、");
      // 分段讲稿在每段标预计时长，学生能看出哪一段超时；整段讲稿只在标题上给总时长。
      const body = isSegmentObject(value)
        ? Object.entries(scriptSegmentLabels)
          .filter(([segment]) => value[segment])
          .map(([segment, label]) => {
            const pace = formatDuration(estimateSpeech(value[segment]).seconds);
            return `<div class="script-seg"><span class="seg-label">${label}</span><span class="seg-pace">约 ${pace}</span>${renderScriptText(value[segment], data.followups)}</div>`;
          })
          .join("")
        : renderScriptText(value, data.followups);
      const plain = isSegmentObject(value)
        ? Object.keys(scriptSegmentLabels).filter((segment) => value[segment]).map((segment) => value[segment]).join("\n\n")
        : value;
      const breakList = breakListFor(plain, data.followups ?? []);
      const copyId = `script-copy-${index + 1}-${minutes}`;
      return `<details class="script-block"><summary>${minutes} 分钟 <span class="pace">${escapeHtml(paceLabel(plain))}</span></summary><div class="script-copy">${copyButton(copyId, `复制 ${minutes} 分钟讲稿`)}<pre id="${copyId}" hidden>${escapeHtml(plain)}</pre></div><div>${body}</div>${breakList}<div class="script-refs">依据：${refs}</div></details>`;
    }).join("\n");
    const followups = orderFollowups(data.followups ?? []).map((followup) => {
      const depth = followup.depth ?? 1;
      // 第二层以后承接的是上一条追问；缩进 + L 标签，让树在页面上真的分层。
      const parent = depth > 1
        ? followup.parentQuestion
        : (data.questions?.[followup.parentIndex]?.question ?? "主问题");
      const layer = depth > 1 ? `<span class="fu-layer">L${depth}</span> ` : "";
      const unknown = followup.whenUnknown ? `<div class="unknown">不会时：${renderInline(followup.whenUnknown)}</div>` : "";
      const breakNote = followup.trigger ? `<div class="break-note">打断点：${renderInline(followup.trigger)}</div>` : "";
      return `<div class="followup${depth > 1 ? ` depth-${depth}` : ""}"><div class="parent">〔${followup.index + 1}〕${layer}承接：${renderInline(parent)}</div><div>追问：${renderInline(followup.question)}</div><div>答：${renderRichText(followup.answer)}</div>${breakNote}${unknown}</div>`;
    }).join("");
    return `<article class="card deliverable" id="deliverable-${index + 1}">
<h3>${index + 1}. ${escapeHtml(title)}</h3>
<span class="mini-label">分时长讲稿</span><div class="script-tabs">
${scripts}
</div>
${followups ? `<span class="mini-label">追问树</span>${followups}` : ""}
<span class="mini-label">证据</span><ul class="evidence">${renderEvidenceList(citationByTitle.get(title) ?? [], Boolean(study))}</ul>
</article>`;
  }).join("\n");

  // 简历项目经历：干净 bullet 单独成段、可一键复制；来源/口径/原话收进折叠的「核查版」。
  const resumeBullets = v2.resume?.bullets ?? [];
  const renderBulletAudit = (bullet) => {
    const meta = bullet.layer === "user-confirmed" ? "用户确认" : "源码可证";
    const result = bullet.result ? `<br><span class="bullet-meta">量化结果：${renderInline(bullet.result)}</span>` : "";
    const provenanceLines = [
      ...bullet.provenance,
      ...(bullet.evidenceRefs?.length ? [`依据：${bullet.evidenceRefs.join("、")}`] : []),
    ];
    const provenance = provenanceLines.length
      ? `<div class="provenance">${provenanceLines.map((line) => `<div>${renderInline(line)}</div>`).join("")}</div>`
      : "<br>";
    return `<li>${renderRichText(bullet.text)}${result}${provenance}<span class="bullet-meta">${meta} · ${bullet.kind === "result" ? "成果型" : "行为型"}</span></li>`;
  };
  const resumeChecks = (() => {
    if (isStudyStage || !v2.resume) return "";
    const { writing, keywords } = v2.resume;
    const writingItems = writing.map(({ number, issues }) => `<li>第 ${number} 条：${escapeHtml(issues.join("；"))}</li>`).join("");
    const keywordItems = keywords.map((item) =>
      `<li><strong>${escapeHtml(item.id)}</strong>　${escapeHtml(describeKeywordCoverage(item))}</li>`).join("");
    return [
      resumeBullets.length ? `<h3>写作检查</h3>${writingItems ? `<ul>${writingItems}</ul>` : "<p>所有条目均通过长度和开头检查。</p>"}` : "",
      keywordItems ? `<h3>必备关键词覆盖</h3><ul>${keywordItems}</ul>` : "",
    ].join("");
  })();
  const resumeSection = (() => {
    if (isStudyStage) return "";
    if (!resumeBullets.length) {
      return resumeChecks ? `<section class="card resume" id="resume"><h2>简历项目经历</h2><p>当前没有可复制的简历条目。</p>${resumeChecks}</section>` : "";
    }
    const { meta, plain } = v2.resume;
    const metaHtml = meta.length
      ? `<dl class="resume-meta">${meta.map(([label, value]) => `<div><dt>${label}</dt><dd>${escapeHtml(value)}</dd></div>`).join("")}</dl>`
      : "<p class=\"empty\">未提供项目信息，可在 <code>project</code> 中补充。</p>";
    return `<section class="card resume" id="resume">
<div class="overview-head"><h2>简历项目经历（可直接复制）</h2>${copyButton("resume-plain", "复制整段")}</div>
${metaHtml}
<ul class="resume-bullets">${resumeBullets.map((bullet, index) => {
    const copyId = `resume-bullet-${index + 1}`;
    return `<li>${escapeHtml(bullet.text)}${copyButton(copyId, `复制第 ${index + 1} 条`)}<span id="${copyId}" hidden>${escapeHtml(bullet.text)}</span></li>`;
  }).join("")}</ul>
<pre id="resume-plain" class="resume-plain" hidden>${escapeHtml(plain)}</pre>
<details class="audit"><summary>核查版：来源与口径（不要粘进简历）</summary>
<ul class="bullet-list">${resumeBullets.map(renderBulletAudit).join("")}</ul>
</details>
${resumeChecks}
</section>`;
  })();

  const unverified = v2.jdItems.filter((item) => item.status === "未证实" || item.status === "明确未实现");
  const describeMissing = (item) =>
    `<li><strong>${escapeHtml(item.id)}　${renderInline(item.text)}</strong>：${escapeHtml(item.status)}。补上证据前，面试时按「未验证」说明，不宣称已实现。</li>`;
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
      items: report.gaps.map((gap) => `<li>${renderRichText(gap)}</li>`),
    },
  ].filter((group) => group.items.length);
  const gapSections = gapGroups
    .map((group) => `<h3 class="gap-${group.key}">${escapeHtml(group.title)}</h3>
<ul>${group.items.join("")}</ul>`)
    .join("\n");
  const improvement = v2.stage === "full" && v2.improvementGroups.length
    ? renderImprovementChecklist(v2.improvementGroups)
    : "";
  const notice = v2.jdSource === "role-baseline"
    ? '<p class="baseline-notice">⚠ 本分析基于 AI 依据岗位名称生成的通用岗位画像，并非用户提供的真实 JD，建议补充 JD 后复核。</p>'
    : "";
  // 项目优先的适配判断、多 JD 对比、portfolio 都属于决策卡的信息延伸，放在决策卡之后、逐条对照之前。
  const roleFitSection = study ? renderStudyFit(v2.roleFit) : v2.roleFit ? renderRoleFitHtml(v2.roleFit) : "";
  const targetsSection = v2.targets?.length
    ? renderTargetsHtml(v2.targets, v2.jdCoverage, v2.jdSource, v2.stage)
    : "";
  const portfolioSection = v2.portfolio ? renderPortfolioHtml(v2.portfolio, v2.project, v2.roleFit) : "";
  // 知识地图与 drill 属于练面试，决策卡阶段不渲染。
  const knowledgeSection = study || (v2.knowledgeMap?.length && v2.stage !== "card")
    ? renderKnowledgeHtml(v2.study?.knowledgeMap ?? v2.knowledgeMap, v2.knowledgeCoverage, hasDrill)
    : "";
  const heroMeta = [
    v2.project ? `${escapeHtml(v2.project.name)}${v2.project.kind ? `（${escapeHtml(v2.project.kind)}）` : ""}` : "",
    report.revision ? escapeHtml(report.revision) : "",
  ].filter(Boolean).join(" · ");
  const tocJd = v2.jdItems.map((item, index) => {
    const rowId = `jd-row-${index + 1}`;
    const href = v2.stage === "card" ? `#${rowId}` : `#jd-${escapeHtml(item.id)}`;
    const rowTarget = v2.stage === "card" ? ` data-jd-row="${rowId}"` : "";
    return `<a href="${href}"${rowTarget}><span>JD</span>${escapeHtml(item.text)}</a>`;
  }).join("\n");
  const tocHighlights = v2.decision.highlights.map((title, index) =>
    `<a href="#${v2.stage === "card" ? "highlight" : "deliverable"}-${index + 1}"><span>亮点</span>${escapeHtml(title)}</a>`).join("\n");

  const projectName = v2.project?.name || report.role;
  const studySections = study ? [
    ...(isStudyStage ? [renderStudyVerdict(study.projectProfile.verdict), renderStudyProfile(study.projectProfile)]
      : [renderStudyProfile(study.projectProfile), renderStudyVerdict(study.projectProfile.verdict)]),
    renderStudyHighlights(v2, matchByTitle), renderStudyRoute(study.readingRoute),
    renderStudyExercises(study.exercises), knowledgeSection, renderStudyPlan(study.studyPlan),
  ].join("\n") : "";
  const studyNav = study ? [
    ["study-verdict", "值不值得写"], ["study-profile", "项目档案"], ["study-highlights", "亮点清单"],
    ["study-route", "源码阅读路线"], ["study-exercises", "动手练习"], ["knowledge", "知识地图"], ["study-plan", "学习计划"],
  ].map(([id, name]) => `<a href="#${id}">${name}</a>`).join("\n") : "";
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${isStudyStage ? `${escapeHtml(projectName)} · 项目学习包` : `${escapeHtml(report.role)} · 面试作战包`}</title>
<script>
try {
  const theme = localStorage.getItem("${themeStorageKey}");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {}
</script>
<style>${stylesV2Base}\n${stylesV2}\n${reportActionStyles}${improvement ? `\n${stylesChecklist}` : ""}${study ? stylesStudy : ""}</style>
</head>
<body>
<a class="skip" href="#main">跳到正文</a>
<div class="layout">
<aside class="sidebar">
<p class="brand">project-role-match</p>
<nav aria-label="报告目录">
<a href="#decision"><span>00</span>${isStudyStage ? "30 秒导读" : "30 秒决策卡"}</a>${studyNav ? "\n" + studyNav : ""}
${roleFitSection ? '<a href="#role-fit"><span>01</span>' + (study ? "岗位适配" : "适合投什么岗") + '</a>' : ""}
${targetsSection ? '<a href="#targets"><span>02</span>多 JD 对比</a>' : ""}
${portfolioSection ? '<a href="#portfolio"><span>03</span>多项目 portfolio</a>' : ""}
<a href="#jd-matrix"><span>04</span>岗位要求对照</a>
${tocJd}
${deliverables || resumeSection ? '<a href="#deliverables"><span>05</span>求职交付物</a>' : ""}
${isStudyStage ? "" : tocHighlights}
${!study && knowledgeSection ? '<a href="#knowledge"><span>06</span>八股 / 知识地图</a>' : ""}
${hasDrill ? '<a class="nav-drill" data-drill-link hidden>▸ 交互式练习</a>' : ""}
${study ? '<a href="#gaps">待核实与边界</a>' : gapSections ? '<a href="#gaps"><span>--</span>待核实事项</a>' : ""}
${improvement ? '<a href="#improvement"><span>--</span>补强清单</a>' : ""}
</nav>
<p class="sidebar-note">${report.matches.length} 个亮点<br>${v2.jdItems.length} 条岗位要求</p>
</aside>
<main id="main">
<header class="hero">
<p class="eyebrow">${isStudyStage ? "项目学习包" : "证据化面试作战包"}</p>
<h1>${escapeHtml(isStudyStage ? projectName : report.role)}</h1>
<p class="hero-sub">${isStudyStage
    ? [heroMeta, `${study.projectProfile.modules.length} 个已梳理模块`, escapeHtml(v2.decision.pitch)].filter(Boolean).join(" · ")
    : heroMeta || "决策卡 · 岗位逐条对照 · 可直接使用的简历与讲稿"}</p>
<div class="report-actions">${reportPrintButton}<span id="report-feedback" role="status"></span></div>
</header>
${isStudyStage ? renderStudyIntro(study) : `<section class="card decision-card" id="decision">
<div class="overview-head"><h2>30 秒决策卡</h2><div class="stats"><span>定位：${escapeHtml(v2.cLevelLabel)}</span><span>${escapeHtml(v2.coverageBrief)}</span></div></div>
${notice}
<div class="action-card action-${v2.decision.action.type}">
<div class="action-head"><span class="action-tag">${escapeHtml(v2.decision.action.label)}</span>${v2.decision.action.horizon ? `<span class="action-horizon">约 ${escapeHtml(v2.decision.action.horizon)}</span>` : ""}</div>
<p class="action-summary">${renderInline(v2.decision.action.summary)}</p>
<p class="action-step"><b>下一步</b>${renderRichText(v2.decision.action.nextStep)}</p>
</div>
<dl class="decision-grid">
<div><dt>匹配结论</dt><dd>${renderRichText(v2.decision.conclusion)}</dd></div>
<div><dt>主打亮点</dt><dd><ul class="highlight-list">${highlights || "<li>暂无证据充分的主打亮点（不足 3 个按实际数量列出）。</li>"}</ul></dd></div>
<div><dt>一句话介绍</dt><dd>${renderRichText(v2.decision.pitch)}</dd></div>
<div><dt>适合岗位</dt><dd>${renderRichText(v2.decision.suitableRoles)}</dd></div>
<div><dt>不要主动展开</dt><dd><ul class="highlight-list">${avoid || "<li>无。</li>"}</ul></dd></div>
</dl>
</section>`}${studySections ? "\n" + studySections : ""}
${roleFitSection}
${targetsSection}
${portfolioSection}
<section class="card" id="jd-matrix" style="margin-top:24px">
<div class="overview-head"><h2>岗位要求逐条对照</h2><div class="stats"><span><strong>${v2.jdItems.length}</strong>条要求</span></div></div>
<p class="hero-sub">${renderInline(v2.jdLabel)} · ${v2.jdSource === "user-provided" ? "真实 JD" : "通用岗位画像"}</p>
<p class="hero-sub"><strong>判断依据</strong>　${renderInline(report.basis)}<br><strong>检查范围</strong>　${renderInline(report.scope)}</p>
${jdFilter}
<div class="jd-table-wrap"><table class="jd-table">
<colgroup><col class="c-id"><col class="c-req"><col class="c-pri"><col class="c-status"><col class="c-ref"></colgroup>
<thead><tr><th>编号</th><th>要求</th><th>优先级</th><th>匹配度</th><th>证据引用</th></tr></thead>
<tbody id="jd-rows">${jdRows}</tbody>
</table></div>
</section>
${v2.stage === "card"
    ? '<p class="hero-sub" style="margin:18px 0 0">决策卡阶段只给结论与对照。证据下钻、面试讲法与主问题在完整版（<code>--stage full</code>）里。</p>'
    : `<h2 class="details-heading">岗位要求下钻（证据分析）</h2>
${jdDetails}`}
${orphanSections ? `<h2 class="details-heading">其他匹配点（未被岗位要求直接引用）</h2>
${orphanSections}` : ""}
${deliverables || resumeSection ? `<h2 class="details-heading" id="deliverables">求职交付物</h2>
${resumeSection}
${deliverables}` : ""}
${study ? "" : knowledgeSection}
${study ? `<section class="gaps" id="gaps"><h2>待核实与边界</h2>${avoid ? `<h3>不要主动展开</h3><ul>${avoid}</ul>` : ""}${gapSections || "<p>当前范围没有额外待核实事项。</p>"}</section>` : gapSections ? `<section class="gaps" id="gaps"><h2>待核实事项</h2>${gapSections}</section>` : ""}
${improvement}
<footer class="footer">由 project-role-match 生成 · ${study ? "源码位置相对于项目根目录" : "源码链接相对于本报告所在目录"}</footer>
</main>
</div>
<button class="theme-toggle" id="theme-toggle" type="button" aria-label="切换主题"><span class="dot" aria-hidden="true"></span><span id="theme-label">深色</span></button>
${reportInteractionScript}
<script>
(() => {
  const root = document.documentElement;
  const button = document.getElementById("theme-toggle");
  const label = document.getElementById("theme-label");
  const current = () => root.dataset.theme || (window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
  const sync = () => {
    const dark = current() === "dark";
    label.textContent = dark ? "浅色" : "深色";
    button.setAttribute("aria-label", dark ? "切换到浅色主题" : "切换到深色主题");
  };
  button.addEventListener("click", () => {
    const next = current() === "dark" ? "light" : "dark";
    root.dataset.theme = next;
    try { localStorage.setItem("${themeStorageKey}", next); } catch {}
    sync();
  });
  sync();
})();
</script>
${hasDrill ? drillLinkScript : ""}${study ? studyProgressScript : ""}
</body>
</html>
`;
}

const stylesBrief = `
body { margin: 0; background: var(--bg); color: var(--text); font-family: var(--sans, system-ui, -apple-system, "Segoe UI", "Noto Sans SC", sans-serif); font-size: 16px; line-height: 1.65; }
.brief { max-width: 720px; margin: 0 auto; padding: 36px 20px 72px; }
.brief h1 { margin: 0 0 6px; font-size: 21px; }
.tip { margin: 0 0 22px; color: var(--muted); font-size: 12.5px; }
.action { margin: 0 0 30px; padding: 16px 18px; border-radius: 12px; border-left: 5px solid var(--accent); background: var(--surface); }
.action .label { font-size: 17px; font-weight: 700; color: var(--accent); }
.action .summary { margin: 6px 0 0; }
.action .step { margin: 8px 0 0; font-size: 14.5px; }
.action .step b { margin-right: 6px; color: var(--accent); }
.action-improve { border-left-color: var(--warn); }
.action-improve .label, .action-improve .step b { color: var(--warn); }
.action-switch { border-left: 5px dashed var(--warn); }
.action-switch .label, .action-switch .step b { color: var(--warn); }
.brief h2 { margin: 34px 0 14px; color: var(--muted); font-size: 13px; letter-spacing: .1em; }
.brief-meta { display: flex; flex-wrap: wrap; gap: 4px 18px; margin: -10px 0 22px; font-size: 13px; }
.brief-meta span { color: var(--text); }
.brief-meta b { margin-right: 6px; color: var(--muted); font-size: 11px; font-weight: 600; letter-spacing: .08em; }
.hl-list { margin: 0; padding: 0; list-style: none; }
.hl { margin: 0 0 20px; padding: 16px 18px; border-radius: 12px; background: var(--surface); }
.hl h3 { display: flex; gap: 8px; align-items: baseline; margin: 0 0 8px; font-size: 17px; }
.hl h3 span { color: var(--accent); font-size: 13px; }
.hl .pitch { margin: 0 0 8px; }
.hl .src { margin: 0; color: var(--muted); font-family: var(--mono, ui-monospace, SFMono-Regular, Menlo, monospace); font-size: 12px; }
.qa { margin: 12px 0 0; padding: 12px 14px; border-radius: 8px; background: var(--surface-2); list-style: none; }
.qa li + li { margin-top: 12px; }
.qa .q { font-weight: 600; }
.qa .when, .plain .when { margin-top: 4px; color: var(--warn); font-size: 13.5px; }
.pm { margin: 12px 0 0; padding: 12px 14px 4px; border-radius: 8px; background: var(--surface-2); }
.pm-label { margin: 0 0 8px; color: var(--muted); font-size: 11px; letter-spacing: .1em; }
.pm-list { margin: 0 0 10px; padding-left: 20px; }
.pm-list li + li { margin-top: 12px; }
.pm .q { margin: 0; font-weight: 600; }
.pm .a { margin: 4px 0 0; font-size: 14px; }
.pm .a p { margin: 0; }
.pm .a p + p { margin-top: 6px; }
.pm .when { margin: 6px 0 0; color: var(--warn); font-size: 13.5px; }
.qa-wrap { margin-top: 12px; }
.qa-wrap .qa { margin-top: 0; }
.plain { margin: 0; padding-left: 18px; }
.plain li { margin: 6px 0; }
.empty { color: var(--muted); }
.baseline-note { margin: 28px 0 0; padding-top: 12px; border-top: 1px solid var(--border); color: var(--muted); font-size: 12.5px; }
@media print { body { background: #fff; } .brief { max-width: none; padding: 0; } .hl, .action { break-inside: avoid; } }
`;

export function renderReportHtmlImprove(report, v2) {
  const title = `${escapeHtml(report.role)} · 项目补强计划`;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${title}</title>
<style>${stylesV2Base}\n${stylesBrief}\n${stylesChecklist}\n${reportActionStyles}</style>
</head>
<body>
<main class="brief">
<h1>${title}</h1>
<div class="report-actions">${reportPrintButton}</div>
${v2.project ? `<p><strong>项目</strong>　${escapeHtml(v2.project.name)}</p>` : ""}
<p><strong>岗位基准</strong>　${escapeHtml(v2.jdLabel)}</p>
${v2.jdSource === "role-baseline" ? '<p class="tip">此计划基于 AI 生成的通用岗位画像。拿到真实 JD 后可重新核对。</p>' : ""}
<p><strong>检查范围</strong>　${escapeHtml(report.scope)}</p>
${renderImprovementChecklist(v2.improvementGroups)}
</main>
<script>${printButtonScript}</script>
</body>
</html>
`;
}

// 面试前 10 分钟用的一页速查：单栏、大字号、可打印。
export function renderReportHtmlBrief(report, v2) {
  const matchByTitle = new Map(report.matches.map((match) => [match.title, match]));
  const action = v2.decision.action;

  const blocks = v2.decision.highlights.map((title, index) => {
    const match = matchByTitle.get(title);
    const data = v2.deliverablesByTitle.get(title);
    const evidence = formatBriefEvidence(match?.evidence);
    const questions = data?.questions ?? [];
    // 主问题与完整版同口径：面试官最先问的三道，答案先源码行为、后通用原理，答不上来时给兜底。
    const mainQuestions = questions.length
      ? `<div class="pm">
<p class="pm-label">主问题</p>
<ol class="pm-list">${questions.map((entry) => `<li><p class="q">${renderInline(entry.question)}</p><div class="a">${renderRichText(entry.answer)}</div>${entry.whenUnknown ? `<p class="when">不会时：${renderInline(entry.whenUnknown)}</p>` : ""}</li>`).join("")}</ol>
</div>`
      : "";
    const followups = (data?.followups ?? []).slice(0, 2);
    const followupList = followups.length
      ? `<div class="qa-wrap">
<p class="pm-label">可能被追问</p>
<ul class="qa">${followups.map((followup) => `<li>${renderInline(followup.question)}</li>`).join("")}</ul>
</div>`
      : "";
    return `<li class="hl">
<h3><span>${index + 1}</span>${escapeHtml(title)}</h3>
${data?.pitch ? `<p class="pitch">${renderInline(data.pitch)}</p>` : ""}
${evidence ? `<p class="src">证据：${escapeHtml(evidence)}</p>` : ""}
${mainQuestions}
${followupList}
</li>`;
  }).join("\n");

  // avoid 是「你不想讲的」，gaps 是「被问到要如实说明的」，两者分列。
  const avoidItems = v2.avoid.slice(0, 4).map((item) => item.text);
  const gapItems = report.gaps.slice(0, 3);
  const fallbacks = v2.decision.highlights
    .flatMap((title) => v2.deliverablesByTitle.get(title)?.followups ?? [])
    .filter((followup) => followup.whenUnknown)
    .slice(0, 4);
  // 候场时先确认「我在讲哪个项目、我是什么角色」，信息全部取自可选的 project。
  const projectMeta = v2.project
    ? `<p class="brief-meta">${[
        `<span><b>项目</b>${renderInline(v2.project.name)}${v2.project.kind ? `（${renderInline(v2.project.kind)}）` : ""}</span>`,
        v2.project.role ? `<span><b>角色</b>${renderInline(v2.project.role)}</span>` : "",
        v2.project.stack.length ? `<span><b>技术栈</b>${renderInline(v2.project.stack.join("、"))}</span>` : "",
      ].filter(Boolean).join("")}</p>`
    : "";

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(report.role)} · 面试速查卡</title>
<style>${stylesV2Base}\n${stylesBrief}\n${reportActionStyles}</style>
</head>
<body>
<main class="brief">
<h1>${escapeHtml(report.role)} · 面试速查卡</h1>
<div class="report-actions">${reportPrintButton}</div>
<p class="tip">一页看完。完整讲稿、逐条对照和证据见同目录的完整版报告。</p>
${projectMeta}
<div class="action action-${action.type}">
<div class="label">${escapeHtml(action.label)}</div>
<p class="summary">${renderInline(action.summary)}</p>
<p class="step"><b>下一步</b>${renderInline(action.nextStep)}</p>
</div>
${v2.decision.highlights.length
    ? `<h2>亮点（每个 30 秒）</h2>
<ol class="hl-list">${blocks}</ol>`
    : `<h2>亮点</h2><p class="empty">本次没有证据充分的主打亮点，面试时按「待核实」的口径说明边界。</p>`}
${avoidItems.length
    ? `<h2>别主动展开</h2>
<ul class="plain">${avoidItems.map((item) => `<li>${renderInline(item)}</li>`).join("")}</ul>`
    : ""}
${gapItems.length
    ? `<h2>被问到要如实说明</h2>
<ul class="plain">${gapItems.map((item) => `<li>${renderInline(item)}</li>`).join("")}</ul>`
    : ""}
${fallbacks.length
    ? `<h2>答不上来时</h2>
<ul class="plain">${fallbacks.map((followup) => `<li><div>${renderInline(followup.question)}</div><div class="when">${renderInline(followup.whenUnknown)}</div></li>`).join("")}</ul>`
    : ""}
${v2.jdSource === "role-baseline" ? '<p class="baseline-note">岗位基准不是真实 JD：由 AI 依据岗位名称生成，建议补充目标公司 JD 后复核。</p>' : ""}
</main>
<script>${printButtonScript}</script>
</body>
</html>
`;
}
