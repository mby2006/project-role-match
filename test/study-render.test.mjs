import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import test from "node:test";
import { renderExampleWorkspace, goldenExamples } from "./golden-helpers.mjs";
import { renderReportHtmlV2 } from "../project-role-match/bin/report-html.mjs";
import { buildStudyData, validateStudyInput } from "../project-role-match/bin/report-study.mjs";
import { buildV2Data, validateV2Input } from "../project-role-match/bin/report-v2.mjs";
import { readFile, realpath } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const studyExample = { name: "booking-study", project: "booking", input: "booking-study-report.json" };

test("study Markdown puts the four-line guide and all learning sections in order", async (t) => {
  const rendered = await renderExampleWorkspace(studyExample);
  t.after(rendered.cleanup);
  const { markdown } = rendered;
  const headings = [...markdown.matchAll(/^## (.+)$/gm)].map((match) => match[1]);
  assert.deepEqual(headings, [
    "30 秒导读", "值不值得写", "项目档案", "亮点清单", "源码阅读路线", "动手练习", "知识地图",
    "学习计划", "岗位适配", "岗位基准与检查范围", "岗位要求逐条对照", "岗位要求下钻", "待核实与边界",
  ]);
  assert.match(markdown, /\*\*可讲深度\*\*.*C  \n\*\*最佳角度\*\*.*  \n\*\*第一站\*\*.*R1.*  \n\*\*总时长\*\*.*90 分钟/);
  assert.match(markdown, /### 事务与一致性/);
  assert.doesNotMatch(markdown, /五类覆盖|求职交付物|\.drill\.html/);
});

test("HTML study sections are offline and local progress is isolated by filename", async (t) => {
  const rendered = await renderExampleWorkspace(studyExample);
  t.after(rendered.cleanup);
  const { html } = rendered;
  assert.match(html, /\.study-section \{/);
  assert.match(html, /id="study-route"[\s\S]*id="study-exercises"[\s\S]*id="knowledge"[\s\S]*id="study-plan"/);
  assert.doesNotMatch(html, /id="deliverables"|class="kn-coverage"|(?:src|href)="https?:|@import|<link[^>]+rel="stylesheet"/i);
  assert.deepEqual([...html.matchAll(/data-study-progress="([^"]+)"/g)].map((match) => match[1]), ["R1", "R2", "R3", "R4", "EX1", "EX2"]);
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map((match) => match[1]).find((value) => value.includes("data-study-progress"));
  const data = new Map();
  function load(pathname) {
    const box = { checked: false, dataset: { studyProgress: "R1" }, addEventListener(event, handler) { this[event] = handler; } };
    runInNewContext(script, {
      document: { querySelectorAll: () => [box] },
      location: { pathname },
      localStorage: { getItem: (key) => data.get(key), setItem: (key, value) => data.set(key, value) },
    });
    return box;
  }
  const first = load("/tmp/report.html");
  first.checked = true;
  first.change();
  assert.equal(load("/tmp/report.html").checked, true);
  assert.equal(load("/tmp/report-2.html").checked, false);
});

test("study text is escaped in HTML and v2 stays free of study styling", async (t) => {
  const root = await realpath(fileURLToPath(new URL("../examples/booking/", import.meta.url)));
  const input = JSON.parse(await readFile(new URL("../examples/booking-study-report.json", import.meta.url)));
  input.readingRoute[0].title = '<img src="https://example.invalid/">';
  const report = { ...input, revision: "" };
  const v2 = buildV2Data(report, validateV2Input(input, report, { stage: "study", version: 3 }));
  v2.study = buildStudyData(report, await validateStudyInput(input, report, { root, v2 }));
  const html = renderReportHtmlV2(report, v2);
  assert.match(html, /&lt;img src=&quot;https/);
  assert.doesNotMatch(html, /<img src="/);

  const { html: v2Html, cleanup } = await renderExampleWorkspace(goldenExamples.find(({ name }) => name === "booking-interviewpack"));
  t.after(cleanup);
  assert.doesNotMatch(v2Html, /data-study-progress|\.study-section|项目学习包/);
});
