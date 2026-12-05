import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join, sep } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { schemaDefinition, schemaProblem } from "./schema-contract-helpers.mjs";

const cli = fileURLToPath(new URL("../project-role-match/bin/project-role-match.mjs", import.meta.url));
const run = (...args) => promisify(execFile)(process.execPath, [cli, ...args]);
const studyFixture = new URL("../examples/booking-study-report.json", import.meta.url);
const v2Fixture = new URL("../examples/booking-interviewpack-report.json", import.meta.url);

async function setup(t, fixture = studyFixture) {
  const parent = await realpath(tmpdir());
  const temp = await mkdtemp(join(parent, "project-role-match-study-"));
  t.after(() => rm(temp, { recursive: true }));
  const root = join(temp, "project");
  await cp(fileURLToPath(new URL("../examples/booking/", import.meta.url)), root, {
    recursive: true,
    filter: (path) => !path.split(sep).includes(".project-role-match"),
  });
  const path = join(temp, "report.json");
  const writeInput = async (data) => writeFile(path, JSON.stringify(data));
  const input = JSON.parse(await readFile(fixture, "utf8"));
  await writeInput(input);
  return { root, input, writeInput, invoke: (command, ...args) => run(command, "--root", root, "--input", path, ...args) };
}

test("--init study returns the v3 shape and points to its schema", async () => {
  const { stdout } = await run("--init", "--stage", "study");
  const template = JSON.parse(stdout);
  assert.equal(template.schemaVersion, "3");
  assert.match(template.$schema, /#\/\$defs\/study$/);
  const resource = new URL(template.$schema);
  const schema = JSON.parse(await readFile(resource));
  const definition = schemaDefinition(schema, resource.hash);
  assert.equal(schemaProblem(schema, definition, template), null);
  const example = JSON.parse(await readFile(studyFixture));
  assert.equal(schemaProblem(schema, definition, example), null);
  [example.projectProfile.verdict.rubric[0], example.projectProfile.verdict.rubric[1]] =
    [example.projectProfile.verdict.rubric[1], example.projectProfile.verdict.rubric[0]];
  assert.equal(schemaProblem(schema, definition, example), "$.projectProfile.verdict.rubric[0].id does not match const");
  for (const field of ["projectProfile", "readingRoute", "exercises", "studyPlan", "roleFit", "knowledgeMap"]) {
    assert.ok(template[field], field);
  }
});

test("study requires v3 and v3 full requires the learning block", async (t) => {
  const { input, writeInput, invoke } = await setup(t, v2Fixture);
  await assert.rejects(invoke("check", "--stage", "study"), /requires "schemaVersion": "3"/);
  input.schemaVersion = 1;
  await writeInput(input);
  await assert.rejects(invoke("check", "--stage", "study"), /requires "schemaVersion": "3"/);
  input.schemaVersion = 3;
  await writeInput(input);
  await assert.rejects(invoke("check", "--stage", "full"), /projectProfile.*readingRoute.*exercises.*studyPlan/);
  for (const stage of ["card", "brief", "improve"]) {
    const payload = structuredClone(input);
    payload.projectProfile = null;
    payload.readingRoute = false;
    payload.exercises = "bad";
    payload.roleFit = 1;
    payload.knowledgeMap = { invalid: true };
    payload.matches.forEach((match) => { match.ownership = "bad"; });
    if (stage === "improve") {
      payload.jd.items = payload.jd.items.filter(({ level }) => level === "verified");
      payload.gaps = [];
    }
    await writeInput(payload);
    const { stdout } = await invoke("check", "--stage", stage, "--quality", "strict", "--format", "markdown");
    assert.doesNotMatch(stdout, /项目学习包|源码阅读路线/);
  }
});

test("default study uses project naming, three artifacts and a source-verifiable receipt", async (t) => {
  const { root, input, writeInput, invoke } = await setup(t);
  const { stdout } = await invoke("write", "--quality", "strict");
  const result = JSON.parse(stdout);
  assert.match(basename(result.path), /^\d{4}-\d{2}-\d{2}-预约样例-学习包\.md$/);
  assert.equal(result.drillPath, undefined);
  assert.equal(result.inputPath, undefined);
  const receipt = JSON.parse(await readFile(result.receiptPath, "utf8"));
  assert.equal(receipt.stage, "study");
  assert.deepEqual(receipt.study, { tier: "C", modules: 3, flows: 2, readingStops: 4, readingMinutes: 90, exercises: 2, planDays: 3, knowledgeTopics: 6 });
  const verified = JSON.parse((await run("verify", "--root", root, "--receipt", result.receiptPath, "--check-sources")).stdout);
  assert.equal(verified.ok, true);
  assert.ok(verified.sources.checked > 0);
  assert.equal(verified.sources.ok, true);
  const list = (await run("list", "--root", root, "--format", "markdown")).stdout;
  assert.match(list, /档次 \| 阅读站点/);
  assert.match(list, /预约样例 \| study \| C \| 4 \|/);

  for (const project of [undefined, { name: "" }, { stack: ["Node.js"] }]) {
    input.project = project;
    await writeInput(input);
    const fallback = JSON.parse((await invoke("write", "--quality", "strict")).stdout);
    assert.match(basename(fallback.path), /-后端开发-学习包(?:-\d+)?\.md$/);
  }
});

test("v3 full inserts learning sections and retains the interview pack and role filename", async (t) => {
  const { input, writeInput, invoke } = await setup(t);
  const old = JSON.parse(await readFile(v2Fixture, "utf8")).matches[0];
  const match = input.matches[0];
  for (const key of ["scripts", "scriptRefs", "resumeBullets", "followups"]) match[key] = old[key];
  const refs = ["schema.sql:5"];
  match.scriptRefs = { "1min": refs, "3min": refs, "5min": refs };
  input.knowledgeMap[0].questions.push({ question: "请求路径是什么？", answer: "由前缀和路由路径组成。" });
  match.followups = [{ parentIndex: 0, question: "测试替身验证了什么？", answer: "路由回调与参数。", whenUnknown: "说明练习范围。" }];
  match.resumeBullets = [{ text: "用用户和时段的组合唯一约束协调重复预约，并通过冲突更新返回已有编号。", layer: "source", kind: "behavior", evidenceRefs: refs }];
  await writeInput(input);
  const result = JSON.parse((await invoke("write", "--stage", "full", "--quality", "strict")).stdout);
  assert.match(basename(result.path), /-后端开发\.md$/);
  assert.ok(result.drillPath);
  assert.match(await readFile(result.drillPath, "utf8"), /接口与装配/);
  const receipt = JSON.parse(await readFile(result.receiptPath, "utf8"));
  assert.equal(receipt.stage, "full");
  assert.ok(receipt.study);
  assert.ok(receipt.quality.gates.some(({ id }) => id === "practice"));
  const md = await readFile(result.path, "utf8");
  assert.match(md, /## 30 秒决策卡[\s\S]*## 项目档案[\s\S]*## 值不值得写[\s\S]*## 知识地图[\s\S]*## 求职交付物/);
  assert.equal([...md.matchAll(/^## 知识地图$/gm)].length, 1);
});
