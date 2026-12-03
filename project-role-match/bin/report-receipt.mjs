import { createHash } from "node:crypto";
import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";

export const receiptSchema = "project-role-match.receipt/1";

function sha256(content) {
  return createHash("sha256").update(content).digest("hex");
}

function normalizeLines(text) {
  return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

function artifactRecord(root, path, content) {
  return {
    path: relative(root, path).split(sep).join("/"),
    sha256: sha256(content),
    bytes: Buffer.byteLength(content, "utf8"),
  };
}

export function buildReceipt({ root, report, toolVersion, paths }) {
  const questions = report.reportData.matches.reduce(
    (total, match) => total + match.questions.length,
    0,
  );
  // v2 记录每条引用的位置与摘录哈希，供 verify --check-sources 检测源码变更。
  const sourceSnapshots = report.schemaVersion === "2"
    ? report.reportData.matches.flatMap((match) =>
        match.evidence.map(({ path, startLine, endLine, excerptSha256 }) => ({
          path,
          startLine,
          endLine,
          sha256: excerptSha256,
        })),
      )
    : null;
  // 回执不只记质量门禁：把岗位要求的分级与亮点一并存下来，compare 才能比较两次报告的结论，
  // 而不必重新读源码（那样等于重跑一遍分析）。
  const comparisonSnapshot = report.schemaVersion === "2" && report.v2
    ? {
        jd: {
          source: report.v2.jdSource,
          label: report.v2.jdLabel,
          items: report.v2.jdItems.map(({ id, text, priority, level }) => ({ id, text, priority, level })),
        },
        coverage: report.v2.jdCoverage,
        highlights: report.v2.decision?.highlights ?? [],
        project: report.v2.project
          ? {
              name: report.v2.project.name,
              role: report.v2.project.role,
              period: report.v2.project.period,
            }
          : null,
      }
    : null;
  return {
    schema: receiptSchema,
    tool: { name: "project-role-match", version: toolVersion },
    generatedAt: new Date().toISOString(),
    ok: true,
    role: report.role,
    basis: report.reportData.basis,
    scope: report.reportData.scope,
    revision: report.reportData.revision,
    declaredCoverage: report.coverage ?? null,
    summary: {
      matches: report.matches,
      citations: report.citations,
      questions,
      categories: report.reportData.summary.map(({ category }) => category),
      gaps: report.reportData.gaps.length,
    },
    ...(comparisonSnapshot ?? {}),
    // 分析时的仓库状态：compare 看结论变化，git 看代码基线，两者合起来才是一次可复现的复盘。
    ...(report.git ? { git: { head: report.git.head, dirty: report.git.dirty } } : {}),
    ...(sourceSnapshots ? { sources: sourceSnapshots } : {}),
    ...(report.stage && report.stage !== "full" ? { stage: report.stage } : {}),
    quality: {
      profile: report.quality.profile,
      ok: report.quality.ok,
      gates: report.quality.gates,
      errors: report.quality.errors,
      warnings: report.quality.warnings,
    },
    artifacts: {
      markdown: artifactRecord(root, paths.markdownPath, report.markdown),
      html: artifactRecord(root, paths.htmlPath, report.html),
      ...(paths.drillPath && report.drillHtml
        ? { drill: artifactRecord(root, paths.drillPath, report.drillHtml) }
        : {}),
      ...(paths.inputPath && report.inputJson
        ? { input: artifactRecord(root, paths.inputPath, report.inputJson) }
        : {}),
    },
  };
}

function validArtifactPath(path) {
  if (typeof path !== "string" || !path || /[\\:\u0000-\u001F]/.test(path)) return false;
  const segments = path.split("/");
  if (segments.length < 2 || segments[0] !== ".project-role-match") return false;
  return segments.every(
    (segment) =>
      segment && segment !== "." && segment !== ".." && segment.toLowerCase() !== ".git",
  );
}

async function verifyArtifact(root, kind, artifact, issues) {
  const label = `${kind} artifact`;
  if (!artifact || typeof artifact !== "object") {
    issues.push(`${label} is missing from the receipt.`);
    return { status: "invalid" };
  }
  const { path, sha256: expectedSha256, bytes: expectedBytes } = artifact;
  if (!validArtifactPath(path)) {
    issues.push(`${label} has an invalid project-relative path: ${JSON.stringify(path)} (must be under .project-role-match/).`);
    return { path, status: "invalid" };
  }
  if (typeof expectedSha256 !== "string" || !/^[0-9a-f]{64}$/i.test(expectedSha256)) {
    issues.push(`${label} has an invalid sha256: ${JSON.stringify(expectedSha256)}`);
  }
  if (!Number.isSafeInteger(expectedBytes) || expectedBytes < 0) {
    issues.push(`${label} has an invalid byte count: ${JSON.stringify(expectedBytes)}`);
  }

  let resolved;
  try {
    resolved = await realpath(join(root, path));
  } catch (error) {
    if (error.code === "ENOENT") {
      issues.push(`${label} does not exist: ${path}`);
      return { path, status: "missing", expectedSha256, expectedBytes };
    }
    throw error;
  }
  const resolvedPath = relative(root, resolved).split(sep).join("/");
  if (isAbsolute(resolvedPath) || !validArtifactPath(resolvedPath)) {
    issues.push(`${label} is outside the permitted project paths: ${path}`);
    return { path, status: "outside", expectedSha256, expectedBytes };
  }
  if (!(await stat(resolved)).isFile()) {
    issues.push(`${label} is not a file: ${path}`);
    return { path, status: "invalid", expectedSha256, expectedBytes };
  }

  const content = await readFile(resolved);
  const actualSha256 = sha256(content);
  const actualBytes = content.byteLength;
  if (actualSha256 !== expectedSha256?.toLowerCase()) {
    issues.push(`Artifact hash mismatch for ${path}: expected ${expectedSha256}, got ${actualSha256}`);
  }
  if (actualBytes !== expectedBytes) {
    issues.push(
      `Artifact size mismatch for ${path}: expected ${expectedBytes} bytes, got ${actualBytes}`,
    );
  }
  return {
    path,
    status:
      actualSha256 === expectedSha256?.toLowerCase() && actualBytes === expectedBytes
        ? "match"
        : "mismatch",
    expectedSha256,
    actualSha256,
    expectedBytes,
    actualBytes,
  };
}

function validSourcePath(path) {
  if (typeof path !== "string" || !path || /[\\:\u0000-\u001F]/.test(path)) return false;
  return path.split("/").every(
    (segment) =>
      segment && segment !== "." && segment !== ".." &&
      segment.toLowerCase() !== ".git" &&
      segment.toLowerCase() !== ".project-role-match",
  );
}

// 只报告、不阻断：源码变动说明报告引用已过期，应由用户决定是否重跑。
async function verifySources(root, sources) {
  const cache = new Map();
  const stale = [];
  let checked = 0;

  for (const entry of sources) {
    const path = entry?.path;
    const { startLine, endLine, sha256: expected } = entry ?? {};
    if (!validSourcePath(path)) {
      stale.push({ path, status: "invalid-path" });
      continue;
    }
    if (
      !Number.isSafeInteger(startLine) || !Number.isSafeInteger(endLine) ||
      startLine < 1 || endLine < startLine
    ) {
      stale.push({ path, startLine, endLine, status: "invalid-lines" });
      continue;
    }
    let lines = cache.get(path);
    if (!lines) {
      let resolved;
      try {
        resolved = await realpath(join(root, path));
      } catch (error) {
        stale.push({ path, startLine, endLine, status: error.code === "ENOENT" ? "missing" : "unreadable" });
        continue;
      }
      const resolvedPath = relative(root, resolved);
      if (isAbsolute(resolvedPath) || resolvedPath.split(sep).includes("..")) {
        stale.push({ path, startLine, endLine, status: "outside" });
        continue;
      }
      lines = normalizeLines(await readFile(resolved, "utf8")).split("\n");
      cache.set(path, lines);
    }
    const actual = lines.slice(startLine - 1, endLine).join("\n");
    checked += 1;
    if (sha256(actual) !== String(expected).toLowerCase()) {
      stale.push({ path, startLine, endLine, status: "mismatch" });
    }
  }

  return { ok: stale.length === 0, checked, stale };
}

export async function verifyReceipt({ root, receipt, checkSources = false }) {
  if (receipt?.schema !== receiptSchema) {
    throw new Error(`Unsupported receipt schema: ${JSON.stringify(receipt?.schema)}`);
  }
  const issues = [];
  if (receipt.ok !== true) issues.push("Receipt does not record a successful write.");
  if (receipt.quality?.ok !== true) issues.push("Receipt quality gate is not passing.");

  const artifacts = {};
  // drill 页是 v2 完整版新增的第三个产物；老回执没有它，跳过而不是判失败。
  const kinds = [
    "markdown", "html",
    ...(receipt.artifacts?.drill ? ["drill"] : []),
    ...(receipt.artifacts?.input ? ["input"] : []),
  ];
  for (const kind of kinds) {
    artifacts[kind] = await verifyArtifact(root, kind, receipt.artifacts?.[kind], issues);
  }

  if (issues.length) {
    throw new Error(["Receipt verification failed:", ...issues.map((issue) => `- ${issue}`)].join("\n"));
  }
  const verified = {
    ok: true,
    quality: receipt.quality,
    summary: receipt.summary,
    artifacts,
  };
  if (checkSources) {
    verified.sources = Array.isArray(receipt.sources)
      ? await verifySources(root, receipt.sources)
      : {
          ok: true,
          checked: 0,
          stale: [],
          note: "该回执未记录引用快照（v1 报告不支持源码变更检测）。",
        };
  }
  return verified;
}
