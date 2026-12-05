import { studyText } from "./report-study.mjs";
import {
  buildEvidenceIndex, collectBulletProvenance, EvidenceRefError, resolveEvidenceRefs,
} from "./report-evidence.mjs";
import { buildResume } from "./report-resume.mjs";
import { validSourcePath } from "./report-paths.mjs";

const v2Levels = new Set(["verified", "partial", "unverified", "not-implemented"]);
const v2StatusByLevel = {
  verified: "已证实",
  partial: "部分证实",
  unverified: "未证实",
  "not-implemented": "明确未实现",
};
const v2Priorities = new Set(["must", "plus"]);
const v2CandidateLevels = new Set(["campus", "experienced", "unknown"]);
const candidateLevelLabels = { campus: "校招", experienced: "社招", unknown: "未说明" };
const v2ActionTypes = new Set(["apply", "improve", "switch"]);
const actionTypeLabels = { apply: "现在可以投", improve: "先补再投", switch: "建议换方向" };
const v2Layers = new Set(["source", "user-confirmed", "gap"]);
const v2Kinds = new Set(["result", "behavior"]);
// 岗位适配度只分三档：强（可直接主推）/ 中（能投但要补）/ 弱（别当主攻方向）。
const v2FitLevels = new Set(["strong", "medium", "weak"]);
const fitLevelLabels = { strong: "强", medium: "中", weak: "弱" };
// 八股/知识地图的固定分类：前五个是技术面必问的核心主题，缺一个就要在 gaps 里说明。
const v2KnowledgeCategories = new Set([
  "index", "transaction", "lock", "cache", "mq", "concurrency", "api", "other",
]);
const knowledgeCategoryLabels = {
  index: "索引", transaction: "事务隔离", lock: "锁", cache: "缓存",
  mq: "MQ", concurrency: "并发", api: "接口", other: "其他",
};
const coreKnowledgeCategories = ["index", "transaction", "lock", "cache", "mq"];
// 追问树最多三层：主问题 → 第一层追问 → 第二层追问 → 第三层追问。
const maximumFollowupDepth = 3;
// 证据层级：入口（路由/导出/CLI）、实现（关键分支与数据读写）、接入（启动注册/迁移/配置）、运行（测试/基准/部署记录）。
const v2EvidenceLayers = new Set(["entry", "implementation", "integration", "runtime"]);
const implementationLayer = "implementation";
const wiringLayers = ["integration", "runtime"];
const scriptKeys = ["1min", "3min", "5min"];
// 5 分钟讲稿可按段落组织，便于逐段练；其余两档仍是整段字符串。
const scriptSegmentKeys = ["opening", "implementation", "tradeoffs", "limits", "verification"];
// 贡献表述的判定不能只认「我设计」：参与、优化、完成、维护、协助同样是第一人称主张。
const contributionModifiers = String.raw`\s*(?:(?:主要|曾经|曾|独立|亲自|共同|全程|具体|实际|主动|先后|也)\s*)*`;
const firstPersonClaim = new RegExp(String.raw`(?:我们?|本人|咱们|团队)(?:\s*在[^，。；\n]{1,20}?(?:中|里|期间))?${contributionModifiers}(?:参与|参加|设计|做|实现|编写|写|负责|开发|主导|牵头|搭建|优化|完成|维护|协助|帮助|推动|推进|重构|改造|部署|上线|测试|排查|定位|修复|拆分|迁移|接入|封装|抽象|选型|决定|提出|落地|交付|评审|管理|带领|带队|规划|统筹|担任|承担)`);
const bulletResponsibility = new RegExp(String.raw`(?:^|[。；;\n])${contributionModifiers}(?:负责|担任|承担|主导|牵头|参与|带领|带队|编写|设计|开发|独立完成)`);

const numberTokens = /[0-9]+(?:[.,][0-9]+)*|[零〇一二两兩三四五六七八九十百千万萬亿億]+(?:点[零〇一二三四五六七八九]+)?/gu;
const countUnits = /\s*[条次行人台万千]/y;
const magnitudeUnits = /\s*(?:%|成(?!功|本|为|败|长|绩|果|员|效|不变)|倍|毫秒|(?:qps|tps|rps|ms|[kmg]b|k)(?![a-z]))/iy;
const measuredCountUnits = /\s*[条次行人台个]/y;
const durationUnits = /\s*(?:秒|分钟|小时)(?!\s*(?:讲稿|自我介绍|回答|口述|演练))/y;
const rateSuffix = /\s*(?:[条次行人台个]\s*)?\/\s*(?:日|天|小时|分钟|秒|[sdh]\b)/iy;
const ratePrefix = /(?:\b(?:qps|tps|rps)|百分之)$/i;
// 结构计数需要指标主语或速率，带单位的耗时变化可以独立识别。
const measurementSubject = /耗时|延迟|用时|响应时间|执行时间|吞吐量|请求(?:数|量|次数)|重复预约(?:数|次数|率)|错误(?:数|次数|率)|失败(?:数|次数|率)|并发(?:数|量|人数|连接数)|内存占用|数据量/;
const measurementChange = "增加|提升|提高|增长|缩短|降低|下降|减少|降|达|增";
const measurementEnding = "(?:了|至|到|为)?$";
const measurementPrefix = new RegExp(String.raw`(?:每秒|每分钟|每小时|每天|每日|${measurementSubject.source})\s*(?:${measurementChange}|从|由)?${measurementEnding}`);
const durationChangePrefix = new RegExp(String.raw`(?:${measurementChange})\s*${measurementEnding}`);

function hasQuantifiedClaim(text) {
  const normalized = text.normalize("NFKC");
  for (const { 0: number, index } of normalized.matchAll(numberTokens)) {
    const end = index + number.length;
    magnitudeUnits.lastIndex = end;
    if (magnitudeUnits.test(normalized)) return true;
    countUnits.lastIndex = end;
    if (/^[0-9]/.test(number) && countUnits.test(normalized)) return true;
    rateSuffix.lastIndex = end;
    if (rateSuffix.test(normalized)) return true;

    // Look behind each complete token once, using bounded context for rate and result labels.
    let preceding = index;
    while (preceding > 0 && /\s/.test(normalized[preceding - 1])) preceding -= 1;
    if (normalized[preceding - 1] === ":") {
      preceding -= 1;
      while (preceding > 0 && /\s/.test(normalized[preceding - 1])) preceding -= 1;
    }
    const prefix = normalized.slice(Math.max(0, preceding - 16), preceding);
    if (ratePrefix.test(prefix)) return true;
    const hasMeasurementPrefix = measurementPrefix.test(prefix);
    measuredCountUnits.lastIndex = end;
    if (hasMeasurementPrefix && measuredCountUnits.test(normalized)) return true;
    durationUnits.lastIndex = end;
    if ((hasMeasurementPrefix || durationChangePrefix.test(prefix)) && durationUnits.test(normalized)) return true;
  }
  return false;
}

// 字段错误统一带 code 与 field，便于 --json-errors 把定位信息结构化输出。
const v2FieldPattern = /^((?:jd|candidate|decision|matches|project|gaps|knowledgeMap|roleFit|targets|portfolio|projectProfile|readingRoute|exercises|studyPlan)(?:\[[^\]]*\])?(?:\.[A-Za-z][A-Za-z0-9]*(?:\[[^\]]*\])?)*)/;

function v2Error(message) {
  const error = new Error(`schemaVersion 2 input error: ${message}`);
  error.code = "V2_INPUT";
  const matched = v2FieldPattern.exec(message);
  error.field = matched ? matched[1] : null;
  throw error;
}

function validateEvidence(operation, ...args) {
  try {
    return operation(...args);
  } catch (error) {
    if (error instanceof EvidenceRefError) v2Error(error.message);
    throw error;
  }
}

function resolveV2Refs(...args) {
  return validateEvidence(resolveEvidenceRefs, ...args);
}

function candidateSourceId(raw, field, prefix, seen) {
  const id = v2Text(raw?.id, field, { singleLine: true });
  if (!id.startsWith(prefix)) v2Error(`${field} must start with ${JSON.stringify(prefix)}.`);
  if (seen.has(id)) v2Error(`${field} duplicates ${JSON.stringify(id)} first declared at ${seen.get(id)}; use a unique id.`);
  seen.set(id, field);
  return id;
}

function v2Text(value, name, { singleLine = false } = {}) {
  if (typeof value !== "string" || !value.trim() || (singleLine && /[\r\n]/.test(value))) {
    v2Error(`${name} must be a non-empty ${singleLine ? "single-line " : ""}string.`);
  }
  return value.trim();
}

function v2Array(value, name, min = 0) {
  if (!Array.isArray(value) || value.length < min) {
    v2Error(`${name} must be an array with at least ${min} item(s).`);
  }
  return value;
}

function v2Enum(value, allowed, name) {
  if (!allowed.has(value)) {
    v2Error(`${name} must be one of ${[...allowed].join(", ")}; got ${JSON.stringify(value)}.`);
  }
  return value;
}

function normalizeAvoidText(text) {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

const remediationLabels = {
  files: "修改文件",
  changes: "改动与验证场景",
  commands: "运行命令",
  metrics: "记录指标",
  estimate: "预计耗时",
  done: "完成标准",
};

function validateRemediation(raw, field) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    v2Error(`${field} is required and must be an object with files, changes, commands, metrics, estimate and done.`);
  }
  const singleLine = { singleLine: true };
  const list = (key) => v2Array(raw[key], `${field}.${key}`, 1)
    .map((value, index) => v2Text(value, `${field}.${key}[${index}]`, singleLine));
  const files = list("files");
  files.forEach((path, index) => {
    if (!validSourcePath(path)) {
      v2Error(`${field}.files[${index}] must be a project-relative file path using "/".`);
    }
  });
  return {
    files,
    changes: list("changes"),
    commands: list("commands"),
    metrics: list("metrics"),
    estimate: v2Text(raw.estimate, `${field}.estimate`, singleLine),
    done: list("done"),
  };
}

export function validateV2Gaps(rawGaps, stage) {
  return v2Array(rawGaps, "gaps").map((raw, index) => {
    const field = `gaps[${index}]`;
    const text = v2Text(typeof raw === "string" ? raw : raw?.text, typeof raw === "string" ? field : `${field}.text`);
    const remediation = stage === "improve" || raw?.remediation !== undefined
      ? validateRemediation(raw?.remediation, `${field}.remediation`)
      : undefined;
    return { text, remediation };
  });
}

export function remediationDetails(remediation) {
  return Object.entries(remediationLabels).map(([key, label]) => ({
    label,
    values: key === "estimate" ? [remediation.estimate] : remediation[key],
    code: key === "files" || key === "commands",
  }));
}

// Validate v2 fields and resolve references against the normalized report.
function validateV2Input(input, report, { stage = "full", gaps = validateV2Gaps(input.gaps, stage), version = 2 } = {}) {
  const requiresStudy = version >= 3 && (stage === "study" || stage === "full");
  const ignoresStudy = version >= 3 && !requiresStudy;
  const jd = input.jd;
  if (!jd || typeof jd !== "object" || Array.isArray(jd)) v2Error("jd is required and must be an object.");
  const jdSource = v2Enum(v2Text(jd.source, "jd.source"), new Set(["user-provided", "role-baseline"]), "jd.source");
  const jdLabel = v2Text(jd.label, "jd.label");
  const rawJdItems = v2Array(jd.items, "jd.items", 1);
  const seenJdIds = new Set();
  const jdItems = rawJdItems.map((raw, index) => {
    const field = `jd.items[${index}]`;
    const id = v2Text(raw?.id, `${field}.id`, { singleLine: true });
    if (seenJdIds.has(id)) v2Error(`${field}.id duplicates ${JSON.stringify(id)}; use a unique id.`);
    seenJdIds.add(id);
    const text = v2Text(raw.text, `${field}.text`, { singleLine: true });
    const priority = v2Enum(v2Text(raw.priority, `${field}.priority`), v2Priorities, `${field}.priority`);
    const level = v2Enum(v2Text(raw.level, `${field}.level`), v2Levels, `${field}.level`);
    const status = v2StatusByLevel[level];
    if (raw.status !== undefined && raw.status !== status) {
      v2Error(`${field}.status must not be hand-set; level ${JSON.stringify(level)} maps to ${JSON.stringify(status)}. Remove status or correct level.`);
    }
    const evidenceRefs = v2Array(raw.evidenceRefs ?? [], `${field}.evidenceRefs`);
    const note = raw.note === undefined ? "" : v2Text(raw.note, `${field}.note`);
    const keywords = raw.keywords === undefined ? [] : v2Array(raw.keywords, `${field}.keywords`, 1)
      .map((value, index) => v2Text(value, `${field}.keywords[${index}]`, { singleLine: true }));
    if (level === "verified" && raw.remediation !== undefined) {
      v2Error(`${field}.remediation belongs on a gap; remove it from the verified item.`);
    }
    const remediation = (stage === "improve" && level !== "verified") || raw.remediation !== undefined
      ? validateRemediation(raw.remediation, `${field}.remediation`)
      : undefined;
    return { id, text, priority, level, status, evidenceRefs, note, keywords, remediation };
  });

  const candidate = stage === "improve"
    ? { level: "unknown", contribution: [], metrics: [], avoid: [] }
    : input.candidate;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    v2Error("candidate is required and must be an object.");
  }
  const cLevel = v2Enum(v2Text(candidate.level, "candidate.level"), v2CandidateLevels, "candidate.level");
  const seenCandidateIds = new Map();
  const contribution = v2Array(candidate.contribution, "candidate.contribution").map((raw, index) => {
    const field = `candidate.contribution[${index}]`;
    const id = candidateSourceId(raw, `${field}.id`, "contrib-", seenCandidateIds);
    const text = v2Text(raw.text, `${field}.text`);
    const source = v2Enum(v2Text(raw.source, `${field}.source`), new Set(["chat", "uploaded-doc"]), `${field}.source`);
    const quote = source === "chat"
      ? v2Text(raw.quote, `${field}.quote`)
      : (raw.quote === undefined ? "" : v2Text(raw.quote, `${field}.quote`));
    return { id, text, source, quote };
  });
  const metrics = v2Array(candidate.metrics, "candidate.metrics").map((raw, index) => {
    const field = `candidate.metrics[${index}]`;
    const id = candidateSourceId(raw, `${field}.id`, "metric-", seenCandidateIds);
    return {
      id,
      label: v2Text(raw.label, `${field}.label`, { singleLine: true }),
      value: v2Text(raw.value, `${field}.value`, { singleLine: true }),
      source: v2Text(raw.source, `${field}.source`, { singleLine: true }),
      measurement: v2Text(raw.measurement, `${field}.measurement`),
    };
  });
  const avoid = v2Array(candidate.avoid, "candidate.avoid").map((raw, index) => {
    const field = `candidate.avoid[${index}]`;
    const id = raw?.id === undefined ? `avoid-${index + 1}` : v2Text(raw.id, `${field}.id`, { singleLine: true });
    if (!id.startsWith("avoid-")) v2Error(`${field}.id must start with "avoid-".`);
    return { id, text: v2Text(raw?.text, `${field}.text`, { singleLine: true }) };
  });
  const avoidTerms = avoid.map(({ text }) => ({ text, normalized: normalizeAvoidText(text) }));
  const checkAvoid = (text, field) => {
    const normalized = normalizeAvoidText(text);
    const match = avoidTerms.find((term) => normalized.includes(term.normalized));
    if (match) v2Error(`${field} contains excluded candidate.avoid text ${JSON.stringify(match.text)}.`);
  };
  // 简历项目经历要项目名、角色/时间、技术栈：由 Agent 从 package.json、pom.xml 等自动填，学生不用手写。
  const project = input.project === undefined ? null : (() => {
    const raw = input.project;
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
      v2Error("project must be an object when provided (name/kind/role/period/stack/repo).");
    }
    const optional = (value, name) => (value === undefined
      ? ""
      : v2Text(value, `project.${name}`, { singleLine: true }));
    return {
      name: stage === "study" && (raw.name === undefined || (typeof raw.name === "string" && !raw.name.trim()))
        ? "" : v2Text(raw.name, "project.name", { singleLine: true }),
      kind: optional(raw.kind, "kind"),
      role: optional(raw.role, "role"),
      period: optional(raw.period, "period"),
      repo: optional(raw.repo, "repo"),
      stack: v2Array(raw.stack ?? [], "project.stack").map(
        (entry, index) => v2Text(entry, `project.stack[${index}]`, { singleLine: true }),
      ),
    };
  })();
  const decisionData = stage === "improve" ? null : validateDecision(input.decision);

  const rawMatches = v2Array(input.matches, "matches");
  const knownTitles = new Set(rawMatches.map((match, index) => v2Text(match?.title, `matches[${index}].title`, { singleLine: true })));
  const highlightTitles = new Set();
  for (const [index, highlight] of (decisionData?.highlights ?? []).entries()) {
    if (highlightTitles.has(highlight)) {
      v2Error(`decision.highlights[${index}] duplicates ${JSON.stringify(highlight)}; list each highlight once.`);
    }
    highlightTitles.add(highlight);
    if (!knownTitles.has(highlight)) {
      v2Error(`decision.highlights contains ${JSON.stringify(highlight)} which is not any matches[].title.`);
    }
  }

  // 证据层级是判断「已证实」的唯一依据，先逐条校验，避免层级缺失时结论无据可依。
  // evidence 本身的必填与引用核对由 buildReport 负责，这里只补 v2 独有的 layer 约束。
  rawMatches.forEach((match, matchIndex) => {
    if (!Array.isArray(match?.evidence)) return;
    match.evidence.forEach((citation, citationIndex) => {
      const field = `matches[${matchIndex}].evidence[${citationIndex}].layer`;
      v2Enum(v2Text(citation?.layer, field, { singleLine: true }), v2EvidenceLayers, field);
    });
  });
  const sourceIndex = validateEvidence(buildEvidenceIndex, report.matches);
  const kindsById = new Map();
  for (const { id } of contribution) kindsById.set(id, "contribution");
  for (const { id } of metrics) kindsById.set(id, "metric");
  for (const id of sourceIndex.keys()) kindsById.set(id, "source");
  const deliverableKinds = new Set(["source", "contribution", "metric"]);
  const jdKinds = new Set(["source"]);

  // 主 JD、目标 JD 和知识地图使用同一套匹配度规则。
  const resolveRequirementRefs = (rawRefs, field, level, levelField) => {
    const refs = resolveV2Refs(v2Array(rawRefs ?? [], field), kindsById, sourceIndex, jdKinds, field);
    // A lack of implementation cannot establish that a feature was explicitly ruled out.
    if (level === "not-implemented") return refs;
    if ((level === "verified" || level === "partial") && !refs.length) {
      v2Error(`${field} requires at least one source evidence reference for level "${level}".`);
    }
    const layers = new Set(refs.map(({ citations: [citation] }) => citation.layer));
    const hasImplementation = layers.has(implementationLayer);
    const hasWiring = wiringLayers.some((layer) => layers.has(layer));
    const expected = hasImplementation ? (hasWiring ? "verified" : "partial") : "unverified";
    if (level === expected) return refs;
    if (!hasImplementation) {
      v2Error(`${levelField} is "${level}" but its evidenceRefs contain no "implementation" layer citation; entry-level evidence (route registration, exported function, CLI command) supports "unverified" at most. Cite the handler, DDL or data-access lines and mark them layer "implementation", or lower the level.`);
    }
    if (level === "verified") {
      v2Error(`${levelField} is "verified" but cites no "integration" or "runtime" evidence; "verified" means the implementation is wired in (startup registration, route mounting, migration) or exercised (test, benchmark, run record). Add such a citation or use "partial".`);
    }
    v2Error(`${levelField} is "${level}" but its evidenceRefs support "${expected}"; use the derived level or correct the references.`);
  };

  const deliverables = stage === "improve" ? [] : rawMatches.map((match, index) => {
    const field = `matches[${index}]`;
    const title = v2Text(match.title, `${field}.title`, { singleLine: true });
    const isHighlight = highlightTitles.has(title);
    const { pitch, scripts, scriptRefs: rawScriptRefs } = match;
    // 决策卡阶段（stage=card）仍需一句话亮点，但暂不要求讲稿与追问树。
    const requireDeliverables = stage === "full";
    if (isHighlight || pitch !== undefined) v2Text(pitch, `${field}.pitch`);

    let scriptRefs;
    if ((isHighlight && requireDeliverables) || scripts !== undefined || rawScriptRefs !== undefined) {
      if (!scripts || typeof scripts !== "object" || Array.isArray(scripts)) {
        v2Error(`${field}.scripts is required and must be an object with 1min/3min/5min for highlights or when scriptRefs is provided.`);
      }
      for (const key of scriptKeys) {
        const value = scripts[key];
        if (key === "5min" && value && typeof value === "object" && !Array.isArray(value)) {
          const provided = scriptSegmentKeys.filter((segment) => value[segment] !== undefined);
          if (!provided.length) {
            v2Error(`${field}.scripts.5min must be a non-empty string or an object with ${scriptSegmentKeys.join("/")}.`);
          }
          for (const segment of Object.keys(value)) {
            if (!scriptSegmentKeys.includes(segment)) {
              v2Error(`${field}.scripts.5min contains unexpected key ${JSON.stringify(segment)}; use only ${scriptSegmentKeys.join("/")}.`);
            }
          }
          for (const segment of provided) {
            v2Text(value[segment], `${field}.scripts.5min.${segment}`);
          }
        } else {
          v2Text(value, `${field}.scripts.${key}`);
        }
      }

      const refsField = `${field}.scriptRefs`;
      if (!rawScriptRefs || typeof rawScriptRefs !== "object" || Array.isArray(rawScriptRefs)) {
        v2Error(`${refsField} is required and must be an object with 1min/3min/5min when scripts is provided.`);
      }
      for (const key of Object.keys(rawScriptRefs)) {
        if (!scriptKeys.includes(key)) {
          v2Error(`${refsField} contains unexpected key ${JSON.stringify(key)}; use only 1min/3min/5min.`);
        }
      }
      scriptRefs = {};
      for (const key of scriptKeys) {
        const refPath = `${refsField}.${key}`;
        const refs = resolveV2Refs(
          v2Array(rawScriptRefs[key], refPath, 1), kindsById, sourceIndex, deliverableKinds, refPath,
        );
        const scriptField = `${field}.scripts.${key}`;
        const scriptText = typeof scripts[key] === "object"
          ? Object.values(scripts[key]).filter((part) => typeof part === "string").join("\n")
          : scripts[key];
        if (firstPersonClaim.test(scriptText) && !refs.some(({ kind: refKind }) => refKind === "contribution")) {
          v2Error(`${scriptField} uses a first-person contributor claim; add a contribution reference to ${refPath} or use third person.`);
        }
        checkAvoid(scriptText, scriptField);
        // 讲稿里报数字（30%、QPS 1200）同样要挂指标来源，不能只在 bullet 的 result 里管。
        if (hasQuantifiedClaim(scriptText) && !refs.some(({ kind: refKind }) => refKind === "metric")) {
          v2Error(`${scriptField} mentions a quantified result but ${refPath} contains no metric reference; add the candidate.metrics[] id or drop the number.`);
        }
        scriptRefs[key] = refs;
      }
    }

    const resumeBullets = v2Array(match.resumeBullets ?? [], `${field}.resumeBullets`).map((raw, bulletIndex) => {
      const bf = `${field}.resumeBullets[${bulletIndex}]`;
      const text = v2Text(raw?.text, `${bf}.text`);
      const layer = v2Enum(v2Text(raw.layer, `${bf}.layer`), v2Layers, `${bf}.layer`);
      const kind = v2Enum(v2Text(raw.kind, `${bf}.kind`), v2Kinds, `${bf}.kind`);
      if (layer === "gap") v2Error(`${bf}.layer must not be "gap"; gap items belong in gaps.`);
      const evidenceRefs = resolveV2Refs(
        v2Array(raw.evidenceRefs ?? [], `${bf}.evidenceRefs`),
        kindsById, sourceIndex, deliverableKinds, `${bf}.evidenceRefs`,
      );
      // 标签不是形容词：写「源码可证」就得有源码引用，写「用户确认」就得有你确认过的那条口述或指标。
      if (layer === "source" && !evidenceRefs.some(({ kind: refKind }) => refKind === "source")) {
        v2Error(`${bf}.layer is "source" but evidenceRefs contains no source citation; cite the file:line that backs the bullet, or switch to "user-confirmed".`);
      }
      if (layer === "user-confirmed" && !evidenceRefs.some(({ kind: refKind }) => refKind === "contribution" || refKind === "metric")) {
        v2Error(`${bf}.layer is "user-confirmed" but evidenceRefs contains no candidate.contribution[] or candidate.metrics[] id; link the confirmed entry, or switch to "source".`);
      }
      const result = raw.result === undefined ? "" : v2Text(raw.result, `${bf}.result`);
      if (layer === "source" && result) v2Error(`${bf}.result must be omitted when layer is "source".`);
      checkAvoid(text, `${bf}.text`);
      checkAvoid(result, `${bf}.result`);
      const metricsRefs = v2Array(raw.metricsRefs ?? [], `${bf}.metricsRefs`).map(
        (ref, ri) => v2Text(ref, `${bf}.metricsRefs[${ri}]`, { singleLine: true }),
      );
      for (const ref of metricsRefs) {
        if (kindsById.get(ref) !== "metric") {
          v2Error(`${bf}.metricsRefs contains ${JSON.stringify(ref)} which is not a candidate.metrics[] id.`);
        }
      }
      if (kind === "result") {
        if (!result) v2Error(`${bf}.kind is "result" but result is empty; add a quantified result or switch kind to "behavior".`);
        if (!metricsRefs.length) v2Error(`${bf}.kind is "result" but metricsRefs is empty; link a metrics id or switch to "behavior".`);
      }
      for (const [fieldName, value] of [["text", text], ["result", result]]) {
        if (!value) continue;
        if (hasQuantifiedClaim(value)) {
          if (layer === "source") v2Error(`${bf}.${fieldName} contains a quantified claim but layer is "source"; describe the source behavior qualitatively or use "user-confirmed" with a metric reference.`);
          if (!metricsRefs.length) v2Error(`${bf}.${fieldName} contains a quantified claim but metricsRefs is empty; move the number into candidate.metrics[] and reference its id, or describe it qualitatively.`);
        }
        if (firstPersonClaim.test(value) || bulletResponsibility.test(value)) {
          if (layer === "source") v2Error(`${bf}.layer is "source" but ${fieldName} uses a first-person contributor claim; use third person or move to "user-confirmed".`);
          if (!evidenceRefs.some(({ kind: refKind }) => refKind === "contribution")) {
            v2Error(`${bf}.${fieldName} uses a first-person contributor claim; add a candidate.contribution[] id to ${bf}.evidenceRefs.`);
          }
        }
      }
      return { ...raw, text: text.replace(/\s+/gu, " ") };
    });

    // 面试话术同样受 avoid 约束：用户说不想讲的，不该在讲法或追问答案里出现。
    if (typeof match.interview === "string") checkAvoid(match.interview, `${field}.interview`);
    const rawQuestions = v2Array(match.questions ?? [], `${field}.questions`);
    rawQuestions.forEach((entry, questionIndex) => {
      const questionField = `${field}.questions[${questionIndex}]`;
      if (entry?.whenUnknown !== undefined) v2Text(entry.whenUnknown, `${questionField}.whenUnknown`);
      if (typeof entry?.answer === "string") {
        checkAvoid(entry.answer, `${questionField}.answer`);
      }
    });
    const questionCount = rawQuestions.length;
    const followups = [];
    const followupDepths = [];
    v2Array(match.followups ?? [], `${field}.followups`).forEach((raw, followupIndex) => {
      const ff = `${field}.followups[${followupIndex}]`;
      // 追问树可挂两层：parentFollowup 指向更早的一条追问，形成「主问题 → 追问 → 追问的追问」。
      // 继承祖先的 parentIndex，旧渲染逻辑（按主问题分组）无需改动。
      let parentIndex;
      let depth;
      let parentQuestion;
      if (raw?.parentFollowup !== undefined) {
        const parent = raw.parentFollowup;
        if (!Number.isSafeInteger(parent) || parent < 0 || parent >= followupIndex) {
          v2Error(`${ff}.parentFollowup must reference an earlier followup index (0..${followupIndex - 1}); got ${JSON.stringify(parent)}.`);
        }
        depth = followupDepths[parent] + 1;
        if (depth > maximumFollowupDepth) {
          v2Error(`${ff}.parentFollowup nests ${depth} levels deep; the followup tree supports at most ${maximumFollowupDepth} levels (question → 追问 → 追问的追问).`);
        }
        parentIndex = followups[parent].parentIndex;
        parentQuestion = followups[parent].question;
      } else {
        parentIndex = raw?.parentIndex;
        if (!Number.isSafeInteger(parentIndex) || parentIndex < 0 || parentIndex >= questionCount) {
          v2Error(`${ff}.parentIndex must index into ${field}.questions (0..${Math.max(0, questionCount - 1)}); got ${JSON.stringify(parentIndex)}.`);
        }
        depth = 1;
        parentQuestion = rawQuestions[parentIndex]?.question ?? "";
      }
      const question = v2Text(raw.question, `${ff}.question`, { singleLine: true });
      const answer = v2Text(raw.answer, `${ff}.answer`);
      checkAvoid(answer, `${ff}.answer`);
      const whenUnknown = raw.whenUnknown === undefined ? "" : v2Text(raw.whenUnknown, `${ff}.whenUnknown`);
      // trigger 是讲稿里的原句片段，渲染时据此埋“打断点”；必须真的出现在讲稿里。
      let trigger = "";
      if (raw.trigger !== undefined) {
        trigger = v2Text(raw.trigger, `${ff}.trigger`, { singleLine: true });
        const scriptTexts = scriptKeys.flatMap((key) => {
          const value = match.scripts?.[key];
          if (typeof value === "string") return [value];
          if (value && typeof value === "object") {
            return scriptSegmentKeys.map((segment) => value[segment]).filter((text) => typeof text === "string");
          }
          return [];
        });
        if (!scriptTexts.some((text) => text.includes(trigger))) {
          v2Error(`${ff}.trigger must appear verbatim in one of matches[${index}].scripts; got ${JSON.stringify(trigger)}. Copy a contiguous phrase from the script.`);
        }
      }
      followups.push({
        parentIndex,
        parentFollowup: raw?.parentFollowup ?? null,
        depth,
        parentQuestion,
        question,
        answer,
        whenUnknown,
        trigger,
      });
      followupDepths.push(depth);
    });
    return { pitch, scripts, scriptRefs, resumeBullets, followups };
  });

  // 八股/知识地图：技术面必问的固定主题，每个主题都要说清「本项目有没有证据」，没有就老实标成通用八股。
  const rawKnowledge = ignoresStudy || input.knowledgeMap === undefined
    ? null
    : v2Array(input.knowledgeMap, "knowledgeMap", requiresStudy ? 0 : 1);
  const seenTopics = new Set();
  const knowledgeMap = rawKnowledge?.map((raw, index) => {
    const field = `knowledgeMap[${index}]`;
    const topic = v2Text(raw?.topic, `${field}.topic`, { singleLine: true });
    if (seenTopics.has(topic)) {
      v2Error(`${field}.topic duplicates ${JSON.stringify(topic)}; use a unique topic.`);
    }
    seenTopics.add(topic);
    const track = requiresStudy ? studyText(raw.track, `${field}.track`) : undefined;
    const category = requiresStudy ? undefined : v2Enum(
      v2Text(raw.category, `${field}.category`, { singleLine: true }),
      v2KnowledgeCategories,
      `${field}.category`,
    );
    const level = v2Enum(v2Text(raw.level, `${field}.level`, { singleLine: true }), v2Levels, `${field}.level`);
    const projectHook = v2Text(raw.projectHook, `${field}.projectHook`, { singleLine: true });
    const rawPoints = v2Array(raw.points, `${field}.points`, 1);
    if (rawPoints.length > 8) v2Error(`${field}.points accepts at most 8 items.`);
    const points = rawPoints.map(
      (point, pointIndex) => v2Text(point, `${field}.points[${pointIndex}]`, { singleLine: true }),
    );
    const questions = v2Array(raw.questions ?? [], `${field}.questions`).map((entry, questionIndex) => {
      const questionField = `${field}.questions[${questionIndex}]`;
      const answer = v2Text(entry?.answer, `${questionField}.answer`);
      checkAvoid(answer, `${questionField}.answer`);
      return {
        question: v2Text(entry?.question, `${questionField}.question`, { singleLine: true }),
        answer,
        whenUnknown: entry?.whenUnknown === undefined
          ? ""
          : v2Text(entry.whenUnknown, `${questionField}.whenUnknown`),
      };
    });
    if (questions.length > 3) {
      v2Error(`${field}.questions accepts at most 3 items; keep the drill short.`);
    }
    const note = raw.note === undefined || (requiresStudy && raw.note === "") ? "" : v2Text(raw.note, `${field}.note`);
    const refs = resolveRequirementRefs(raw.evidenceRefs, `${field}.evidenceRefs`, level, `${field}.level`);
    // 没有证据的主题必须说明项目缺什么，否则读者会以为「没写」等于「没有这个知识点」。
    if (!requiresStudy && (level === "unverified" || level === "not-implemented") && !refs.length && !note) {
      v2Error(`${field}.note is required when level is "${level}" and evidenceRefs is empty; say what the project does not cover.`);
    }
    return {
      topic,
      ...(requiresStudy ? { track } : { category, categoryLabel: knowledgeCategoryLabels[category] }),
      level,
      status: v2StatusByLevel[level],
      projectHook,
      points,
      questions,
      note,
      refs,
    };
  });
  const knowledgeCoverage = requiresStudy ? undefined : coreKnowledgeCategories.map((category) => ({
    category,
    label: knowledgeCategoryLabels[category],
    covered: knowledgeMap?.some((item) => item.category === category) ?? false,
  }));

  // 项目优先的「这个项目适合投什么岗」：结论由源码证据支撑，不靠岗位名反推。
  const roleFit = ignoresStudy || input.roleFit === undefined ? null : (() => {
    const value = input.roleFit;
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      v2Error("roleFit must be an object with a roles array.");
    }
    const roles = v2Array(value.roles, "roleFit.roles", 1);
    if (roles.length > 6) v2Error("roleFit.roles accepts at most 6 items; keep the realistic directions.");
    const seenRoles = new Set();
    const normalized = roles.map((raw, index) => {
      const field = `roleFit.roles[${index}]`;
      const role = v2Text(raw?.role, `${field}.role`, { singleLine: true });
      if (seenRoles.has(role)) v2Error(`${field}.role duplicates ${JSON.stringify(role)}; list each direction once.`);
      seenRoles.add(role);
      const fit = v2Enum(v2Text(raw.fit, `${field}.fit`, { singleLine: true }), v2FitLevels, `${field}.fit`);
      const why = v2Text(raw.why, `${field}.why`);
      const gaps = v2Array(raw.gaps ?? [], `${field}.gaps`).map(
        (gap, gapIndex) => v2Text(gap, `${field}.gaps[${gapIndex}]`, { singleLine: true }),
      );
      const refs = resolveV2Refs(
        v2Array(raw.evidenceRefs ?? [], `${field}.evidenceRefs`),
        kindsById, sourceIndex, jdKinds, `${field}.evidenceRefs`,
      );
      // 「强」必须有实现层代码撑腰；只读到路由注册就写「强」，等于把适配度当形容词。
      if (fit === "strong" && !refs.some((ref) => ref.citations.some((citation) => citation.layer === implementationLayer))) {
        v2Error(`${field}.fit is "strong" but evidenceRefs contain no "implementation" layer citation; cite the handler, DDL or data-access lines, downgrade to "medium", or drop the direction.`);
      }
      if (fit === "medium" && !refs.length) {
        v2Error(`${field}.evidenceRefs requires at least one source evidence reference for fit "medium".`);
      }
      return { role, fit, fitLabel: fitLevelLabels[fit], why, gaps, refs };
    });
    return {
      note: value.note === undefined ? "" : v2Text(value.note, "roleFit.note"),
      roles: normalized,
    };
  })();

  // 多 JD 对比：每个目标都按同一份源码证据逐条判级，对比的是覆盖度而不是印象。
  const rawTargets = input.targets === undefined ? null : v2Array(input.targets, "targets", 1);
  if (rawTargets && rawTargets.length > 4) {
    v2Error("targets accepts at most 4 items; compare the directions you actually plan to apply to.");
  }
  const seenTargetIds = new Set();
  const targets = rawTargets?.map((raw, index) => {
    const field = `targets[${index}]`;
    const id = v2Text(raw?.id, `${field}.id`, { singleLine: true });
    if (seenTargetIds.has(id)) v2Error(`${field}.id duplicates ${JSON.stringify(id)}; use a unique id.`);
    seenTargetIds.add(id);
    const label = v2Text(raw.label, `${field}.label`, { singleLine: true });
    const source = v2Enum(
      v2Text(raw.source, `${field}.source`, { singleLine: true }),
      new Set(["user-provided", "role-baseline"]),
      `${field}.source`,
    );
    const rawItems = v2Array(raw.items, `${field}.items`, 1);
    const seenIds = new Set();
    const items = rawItems.map((item, itemIndex) => {
      const itemField = `${field}.items[${itemIndex}]`;
      const itemId = v2Text(item?.id, `${itemField}.id`, { singleLine: true });
      if (seenIds.has(itemId)) v2Error(`${itemField}.id duplicates ${JSON.stringify(itemId)}; use a unique id.`);
      seenIds.add(itemId);
      const text = v2Text(item.text, `${itemField}.text`, { singleLine: true });
      const priority = v2Enum(v2Text(item.priority, `${itemField}.priority`), v2Priorities, `${itemField}.priority`);
      const level = v2Enum(v2Text(item.level, `${itemField}.level`), v2Levels, `${itemField}.level`);
      const status = v2StatusByLevel[level];
      if (item.status !== undefined && item.status !== status) {
        v2Error(`${itemField}.status must not be hand-set; level ${JSON.stringify(level)} maps to ${JSON.stringify(status)}. Remove status or correct level.`);
      }
      const note = item.note === undefined ? "" : v2Text(item.note, `${itemField}.note`);
      const refs = resolveRequirementRefs(item.evidenceRefs, `${itemField}.evidenceRefs`, level, `${itemField}.level`);
      const linkedTitles = new Set(refs.flatMap((ref) => ref.matchTitles));
      const matchTitles = report.matches.filter(({ title }) => linkedTitles.has(title)).map(({ title }) => title);
      return { id: itemId, text, priority, level, status, note, refs, matchTitles };
    });
    return {
      id,
      label,
      source,
      verdict: raw.verdict === undefined ? "" : v2Text(raw.verdict, `${field}.verdict`, { singleLine: true }),
      items,
      coverage: summarizeJdCoverage(items),
    };
  });

  // 多项目 portfolio：同一份简历里几个项目怎么排、哪个项目配哪个方向。
  // 只汇总信息，不跨仓库核对源码，渲染时必须标明这一点。
  const portfolio = input.portfolio === undefined ? null : (() => {
    const value = input.portfolio;
    if (!value || typeof value !== "object" || Array.isArray(value)) {
      v2Error("portfolio must be an object with a projects array.");
    }
    const projects = v2Array(value.projects, "portfolio.projects", 1);
    if (projects.length > 8) v2Error("portfolio.projects accepts at most 8 items.");
    const seenNames = new Set();
    return {
      note: value.note === undefined ? "" : v2Text(value.note, "portfolio.note"),
      projects: projects.map((raw, index) => {
        const field = `portfolio.projects[${index}]`;
        const name = v2Text(raw?.name, `${field}.name`, { singleLine: true });
        if (seenNames.has(name)) v2Error(`${field}.name duplicates ${JSON.stringify(name)}; list each project once.`);
        seenNames.add(name);
        const optional = (entry, key) => (entry === undefined
          ? ""
          : v2Text(entry, `${field}.${key}`, { singleLine: true }));
        return {
          name,
          role: optional(raw.role, "role"),
          period: optional(raw.period, "period"),
          headline: v2Text(raw.headline, `${field}.headline`, { singleLine: true }),
          stack: v2Array(raw.stack ?? [], `${field}.stack`).map(
            (entry, entryIndex) => v2Text(entry, `${field}.stack[${entryIndex}]`, { singleLine: true }),
          ),
          bestFor: v2Array(raw.bestFor ?? [], `${field}.bestFor`).map(
            (entry, entryIndex) => v2Text(entry, `${field}.bestFor[${entryIndex}]`, { singleLine: true }),
          ),
          note: optional(raw.note, "note"),
        };
      }),
    };
  })();

  const resolvedJdItems = jdItems.map(({ evidenceRefs, ...item }, index) => {
    const field = `jd.items[${index}].evidenceRefs`;
    const levelField = `jd.items[${index}].level`;
    const refs = resolveRequirementRefs(evidenceRefs, field, item.level, levelField);
    const linkedTitles = new Set(refs.flatMap((ref) => ref.matchTitles));
    const matchTitles = report.matches.filter(({ title }) => linkedTitles.has(title)).map(({ title }) => title);
    return { ...item, refs, matchTitles };
  });

  // 结论与证据必须一致：一条必备要求都没证实，就不能建议直接投。
  if (decisionData?.action.type === "apply") {
    const evidenced = resolvedJdItems.filter(({ priority, level }) =>
      priority === "must" && (level === "verified" || level === "partial"));
    if (!evidenced.length) {
      v2Error('decision.action.type is "apply", but no must-have JD item is verified or partial; use "improve" or "switch".');
    }
    // 卖点也要落在必备项上：不能拿一条次要必备项撑「可以投」，主推的却是加分项。
    if (decisionData.highlights.length) {
      const grounded = decisionData.highlights.some((title) =>
        evidenced.some((item) => item.matchTitles.includes(title)));
      if (!grounded) {
        const titles = decisionData.highlights.map((title) => JSON.stringify(title)).join("、");
        v2Error(`decision.action.type is "apply", but none of decision.highlights (${titles}) is backed by a verified or partial must-have JD item; cite the highlight in a must item's evidenceRefs or use "improve".`);
      }
    }
  }

  const improvementGroups = [
    { title: "必备要求", items: jdItems.filter((item) => item.priority === "must" && item.remediation) },
    { title: "加分要求", items: jdItems.filter((item) => item.priority === "plus" && item.remediation) },
    { title: "其他待核实事项", items: gaps.filter((item) => item.remediation) },
  ].filter(({ items }) => items.length);
  return {
    jdSource, jdLabel, jdItems: resolvedJdItems, cLevel,
    cLevelLabel: candidateLevelLabels[cLevel], contribution, metrics, avoid, project,
    decision: decisionData, deliverables,
    improvementGroups,
    knowledgeMap, knowledgeCoverage, roleFit, targets, portfolio,
    jdCoverage: summarizeJdCoverage(resolvedJdItems),
    stage,
  };
}

function validateDecision(decision) {
  if (!decision || typeof decision !== "object" || Array.isArray(decision)) {
    v2Error("decision is required and must be an object.");
  }
  const rawAction = decision.action;
  if (!rawAction || typeof rawAction !== "object" || Array.isArray(rawAction)) {
    v2Error("decision.action is required and must be an object with type, summary and nextStep.");
  }
  const actionType = v2Enum(
    v2Text(rawAction.type, "decision.action.type"), v2ActionTypes, "decision.action.type",
  );
  const decisionData = {
    conclusion: v2Text(decision.conclusion, "decision.conclusion"),
    action: {
      type: actionType,
      label: actionTypeLabels[actionType],
      summary: v2Text(rawAction.summary, "decision.action.summary", { singleLine: true }),
      nextStep: v2Text(rawAction.nextStep, "decision.action.nextStep"),
      horizon: rawAction.horizon === undefined
        ? ""
        : v2Text(rawAction.horizon, "decision.action.horizon", { singleLine: true }),
    },
    pitch: v2Text(decision.pitch, "decision.pitch"),
    suitableRoles: v2Text(decision.suitableRoles, "decision.suitableRoles"),
    // 允许为空：项目与岗位完全对不上时，宁可交 0 个亮点，也不逼模型虚构。
    highlights: v2Array(decision.highlights, "decision.highlights", 0).map(
      (raw, index) => v2Text(raw, `decision.highlights[${index}]`, { singleLine: true }),
    ),
  };
  if (decisionData.highlights.length > 3) v2Error("decision.highlights must contain at most 3 items.");
  return decisionData;
}

const contributionSourceLabels = { chat: "对话", "uploaded-doc": "上传文档" };

const coverageStatusLabels = {
  verified: "已证实",
  partial: "部分证实",
  unverified: "未证实",
  "not-implemented": "未实现",
};

function emptyBucket() {
  return { total: 0, verified: 0, partial: 0, unverified: 0, "not-implemented": 0 };
}

function summarizeJdCoverage(jdItems) {
  const must = emptyBucket();
  const plus = emptyBucket();
  for (const { priority, level } of jdItems) {
    const bucket = priority === "must" ? must : plus;
    bucket.total += 1;
    bucket[level] += 1;
  }
  return { must, plus };
}

function describeBucket(label, bucket) {
  if (!bucket.total) return "";
  const parts = Object.keys(coverageStatusLabels)
    .filter((key) => bucket[key] > 0)
    .map((key) => `${coverageStatusLabels[key]} ${bucket[key]}`);
  return `${label} ${bucket.total} 条：${parts.join(" / ")}`;
}

export function formatCoverageDetail(jdCoverage) {
  return [describeBucket("必备", jdCoverage.must), describeBucket("加分", jdCoverage.plus)]
    .filter(Boolean)
    .join("；");
}

export function formatCoverageBrief(jdCoverage) {
  const brief = (label, bucket) =>
    bucket.total ? `${label} ${bucket.verified + bucket.partial}/${bucket.total} 有证据` : "";
  return [brief("必备", jdCoverage.must), brief("加分", jdCoverage.plus)]
    .filter(Boolean)
    .join(" · ");
}

function formatBulletProvenance({ metrics, contributions }) {
  const singleLine = (value) => String(value).replace(/\s+/g, " ").trim();
  return [
    ...metrics.map(({ label, value, source, measurement }) =>
      `量化来源（${label}）：${value} ｜ 来源：${source} ｜ 口径：${singleLine(measurement)}`,
    ),
    ...contributions.map(({ quote, text, source }) => {
      const detail = quote ? `已确认原话：「${singleLine(quote)}」` : `已确认条目：${singleLine(text)}`;
      return `${detail}（${contributionSourceLabels[source]}）`;
    }),
  ];
}

// Assemble render data from validated input + normalized report.
function buildV2Data(report, { deliverables, ...validated }) {
  if (validated.stage === "improve") return validated;
  if (report.matches.length !== deliverables.length) {
    throw new Error("Expected one set of v2 deliverables per report match.");
  }
  const metricsById = new Map(validated.metrics.map((metric) => [metric.id, metric]));
  const contributionsById = new Map(validated.contribution.map((item) => [item.id, item]));
  const deliverablesByTitle = new Map(report.matches.map(({ title, questions }, index) => {
    const { resumeBullets, ...data } = deliverables[index];
    const bullets = resumeBullets.map((bullet) => ({
      ...bullet,
      provenance: formatBulletProvenance(collectBulletProvenance(bullet, metricsById, contributionsById)),
    }));
    return [title, { ...data, questions, resumeBullets: bullets }];
  }));
  const resume = validated.stage === "full" && validated.decision.highlights.length
    ? buildResume(
        validated.project,
        validated.decision.highlights.flatMap((title) => deliverablesByTitle.get(title).resumeBullets),
        validated.jdItems,
      )
    : null;
  return {
    ...validated,
    deliverablesByTitle,
    resume,
    gaps: report.gaps,
    coverageDetail: formatCoverageDetail(validated.jdCoverage),
    coverageBrief: formatCoverageBrief(validated.jdCoverage),
  };
}

export {
  validateV2Input, buildV2Data, formatBulletProvenance,
  knowledgeCategoryLabels, fitLevelLabels, coreKnowledgeCategories,
};
