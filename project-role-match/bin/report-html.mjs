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

function renderBlock(block) {
  const lines = block.split("\n");
  const parts = [];
  let paragraph = [];
  let list = null;

  const flushParagraph = () => {
    if (!paragraph.length) return;
    parts.push(`<p>${paragraph.map(renderInline).join("<br>")}</p>`);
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
      list.items.push(renderInline(item[3]));
    } else if (list && line.trim()) {
      list.items[list.items.length - 1] += `<br>${renderInline(line.trim())}`;
    } else if (!list) {
      paragraph.push(line);
    }
  }
  flushParagraph();
  flushList();
  return parts.join("\n");
}

function renderRichText(value) {
  return String(value)
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n{2,}/)
    .map(renderBlock)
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
.followup { margin: 6px 0; padding: 10px 14px; border-radius: 8px; background: var(--surface-2); font-size: 13.5px; }
.followup .parent { color: var(--muted); font-size: 12px; }
.followup .unknown { margin-top: 6px; color: var(--warn); }
@media (min-width: 1180px) {
  .decision-grid { grid-template-columns: 1fr 1fr; gap: 20px 32px; }
  .decision-grid > div:last-child { grid-column: 1 / -1; }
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

function statusClass(status) {
  if (status === "已证实") return "status-verified";
  if (status === "部分证实") return "status-partial";
  return "status-unverified";
}

function renderEvidenceList(evidence) {
  return evidence
    .map((citation) => `<li><a href="../${escapeHtml(citation.href)}"><code>${escapeHtml(citation.path)}</code></a><span class="lines">${citationLine(citation)}</span></li>`)
    .join("\n");
}

export function renderReportHtmlV2(report, v2) {
  const citationByTitle = new Map(report.matches.map((match) => [match.title, match.evidence]));
  const matchByTitle = new Map(report.matches.map((match) => [match.title, match]));

  const highlights = v2.decision.highlights.map((title) => {
    const data = v2.deliverablesByTitle.get(title);
    return `<li><strong>${escapeHtml(title)}</strong>${data?.pitch ? ` — ${renderInline(data.pitch)}` : ""}</li>`;
  }).join("");
  const avoid = [
    ...v2.avoid.map((item) => `<li>${renderInline(item.text)}</li>`),
    ...report.gaps.map((gap) => `<li>${renderInline(gap)}</li>`),
  ].join("");

  const jdRows = v2.jdItems.map((item) => {
    const refs = item.refs.length
      ? `<span class="ref-list">${item.refs.map((ref) => `<code>${escapeHtml(ref.id)}</code>`).join("")}</span>`
      : "—";
    const must = item.priority === "must";
    return `<tr><td><code>${escapeHtml(item.id)}</code></td><td class="c-req">${renderInline(item.text)}</td><td><span class="pri${must ? "" : " pri-bonus"}">${must ? "必备" : "加分"}</span></td><td><span class="status ${statusClass(item.status)}">${escapeHtml(item.status)}</span></td><td>${refs}</td></tr>`;
  }).join("\n");

  const jdDetails = v2.jdItems.map((item) => {
    const blocks = item.matchTitles.map((title) => {
      const match = matchByTitle.get(title);
      const analysis = match.analysis
        ? `<div class="block"><h3>执行流程</h3>${renderRichText(match.analysis.flow)}</div>
<div class="block"><h3>设计取舍</h3>${renderRichText(match.analysis.tradeoffs)}</div>
<div class="block"><h3>适用边界</h3>${renderRichText(match.analysis.limits)}</div>`
        : "";
      return `<div class="block"><h3>证据来源：${escapeHtml(title)}</h3><ul class="evidence">${renderEvidenceList(match.evidence)}</ul></div>
<div class="block"><h3>项目做法</h3>${renderRichText(match.finding)}</div>${analysis}`;
    }).join("\n");
    return `<article class="card match" id="jd-${escapeHtml(item.id)}">
<div class="match-head"><span class="match-index">${escapeHtml(item.id)}</span><div><span class="badge ${statusClass(item.status)}">${escapeHtml(item.status)}</span><h2>${renderInline(item.text)}</h2></div></div>
<p class="requirement"><span class="label">优先级</span>${item.priority === "must" ? "必备" : "加分"}${item.note ? `　<span class="label">说明</span>${renderInline(item.note)}` : ""}</p>
${blocks || '<div class="block"><h3>证据来源</h3><p class="empty">无命中证据，见待核实事项。</p></div>'}
</article>`;
  }).join("\n");

  const deliverables = v2.decision.highlights.map((title, index) => {
    const data = v2.deliverablesByTitle.get(title);
    if (!data) return "";
    const bullets = (data.resumeBullets ?? []).map((bullet) => {
      const meta = bullet.layer === "user-confirmed" ? "用户确认" : "源码可证";
      const result = bullet.result ? `<br><span class="bullet-meta">量化结果：${renderInline(bullet.result)}</span>` : "";
      const provenance = bullet.provenance.length
        ? `<div class="provenance">${bullet.provenance.map((line) => `<div>${renderInline(line)}</div>`).join("")}</div>`
        : "<br>";
      return `<li>${renderRichText(bullet.text)}${result}${provenance}<span class="bullet-meta">${meta} · ${bullet.kind === "result" ? "成果型" : "行为型"}</span></li>`;
    }).join("");
    const scripts = [1, 3, 5].map((minutes) => {
      const key = `${minutes}min`;
      const refs = data.scriptRefs[key].map(({ id }) => `<code>${escapeHtml(id)}</code>`).join("、");
      return `<details class="script-block"><summary>${minutes} 分钟</summary><div>${renderRichText(data.scripts[key])}</div><div class="script-refs">依据：${refs}</div></details>`;
    }).join("\n");
    const followups = (data.followups ?? []).map((followup) => {
      const parent = data.questions?.[followup.parentIndex]?.question ?? "主问题";
      const unknown = followup.whenUnknown ? `<div class="unknown">不会时：${renderInline(followup.whenUnknown)}</div>` : "";
      return `<div class="followup"><div class="parent">承接：${renderInline(parent)}</div><div>追问：${renderInline(followup.question)}</div><div>答：${renderRichText(followup.answer)}</div>${unknown}</div>`;
    }).join("");
    return `<article class="card deliverable" id="deliverable-${index + 1}">
<h3>${index + 1}. ${escapeHtml(title)}</h3>
${bullets ? `<span class="mini-label">简历 bullet</span><ul class="bullet-list">${bullets}</ul>` : ""}
<span class="mini-label">分时长讲稿</span><div class="script-tabs">
${scripts}
</div>
${followups ? `<span class="mini-label">追问树</span>${followups}` : ""}
<span class="mini-label">证据</span><ul class="evidence">${renderEvidenceList(citationByTitle.get(title) ?? [])}</ul>
</article>`;
  }).join("\n");

  const unverified = v2.jdItems.filter((item) => item.status === "未证实" || item.status === "明确未实现");
  const gapItems = [
    ...report.gaps.map((gap) => `<li>${renderRichText(gap)}</li>`),
    ...unverified.map((item) => `<li>岗位要求 <code>${escapeHtml(item.id)}</code>（${renderInline(item.text)}）：${escapeHtml(item.status)}，面试时如实说明边界，不宣称已实现。</li>`),
  ].join("");
  const notice = v2.jdSource === "role-baseline"
    ? `<p class="baseline-notice">⚠ ${renderInline(v2.jdLabel)}。本分析基于 AI 依据岗位名称生成的通用岗位画像，并非用户提供的真实 JD，建议补充 JD 后复核。</p>`
    : "";
  const tocJd = v2.jdItems.map((item) => `<a href="#jd-${escapeHtml(item.id)}"><span>JD</span>${escapeHtml(item.text)}</a>`).join("\n");

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(report.role)} · 面试作战包</title>
<script>
try {
  const theme = localStorage.getItem("${themeStorageKey}");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {}
</script>
<style>${stylesV2Base}\n${stylesV2}</style>
</head>
<body>
<a class="skip" href="#main">跳到正文</a>
<div class="layout">
<aside class="sidebar">
<p class="brand">project-role-match</p>
<nav aria-label="报告目录">
<a href="#decision"><span>00</span>30 秒决策卡</a>
<a href="#jd-matrix"><span>01</span>岗位要求对照</a>
${tocJd}
<a href="#deliverables"><span>02</span>求职交付物</a>
${gapItems ? '<a href="#gaps"><span>--</span>待核实事项</a>' : ""}
</nav>
<p class="sidebar-note">${report.matches.length} 个亮点<br>${v2.jdItems.length} 条岗位要求</p>
</aside>
<main id="main">
<header class="hero">
<p class="eyebrow">证据化面试作战包</p>
<h1>${escapeHtml(report.role)}</h1>
<p class="hero-sub">决策卡 · 岗位逐条对照 · 可直接使用的简历与讲稿</p>
</header>
<section class="card decision-card" id="decision">
<div class="overview-head"><h2>30 秒决策卡</h2></div>
${notice}
<dl class="decision-grid">
<div><dt>匹配结论</dt><dd>${renderRichText(v2.decision.conclusion)}</dd></div>
<div><dt>主打亮点</dt><dd><ul class="highlight-list">${highlights}</ul></dd></div>
<div><dt>一句话介绍</dt><dd>${renderRichText(v2.decision.pitch)}</dd></div>
<div><dt>适合岗位</dt><dd>${renderRichText(v2.decision.suitableRoles)}</dd></div>
<div><dt>不要讲的点</dt><dd><ul class="highlight-list">${avoid || "<li>无。</li>"}</ul></dd></div>
</dl>
</section>
<section class="card" id="jd-matrix" style="margin-top:24px">
<div class="overview-head"><h2>岗位要求逐条对照</h2><div class="stats"><span><strong>${v2.jdItems.length}</strong>条要求</span></div></div>
<p class="hero-sub">${renderInline(v2.jdLabel)}</p>
<div class="jd-table-wrap"><table class="jd-table">
<colgroup><col class="c-id"><col class="c-req"><col class="c-pri"><col class="c-status"><col class="c-ref"></colgroup>
<thead><tr><th>编号</th><th>要求</th><th>优先级</th><th>匹配度</th><th>证据引用</th></tr></thead>
<tbody>${jdRows}</tbody>
</table></div>
</section>
<h2 class="details-heading">岗位要求下钻（证据分析）</h2>
${jdDetails}
<h2 class="details-heading" id="deliverables">求职交付物</h2>
${deliverables}
${gapItems ? `<section class="gaps" id="gaps"><h2>待核实事项</h2><ul>${gapItems}</ul></section>` : ""}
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
