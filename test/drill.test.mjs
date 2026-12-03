import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { buildDrill, renderDrillHtml } from "../project-role-match/bin/report-drill.mjs";
import { buildV2Data, validateV2Input } from "../project-role-match/bin/report-v2.mjs";

const example = JSON.parse(readFileSync(
  new URL("../examples/booking-interviewpack-report.json", import.meta.url),
  "utf8",
));

function build() {
  const report = {
    role: example.role,
    basis: example.basis,
    scope: example.scope,
    revision: "",
    matches: example.matches.map((match) => ({
      title: match.title,
      evidence: match.evidence.map(({ path, startLine, layer }) => ({ path, startLine, layer })),
      questions: match.questions,
    })),
    gaps: example.gaps.map((gap) => gap.text ?? gap),
  };
  const v2 = buildV2Data(report, validateV2Input(example, report));
  return { report, v2 };
}

test("drill flattens main questions, the followup tree and knowledge-map questions", () => {
  const { report, v2 } = build();
  const drill = buildDrill(report, v2);
  // 3 道主问题 + 4 条追问（含两层嵌套）+ 5 个主题下的 6 道八股。
  assert.deepEqual(drill.counts, { main: 3, followup: 4, knowledge: 6 });
  assert.equal(drill.items.length, 13);
  assert.equal(new Set(drill.items.map(({ id }) => id)).size, 13);
  assert.deepEqual(drill.items.find(({ kind }) => kind === "main").refs, ["bookings.mjs:2", "bookings.mjs:3"]);
  const knowledge = drill.items.find(({ kind, level }) => kind === "knowledge" && level === "unverified");
  assert.equal(knowledge.status, "未证实");
  // 子追问排在父追问后面，卡片顺序和树一致。
  const followups = drill.items.filter(({ kind }) => kind === "followup");
  assert.deepEqual(followups.map(({ kindLabel }) => kindLabel), ["追问", "追问 L2", "追问 L3", "追问"]);
  assert.ok(followups[1].parent.startsWith("承接：如果唯一约束改成数据库之外的分布式锁"));
});

test("drill page hides answers until asked and keeps self-assessment locally", () => {
  const { report, v2 } = build();
  const html = renderDrillHtml(report, v2, buildDrill(report, v2));
  assert.match(html, /<div class="answer" hidden>/);
  assert.match(html, /data-state="known">会</);
  assert.match(html, /data-state="fuzzy">模糊</);
  assert.match(html, /data-state="unknown">不会</);
  assert.match(html, /localStorage/);
  assert.match(html, /project-role-match-drill:v1/);
  assert.equal([...html.matchAll(/<button class="act" type="button" data-act="toggle"/g)].length, 13);
  // 单文件、零外部请求，和报告一样能离线打开。
  assert.doesNotMatch(html, /https?:\/\//);
});

test("drill page escapes question and answer text", () => {
  const { report, v2 } = build();
  v2.deliverablesByTitle.get("防止重复预约").questions[0].answer = "如果答 <script>alert(1)</script> 就完了";
  const html = renderDrillHtml(report, v2, buildDrill(report, v2));
  assert.doesNotMatch(html, /<script>alert\(1\)<\/script>/);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});
