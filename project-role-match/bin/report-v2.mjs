import {
  buildEvidenceIndex, collectBulletProvenance, EvidenceRefError, resolveEvidenceRefs,
} from "./report-evidence.mjs";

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
// 证据层级：入口（路由/导出/CLI）、实现（关键分支与数据读写）、接入（启动注册/迁移/配置）、运行（测试/基准/部署记录）。
const v2EvidenceLayers = new Set(["entry", "implementation", "integration", "runtime"]);
const implementationLayer = "implementation";
const wiringLayers = ["integration", "runtime"];
const scriptKeys = ["1min", "3min", "5min"];
// 5 分钟讲稿可按段落组织，便于逐段练；其余两档仍是整段字符串。
const scriptSegmentKeys = ["opening", "implementation", "tradeoffs", "limits", "verification"];
// 贡献表述的判定不能只认「我设计」：参与、优化、完成、维护、协助同样是第一人称主张。
const firstPersonClaim = /(?:我|本人|我们|咱们|团队)(?:参与|参加|设计|做|实现|编写|写|负责|开发|主导|牵头|搭建|优化|完成|维护|协助|帮助|推动|推进|重构|改造|部署|上线|测试|排查|定位|修复|拆分|迁移|接入|封装|抽象|选型|决定|提出|落地|交付|评审|管理|带领|带队|规划|统筹)/;

// 量化数字不能只靠「result 字段」兜住：正文里冒出来的 30%、QPS 1200 同样要挂来源。
// 单位白名单刻意排除「分钟/秒/小时」，避免把「3 分钟讲稿」这类结构描述当成业绩。
const quantifiedAfterUnit = /\d+(?:[.,]\d+)?\s*(?:%|％|倍|ms|毫秒|QPS|TPS|RPS|qps|tps|rps|MB|GB|KB|条|次|行|人|台|万|千|[kK](?![A-Za-z]))/;
const quantifiedBeforeUnit = /(?:QPS|TPS|RPS|qps|tps|rps)\s*[:：]?\s*\d+/;

function hasQuantifiedClaim(text) {
  return quantifiedAfterUnit.test(text) || quantifiedBeforeUnit.test(text);
}

// 字段错误统一带 code 与 field，便于 --json-errors 把定位信息结构化输出。
const v2FieldPattern = /^((?:jd|candidate|decision|matches|project)(?:\[[^\]]*\])?(?:\.[A-Za-z][A-Za-z0-9]*(?:\[[^\]]*\])?)*)/;

function v2Error(message) {
  const error = new Error(`schemaVersion 2 input error: ${message}`);
  error.code = "V2_INPUT";
  const matched = v2FieldPattern.exec(message);
  error.field = matched ? matched[1] : null;
  throw error;
}

function resolveV2Refs(...args) {
  try {
    return resolveEvidenceRefs(...args);
  } catch (error) {
    if (error instanceof EvidenceRefError) v2Error(error.message);
    throw error;
  }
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

// Validate v2 fields and resolve references against the normalized report.
function validateV2Input(input, report, { stage = "full" } = {}) {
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
    return { id, text, priority, level, status, evidenceRefs, note };
  });

  const candidate = input.candidate;
  if (!candidate || typeof candidate !== "object" || Array.isArray(candidate)) {
    v2Error("candidate is required and must be an object.");
  }
  const cLevel = v2Enum(v2Text(candidate.level, "candidate.level"), v2CandidateLevels, "candidate.level");
  const contribution = v2Array(candidate.contribution, "candidate.contribution").map((raw, index) => {
    const field = `candidate.contribution[${index}]`;
    const id = v2Text(raw?.id, `${field}.id`, { singleLine: true });
    if (!id.startsWith("contrib-")) v2Error(`${field}.id must start with "contrib-".`);
    const text = v2Text(raw.text, `${field}.text`);
    const source = v2Enum(v2Text(raw.source, `${field}.source`), new Set(["chat", "uploaded-doc"]), `${field}.source`);
    const quote = source === "chat"
      ? v2Text(raw.quote, `${field}.quote`)
      : (raw.quote === undefined ? "" : v2Text(raw.quote, `${field}.quote`));
    return { id, text, source, quote };
  });
  const metrics = v2Array(candidate.metrics, "candidate.metrics").map((raw, index) => {
    const field = `candidate.metrics[${index}]`;
    const id = v2Text(raw?.id, `${field}.id`, { singleLine: true });
    if (!id.startsWith("metric-")) v2Error(`${field}.id must start with "metric-".`);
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
    const id = v2Text(raw?.id, `${field}.id`, { singleLine: true });
    if (!id.startsWith("avoid-")) v2Error(`${field}.id must start with "avoid-".`);
    return { id, text: v2Text(raw.text, `${field}.text`, { singleLine: true }) };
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
      name: v2Text(raw.name, "project.name", { singleLine: true }),
      kind: optional(raw.kind, "kind"),
      role: optional(raw.role, "role"),
      period: optional(raw.period, "period"),
      repo: optional(raw.repo, "repo"),
      stack: v2Array(raw.stack ?? [], "project.stack").map(
        (entry, index) => v2Text(entry, `project.stack[${index}]`, { singleLine: true }),
      ),
    };
  })();
  const decision = input.decision;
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

  const rawMatches = v2Array(input.matches, "matches");
  const knownTitles = new Set(rawMatches.map((match, index) => v2Text(match?.title, `matches[${index}].title`, { singleLine: true })));
  const highlightTitles = new Set();
  for (const [index, highlight] of decisionData.highlights.entries()) {
    if (highlightTitles.has(highlight)) {
      v2Error(`decision.highlights[${index}] duplicates ${JSON.stringify(highlight)}; list each highlight once.`);
    }
    highlightTitles.add(highlight);
    if (!knownTitles.has(highlight)) {
      v2Error(`decision.highlights contains ${JSON.stringify(highlight)} which is not any matches[].title.`);
    }
  }

  const sourceIndex = buildEvidenceIndex(report.matches);
  // 证据层级是判断「已证实」的唯一依据，先逐条校验，避免层级缺失时结论无据可依。
  // evidence 本身的必填与引用核对由 buildReport 负责，这里只补 v2 独有的 layer 约束。
  rawMatches.forEach((match, matchIndex) => {
    if (!Array.isArray(match?.evidence)) return;
    match.evidence.forEach((citation, citationIndex) => {
      const field = `matches[${matchIndex}].evidence[${citationIndex}].layer`;
      v2Enum(v2Text(citation?.layer, field, { singleLine: true }), v2EvidenceLayers, field);
    });
  });
  const kindsById = new Map();
  for (const { id } of contribution) kindsById.set(id, "contribution");
  for (const { id } of metrics) kindsById.set(id, "metric");
  for (const id of sourceIndex.keys()) kindsById.set(id, "source");
  const deliverableKinds = new Set(["source", "contribution", "metric"]);
  const jdKinds = new Set(["source"]);

  const deliverables = rawMatches.map((match, index) => {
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

    const resumeBullets = v2Array(match.resumeBullets ?? [], `${field}.resumeBullets`);
    resumeBullets.forEach((raw, bulletIndex) => {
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
        if (!metrics.some((metric) => metric.id === ref)) {
          v2Error(`${bf}.metricsRefs contains ${JSON.stringify(ref)} which is not a candidate.metrics[] id.`);
        }
      }
      if (kind === "result") {
        if (!result) v2Error(`${bf}.kind is "result" but result is empty; add a quantified result or switch kind to "behavior".`);
        if (!metricsRefs.length) v2Error(`${bf}.kind is "result" but metricsRefs is empty; link a metrics id or switch to "behavior".`);
      }
      // 正文或 result 里出现量化数字，就必须能回指 candidate.metrics[]，否则删掉数字改定性描述。
      for (const [fieldName, value] of [["text", text], ["result", result]]) {
        if (value && hasQuantifiedClaim(value) && !metricsRefs.length) {
          v2Error(`${bf}.${fieldName} contains a quantified claim but metricsRefs is empty; move the number into candidate.metrics[] and reference its id, or describe it qualitatively.`);
        }
      }
      if (layer === "source" && firstPersonClaim.test(text)) {
        v2Error(`${bf}.layer is "source" but text uses a first-person contributor claim; use third person or move to "user-confirmed".`);
      }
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
    const followups = v2Array(match.followups ?? [], `${field}.followups`);
    followups.forEach((raw, followupIndex) => {
      const ff = `${field}.followups[${followupIndex}]`;
      const parentIndex = raw?.parentIndex;
      if (!Number.isSafeInteger(parentIndex) || parentIndex < 0 || parentIndex >= questionCount) {
        v2Error(`${ff}.parentIndex must index into ${field}.questions (0..${Math.max(0, questionCount - 1)}); got ${JSON.stringify(parentIndex)}.`);
      }
      v2Text(raw.question, `${ff}.question`, { singleLine: true });
      v2Text(raw.answer, `${ff}.answer`);
      checkAvoid(raw.answer, `${ff}.answer`);
      if (raw.whenUnknown !== undefined) v2Text(raw.whenUnknown, `${ff}.whenUnknown`);
      // trigger 是讲稿里的原句片段，渲染时据此埋“打断点”；必须真的出现在讲稿里。
      if (raw.trigger !== undefined) {
        const trigger = v2Text(raw.trigger, `${ff}.trigger`, { singleLine: true });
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
    });
    return { pitch, scripts, scriptRefs, resumeBullets, followups };
  });
  const resolvedJdItems = jdItems.map(({ evidenceRefs, ...item }, index) => {
    const field = `jd.items[${index}].evidenceRefs`;
    const levelField = `jd.items[${index}].level`;
    const refs = resolveV2Refs(evidenceRefs, kindsById, sourceIndex, jdKinds, field);
    if ((item.level === "verified" || item.level === "partial") && !refs.length) {
      v2Error(`${field} requires at least one source evidence reference for level "${item.level}".`);
    }
    const layers = new Set(refs.flatMap((ref) => ref.citations.map((citation) => citation.layer)));
    // 已证实 / 部分证实都要读到关键实现：只引入口（路由、导出函数、CLI 注册）最多算未证实。
    if ((item.level === "verified" || item.level === "partial") && !layers.has(implementationLayer)) {
      v2Error(`${levelField} is "${item.level}" but its evidenceRefs contain no "implementation" layer citation; entry-level evidence (route registration, exported function, CLI command) supports "unverified" at most. Cite the handler, DDL or data-access lines and mark them layer "implementation", or lower the level.`);
    }
    // 已证实还要求「接进去了」或「跑过」：接入（启动注册、路由挂载、迁移）或运行（测试、基准、部署记录）。
    if (item.level === "verified" && !wiringLayers.some((layer) => layers.has(layer))) {
      v2Error(`${levelField} is "verified" but cites no "integration" or "runtime" evidence; "verified" means the implementation is wired in (startup registration, route mounting, migration) or exercised (test, benchmark, run record). Add such a citation or use "partial".`);
    }
    const linkedTitles = new Set(refs.flatMap((ref) => ref.matchTitles));
    const matchTitles = report.matches.filter(({ title }) => linkedTitles.has(title)).map(({ title }) => title);
    return { ...item, refs, matchTitles };
  });

  // 结论与证据必须一致：一条必备要求都没证实，就不能建议直接投。
  if (decisionData.action.type === "apply") {
    const mustItems = resolvedJdItems.filter((item) => item.priority === "must");
    const evidenced = mustItems.filter((item) => item.level === "verified" || item.level === "partial");
    if (mustItems.length && !evidenced.length) {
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

  return {
    jdSource, jdLabel, jdItems: resolvedJdItems, cLevel,
    cLevelLabel: candidateLevelLabels[cLevel], contribution, metrics, avoid, project,
    decision: decisionData, deliverables,
    jdCoverage: summarizeJdCoverage(resolvedJdItems),
    stage,
  };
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
  return {
    ...validated,
    deliverablesByTitle,
    gaps: report.gaps,
    coverageDetail: formatCoverageDetail(validated.jdCoverage),
    coverageBrief: formatCoverageBrief(validated.jdCoverage),
  };
}

export { validateV2Input, buildV2Data, formatBulletProvenance };
