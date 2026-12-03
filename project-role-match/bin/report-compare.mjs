// 两次报告对比：读两份回执（receipt），比较必备项覆盖、亮点与证据量的变化。
// 只比较「记录下来的结论」，不重新读源码——回执就是那一刻的报告快照，
// 想验证源码是否还对得上，用 verify --check-sources。

const levelRank = { "not-implemented": 0, unverified: 1, partial: 2, verified: 3 };
const levelLabels = {
  verified: "已证实",
  partial: "部分证实",
  unverified: "未证实",
  "not-implemented": "明确未实现",
};

function emptyBucket() {
  return { total: 0, verified: 0, partial: 0, unverified: 0, "not-implemented": 0 };
}

function bucketOf(items) {
  const bucket = emptyBucket();
  for (const { level } of items) {
    if (bucket[level] === undefined) continue;
    bucket.total += 1;
    bucket[level] += 1;
  }
  return bucket;
}

const evidenced = (bucket) => bucket.verified + bucket.partial;

const coverageChange = (before, after) =>
  `${evidenced(before)}/${before.total} → ${evidenced(after)}/${after.total}`;

function requireSnapshot(receipt, label) {
  if (!receipt || typeof receipt !== "object") {
    throw new Error(`${label} is not a receipt object.`);
  }
  if (receipt.schema !== "project-role-match.receipt/1") {
    throw new Error(`${label} has an unsupported receipt schema: ${JSON.stringify(receipt.schema)}`);
  }
  // 老回执没有 jd 明细，只能比质量门禁，比不了逐条变化；直接说清楚，别给出半截结论。
  if (!Array.isArray(receipt.jd?.items)) {
    throw new Error(`${label} carries no jd.items; regenerate the report with the current version before comparing.`);
  }
}

function readCount(summary, key, label) {
  const value = summary?.[key];
  if (value === undefined) return 0;
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new Error(`${label} summary.${key} must be a non-negative safe integer.`);
  }
  return value;
}

function optionalText(value) {
  return typeof value === "string" ? value.trim() : "";
}

function snapshot(receipt, label) {
  requireSnapshot(receipt, label);
  const seen = new Set();
  const items = receipt.jd.items.map((item, index) => {
    const { id, text, priority, level } = item ?? {};
    const field = `${label} jd.items[${index}]`;
    if (!optionalText(id) || !optionalText(text) || (priority !== "must" && priority !== "plus") ||
        typeof level !== "string" || !Object.hasOwn(levelRank, level)) {
      throw new Error(`${field} must include a valid id, requirement text, priority and level.`);
    }
    if (seen.has(id)) throw new Error(`${field}.id duplicates ${JSON.stringify(id)}.`);
    seen.add(id);
    return { id, text, priority, level };
  });
  return {
    role: optionalText(receipt.role),
    revision: receipt.revision ?? "",
    project: receipt.project ?? null,
    jdSource: optionalText(receipt.jd.source),
    jdLabel: optionalText(receipt.jd.label),
    items,
    must: bucketOf(items.filter((item) => item.priority === "must")),
    plus: bucketOf(items.filter((item) => item.priority === "plus")),
    highlights: Array.isArray(receipt.highlights) ? receipt.highlights.filter((title) => typeof title === "string") : [],
    citations: readCount(receipt.summary, "citations", label),
    matches: readCount(receipt.summary, "matches", label),
    warnings: Array.isArray(receipt.quality?.warnings) ? receipt.quality.warnings.length : 0,
  };
}

function describeChange(beforeLevel, afterLevel) {
  if (beforeLevel === undefined) return { kind: "added", label: "新增" };
  if (afterLevel === undefined) return { kind: "removed", label: "移除" };
  if (beforeLevel === afterLevel) return { kind: "same", label: "不变" };
  const delta = (levelRank[afterLevel] ?? 0) - (levelRank[beforeLevel] ?? 0);
  if (delta > 0) return { kind: "upgraded", label: delta > 1 ? "明显提升" : "提升" };
  return { kind: "downgraded", label: delta < -1 ? "明显下降" : "下降" };
}

function identityText(value) {
  return value.normalize("NFC").trim().replace(/\s+/gu, " ");
}

function sharesJdIdentity(before, after) {
  const label = identityText(before.jdLabel);
  if (!label || label !== identityText(after.jdLabel) || before.jdSource !== after.jdSource) return false;
  const role = identityText(before.role);
  const afterRole = identityText(after.role);
  if (before.jdSource === "user-provided") return !role || !afterRole || role === afterRole;
  return before.jdSource === "role-baseline" && Boolean(role) && role === afterRole;
}

function compareItem(oldItem, newItem) {
  const { id, text, priority } = newItem ?? oldItem;
  return {
    id,
    text,
    priority,
    before: oldItem?.level,
    after: newItem?.level,
    beforeLabel: oldItem ? levelLabels[oldItem.level] : "—",
    afterLabel: newItem ? levelLabels[newItem.level] : "—",
    ...describeChange(oldItem?.level, newItem?.level),
  };
}

export function buildComparison(beforeReceipt, afterReceipt) {
  const before = snapshot(beforeReceipt, "before receipt");
  const after = snapshot(afterReceipt, "after receipt");
  const sameJd = sharesJdIdentity(before, after);
  const remainingAfter = new Map(after.items.map((item) => [item.id, item]));
  const changes = before.items.map((oldItem) => {
    const newItem = remainingAfter.get(oldItem.id);
    if (!sameJd || !newItem || identityText(oldItem.text) !== identityText(newItem.text)) {
      return compareItem(oldItem);
    }
    remainingAfter.delete(oldItem.id);
    return compareItem(oldItem, newItem);
  });
  for (const item of remainingAfter.values()) changes.push(compareItem(undefined, item));

  const highlightsAdded = after.highlights.filter((title) => !before.highlights.includes(title));
  const highlightsRemoved = before.highlights.filter((title) => !after.highlights.includes(title));
  const mustImproved = changes.filter((change) => change.priority === "must" && change.kind === "upgraded");
  const mustRegressed = changes.filter((change) => change.priority === "must" && change.kind === "downgraded");
  const remaining = after.items.filter((item) => item.level === "unverified" || item.level === "not-implemented");

  const mustBefore = `${evidenced(before.must)}/${before.must.total || "—"}`;
  const mustAfter = `${evidenced(after.must)}/${after.must.total || "—"}`;
  const headlineParts = [`必备项有证据 ${mustBefore} → ${mustAfter}`];
  if (mustImproved.length) headlineParts.push(`${mustImproved.length} 条必备项升级`);
  if (before.must.unverified + before.must["not-implemented"] > after.must.unverified + after.must["not-implemented"]) {
    headlineParts.push(`必备缺口 ${before.must.unverified + before.must["not-implemented"]} → ${after.must.unverified + after.must["not-implemented"]}`);
  }
  if (highlightsAdded.length) headlineParts.push(`新增亮点 ${highlightsAdded.length} 个`);

  return {
    before,
    after,
    changes,
    mustChanges: changes.filter((change) => change.priority === "must"),
    plusChanges: changes.filter((change) => change.priority === "plus"),
    highlightsAdded,
    highlightsRemoved,
    mustImproved,
    mustRegressed,
    remaining,
    evidenceDelta: after.citations - before.citations,
    headline: headlineParts.join("；"),
  };
}

const changeMark = { upgraded: "↑", added: "+", downgraded: "↓", removed: "−", same: "=" };

function reportLabel(snapshot) {
  return snapshot.jdLabel || snapshot.role || "—";
}

function markdownText(value) {
  return value.replace(/[&<>]/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[char])
    .replace(/[\\\x60*_[\]~|!]/g, "\\$&").replace(/\s+/gu, " ");
}

function changeRows(changes) {
  return changes.map((change) => `| ${markdownText(change.id)} | ${markdownText(change.text)} | ${change.beforeLabel} | ${change.afterLabel} | ${changeMark[change.kind]} ${change.label} |`);
}

export function renderCompareMarkdown(comparison) {
  const { before, after } = comparison;
  const mustRows = changeRows(comparison.mustChanges);
  const plusRows = changeRows(comparison.plusChanges);
  return [
    `# 两次报告对比 · ${markdownText(after.role || before.role)}`,
    `**上次**　${markdownText(reportLabel(before))}\n**这次**　${markdownText(reportLabel(after))}`,
    "## 结论",
    comparison.headline,
    [
      `- 必备项有证据：${coverageChange(before.must, after.must)}`,
      `- 加分项有证据：${coverageChange(before.plus, after.plus)}`,
      `- 必备项缺口：${before.must.unverified + before.must["not-implemented"]} → ${after.must.unverified + after.must["not-implemented"]}`,
      `- 证据引用：${before.citations} → ${after.citations}（${comparison.evidenceDelta >= 0 ? "+" : ""}${comparison.evidenceDelta}）`,
      `- 主打亮点：${before.highlights.length} → ${after.highlights.length}`,
      ...(comparison.highlightsAdded.length ? [`- 新增亮点：${comparison.highlightsAdded.map(markdownText).join("、")}`] : []),
      ...(comparison.highlightsRemoved.length ? [`- 已移除亮点：${comparison.highlightsRemoved.map(markdownText).join("、")}`] : []),
    ].join("\n"),
    ...(mustRows.length
      ? [`## 必备项变化`, ["| 编号 | 要求 | 上次 | 这次 | 变化 |", "| --- | --- | --- | --- | --- |", ...mustRows].join("\n")]
      : []),
    ...(plusRows.length
      ? [`## 加分项变化`, ["| 编号 | 要求 | 上次 | 这次 | 变化 |", "| --- | --- | --- | --- | --- |", ...plusRows].join("\n")]
      : []),
    ...(comparison.mustRegressed.length
      ? ["## 需要回头看的降级", comparison.mustRegressed.map((change) => `- ${markdownText(change.id)} ${markdownText(change.text)}：${change.beforeLabel} → ${change.afterLabel}`).join("\n")]
      : []),
    ...(comparison.remaining.length
      ? ["## 这次仍未解决", comparison.remaining.map((item) => `- **${markdownText(item.id)}　${markdownText(item.text)}**：${levelLabels[item.level]}`).join("\n")]
      : ["## 这次仍未解决", "无。所有必备项都有证据。"].slice(0, 2)),
    "> 对比读取的是两份回执记录下的结论，不重新核对源码；源码变化请对各自回执跑 `verify --check-sources`。",
  ].join("\n\n") + "\n";
}

const stylesCompare = `
*, *::before, *::after { box-sizing: border-box; }
:root {
  color-scheme: light;
  --bg: #f6f6f3; --surface: #fff; --surface-2: #f1f2ee; --text: #1d2126; --muted: #626b76;
  --border: #e1e3df; --border-strong: #cfd3cc; --accent: #0f766e; --accent-soft: #d9efec;
  --warn: #b45309; --warn-soft: #fdf3e3; --up: #15803d; --down: #b91c1c;
  --mono: ui-monospace, SFMono-Regular, Consolas, monospace;
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #121516; --surface: #191d1f; --surface-2: #202527; --text: #e7e9e7; --muted: #9aa4a2;
  --border: #2b3234; --border-strong: #3a4244; --accent: #5eead4; --accent-soft: #123a36;
  --warn: #fbbf24; --warn-soft: #2a2316; --up: #4ade80; --down: #f87171;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #121516; --surface: #191d1f; --surface-2: #202527; --text: #e7e9e7; --muted: #9aa4a2;
    --border: #2b3234; --border-strong: #3a4244; --accent: #5eead4; --accent-soft: #123a36;
    --warn: #fbbf24; --warn-soft: #2a2316; --up: #4ade80; --down: #f87171;
  }
}
body { margin: 0; background: var(--bg); color: var(--text); font-family: ui-sans-serif, -apple-system, "Segoe UI", "Noto Sans SC", "Microsoft YaHei", sans-serif; line-height: 1.7; }
.wrap { max-width: 1040px; margin: 0 auto; padding: 40px 24px 72px; }
h1 { margin: 0; font-size: 26px; letter-spacing: -.01em; }
.meta { margin: 8px 0 0; color: var(--muted); font-size: 13px; }
.headline { margin: 18px 0 0; padding: 14px 16px; border-left: 4px solid var(--accent); border-radius: 10px; background: var(--accent-soft); font-size: 15px; font-weight: 600; }
.stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; margin: 18px 0 0; }
.stat { padding: 12px 14px; border: 1px solid var(--border); border-radius: 10px; background: var(--surface); }
.stat dt { color: var(--muted); font-size: 11px; letter-spacing: .08em; }
.stat dd { margin: 4px 0 0; font-size: 15px; }
.stat .delta { margin-left: 6px; font-size: 12.5px; }
.up { color: var(--up); }
.down { color: var(--down); }
h2 { margin: 32px 0 10px; font-size: 15px; color: var(--muted); letter-spacing: .06em; }
table { width: 100%; border-collapse: collapse; font-size: 13.5px; background: var(--surface); border: 1px solid var(--border); border-radius: 10px; overflow: hidden; }
th, td { padding: 10px 12px; border-bottom: 1px solid var(--border); text-align: left; vertical-align: top; }
th { background: var(--surface-2); color: var(--muted); font-size: 11px; letter-spacing: .06em; }
tr:last-child td { border-bottom: 0; }
td.id { font-family: var(--mono); font-size: 12px; white-space: nowrap; }
td.mark { white-space: nowrap; font-weight: 600; }
tr[data-kind="upgraded"] td.mark, tr[data-kind="added"] td.mark { color: var(--up); }
tr[data-kind="downgraded"] td.mark { color: var(--down); }
ul.plain { margin: 0; padding-left: 1.2em; }
.tip { margin: 28px 0 0; padding-top: 12px; border-top: 1px solid var(--border); color: var(--muted); font-size: 12px; }
`;

function statCard(label, value, delta) {
  const detail = delta ? ` <span class="delta ${escapeHtml(delta.className)}">${escapeHtml(delta.text)}</span>` : "";
  return `<div class="stat"><dt>${escapeHtml(label)}</dt><dd>${escapeHtml(value)}${detail}</dd></div>`;
}

function tableHtml(changes) {
  if (!changes.length) return "";
  return `<table><thead><tr><th>编号</th><th>要求</th><th>上次</th><th>这次</th><th>变化</th></tr></thead><tbody>
${changes.map((change) => `<tr data-kind="${change.kind}"><td class="id">${escapeHtml(change.id)}</td><td>${escapeHtml(change.text)}</td><td>${escapeHtml(change.beforeLabel)}</td><td>${escapeHtml(change.afterLabel)}</td><td class="mark">${changeMark[change.kind]} ${escapeHtml(change.label)}</td></tr>`).join("\n")}
</tbody></table>`;
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function renderCompareHtml(comparison) {
  const { before, after } = comparison;
  const citationDelta = comparison.evidenceDelta;
  const gapBefore = before.must.unverified + before.must["not-implemented"];
  const gapAfter = after.must.unverified + after.must["not-implemented"];
  const gapDelta = gapBefore - gapAfter;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>两次报告对比 · ${escapeHtml(after.role || before.role)}</title>
<script>
try {
  const theme = localStorage.getItem("project-role-match-theme");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {}
</script>
<style>${stylesCompare}</style>
</head>
<body>
<main class="wrap">
<h1>两次报告对比 · ${escapeHtml(after.role || before.role)}</h1>
<p class="meta">上次 ${escapeHtml(reportLabel(before))}　→　这次 ${escapeHtml(reportLabel(after))}</p>
<p class="headline">${escapeHtml(comparison.headline)}</p>
<dl class="stats">
${statCard("必备项有证据", coverageChange(before.must, after.must))}
${statCard("加分项有证据", coverageChange(before.plus, after.plus))}
${statCard("必备项缺口", `${gapBefore} → ${gapAfter}`, gapDelta !== 0 ? { text: `${gapDelta > 0 ? "−" : "+"}${Math.abs(gapDelta)}`, className: gapDelta > 0 ? "up" : "down" } : null)}
${statCard("证据引用", `${before.citations} → ${after.citations}`, citationDelta !== 0 ? { text: `${citationDelta > 0 ? "+" : ""}${citationDelta}`, className: citationDelta > 0 ? "up" : "down" } : null)}
${statCard("主打亮点", `${before.highlights.length} → ${after.highlights.length}`)}
</dl>
${comparison.mustChanges.length ? `<h2>必备项变化</h2>${tableHtml(comparison.mustChanges)}` : ""}
${comparison.plusChanges.length ? `<h2>加分项变化</h2>${tableHtml(comparison.plusChanges)}` : ""}
${comparison.highlightsAdded.length || comparison.highlightsRemoved.length
    ? `<h2>亮点变化</h2><ul class="plain">
${comparison.highlightsAdded.map((title) => `<li class="up">新增：${escapeHtml(title)}</li>`).join("\n")}
${comparison.highlightsRemoved.map((title) => `<li class="down">移除：${escapeHtml(title)}</li>`).join("\n")}
</ul>`
    : ""}
${comparison.remaining.length
    ? `<h2>这次仍未解决</h2><ul class="plain">${comparison.remaining.map((item) => `<li><b>${escapeHtml(item.id)}　${escapeHtml(item.text)}</b>：${escapeHtml(levelLabels[item.level])}</li>`).join("")}</ul>`
    : "<h2>这次仍未解决</h2><p>无。所有必备项都有证据。</p>"}
<p class="tip">对比读取的是两份回执记录下的结论，不重新核对源码；源码变化请对各自回执跑 verify --check-sources。</p>
</main>
</body>
</html>
`;
}
