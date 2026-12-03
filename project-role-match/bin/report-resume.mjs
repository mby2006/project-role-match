const minimumLength = 20;
const maximumLength = 80;
const genericOpening = /^(?:[\p{P}\p{S}\s])*(负责|参与|使用)/u;

function normalizeKeyword(value) {
  return value.normalize("NFKC").toLowerCase().replace(/\s+/gu, " ").trim();
}

function keywordPattern(keyword) {
  const normalized = normalizeKeyword(keyword);
  const literal = normalized.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  // Allow English terms beside Chinese text, but don't count Java inside JavaScript.
  const start = /^[a-z0-9_]/.test(normalized) ? "(?<![a-z0-9_])" : "";
  const end = /[a-z0-9_+#]$/.test(normalized) ? "(?![a-z0-9_+#])" : "";
  return new RegExp(start + literal + end, "u");
}

export function buildResume(project, bullets, jdItems) {
  const meta = project ? [
    ["项目", project.name + (project.kind ? `（${project.kind}）` : "")],
    ["角色", project.role],
    ["时间", project.period],
    ["技术栈", project.stack.join("、")],
    ["仓库", project.repo],
  ].filter(([, value]) => value) : [];
  const plain = [
    ...(meta.length ? [...meta.map(([label, value]) => `${label}：${value}`), ""] : []),
    ...bullets.map(({ text }) => `- ${text}`),
  ].join("\n");
  const writing = bullets.flatMap(({ text }, index) => {
    const lead = genericOpening.exec(text.normalize("NFKC"))?.[1];
    const length = [...text.replace(/\s/gu, "")].length;
    const issues = [];
    if (length < minimumLength || length > maximumLength) {
      issues.push(`${length} 字，建议 ${minimumLength}–${maximumLength} 字`);
    }
    if (lead) issues.push(`以「${lead}」开头，改写为具体动作、实现方式和可证实的结果`);
    return issues.length ? [{ number: index + 1, issues }] : [];
  });
  const bulletTexts = bullets.map(({ text }) => normalizeKeyword(text));
  const keywords = jdItems.filter(({ priority }) => priority === "must").map(({ id, level, keywords }) => ({
    id,
    evidenced: level === "verified" || level === "partial",
    terms: keywords.map((keyword) => {
      const pattern = keywordPattern(keyword);
      const bullets = bulletTexts.flatMap((text, index) => pattern.test(text) ? [index + 1] : []);
      return { keyword, bullets };
    }),
  }));
  return { bullets, meta, plain, writing, keywords };
}

export function describeKeywordCoverage({ terms, evidenced }) {
  if (!terms.length) return "未配置关键词";
  return terms.map(({ keyword, bullets }) => bullets.length
    ? `${keyword}（第 ${bullets.join("、")} 条）`
    : `${keyword}（未覆盖${evidenced ? "" : "，待补项目证据"}）`).join("；");
}
