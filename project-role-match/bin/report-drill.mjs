// 交互式练习页（drill）：把主问题、追问树、知识地图里的问题摊平成卡片，
// 先遮答案自己讲一遍，再点「会 / 模糊 / 不会」自评，进度存在浏览器 localStorage。
// 页面单文件、零外部请求，和报告一样支持深浅色。

import { orderFollowups } from "./report-followups.mjs";
import { evidenceId } from "./report-evidence.mjs";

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

function renderParagraphs(value) {
  return String(value)
    .replace(/\r\n?/g, "\n")
    .trim()
    .split(/\n{2,}/)
    .map((block) => `<p>${block.split("\n").map(renderInline).join("<br>")}</p>`)
    .join("\n");
}

const drillStorageKey = "project-role-match-drill:v1";

// 只取前两条证据：练习页用来提醒「这条答案的依据在哪」，不需要把引用列全。
function topRefs(refs) {
  return (refs ?? []).slice(0, 2).map((ref) => typeof ref === "string" ? ref : (ref.id ?? evidenceId(ref)));
}

export function buildDrill(report, v2) {
  const items = [];
  for (const title of v2.decision.highlights) {
    const match = report.matches.find((item) => item.title === title);
    const data = v2.deliverablesByTitle.get(title);
    (match?.questions ?? []).forEach((entry, index) => {
      items.push({
        id: `m|${title}|${index}`,
        kind: "main",
        kindLabel: "主问题",
        group: title,
        label: `Q${index + 1}`,
        question: entry.question,
        answer: entry.answer,
        whenUnknown: entry.whenUnknown ?? "",
        parent: "",
        refs: topRefs(match?.evidence),
      });
    });
    (orderFollowups(data?.followups ?? [])).forEach((followup) => {
      const depth = followup.depth ?? 1;
      const parent = depth > 1
        ? followup.parentQuestion
        : (data.questions?.[followup.parentIndex]?.question ?? "");
      items.push({
        id: `f|${title}|${followup.index}`,
        kind: "followup",
        kindLabel: depth > 1 ? `追问 L${depth}` : "追问",
        group: title,
        label: `追问${followup.index + 1}`,
        question: followup.question,
        answer: followup.answer,
        whenUnknown: followup.whenUnknown ?? "",
        parent: parent ? `承接：${parent}` : "",
        refs: [],
      });
    });
  }
  for (const topic of v2.knowledgeMap ?? []) {
    topic.questions.forEach((entry, index) => {
      items.push({
        id: `k|${topic.topic}|${index}`,
        kind: "knowledge",
        kindLabel: topic.categoryLabel,
        level: topic.level,
        status: topic.status,
        group: topic.topic,
        label: `八股 ${index + 1}`,
        question: entry.question,
        answer: entry.answer,
        whenUnknown: entry.whenUnknown ?? "",
        parent: `项目落点：${topic.projectHook}`,
        refs: topRefs(topic.refs),
      });
    });
  }
  const counts = { main: 0, followup: 0, knowledge: 0 };
  for (const item of items) counts[item.kind] += 1;
  return { items, counts };
}

const drillStyles = `
*, *::before, *::after { box-sizing: border-box; }
:root {
  color-scheme: light;
  --bg: #f6f6f3; --surface: #ffffff; --surface-2: #f1f2ee;
  --text: #1d2126; --muted: #626b76; --border: #e1e3df; --border-strong: #cfd3cc;
  --accent: #0f766e; --accent-soft: #d9efec; --code-bg: #eceee9;
  --warn: #b45309; --warn-soft: #fdf3e3; --ok: #15803d; --ok-soft: #ddf3e4;
  --mono: ui-monospace, SFMono-Regular, "Cascadia Code", Consolas, monospace;
}
:root[data-theme="dark"] {
  color-scheme: dark;
  --bg: #121516; --surface: #191d1f; --surface-2: #202527;
  --text: #e7e9e7; --muted: #9aa4a2; --border: #2b3234; --border-strong: #3a4244;
  --accent: #5eead4; --accent-soft: #123a36; --code-bg: #242b2d;
  --warn: #fbbf24; --warn-soft: #2a2316; --ok: #4ade80; --ok-soft: #14301f;
}
@media (prefers-color-scheme: dark) {
  :root:not([data-theme="light"]) {
    color-scheme: dark;
    --bg: #121516; --surface: #191d1f; --surface-2: #202527;
    --text: #e7e9e7; --muted: #9aa4a2; --border: #2b3234; --border-strong: #3a4244;
    --accent: #5eead4; --accent-soft: #123a36; --code-bg: #242b2d;
    --warn: #fbbf24; --warn-soft: #2a2316; --ok: #4ade80; --ok-soft: #14301f;
  }
}
body {
  margin: 0; background: var(--bg); color: var(--text);
  font-family: ui-sans-serif, -apple-system, BlinkMacSystemFont, "Segoe UI", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif;
  font-size: 16px; line-height: 1.7; -webkit-font-smoothing: antialiased;
}
.wrap { max-width: 860px; margin: 0 auto; padding: 36px 20px 80px; }
header.top h1 { margin: 0; font-size: 24px; letter-spacing: -.01em; }
.sub { margin: 6px 0 0; color: var(--muted); font-size: 13px; }
.tip { margin: 14px 0 0; padding: 12px 14px; border-radius: 10px; background: var(--accent-soft); color: var(--text); font-size: 13.5px; }
.bar { margin: 22px 0 0; }
.bar-top { display: flex; flex-wrap: wrap; align-items: baseline; justify-content: space-between; gap: 8px; }
.counts { display: flex; flex-wrap: wrap; gap: 12px; font-size: 13px; color: var(--muted); }
.counts b { color: var(--text); font-size: 15px; margin-right: 2px; }
.progress { margin: 8px 0 0; height: 8px; border-radius: 999px; background: var(--code-bg); overflow: hidden; }
.progress > i { display: block; height: 100%; width: 0; background: var(--accent); transition: width .2s ease; }
.toolbar { display: flex; flex-wrap: wrap; gap: 8px; margin: 18px 0 0; }
.chip {
  padding: 4px 12px; border: 1px solid var(--border-strong); border-radius: 999px;
  background: var(--surface); color: var(--muted); font: inherit; font-size: 12.5px; cursor: pointer;
}
.chip[aria-pressed="true"] { border-color: var(--accent); background: var(--accent-soft); color: var(--accent); }
.reset { margin-left: auto; }
.reset:hover { border-color: var(--warn); color: var(--warn); }
.notice { margin: 12px 0 0; padding: 10px 12px; border-radius: 8px; background: var(--warn-soft); color: var(--warn); font-size: 12.5px; }
.cards { display: grid; gap: 14px; margin: 20px 0 0; }
.card {
  padding: 16px 18px; border: 1px solid var(--border); border-radius: 14px;
  background: var(--surface); scroll-margin: 20px 0;
}
.card[data-state="known"] { border-color: var(--ok); }
.card[data-state="fuzzy"] { border-color: var(--warn); }
.card[data-state="unknown"] { border-color: var(--border-strong); }
.card-head { display: flex; flex-wrap: wrap; align-items: baseline; gap: 8px; }
.badge { padding: 1px 9px; border-radius: 999px; background: var(--accent-soft); color: var(--accent); font-size: 11.5px; font-weight: 600; }
.badge.followup { background: var(--warn-soft); color: var(--warn); }
.group { color: var(--muted); font-size: 12px; }
.q { margin: 10px 0 0; font-size: 16.5px; font-weight: 600; line-height: 1.6; }
.parent { margin: 6px 0 0; color: var(--muted); font-size: 12.5px; }
.answer { margin: 12px 0 0; padding: 12px 14px; border-radius: 10px; background: var(--surface-2); font-size: 14px; }
.answer[hidden] { display: none; }
.answer p { margin: 0 0 8px; }
.answer p:last-child { margin-bottom: 0; }
.answer .when { margin-top: 8px; color: var(--warn); font-size: 13px; }
.answer .refs { margin-top: 8px; color: var(--muted); font-size: 12px; }
code { font-family: var(--mono); font-size: .9em; background: var(--code-bg); padding: .1em .35em; border-radius: 4px; }
.actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; margin: 12px 0 0; }
button.act {
  padding: 5px 14px; border: 1px solid var(--border-strong); border-radius: 999px;
  background: var(--surface); color: var(--text); font: inherit; font-size: 13px; cursor: pointer;
}
button.act:hover { border-color: var(--accent); color: var(--accent); }
.self { display: flex; gap: 6px; margin-left: auto; }
.self button[aria-pressed="true"][data-state="known"] { background: var(--ok-soft); border-color: var(--ok); color: var(--ok); }
.self button[aria-pressed="true"][data-state="fuzzy"] { background: var(--warn-soft); border-color: var(--warn); color: var(--warn); }
.self button[aria-pressed="true"][data-state="unknown"] { background: var(--code-bg); border-color: var(--border-strong); color: var(--text); }
.empty { margin: 24px 0 0; color: var(--muted); }
footer.foot { margin: 36px 0 0; padding-top: 14px; border-top: 1px solid var(--border); color: var(--muted); font-size: 12px; }
@media (max-width: 560px) { .self { margin-left: 0; } }
@media print {
  body { background: #fff; }
  .answer[hidden] { display: block; }
  .toolbar, .bar, .actions { display: none; }
}
`;

function renderCard(item) {
  const cls = item.kind === "followup" ? "badge followup" : "badge";
  const evidenceStatus = item.level === "unverified" ? `通用八股 · ${item.status}` : item.status;
  const status = evidenceStatus ? `<span class="group evidence-status">${escapeHtml(evidenceStatus)}</span>` : "";
  const parent = item.parent ? `<p class="parent">${renderInline(item.parent)}</p>` : "";
  const anonymous = item.whenUnknown ? `<div class="when">不会时：${renderInline(item.whenUnknown)}</div>` : "";
  const refs = item.refs.length
    ? `<div class="refs">依据：${item.refs.map((ref) => `<code>${escapeHtml(ref)}</code>`).join("、")}</div>`
    : "";
  return `<article class="card" data-id="${escapeHtml(item.id)}" data-kind="${item.kind}" data-state="">
<div class="card-head"><span class="${cls}">${escapeHtml(item.kindLabel)}</span><span class="group">${escapeHtml(item.group)}</span><span class="group">${escapeHtml(item.label)}</span>${status}</div>
<p class="q">${renderInline(item.question)}</p>
${parent}
<div class="answer" hidden>${renderParagraphs(item.answer)}${anonymous}${refs}</div>
<div class="actions">
<button class="act" type="button" data-act="toggle">显示答案</button>
<span class="self">
<button class="act" type="button" data-state="known">会</button>
<button class="act" type="button" data-state="fuzzy">模糊</button>
<button class="act" type="button" data-state="unknown">不会</button>
</span>
</div>
</article>`;
}

export function renderDrillHtml(report, v2, drill) {
  const project = v2.project;
  const subtitle = [project?.name, project?.role, report.role].filter(Boolean).map(escapeHtml).join(" · ");
  const cards = drill.items.map(renderCard).join("\n");
  const total = drill.items.length;
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<title>${escapeHtml(report.role)} · 面试练习</title>
<script>
try {
  const theme = localStorage.getItem("project-role-match-theme");
  if (theme === "light" || theme === "dark") document.documentElement.dataset.theme = theme;
} catch {}
</script>
<style>${drillStyles}</style>
</head>
<body>
<main class="wrap">
<header class="top">
<h1>面试练习 · ${escapeHtml(report.role)}</h1>
<p class="sub">${subtitle || "主问题 · 追问 · 八股"}</p>
<p class="tip">先自己完整讲一遍，再点「显示答案」对照；讲完立刻自评「会 / 模糊 / 不会」，下次只练没过的。自评存在本机浏览器，换电脑或清缓存会丢。</p>
</header>
<div class="bar">
<div class="bar-top">
<div class="counts" id="drill-counts"></div>
<span class="sub" id="drill-remain"></span>
</div>
<div class="progress"><i id="drill-progress"></i></div>
</div>
<div class="toolbar" role="group" aria-label="筛选">
<button class="chip" type="button" data-filter="state" data-value="all" aria-pressed="true">全部</button>
<button class="chip" type="button" data-filter="state" data-value="todo" aria-pressed="false">未练</button>
<button class="chip" type="button" data-filter="state" data-value="fuzzy" aria-pressed="false">模糊</button>
<button class="chip" type="button" data-filter="state" data-value="unknown" aria-pressed="false">不会</button>
<button class="chip" type="button" data-filter="state" data-value="known" aria-pressed="false">已会</button>
<button class="chip" type="button" data-filter="kind" data-value="main" aria-pressed="false">主问题</button>
<button class="chip" type="button" data-filter="kind" data-value="followup" aria-pressed="false">追问</button>
<button class="chip" type="button" data-filter="kind" data-value="knowledge" aria-pressed="false">八股</button>
<button class="chip reset" type="button" id="drill-reset">重置进度</button>
</div>
<p class="notice" id="drill-notice" hidden>当前浏览器不允许本地存储，自评只在本次打开有效（关掉就没了）。</p>
<div class="cards" id="drill-cards">
${cards}
</div>
<p class="empty" id="drill-empty" hidden>没有符合筛选条件的题目。</p>
<footer class="foot">共 ${total} 道题 · 由 project-role-match 生成 · 与报告同目录</footer>
</main>
<script>
(() => {
  const KEY = "${drillStorageKey}";
  const cards = Array.from(document.querySelectorAll("#drill-cards .card"));
  const counts = document.getElementById("drill-counts");
  const remain = document.getElementById("drill-remain");
  const progress = document.getElementById("drill-progress");
  const empty = document.getElementById("drill-empty");
  const notice = document.getElementById("drill-notice");
  const filters = { state: "all", kind: "all" };
  let store = {};
  let storageOk = true;
  try {
    store = JSON.parse(localStorage.getItem(KEY) || "{}") || {};
    localStorage.setItem(KEY, JSON.stringify(store));
  } catch {
    storageOk = false;
    notice.hidden = false;
  }

  const save = () => {
    if (!storageOk) return;
    try { localStorage.setItem(KEY, JSON.stringify(store)); } catch { storageOk = false; notice.hidden = false; }
  };

  const stateOf = (card) => store[card.dataset.id] || "";
  const setState = (card, value) => {
    if (value) store[card.dataset.id] = value; else delete store[card.dataset.id];
    card.dataset.state = value;
    card.querySelectorAll(".self button").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.state === value));
    });
    save();
    render();
  };

  const matches = (card) => {
    const state = stateOf(card);
    const byState = filters.state === "all"
      ? true
      : filters.state === "todo" ? !state : state === filters.state;
    const byKind = filters.kind === "all" || card.dataset.kind === filters.kind;
    return byState && byKind;
  };

  const render = () => {
    let known = 0, fuzzy = 0, unknown = 0, todo = 0, visible = 0;
    cards.forEach((card) => {
      const state = stateOf(card);
      if (state === "known") known += 1;
      else if (state === "fuzzy") fuzzy += 1;
      else if (state === "unknown") unknown += 1;
      else todo += 1;
      const show = matches(card);
      card.hidden = !show;
      if (show) visible += 1;
    });
    counts.innerHTML = "<span><b>" + known + "</b>会</span><span><b>" + fuzzy + "</b>模糊</span><span><b>" + unknown + "</b>不会</span><span><b>" + todo + "</b>未练</span>";
    const done = cards.length - todo;
    progress.style.width = (cards.length ? Math.round((done / cards.length) * 100) : 0) + "%";
    remain.textContent = "已练 " + done + " / " + cards.length + " · 当前显示 " + visible + " 题";
    empty.hidden = visible !== 0;
  };

  document.getElementById("drill-cards").addEventListener("click", (event) => {
    const button = event.target.closest("button");
    if (!button) return;
    const card = button.closest(".card");
    if (!card) return;
    if (button.dataset.act === "toggle") {
      const answer = card.querySelector(".answer");
      answer.hidden = !answer.hidden;
      button.textContent = answer.hidden ? "显示答案" : "收起答案";
      return;
    }
    const value = button.dataset.state;
    setState(card, stateOf(card) === value ? "" : value);
  });

  document.querySelectorAll(".toolbar [data-filter]").forEach((chip) => {
    chip.addEventListener("click", () => {
      const group = chip.dataset.filter;
      const value = chip.dataset.value;
      // 同一组内单选：再点一次回到 all，避免筛选状态卡死。
      filters[group] = filters[group] === value ? "all" : value;
      document.querySelectorAll('.toolbar [data-filter="' + group + '"]').forEach((item) => {
        item.setAttribute("aria-pressed", String(item.dataset.value === filters[group]));
      });
      render();
    });
  });

  document.getElementById("drill-reset").addEventListener("click", () => {
    if (!window.confirm("清空所有自评记录？此操作不可撤销。")) return;
    store = {};
    save();
    cards.forEach((card) => {
      card.dataset.state = "";
      card.querySelectorAll(".self button").forEach((button) => button.setAttribute("aria-pressed", "false"));
      const answer = card.querySelector(".answer");
      answer.hidden = true;
      card.querySelector('[data-act="toggle"]').textContent = "显示答案";
    });
    render();
  });

  // 打开时把上次的自评贴回卡片，再用「未练」筛出真正要练的。
  cards.forEach((card) => {
    const state = stateOf(card);
    card.dataset.state = state;
    card.querySelectorAll(".self button").forEach((button) => {
      button.setAttribute("aria-pressed", String(button.dataset.state === state));
    });
  });
  render();
})();
</script>
</body>
</html>
`;
}
