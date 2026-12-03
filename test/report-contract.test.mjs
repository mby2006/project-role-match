import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { validSourcePath } from "../project-role-match/bin/report-paths.mjs";
import { schemaDefinition, schemaProblem } from "./schema-contract-helpers.mjs";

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
    requiredPaths(schemaDefinition(schema, node.$ref), path, paths);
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
    const document = JSON.parse(await readFile(resource, "utf8"));
    assert.deepEqual(document, schema);
    const definition = schemaDefinition(document, resource.hash);
    assert.equal(schemaProblem(document, definition, input), null, `${stage} template must match its schema definition`);
    const incomplete = structuredClone(input);
    if (stage === "improve") delete incomplete.jd.items[0].remediation;
    else delete incomplete.decision;
    assert.equal(schemaProblem(document, definition, incomplete),
      stage === "improve" ? "$.jd.items[0].remediation is required" : "$.decision is required");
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

test("schema and CLI agree on the limits for knowledge points and portfolio projects", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "project-role-match-limits-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const sourceRoot = fileURLToPath(new URL("../examples/booking/", import.meta.url));
  const input = JSON.parse(await readFile(fixture, "utf8"));
  const manifest = join(root, "candidate.json");
  const verify = async (draft, field, count, valid) => {
    const problem = schemaProblem(schema, schema.$defs.full, draft);
    await writeFile(manifest, JSON.stringify(draft));
    const check = run(process.execPath, [cli, "check", "--root", sourceRoot, "--input", manifest, "--quality", "strict"]);
    if (valid) {
      assert.equal(problem, null, `${field} should allow ${count} items`);
      assert.equal(JSON.parse((await check).stdout).ok, true);
    } else {
      assert.equal(problem, `$.${field} has an invalid item count`);
      await assert.rejects(check, (error) => error.stderr.includes(field));
    }
  };
  for (const count of [0, 1, 8, 9]) {
    const points = structuredClone(input);
    points.knowledgeMap[0].points = Array.from({ length: count }, (_, index) => `指标要点 ${index + 1}`);
    await verify(points, "knowledgeMap[0].points", count, count > 0 && count <= 8);

    const portfolio = structuredClone(input);
    portfolio.portfolio.projects = Array.from({ length: count }, (_, index) => ({
      name: `样例 ${index + 1}`,
      headline: "源码核对样例",
    }));
    await verify(portfolio, "portfolio.projects", count, count > 0 && count <= 8);
  }
});

test("schema and CLI accept the same source path segment shapes", async (t) => {
  const paths = [
    [true, ["bookings.mjs", "src/约束.sql", ".github/workflows/test.yml", "dir/.gitignore", "a..b/match.js"]],
    [false, ["", "/root.js", "src//file.js", "src/file.js/", "src/./file.js", "src/../file.js",
      ".git/config", "src/.GiT/config", "src/.PROJECT-ROLE-MATCH/report.md", "src\\file.js", "C:/demo.js", "bad\nfile.js"]],
  ];
  for (const [valid, candidates] of paths) {
    for (const path of candidates) {
      assert.equal(schemaProblem(schema, schema.$defs.file, path) === null, valid, JSON.stringify(path));
      assert.equal(validSourcePath(path), valid, JSON.stringify(path));
    }
  }

  const root = await mkdtemp(join(tmpdir(), "project-role-match-path-contract-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const manifest = join(root, "report.json");
  const input = JSON.parse(await readFile(fixture, "utf8"));
  const sourceRoot = fileURLToPath(new URL("../examples/booking/", import.meta.url));
  const check = async () => {
    await writeFile(manifest, JSON.stringify(input));
    return run(process.execPath, [cli, "check", "--root", sourceRoot, "--input", manifest]);
  };
  input.jd.items[1].remediation.files[0] = "docs/.GIT/plan.md";
  assert.match(schemaProblem(schema, schema.$defs.full, input), /remediation\.files\[0\] does not match pattern/);
  await assert.rejects(check(), /jd\.items\[1\]\.remediation\.files\[0\] must be a project-relative file path/);

  input.jd.items[1].remediation.files[0] = "docs/future-plan.md";
  input.matches[0].evidence[0].path = "src/future-source.mjs";
  assert.equal(schemaProblem(schema, schema.$defs.full, input), null);
  await assert.rejects(check(), /Source file does not exist: src\/future-source\.mjs/);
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
  const scriptText = { "1min": "短档专属讲稿", "3min": "中档专属讲稿", "5min": "长档专属讲稿" };
  match.scripts["1min"] = `${scriptText["1min"]}。${match.scripts["1min"]}`;
  match.scripts["3min"] = `${scriptText["3min"]}。${match.scripts["3min"]}`;
  match.scripts["5min"].opening = `${scriptText["5min"]}。${match.scripts["5min"].opening}`;
  match.scriptRefs = {
    "1min": ["bookings.mjs:3"],
    "3min": ["contrib-upload", metric.id],
    "5min": ["server.mjs:8", "schema.sql:5"],
  };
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
    return [stage, { md, html: htmlText(html), rawHtml: html }];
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
  const full = reportByStage.full;
  const scriptSection = full.md.match(/^#### 分时长讲稿\n([\s\S]*?)(?=^#### )/m)?.[1];
  assert.ok(scriptSection);
  const markdownBlocks = [...scriptSection.matchAll(/^\*\*([135]) 分钟\*\*[^\n]*\n([\s\S]*?)(?=^\*\*[135] 分钟\*\*|(?![\s\S]))/gm)];
  const htmlBlocks = [...full.rawHtml.matchAll(/<details class="script-block"><summary>([135]) 分钟 ([\s\S]*?)<\/details>/g)];
  for (const [blocks, isHtml] of [[markdownBlocks, false], [htmlBlocks, true]]) {
    assert.deepEqual(blocks.map(([, minutes]) => minutes), ["1", "3", "5"]);
    for (const [, minutes, raw] of blocks) {
      const key = `${minutes}min`;
      const body = isHtml ? htmlText(raw) : raw;
      assert.ok(body.includes(scriptText[key]), `${key} body must be rendered in its own block`);
      const refs = isHtml ? raw.match(/<div class="script-refs">([\s\S]*?)<\/div>/)?.[1] : body.match(/^依据：.*$/m)?.[0];
      assert.equal(htmlText(refs ?? ""), `依据：${match.scriptRefs[key].join("、")}`, `${key} references must belong to its own block`);
      proved.add(`matches[].scripts.${key}`);
      proved.add(`matches[].scriptRefs.${key}`);
    }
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
