import { realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";
import { evidenceId } from "./report-evidence.mjs";
import { readSourceLines, validSourcePath } from "./report-paths.mjs";

export const rubricCriteria = {
  "core-mechanism": "非 CRUD 核心机制",
  "failure-handling": "失败分支与补偿",
  tests: "关键分支自动化测试",
  measurable: "可复跑的评测与指标",
  structure: "分层与模块边界",
  operability: "可运维性",
  docs: "设计与使用文档",
  "real-data": "真实规模数据或场景",
};

const levels = ["L0", "L1", "L2", "L3", "L4"];

export function studyError(field, fix) {
  const error = new Error(`schemaVersion 3 input error: ${field} ${fix}`);
  error.code = "V3_INPUT";
  error.field = field;
  throw error;
}

export const studyLength = (value) => [...value].length;

function object(value, field) {
  if (!value || typeof value !== "object" || Array.isArray(value)) studyError(field, "请填写一个对象。");
  return value;
}

export function studyText(value, field, { min = 1, max = Infinity, singleLine = true } = {}) {
  if (typeof value !== "string" || !value.trim() || (singleLine && /[\r\n\u2028\u2029]/u.test(value.trim()))) {
    studyError(field, `请填写非空${singleLine ? "单行" : ""}文字。`);
  }
  const text = value.trim();
  if (studyLength(text) < min || studyLength(text) > max) {
    studyError(field, `请填写${Number.isFinite(max) ? ` ${min}–${max} ` : `至少 ${min} `}个 Unicode 字符。`);
  }
  return text;
}

function array(value, field, min = 0, max = Infinity) {
  if (!Array.isArray(value) || value.length < min || value.length > max) {
    studyError(field, `请填写${Number.isFinite(max) ? ` ${min}–${max} ` : `至少 ${min} `}项的数组。`);
  }
  return value;
}

function list(value, field, min, max) {
  return array(value, field, min, max).map((item, i) => studyText(item, `${field}[${i}]`));
}

function number(value, field, min, max, integer = true) {
  if (!Number.isFinite(value) || (integer && !Number.isSafeInteger(value)) || value < min || value > max) {
    studyError(field, `请填写 ${min}–${max} 范围内的${integer ? "整数" : "数值"}。`);
  }
  return value;
}

function positiveHours(value, field) {
  if (!Number.isFinite(value) || value <= 0) studyError(field, "请填写大于 0 的有限小时数。");
  return value;
}

function boolean(value, field) {
  if (typeof value !== "boolean") studyError(field, "请填写 true 或 false。");
  return value;
}

function uniqueId(value, field, prefix, seen) {
  const id = studyText(value, field);
  if (!new RegExp(`^${prefix}[1-9]\\d*$`).test(id) || seen.has(id)) {
    studyError(field, `请填写唯一的 ${prefix} 编号，例如 ${prefix}1。`);
  }
  seen.add(id);
  return id;
}

function references(value, field, allowed, min, max) {
  return list(value, field, min, max).map((id, index) => {
    if (!allowed.has(id)) studyError(`${field}[${index}]`, `找不到 ${JSON.stringify(id)}，请改用已声明的引用。`);
    return id;
  });
}

export function computeProjectTier(rubric) {
  const count = rubric.filter(({ met }) => met === true).length;
  if (count >= 6) return "A";
  if (count >= 4) return "B";
  return count >= 2 ? "C" : "D";
}

function validateMatchStudy(input, report, decision) {
  const matchesByTitle = new Map();
  for (const [index, match] of report.matches.entries()) {
    const field = `matches[${index}]`;
    const highlight = decision.highlights.includes(match.title);
    const raw = input.matches[index];
    const analysis = match.analysis;
    if (highlight && !analysis) studyError(`${field}.analysis`, "请填写亮点分析及其替代方案和失败模式。");
    const normalized = analysis ? { ...analysis } : null;
    if (highlight || analysis?.alternatives !== undefined) {
      normalized.alternatives = studyText(analysis.alternatives, `${field}.analysis.alternatives`, { singleLine: false });
    }
    if (highlight || analysis?.failureModes !== undefined) {
      normalized.failureModes = list(analysis.failureModes, `${field}.analysis.failureModes`, 1, 4);
    }
    let ownership;
    if (highlight || raw.ownership !== undefined) {
      const item = object(raw.ownership, `${field}.ownership`);
      for (const key of ["current", "target"]) {
        if (!levels.includes(item[key])) studyError(`${field}.ownership.${key}`, "请填写 L0、L1、L2、L3 或 L4。");
      }
      if (item.target < item.current) studyError(`${field}.ownership.target`, "请设为不低于 current 的层级。");
      ownership = {
        current: item.current, target: item.target,
        claimable: studyText(item.claimable, `${field}.ownership.claimable`),
        blockedBy: list(item.blockedBy ?? [], `${field}.ownership.blockedBy`),
      };
    }
    matchesByTitle.set(match.title, { analysis: normalized, ownership, index });
  }
  return matchesByTitle;
}

function validateExerciseDependencies(exercises, routeIds) {
  const indexes = new Map(exercises.map(({ id }, index) => [id, index]));
  const visited = new Set();
  const visiting = new Set();
  function visit(id) {
    if (visited.has(id)) return;
    visiting.add(id);
    const index = indexes.get(id);
    for (const [i, dependency] of exercises[index].dependsOn.entries()) {
      const field = `exercises[${index}].dependsOn[${i}]`;
      if (routeIds.has(dependency)) continue;
      if (!indexes.has(dependency)) studyError(field, `找不到 ${dependency}，请引用已有的站点或练习。`);
      if (visiting.has(dependency)) studyError(field, `${dependency} 形成依赖环，请删除自指或循环依赖。`);
      visit(dependency);
    }
    visiting.delete(id);
    visited.add(id);
  }
  for (const id of indexes.keys()) visit(id);
}

export async function validateStudyInput(input, report, { root, sources = new Map(), v2 } = {}) {
  const evidenceIds = new Set(report.matches.flatMap(({ evidence }) => evidence.map(evidenceId)));
  const titles = new Set(report.matches.map(({ title }) => title));
  const directories = new Map();
  const sourceTexts = new Map();
  const pathText = (value, field) => {
    const path = studyText(value, field);
    if (!validSourcePath(path)) studyError(field, "请填写安全的项目相对路径，使用 / 分隔。");
    return path;
  };
  async function source(path, field) {
    if (!sourceTexts.has(path)) {
      sourceTexts.set(path, (async () => {
        const lines = sources.get(path) ?? (await readSourceLines(root, path)).lines;
        if (!lines) studyError(field, `无法读取 ${path}，请填写项目内已存在的普通文件。`);
        sources.set(path, lines);
        return lines.join("\n");
      })());
    }
    return sourceTexts.get(path);
  }

  async function existingPath(value, field, allowDirectory) {
    const path = pathText(value, field);
    if (!allowDirectory) {
      await source(path, field);
      return path;
    }
    if (!directories.has(path)) {
      const resolved = await realpath(join(root, path)).catch(() => "");
      const rel = resolved ? relative(root, resolved) : "";
      const info = rel && !isAbsolute(rel) && validSourcePath(rel.split(sep).join("/"))
        ? await stat(resolved).catch(() => null) : null;
      directories.set(path, Boolean(info && (info.isFile() || info.isDirectory())));
    }
    if (!directories.get(path)) studyError(field, `找不到项目内的 ${path}，请填写已存在的文件或目录。`);
    return path;
  }
  async function paths(values, field, min, max, allowDirectory = false) {
    return Promise.all(array(values, field, min, max).map(
      (value, i) => existingPath(value, `${field}[${i}]`, allowDirectory),
    ));
  }
  async function location(value, field) {
    if (value === undefined) return "";
    const match = /^(.*):([1-9]\d*)$/u.exec(studyText(value, field));
    if (!match) studyError(field, "请用 path:startLine 格式填写源码位置。");
    const path = pathText(match[1], field);
    await source(path, field);
    const lines = sources.get(path);
    const last = lines.length - Number(lines.at(-1) === "");
    number(Number(match[2]), field, 1, last);
    return value.trim();
  }

  const field = "projectProfile";
  const raw = object(input.projectProfile, field);
  const summary = studyText(raw.summary, `${field}.summary`, { max: 600 });
  const kind = studyText(raw.kind, `${field}.kind`);
  const stack = [...new Set(list(raw.stack, `${field}.stack`, 1, 12))];
  const moduleIds = new Set();
  const rawModules = array(raw.modules, `${field}.modules`, 0, 12);
  const modules = await Promise.all(rawModules.map(async (module, index) => {
    const f = `${field}.modules[${index}]`;
    object(module, f);
    return {
      id: uniqueId(module.id, `${f}.id`, "M", moduleIds),
      name: studyText(module.name, `${f}.name`),
      paths: await paths(module.paths, `${f}.paths`, 1, 8, true),
      responsibility: studyText(module.responsibility, `${f}.responsibility`),
      entry: await location(module.entry, `${f}.entry`),
      core: boolean(module.core, `${f}.core`),
      readOrder: number(module.readOrder, `${f}.readOrder`, 1, rawModules.length),
    };
  }));
  const sortedModules = [...modules].sort((a, b) => a.readOrder - b.readOrder);
  sortedModules.forEach((module, index) => {
    if (module.readOrder !== index + 1) studyError(`${field}.modules[${modules.indexOf(module)}].readOrder`, "请保证模块阅读序号连续且唯一。");
  });
  const flowIds = new Set();
  const flows = await Promise.all(array(raw.flows, `${field}.flows`, 0, 5).map(async (flow, index) => {
    const f = `${field}.flows[${index}]`;
    object(flow, f);
    return {
      id: uniqueId(flow.id, `${f}.id`, "F", flowIds),
      name: studyText(flow.name, `${f}.name`),
      steps: await Promise.all(array(flow.steps, `${f}.steps`, 0, 10).map(async (step, i) => {
        const sf = `${f}.steps[${i}]`;
        object(step, sf);
        return { text: studyText(step.text, `${sf}.text`), ref: await location(step.ref, `${sf}.ref`) };
      })),
      observable: studyText(flow.observable, `${f}.observable`),
      breaksIf: list(flow.breaksIf, `${f}.breaksIf`, 1, 4),
    };
  }));
  const ignore = await Promise.all(array(raw.ignore, `${field}.ignore`, 0, 6).map(async (item, i) => {
    const f = `${field}.ignore[${i}]`;
    const reason = studyText(item?.reason, `${f}.reason`);
    if (reason === "略") studyError(`${f}.reason`, "请说明这部分为什么可以跳过。");
    return { paths: await paths(item.paths, `${f}.paths`, 1, Infinity, true), reason };
  }));
  const shortfalls = array(raw.shortfalls, `${field}.shortfalls`, 0, 5).map((item, i) => ({
    text: studyText(item?.text, `${field}.shortfalls[${i}].text`),
    impact: studyText(item?.impact, `${field}.shortfalls[${i}].impact`),
  }));
  const vf = `${field}.verdict`;
  const verdict = object(raw.verdict, vf);
  const rubric = array(verdict.rubric, `${vf}.rubric`, 8, 8).map((item, i) => {
    const f = `${vf}.rubric[${i}]`;
    const id = Object.keys(rubricCriteria)[i];
    if (item?.id !== id) studyError(`${f}.id`, `请按固定顺序填入 ${id}。`);
    const met = boolean(item.met, `${f}.met`);
    return {
      id, met, evidenceRefs: references(item.evidenceRefs ?? [], `${f}.evidenceRefs`, evidenceIds, met ? 1 : 0),
      note: met && (item.note === undefined || item.note === "") ? "" : studyText(item.note, `${f}.note`),
    };
  });
  const tier = computeProjectTier(rubric);
  if (verdict.tier !== tier) studyError(`${vf}.tier`, `rubric 计算结果为 ${tier}，请使用 ${tier} 或据证据修正 met。`);
  const projectProfile = {
    summary, kind, stack, modules: sortedModules, flows, ignore, shortfalls,
    verdict: {
      rubric, tier, why: studyText(verdict.why, `${vf}.why`, { singleLine: false }),
      bestAngle: studyText(verdict.bestAngle, `${vf}.bestAngle`, { min: 12 }),
      weakestAngle: studyText(verdict.weakestAngle, `${vf}.weakestAngle`, { min: 12 }),
    },
  };

  const routeIds = new Set();
  const readingRoute = await Promise.all(array(input.readingRoute, "readingRoute").map(async (item, index) => {
    const f = `readingRoute[${index}]`;
    object(item, f);
    const id = uniqueId(item.id, `${f}.id`, "R", routeIds);
    if (item.order !== index + 1) studyError(`${f}.order`, `请按连续阅读顺序填写 ${index + 1}。`);
    const files = await paths(item.files, `${f}.files`, 1, 6);
    const texts = await Promise.all(files.map((path) => sourceTexts.get(path)));
    const symbols = list(item.symbols, `${f}.symbols`, 1, 8);
    for (const [i, symbol] of symbols.entries()) {
      if (!texts.some((text) => text.includes(symbol))) {
        studyError(`${f}.symbols[${i}]`, `${JSON.stringify(symbol)} 在 ${files.join("、")} 中找不到，请核对原文或更正 files。`);
      }
    }
    return {
      id, order: item.order, files, symbols,
      title: studyText(item.title, `${f}.title`),
      goal: studyText(item.goal, `${f}.goal`),
      lookFor: list(item.lookFor, `${f}.lookFor`, 1, 5),
      checkpoint: list(item.checkpoint, `${f}.checkpoint`, 1, 3),
      minutes: number(item.minutes, `${f}.minutes`, 5, 180),
      highlightRefs: references(item.highlightRefs, `${f}.highlightRefs`, titles),
      evidenceRefs: references(item.evidenceRefs ?? [], `${f}.evidenceRefs`, evidenceIds),
    };
  }));
  const exerciseIds = new Set();
  const exercises = await Promise.all(array(input.exercises, "exercises").map(async (item, index) => {
    const f = `exercises[${index}]`;
    object(item, f);
    const id = uniqueId(item.id, `${f}.id`, "EX", exerciseIds);
    if (!levels.slice(1).includes(item.level)) studyError(`${f}.level`, "请填写 L1、L2、L3 或 L4。");
    return {
      id, level: item.level,
      title: studyText(item.title, `${f}.title`),
      linkedHighlights: references(item.linkedHighlights, `${f}.linkedHighlights`, titles, 1, 3),
      dependsOn: list(item.dependsOn, `${f}.dependsOn`),
      steps: list(item.steps, `${f}.steps`, 2, 8),
      files: await paths(item.files ?? [], `${f}.files`, 0, Infinity),
      commands: list(item.commands, `${f}.commands`, 1, 6),
      acceptance: list(item.acceptance, `${f}.acceptance`, 1, 5),
      deliverable: pathText(item.deliverable, `${f}.deliverable`),
      minutes: number(item.minutes, `${f}.minutes`, 15, 480),
      risk: item.risk === undefined ? "" : studyText(item.risk, `${f}.risk`),
    };
  }));
  validateExerciseDependencies(exercises, routeIds);

  const plan = object(input.studyPlan, "studyPlan");
  const totalDays = number(plan.totalDays, "studyPlan.totalDays", 3, 14);
  const hoursPerDay = positiveHours(plan.hoursPerDay, "studyPlan.hoursPerDay");
  const itemIds = new Set([...routeIds, ...exerciseIds]);
  const days = array(plan.days, "studyPlan.days", totalDays, totalDays).map((item, index) => {
    const f = `studyPlan.days[${index}]`;
    if (item?.day !== index + 1) studyError(`${f}.day`, `请按连续日期填写 ${index + 1}。`);
    return {
      day: item.day,
      theme: studyText(item.theme, `${f}.theme`),
      items: references(item.items, `${f}.items`, itemIds, 1),
      deliverable: studyText(item.deliverable, `${f}.deliverable`),
      hours: positiveHours(item.hours, `${f}.hours`),
    };
  });
  const milestones = array(plan.milestones, "studyPlan.milestones", 1, 3).map((item, i) => {
    const f = `studyPlan.milestones[${i}]`;
    const at = studyText(item?.at, `${f}.at`);
    const day = /^day ([1-9]\d*)$/u.exec(at);
    if (!day || Number(day[1]) > totalDays) studyError(`${f}.at`, `请填写计划内的日期，例如 day ${totalDays}。`);
    return { at, canNow: studyText(item.canNow, `${f}.canNow`) };
  });
  const matchesByTitle = validateMatchStudy(input, report, v2.decision);
  if ((v2.roleFit?.roles.length ?? 0) < 2) studyError("roleFit.roles", "请填写最合适和次合适的至少两个方向。");
  array(input.knowledgeMap, "knowledgeMap");
  const knowledgeMap = v2.knowledgeMap.map((item, i) => ({
    ...item, readThis: references(input.knowledgeMap[i].readThis ?? [], `knowledgeMap[${i}].readThis`, routeIds),
  }));
  return {
    projectProfile, readingRoute, exercises, studyPlan: { totalDays, hoursPerDay, days, milestones },
    highlights: v2.decision.highlights, matchesByTitle, knowledgeMap,
  };
}

export function buildStudyData(report, validated) {
  return {
    ...validated,
    knowledgeMap: validated.knowledgeMap.map((item) => ({ ...item, categoryLabel: item.track })),
  };
}

export function studyStats(study) {
  return {
    tier: study.projectProfile.verdict.tier,
    modules: study.projectProfile.modules.length,
    flows: study.projectProfile.flows.length,
    readingStops: study.readingRoute.length,
    readingMinutes: study.readingRoute.reduce((total, item) => total + item.minutes, 0),
    exercises: study.exercises.length,
    planDays: study.studyPlan.totalDays,
    knowledgeTopics: study.knowledgeMap.length,
  };
}

export function studyCoverageChecks(study) {
  const { projectProfile, readingRoute, exercises, studyPlan, highlights, matchesByTitle } = study;
  const stats = studyStats(study);
  const checks = [];
  const check = (passes, message) => checks.push({ passes, message });
  check(stats.modules >= 3, "projectProfile.modules 至少填写 3 个模块。");
  check(stats.flows >= 2, "projectProfile.flows 至少填写 2 条主线。");
  projectProfile.flows.forEach(({ steps }, i) => check(steps.length >= 3, `projectProfile.flows[${i}].steps 至少填写 3 步。`));
  check(projectProfile.ignore.length >= 1, "projectProfile.ignore 至少写明 1 项可跳过内容与理由。");
  check(projectProfile.shortfalls.length >= 1, "projectProfile.shortfalls 至少写明 1 项短板与影响。");
  const minimumStops = Math.max(4, Math.min(20, stats.modules, highlights.length * 2));
  check(stats.readingStops >= minimumStops, `readingRoute 至少填写 ${minimumStops} 个站点。`);
  check(stats.readingMinutes >= 90, "readingRoute[].minutes 合计至少 90 分钟，请补充站点或调整读码预算。");
  check(exercises.length >= Math.max(2, highlights.length), `exercises 至少填写 ${Math.max(2, highlights.length)} 条练习。`);
  check(exercises.some(({ level }) => level === "L1"), "exercises 请安排至少一条 L1 跑通练习。");
  check(exercises.some(({ level }) => level >= "L2"), "exercises 请安排至少一条 L2 或以上的练习。");
  for (const [i, title] of highlights.entries()) {
    const { ownership, index } = matchesByTitle.get(title);
    const linked = exercises.filter(({ linkedHighlights }) => linkedHighlights.includes(title));
    check(readingRoute.some(({ highlightRefs }) => highlightRefs.includes(title)),
      `decision.highlights[${i}]「${title}」未被阅读站点覆盖，请加入 readingRoute[].highlightRefs。`);
    check(linked.length > 0,
      `decision.highlights[${i}]「${title}」未被练习覆盖，请加入 exercises[].linkedHighlights。`);
    check(linked.some(({ level }) => level >= ownership.target),
      `matches[${index}].ownership.target 为 ${ownership.target}，请补一项关联此亮点且达到目标层级的练习。`);
  }
  check(stats.planDays >= 3 && stats.planDays <= 14, "studyPlan.totalDays 请填写 3–14 天。");
  const scheduled = new Set(studyPlan.days.flatMap(({ items }) => items));
  for (const { id } of [...readingRoute, ...exercises]) {
    check(scheduled.has(id), `studyPlan.days[].items 漏排 ${id}，请加入至少一天。`);
  }
  const relativeHours = studyPlan.days.reduce((ratio, day) => ratio + day.hours / studyPlan.hoursPerDay, 0);
  const deviation = Math.abs(relativeHours / studyPlan.totalDays - 1);
  check(deviation <= 0.3 + Number.EPSILON,
    "studyPlan.days[].hours 合计与计划总工时偏差超过 30%，请调整每日工时或 hoursPerDay。");
  return checks;
}
