import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const run = promisify(execFile);
const cli = fileURLToPath(new URL("../project-role-match/bin/project-role-match.mjs", import.meta.url));
const fixture = new URL("../examples/booking-interviewpack-report.json", import.meta.url);
const schema = JSON.parse(await readFile(new URL("../project-role-match/references/report-input.schema.json", import.meta.url), "utf8"));

// Walk every payload branch, including conditional requirements and required children of optional objects.
// Guards such as if/not describe when a rule applies, not additional requirements themselves.
function requiredPaths(node, path = "", paths = new Set()) {
  const propertyPath = (key) => path ? path + "." + key : key;
  for (const key of node.required ?? []) paths.add(propertyPath(key));
  for (const [key, property] of Object.entries(node.properties ?? {})) {
    requiredPaths(property, propertyPath(key), paths);
  }
  if (node.$ref) {
    const match = /^#\/\$defs\/([^/]+)$/.exec(node.$ref);
    assert.ok(match && schema.$defs[match[1]], "Unresolved schema reference " + node.$ref);
    requiredPaths(schema.$defs[match[1]], path, paths);
  }
  if (node.items) requiredPaths(node.items, path + "[]", paths);
  for (const child of [...(node.allOf ?? []), ...(node.anyOf ?? []), ...(node.oneOf ?? []), node.then, node.else]) {
    if (child) requiredPaths(child, path, paths);
  }
  return paths;
}

function htmlText(html) {
  return html.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/g, "")
    .replace(/<(pre|span)\b[^>]*\bhidden>[\s\S]*?<\/\1>/g, "")
    .replace(/<[^>]+>/g, "")
    .replace(/&(amp|lt|gt|quot|#39);/g, (_, key) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" })[key]);
}

test("--init emits stage-specific v2 templates and preserves an existing file", async (t) => {
  const folder = await mkdtemp(join(tmpdir(), "project-role-match-init-"));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const invoke = (...flags) => run(process.execPath, [cli, "--init", ...flags]);
  const stages = ["card", "full", "brief", "improve"];
  const templates = await Promise.all(stages.map(async (stage) => {
    const input = JSON.parse((await invoke("--stage", stage)).stdout);
    const resource = new URL(input.$schema);
    assert.equal(resource.hash, "#/$defs/" + stage);
    assert.equal(JSON.parse(await readFile(resource, "utf8")).$schema, schema.$schema);
    assert.equal(input.schemaVersion, "2");
    return input;
  }));
  const [card, full, brief, improve] = templates;
  assert.equal(JSON.parse((await invoke()).stdout).$schema, card.$schema);
  assert.equal(card.matches[0].scripts, undefined);
  assert.equal(brief.matches[0].followups, undefined);
  assert.deepEqual(Object.keys(full.matches[0].scriptRefs), ["1min", "3min", "5min"]);
  assert.equal(improve.candidate, undefined);
  assert.ok(improve.jd.items[0].remediation.done.length);
  const path = join(folder, "新报告.json");
  await invoke("--stage", "full", "--output", path);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), full);
  await assert.rejects(invoke("--output", path), /EEXIST/);
  assert.deepEqual(JSON.parse(await readFile(path, "utf8")), full);
  await assert.rejects(invoke("--stage", "unknown"), /--init/);
});

test("every required v2 payload field reaches a report branch or has a machine-only purpose", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "project-role-match-contract-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  await cp(new URL("../examples/booking/", import.meta.url), root, {
    recursive: true,
    filter: (source) => !/[\\/]\.project-role-match(?:[\\/]|$)/.test(source),
  });
  const input = JSON.parse(await readFile(fixture, "utf8"));
  const match = input.matches[0];
  const result = match.resumeBullets[1];
  const metric = input.candidate.metrics[0];
  input.candidate.contribution.push({ id: "contrib-upload", text: "已确认的上传材料正文", source: "uploaded-doc" });
  result.evidenceRefs.push("contrib-upload");
  result.result = "可核查的量化结果正文";
  match.requirement = "匹配点专属岗位要求";
  match.finding = "匹配点专属项目做法";
  match.pitch = "决策卡主打亮点专属短句";
  match.scriptRefs["3min"].push(metric.id);
  input.candidate.avoid = [{ text: "独立的不展开范围" }];
  input.jd.items[2].note = "无引用岗位要求的缺口说明";
  const manifest = join(root, "source.json");
  await writeFile(manifest, JSON.stringify(input), "utf8");
  const reportByStage = Object.fromEntries(await Promise.all(["card", "full", "brief", "improve"].map(async (stage) => {
    const { stdout } = await run(process.execPath, [
      cli, "write", "--root", root, "--input", manifest, "--stage", stage, "--quality", "strict", "--include-excerpts",
    ]);
    const written = JSON.parse(stdout);
    const [md, html] = await Promise.all([readFile(written.path, "utf8"), readFile(written.htmlPath, "utf8")]);
    return [stage, { md, html: htmlText(html) }];
  })));
  const proved = new Set();
  const has = (path, expected, stage = "full", format = "md") => {
    assert.ok(reportByStage[stage][format].includes(expected), path + " is missing in " + stage + "/" + format + ": " + expected);
    proved.add(path);
  };
  const fields = (path, object, keys, stage) => {
    for (const key of keys) has(path + "." + key, object[key], stage);
  };
  for (const key of ["role", "basis", "scope"]) has(key, input[key]);
  has("jd.source", input.jd.label + " · 通用岗位画像", "card");
  has("jd.label", input.jd.label);
  fields("jd.items[]", input.jd.items[0], ["id", "text"]);
  has("jd.items[].priority", "必备 | 已证实 |", "card");
  has("jd.items[].level", "必备 | 已证实 |", "card");
  has("jd.items[].evidenceRefs", input.jd.items[0].evidenceRefs.join("、"), "card");
  has("jd.items[].note", input.jd.items[2].note);
  has("candidate.level", "**候选人定位**　校招", "card");
  has("candidate.avoid[].text", input.candidate.avoid[0].text, "card");
  has("candidate.contribution[].id", "contrib-upload");
  has("candidate.contribution[].text", "已确认条目：已确认的上传材料正文（上传文档）");
  has("candidate.contribution[].source", "（上传文档）");
  has("candidate.contribution[].quote", input.candidate.contribution[0].quote);
  has("candidate.metrics[].id", metric.id);
  const metricLine = "量化来源（" + metric.label + "）：" + metric.value + " ｜ 来源：" + metric.source + " ｜ 口径：" + metric.measurement;
  for (const key of ["label", "value", "source", "measurement"]) has("candidate.metrics[]." + key, metricLine);
  has("project.name", input.project.name);
  fields("decision.action", input.decision.action, ["summary", "nextStep"], "card");
  has("decision.action.type", "**行动建议**　现在可以投", "card");
  fields("decision", input.decision, ["conclusion", "pitch", "suitableRoles"], "card");
  has("decision.highlights", "- **" + input.decision.highlights[0] + "**", "card");
  fields("matches[]", match, ["title", "category", "requirement", "finding", "interview"]);
  has("matches[].requirement", match.requirement, "full", "html");
  has("matches[].pitch", match.pitch, "card");
  has("matches[].pitch", match.pitch, "card", "html");
  has("matches[].pitch", match.pitch, "brief");
  fields("matches[].analysis", match.analysis, ["flow", "tradeoffs", "limits"]);
  fields("matches[].questions[]", match.questions[0], ["question", "answer", "whenUnknown"]);
  const citation = match.evidence[0];
  has("matches[].evidence[].path", "[" + citation.path + "](");
  has("matches[].evidence[].startLine", "（第 " + citation.startLine + " 行）");
  has("matches[].evidence[].layer", "· 入口");
  has("matches[].evidence[].excerpt", citation.excerpt.trim());
  for (const key of ["1min", "3min", "5min"]) {
    const script = match.scripts[key];
    has("matches[].scripts." + key, typeof script === "string" ? script : script.opening);
    has("matches[].scriptRefs." + key, "依据：" + match.scriptRefs[key].join("、"));
  }
  fields("matches[].resumeBullets[]", result, ["text", "result"]);
  has("matches[].resumeBullets[].layer", "用户确认；成果型");
  has("matches[].resumeBullets[].kind", "用户确认；成果型");
  has("matches[].resumeBullets[].evidenceRefs", "依据：" + result.evidenceRefs.join("、"));
  has("matches[].resumeBullets[].metricsRefs", metricLine);
  fields("matches[].followups[]", match.followups[0], ["question", "answer"]);
  has("matches[].followups[].parentIndex", "承接：" + match.questions[0].question);
  has("matches[].followups[].parentFollowup", "承接：" + match.followups[0].question);
  has("gaps[].text", input.gaps[0].text);
  for (const [path, plan] of [["jd.items[]", input.jd.items[1].remediation], ["gaps[]", input.gaps[0].remediation]]) {
    for (const [key, raw] of Object.entries(plan)) {
      for (const value of [].concat(raw)) has(path + ".remediation." + key, value, "improve");
    }
  }
  const target = input.targets[0];
  fields("targets[]", target, ["id", "label"]);
  has("targets[].source", "| " + target.label + " | 真实 JD |");
  const targetItem = target.items[0];
  fields("targets[].items[]", targetItem, ["id", "text"]);
  has("targets[].items[].priority", targetItem.text + " · 必备 · 已证实");
  has("targets[].items[].level", targetItem.text + " · 必备 · 已证实");
  has("targets[].items[].evidenceRefs", "依据：" + targetItem.evidenceRefs.join("、"));
  fields("roleFit.roles[]", input.roleFit.roles[0], ["role", "why"]);
  has("roleFit.roles[].fit", input.roleFit.roles[0].role + "**（强）");
  has("roleFit.roles[].evidenceRefs", "依据：" + input.roleFit.roles[0].evidenceRefs.join("、"));
  fields("portfolio.projects[]", input.portfolio.projects[0], ["name", "headline"]);
  const item = input.knowledgeMap[0];
  fields("knowledgeMap[]", item, ["topic", "projectHook"]);
  has("knowledgeMap[].category", "### 索引");
  has("knowledgeMap[].level", "本项目证据**　部分证实");
  has("knowledgeMap[].points", item.points[0]);
  has("knowledgeMap[].evidenceRefs", "**引用**　" + item.evidenceRefs.join("、"));
  has("knowledgeMap[].note", input.knowledgeMap[2].note);
  fields("knowledgeMap[].questions[]", item.questions[0], ["question", "answer"]);

  const required = new Set();
  for (const stage of ["card", "full", "brief", "improve"]) requiredPaths(schema.$defs[stage], "", required);
  const machineOnly = new Set(["schemaVersion"]);
  const uncovered = [...required].filter((path) => !machineOnly.has(path) && !proved.has(path) &&
    ![...proved].some((leaf) => leaf.startsWith(path + ".") || leaf.startsWith(path + "[].")));
  assert.deepEqual(uncovered, [], "Give each required field a rendering assertion or document its machine-only purpose.");
});
