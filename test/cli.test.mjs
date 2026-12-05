import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { cp, mkdir, mkdtemp, readFile, readdir, realpath, rename, rm, rmdir, stat, symlink, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import test from "node:test";
import { runInNewContext } from "node:vm";

const run = promisify(execFile);
const skill = fileURLToPath(new URL("../project-role-match/", import.meta.url));
const cli = join(skill, "bin", "project-role-match.mjs");
const example = fileURLToPath(new URL("../examples/booking/", import.meta.url));
const input = fileURLToPath(new URL("../examples/booking-report.json", import.meta.url));

async function workspace(t) {
  const parent = await realpath(tmpdir());
  const folder = await mkdtemp(join(parent, "project-role-match-"));
  t.after(async () => {
    const resolved = await realpath(folder);
    assert.equal(dirname(resolved), parent);
    assert.ok(basename(resolved).startsWith("project-role-match-"));
    await rm(resolved, { recursive: true });
  });
  return folder;
}

function invoke(command, root, manifest = input, entry = cli, args = []) {
  return run(process.execPath, [entry, command, "--root", root, "--input", manifest, ...args]);
}

function verifyCommand(root, receiptPath, entry = cli) {
  return run(process.execPath, [entry, "verify", "--root", root, "--receipt", receiptPath]);
}

async function copyExample(destination) {
  await cp(example, destination, {
    recursive: true,
    filter: (source) => !source.split(sep).includes(".project-role-match"),
  });
}

async function draft(folder, edit) {
  const manifest = JSON.parse(await readFile(input, "utf8"));
  edit(manifest);
  const path = join(folder, "input.json");
  await writeFile(path, JSON.stringify(manifest), "utf8");
  return path;
}

test("the copied skill works from a project-local installation", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "target project");
  await copyExample(root);
  const installed = join(root, ".claude", "skills", "project-role-match");
  await cp(skill, installed, { recursive: true });
  const unrelatedPackage = JSON.stringify({ name: "unrelated-package", version: "9.9.9" });
  await writeFile(join(root, ".claude", "package.json"), unrelatedPackage, "utf8");
  // The installed CLI's ../../package.json resolves next to the skill directory.
  await writeFile(join(dirname(installed), "package.json"), unrelatedPackage, "utf8");
  const entry = join(installed, "bin", "project-role-match.mjs");
  const health = await run(process.execPath, [entry, "doctor"]);
  assert.equal(JSON.parse(health.stdout).ok, true);

  const check = await invoke("check", root, input, entry);
  const checked = JSON.parse(check.stdout);
  assert.equal(checked.ok, true);
  assert.equal(checked.matches, 1);
  assert.equal(checked.citations, 3);
  assert.equal(checked.quality.profile, "standard");
  assert.deepEqual(checked.quality.errors, []);
  assert.deepEqual(checked.quality.warnings, []);
  assert.deepEqual(
    checked.quality.gates.map(({ id, status }) => [id, status]),
    [
      ["citations", "pass"],
      ["structure", "pass"],
      ["questions", "pass"],
      ["coverage", "pass"],
    ],
  );
  const strict = JSON.parse(
    (await invoke("check", root, input, entry, ["--quality", "strict"])).stdout,
  );
  assert.equal(strict.ok, true);
  assert.deepEqual(strict.quality.errors, []);
  await assert.rejects(stat(join(root, ".project-role-match")), { code: "ENOENT" });
  const result = JSON.parse((await invoke("write", root, input, entry)).stdout);
  assert.equal(dirname(result.path), join(root, ".project-role-match"));
  assert.equal(dirname(result.htmlPath), join(root, ".project-role-match"));
  assert.equal(result.path.replace(/\.md$/, ""), result.htmlPath.replace(/\.html$/, ""));
  const content = await readFile(result.path, "utf8");
  assert.match(content, /后端开发 · 项目源码匹配报告/);
  assert.match(content, /\[schema\.sql\]\(\.\.\/schema\.sql\)（第 5 行）/);
  assert.match(content, /第 6–7 行/);
  assert.match(content, /## 岗位匹配总览[\s\S]*数据库与数据一致性[\s\S]*## 知识点详解/);
  assert.match(content, /#### 执行流程[\s\S]*#### 设计取舍[\s\S]*#### 适用边界/);
  assert.match(content, /##### 3\. 如何验证重复请求的行为？[\s\S]*断言最终只有一行/);
  const html = await readFile(result.htmlPath, "utf8");
  assert.match(html, /<title>后端开发 · 项目源码匹配报告<\/title>/);
  assert.match(html, /href="\.\.\/schema\.sql"/);
  assert.match(html, /第 6–7 行/);
  assert.match(html, /<details class="qa">/);
  assert.match(html, /<section class="gaps" id="gaps">/);
  assert.doesNotMatch(html, /https?:\/\//);
  assert.equal(dirname(result.receiptPath), join(root, ".project-role-match"));
  assert.equal(result.path.replace(/\.md$/, ""), result.receiptPath.replace(/\.receipt\.json$/, ""));
  const receipt = JSON.parse(await readFile(result.receiptPath, "utf8"));
  assert.equal(receipt.schema, "project-role-match.receipt/1");
  assert.equal(receipt.ok, true);
  assert.equal(typeof receipt.tool.version, "string");
  const packageJson = JSON.parse(await readFile(new URL("../package.json", import.meta.url), "utf8"));
  assert.equal(receipt.tool.version, packageJson.version);
  assert.equal(receipt.role, "后端开发");
  assert.equal(receipt.quality.profile, "standard");
  assert.deepEqual(receipt.quality.errors, []);
  assert.deepEqual(receipt.quality.warnings, []);
  assert.deepEqual(
    receipt.quality.gates.map(({ id, status }) => [id, status]),
    [
      ["citations", "pass"],
      ["structure", "pass"],
      ["questions", "pass"],
      ["coverage", "pass"],
    ],
  );
  assert.equal(receipt.summary.matches, 1);
  assert.equal(receipt.summary.citations, 3);
  assert.equal(receipt.summary.questions, 3);
  assert.deepEqual(receipt.summary.categories, ["数据库与数据一致性"]);
  assert.equal(receipt.summary.gaps, 1);
  assert.equal(receipt.declaredCoverage, null);
  assert.match(receipt.artifacts.markdown.path, /^\.project-role-match\/.+\.md$/);
  assert.match(receipt.artifacts.html.path, /^\.project-role-match\/.+\.html$/);
  assert.equal(
    receipt.artifacts.markdown.sha256,
    createHash("sha256").update(content, "utf8").digest("hex"),
  );
  assert.equal(
    receipt.artifacts.html.sha256,
    createHash("sha256").update(html, "utf8").digest("hex"),
  );
  assert.equal(receipt.artifacts.markdown.bytes, Buffer.byteLength(content, "utf8"));
  assert.equal(receipt.artifacts.html.bytes, Buffer.byteLength(html, "utf8"));
  assert.ok(!Number.isNaN(Date.parse(receipt.generatedAt)));
  const verified = JSON.parse((await verifyCommand(root, result.receiptPath, entry)).stdout);
  assert.equal(verified.ok, true);
  assert.equal(verified.quality.profile, "standard");
  assert.equal(verified.artifacts.markdown.status, "match");
  assert.equal(verified.artifacts.html.status, "match");
  assert.equal(verified.artifacts.markdown.actualSha256, receipt.artifacts.markdown.sha256);
  assert.equal(verified.artifacts.html.actualBytes, receipt.artifacts.html.bytes);
});

test("--version and -v print only the tool's semantic version", async () => {
  const { stdout, stderr } = await run(process.execPath, [cli, "--version"]);
  assert.match(stdout.trimEnd(), /^\d+\.\d+\.\d+$/);
  assert.equal(stderr, "");
  assert.equal((await run(process.execPath, [cli, "-v"])).stdout, stdout);
});

test("reports can cover more than five topics and accept older entries", async (t) => {
  const folder = await workspace(t);
  const manifest = await draft(folder, (report) => {
    const { title, requirement, finding, interview, evidence } = report.matches[0];
    report.matches = Array.from({ length: 6 }, (_, index) => ({
      title: `${title} ${index + 1}`, requirement, finding, interview, evidence,
    }));
  });
  const checked = JSON.parse((await invoke("check", example, manifest)).stdout);
  assert.equal(checked.ok, true);
  assert.equal(checked.matches, 6);
  assert.equal(checked.citations, 18);
  assert.equal(checked.quality.profile, "standard");
  assert.deepEqual(checked.quality.errors, []);
  assert.ok(checked.quality.warnings.length >= 6);
  await assert.rejects(
    invoke("check", example, manifest, cli, ["--quality", "strict"]),
    /missing category/,
  );
  const root = join(folder, "project");
  await copyExample(root);
  const result = JSON.parse((await invoke("write", root, manifest)).stdout);
  assert.match(result.htmlPath, /\.html$/);
  assert.doesNotMatch(
    await readFile(result.htmlPath, "utf8"),
    /执行流程|设计取舍|适用边界|<details class="qa">/,
  );
  assert.doesNotMatch(
    await readFile(result.path, "utf8"),
    /#### 执行流程|#### 设计取舍|#### 适用边界/,
  );
});

test("strict quality gate blocks incomplete structures", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyExample(root);
  const manifest = await draft(folder, (report) => {
    delete report.matches[0].analysis;
    delete report.matches[0].questions;
  });
  await assert.rejects(
    invoke("write", root, manifest, cli, ["--quality", "strict"]),
    /Quality gate failed \(strict\):[\s\S]*analysis[\s\S]*questions/,
  );
  await assert.rejects(stat(join(root, ".project-role-match")), { code: "ENOENT" });
});

test("strict quality gate requires three interview questions", async (t) => {
  const folder = await workspace(t);
  const manifest = await draft(folder, (report) => {
    report.matches[0].questions = report.matches[0].questions.slice(0, 2);
  });
  await assert.rejects(
    invoke("check", example, manifest, cli, ["--quality", "strict"]),
    /at least 3 required/,
  );
});

test("strict coverage gate accepts declared coverage and rejects uncovered domains", async (t) => {
  const folder = await workspace(t);
  const makeMatches = (report) => {
    const match = report.matches[0];
    report.matches = [1, 2, 3].map((index) => ({
      ...structuredClone(match),
      title: `${match.title} ${index}`,
    }));
    report.gaps = ["示例范围有限。"];
  };

  const manifest = await draft(folder, (report) => {
    makeMatches(report);
  });
  const standard = JSON.parse((await invoke("check", example, manifest)).stdout);
  assert.equal(standard.quality.errors.length, 0);
  assert.match(standard.quality.warnings.join("\n"), /distinct categories/);
  await assert.rejects(
    invoke("check", example, manifest, cli, ["--quality", "strict"]),
    /distinct categories/,
  );

  const narrow = await draft(folder, (report) => {
    makeMatches(report);
    report.coverage = ["数据库与数据一致性"];
  });
  const declared = JSON.parse(
    (await invoke("check", example, narrow, cli, ["--quality", "strict"])).stdout,
  );
  assert.equal(declared.ok, true);
  assert.deepEqual(declared.quality.errors, []);

  const uncovered = await draft(folder, (report) => {
    makeMatches(report);
    report.coverage = ["数据库与数据一致性", "并发与故障处理"];
  });
  await assert.rejects(
    invoke("check", example, uncovered, cli, ["--quality", "strict"]),
    /declared coverage "并发与故障处理"/,
  );
});

test("duplicate match titles are rejected", async (t) => {
  const folder = await workspace(t);
  const manifest = await draft(folder, (report) => {
    report.matches.push(structuredClone(report.matches[0]));
  });
  await assert.rejects(
    invoke("check", example, manifest),
    /duplicates the title of matches\[0\]/,
  );
});

test("unknown quality profiles are rejected", async () => {
  await assert.rejects(
    invoke("check", example, input, cli, ["--quality", "deep"]),
    /--quality must be/,
  );
});

test("a nonexistent payment handler cannot be cited", async (t) => {
  const folder = await workspace(t);
  const manifest = await draft(folder, (report) => {
    report.matches[0].evidence[0].path = "payments/PayController.java";
  });
  await assert.rejects(invoke("write", folder, manifest), /Source file does not exist: payments\/PayController\.java/);
  await assert.rejects(stat(join(folder, ".project-role-match")), { code: "ENOENT" });
});

test("a real file with the wrong excerpt or line number is rejected", async (t) => {
  const folder = await workspace(t);
  const manifest = await draft(folder, (report) => {
    report.matches[0].evidence[1].startLine -= 1;
  });
  await assert.rejects(invoke("check", example, manifest), /Source excerpt does not match bookings\.mjs:5–6/);
});

test("concurrent runs preserve every artifact", async (t) => {
  const folder = await workspace(t);
  await copyExample(folder);
  const results = await Promise.all([invoke("write", folder), invoke("write", folder)]);
  const parsed = results.map(({ stdout }) => JSON.parse(stdout));
  const paths = parsed.map(({ path }) => path);
  const htmlPaths = parsed.map(({ htmlPath }) => htmlPath);
  const receiptPaths = parsed.map(({ receiptPath }) => receiptPath);
  assert.notEqual(paths[0], paths[1]);
  assert.notEqual(htmlPaths[0], htmlPaths[1]);
  assert.notEqual(receiptPaths[0], receiptPaths[1]);
  assert.equal((await readdir(join(folder, ".project-role-match"))).length, 6);
  assert.match(paths.find((path) => path.endsWith("-2.md")) ?? "", /后端开发-2\.md$/);
  assert.match(htmlPaths.find((path) => path.endsWith("-2.html")) ?? "", /后端开发-2\.html$/);
  assert.match(
    receiptPaths.find((path) => path.endsWith("-2.receipt.json")) ?? "",
    /后端开发-2\.receipt\.json$/,
  );
  assert.equal(await readFile(paths[0], "utf8"), await readFile(paths[1], "utf8"));
  assert.equal(await readFile(htmlPaths[0], "utf8"), await readFile(htmlPaths[1], "utf8"));
  const receipts = await Promise.all(
    receiptPaths.map(async (path) => JSON.parse(await readFile(path, "utf8"))),
  );
  assert.deepEqual(receipts[0].summary, receipts[1].summary);
  assert.deepEqual(receipts[0].quality, receipts[1].quality);
  assert.equal(
    receipts[0].artifacts.markdown.sha256,
    receipts[1].artifacts.markdown.sha256,
  );
  assert.equal(receipts[0].artifacts.html.sha256, receipts[1].artifacts.html.sha256);
});

function preloadFileFault(code) {
  const script = `import fs from 'node:fs/promises';
    import { syncBuiltinESMExports } from 'node:module';
    ${code}
    syncBuiltinESMExports();`;
  return `data:text/javascript,${encodeURIComponent(script)}`;
}

for (const [phase, code, operation] of [
  ["write", "ENOSPC", `
    await writeFile(path, data.slice(0, 32), options);
    throw failure;`],
  ["close", "EIO", `
    const file = await fs.open(path, options.flag);
    const close = file.close.bind(file);
    // Release the real handle before reporting a close failure so Windows can unlink the file.
    file.close = async () => {
      await close();
      throw failure;
    };
    try {
      await file.writeFile(data, options.encoding);
    } finally {
      await file.close();
    }`],
]) {
  test(`staged ${phase} failure leaves no published files and permits a retry`, async (t) => {
    const root = await workspace(t);
    await copyV2Project(root);
    const directory = join(root, ".project-role-match");
    const message = `injected staged ${phase} failure`;
    const preload = preloadFileFault(`
      import { basename, dirname } from 'node:path';
      const writeFile = fs.writeFile;
      fs.writeFile = async (path, data, options) => {
        if (!basename(dirname(path)).startsWith('.pending-') || !path.endsWith('.html')) {
          return writeFile(path, data, options);
        }
        const failure = Object.assign(new Error(${JSON.stringify(message)}), { code: ${JSON.stringify(code)} });
        ${operation}
      };`);

    const writeArgs = [cli, "write", "--root", root, "--input", v2Input, "--quality", "strict", "--json-errors"];
    await assert.rejects(run(process.execPath, ["--import", preload, ...writeArgs]), (error) => {
      assert.equal(error.code, 1);
      assert.equal(error.stdout, "");
      assert.deepEqual(JSON.parse(error.stderr), { ok: false, code, field: null, message });
      return true;
    });
    assert.deepEqual(await readdir(directory), []);

    const written = JSON.parse((await run(process.execPath, writeArgs)).stdout);
    assert.doesNotMatch(basename(written.receiptPath), /-2\.receipt\.json$/);
    assert.equal(JSON.parse((await verifyCommand(root, written.receiptPath)).stdout).ok, true);

    const existing = (await readdir(directory)).sort();
    const compareArgs = [cli, "compare", "--root", root, "--before", written.receiptPath, "--after", written.receiptPath];
    await assert.rejects(run(process.execPath, ["--import", preload, ...compareArgs]), (error) => {
      assert.equal(error.code, 1);
      assert.equal(error.stdout, "");
      assert.ok(error.stderr.includes(`project-role-match: ${message}`));
      return true;
    });
    assert.deepEqual((await readdir(directory)).sort(), existing);
    assert.equal(JSON.parse((await verifyCommand(root, written.receiptPath)).stdout).ok, true);

    const compared = JSON.parse((await run(process.execPath, compareArgs)).stdout);
    assert.match(basename(compared.htmlPath), /-compare\.html$/);
    assert.match(await readFile(compared.htmlPath, "utf8"), /两次报告对比/);
  });
}

test("an interrupted publication leaves complete files and reserved staging for a retry", async (t) => {
  const root = await workspace(t);
  await copyV2Project(root);
  const preload = preloadFileFault(`
    const link = fs.link;
    fs.link = async (...args) => {
      await link(...args);
      process.exit(99);
    };`);
  const directory = join(root, ".project-role-match");
  const writeArgs = [cli, "write", "--root", root, "--input", v2Input];
  await assert.rejects(run(process.execPath, ["--import", preload, ...writeArgs]), { code: 99 });

  const getList = async () => JSON.parse((await run(process.execPath, [cli, "list", "--root", root])).stdout);
  const interrupted = await getList();
  assert.equal(interrupted.count, 0);
  assert.equal(interrupted.pending.length, 1);
  const staging = join(root, interrupted.pending[0]);
  const staged = await readdir(staging);
  const markdown = staged.find((name) => name.endsWith(".md"));
  assert.equal(staged.length, 5);
  assert.deepEqual((await readdir(directory)).sort(), [basename(staging), markdown].sort());
  assert.match(await readFile(join(directory, markdown), "utf8"), /# Java 后端工程师/);
  assert.deepEqual(await readFile(join(directory, markdown)), await readFile(join(staging, markdown)));

  const retry = JSON.parse((await run(process.execPath, writeArgs)).stdout);
  assert.match(retry.receiptPath, /-2\.receipt\.json$/);
  assert.equal(JSON.parse((await verifyCommand(root, retry.receiptPath)).stdout).ok, true);
  assert.deepEqual((await getList()).pending, interrupted.pending);

  const compareArgs = [cli, "compare", "--root", root, "--before", retry.receiptPath, "--after", retry.receiptPath];
  await assert.rejects(run(process.execPath, ["--import", preload, ...compareArgs]), { code: 99 });
  const compareStaging = (await getList()).pending.find((path) => path.endsWith("-compare"));
  const compareFiles = await readdir(join(root, compareStaging));
  assert.equal(compareFiles.length, 2);
  const compareMarkdown = compareFiles.find((name) => name.endsWith(".md"));
  const compareHtml = compareFiles.find((name) => name.endsWith(".html"));
  assert.match(await readFile(join(directory, compareMarkdown), "utf8"), /# 两次报告对比/);
  await assert.rejects(stat(join(directory, compareHtml)), { code: "ENOENT" });
  const comparison = JSON.parse((await run(process.execPath, compareArgs)).stdout);
  assert.match(comparison.htmlPath, /-compare-2\.html$/);
});

test("publication reports both a collision and a failed rollback", async (t) => {
  const root = await workspace(t);
  await copyExample(root);
  const preload = preloadFileFault(`
    const link = fs.link;
    const unlink = fs.unlink;
    fs.link = async (source, target) => {
      if (target.endsWith('.html')) throw Object.assign(new Error('injected collision'), { code: 'EEXIST' });
      await link(source, target);
    };
    fs.unlink = async (path) => {
      if (path.endsWith('.md')) throw Object.assign(new Error('injected cleanup failure'), { code: 'EPERM' });
      await unlink(path);
    };`);
  await assert.rejects(
    run(process.execPath, ["--import", preload, cli, "write", "--root", root, "--input", input, "--json-errors"]),
    (error) => {
      const payload = JSON.parse(error.stderr);
      assert.equal(payload.ok, false);
      assert.match(payload.message, /injected collision/);
      assert.match(payload.message, /Incomplete cleanup at .*\.pending-/);
      assert.match(payload.message, /\.md: injected cleanup failure/);
      return true;
    },
  );
  const entries = await readdir(join(root, ".project-role-match"));
  assert.equal(entries.length, 2);
  assert.ok(entries.some((name) => name.startsWith(".pending-")));
  assert.ok(entries.some((name) => name.endsWith(".md")));
});

test("source links cannot escape the target repository", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  const outside = join(folder, "outside");
  await copyExample(root);
  await copyExample(outside);
  await symlink(outside, join(root, "linked"), "junction");
  const manifest = await draft(folder, (report) => {
    report.matches[0].evidence[0].path = "linked/bookings.mjs";
  });
  await assert.rejects(invoke("check", root, manifest), /outside the permitted project paths/);
});

test("insufficient evidence can still produce a gap report", async (t) => {
  const folder = await workspace(t);
  const manifest = await draft(folder, (report) => {
    report.matches = [];
    report.gaps = ["暂未找到实际支付入口和回调实现。"];
  });
  const strict = JSON.parse(
    (await invoke("check", folder, manifest, cli, ["--quality", "strict"])).stdout,
  );
  assert.equal(strict.ok, true);
  const result = JSON.parse((await invoke("write", folder, manifest)).stdout);
  assert.equal(result.citations, 0);
  assert.match(await readFile(result.path, "utf8"), /暂无证据充分的匹配点。/);
  assert.match(await readFile(result.htmlPath, "utf8"), /暂无证据充分的匹配点。/);
  const receipt = JSON.parse(await readFile(result.receiptPath, "utf8"));
  assert.equal(receipt.summary.matches, 0);
  assert.equal(receipt.summary.citations, 0);
  assert.equal(receipt.quality.gates[0].id, "citations");
  assert.equal(receipt.quality.gates[0].checked, 0);
});

test("verify detects missing and modified artifacts", async (t) => {
  const folder = await workspace(t);
  await copyExample(folder);
  const written = JSON.parse((await invoke("write", folder)).stdout);
  await rm(written.path);
  await writeFile(written.htmlPath, "changed", "utf8");
  await assert.rejects(
    verifyCommand(folder, written.receiptPath),
    /markdown artifact does not exist[\s\S]*Artifact hash mismatch for .*\.html[\s\S]*Artifact size mismatch/,
  );
});

test("verify rejects artifact paths outside the project", async (t) => {
  const folder = await workspace(t);
  await copyExample(folder);
  const written = JSON.parse((await invoke("write", folder)).stdout);
  const receipt = JSON.parse(await readFile(written.receiptPath, "utf8"));
  receipt.artifacts.markdown.path = "../outside.md";
  await writeFile(written.receiptPath, `${JSON.stringify(receipt)}\n`, "utf8");
  await assert.rejects(
    verifyCommand(folder, written.receiptPath),
    /markdown artifact has an invalid project-relative path/,
  );
});

test("verify rejects project files outside the report directory", async (t) => {
  const folder = await workspace(t);
  await copyExample(folder);
  const written = JSON.parse((await invoke("write", folder)).stdout);
  const receipt = JSON.parse(await readFile(written.receiptPath, "utf8"));
  const path = "bookings.mjs";
  const content = await readFile(join(folder, path));
  receipt.artifacts.markdown = {
    path, sha256: createHash("sha256").update(content).digest("hex"), bytes: content.byteLength,
  };
  await writeFile(written.receiptPath, `${JSON.stringify(receipt)}\n`, "utf8");
  await assert.rejects(
    verifyCommand(folder, written.receiptPath),
    /markdown artifact has an invalid project-relative path: "bookings\.mjs" \(must be under \.project-role-match\/\)/,
  );
});

test("verify rejects unknown receipt schemas", async (t) => {
  const folder = await workspace(t);
  const receiptPath = join(folder, "bad.receipt.json");
  await writeFile(receiptPath, JSON.stringify({ schema: "other/1", ok: true }), "utf8");
  await assert.rejects(verifyCommand(folder, receiptPath), /Unsupported receipt schema/);
});

test("html output escapes report content and stays offline", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyExample(root);
  const manifest = await draft(folder, (report) => {
    report.matches[0].finding = '<script>alert("x")</script>';
  });
  const result = JSON.parse((await invoke("write", root, manifest)).stdout);
  const html = await readFile(result.htmlPath, "utf8");
  assert.doesNotMatch(html, /<script>alert/);
  assert.match(html, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
  assert.doesNotMatch(html, /https?:\/\//);
});

// ---- schemaVersion 2 — evidence-backed interview pack ----

const v2Input = fileURLToPath(new URL("../examples/booking-interviewpack-report.json", import.meta.url));

async function copyV2Project(destination) {
  await cp(example, destination, {
    recursive: true,
    filter: (source) => !source.split(sep).includes(".project-role-match"),
  });
}

async function draftV2(folder, edit) {
  const manifest = JSON.parse(await readFile(v2Input, "utf8"));
  edit(manifest);
  const path = join(folder, "input-v2.json");
  await writeFile(path, JSON.stringify(manifest), "utf8");
  return path;
}

test("verify --check-sources reports stale citations after the source changes", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict"])).stdout);
  const verifyWithSources = async () => JSON.parse((await run(process.execPath, [
    cli, "verify", "--root", root, "--receipt", written.receiptPath, "--check-sources",
  ])).stdout);

  const clean = await verifyWithSources();
  assert.equal(clean.sources.ok, true);
  assert.ok(clean.sources.checked > 0);

  const schemaPath = join(root, "schema.sql");
  await writeFile(schemaPath, `-- 头部注释\n${await readFile(schemaPath, "utf8")}`, "utf8");

  const stale = await verifyWithSources();
  assert.equal(stale.sources.ok, false);
  assert.ok(stale.sources.stale.some(({ path, status }) => path === "schema.sql" && status === "mismatch"));
  // 报告文件本身没被改动，产物校验仍应通过。
  assert.equal(stale.artifacts.markdown.status, "match");
  assert.equal(stale.artifacts.html.status, "match");
});

test("check and verify apply the same source file boundaries", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const sources = join(root, "sources");
  const schema = join(sources, "schema.sql");
  await mkdir(sources);
  await rename(join(root, "schema.sql"), schema);
  const manifest = join(folder, "report.json");
  await writeFile(manifest, (await readFile(v2Input, "utf8")).replaceAll('"schema.sql', '"sources/schema.sql'));
  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  const args = [cli, "verify", "--root", root, "--receipt", written.receiptPath, "--check-sources"];
  const assertStale = async (status) => {
    const output = JSON.parse((await run(process.execPath, args)).stdout);
    assert.equal(output.ok, true);
    assert.equal(output.sources.ok, false);
    assert.deepEqual(output.sources.stale.map(({ path, status }) => ({ path, status })), [
      { path: "sources/schema.sql", status },
    ]);
  };

  const original = join(folder, "original.sql");
  await rename(schema, original);
  await mkdir(schema);
  await assert.rejects(invoke("check", root, manifest), /Source path is not a file/);
  await assertStale("not-file");
  await rmdir(schema);
  await rename(original, schema);

  const reserved = join(root, ".project-role-match", "source-fixture");
  await rename(sources, reserved);
  await symlink(reserved, sources, "junction");
  await assert.rejects(invoke("check", root, manifest), /outside the permitted project paths/);
  await assertStale("outside");
  await assert.rejects(run(process.execPath, [...args, "--fail-on-stale"]), (error) => {
    assert.equal(error.code, 1);
    assert.equal(JSON.parse(error.stdout).ok, false);
    return true;
  });
});

test("verify --check-sources notes that v1 receipts carry no source snapshots", async (t) => {
  const folder = await workspace(t);
  await copyExample(folder);
  const written = JSON.parse((await invoke("write", folder)).stdout);
  const verified = JSON.parse((await run(process.execPath, [
    cli, "verify", "--root", folder, "--receipt", written.receiptPath, "--check-sources",
  ])).stdout);
  assert.equal(verified.sources.ok, true);
  assert.equal(verified.sources.checked, 0);
  assert.match(verified.sources.note, /未记录引用快照/);
});

test("check --json-errors emits a structured field error", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => { delete report.matches[0].pitch; });

  await assert.rejects(
    run(process.execPath, [
      cli, "check", "--root", root, "--input", manifest, "--quality", "strict", "--json-errors",
    ]),
    (error) => {
      const payload = JSON.parse(error.stderr);
      assert.equal(payload.ok, false);
      assert.equal(payload.code, "V2_INPUT");
      assert.equal(payload.field, "matches[0].pitch");
      assert.match(payload.message, /must be a non-empty string/);
      return true;
    },
  );
});

test("check and write --json-errors emit one JSON record for argument errors", async () => {
  for (const [command, args, message] of [
    ["check", ["--unknown-option", "--json-errors"], /Unknown option/],
    ["write", ["--json-errors", "--input"], /argument missing/],
  ]) {
    await assert.rejects(run(process.execPath, [cli, command, ...args]), (error) => {
      assert.equal(error.code, 1);
      assert.equal(error.stdout, "");
      assert.equal(error.stderr.trimEnd().split("\n").length, 1);
      const payload = JSON.parse(error.stderr);
      assert.equal(payload.ok, false);
      assert.equal(payload.field, null);
      assert.match(payload.message, message);
      return true;
    });
  }
  await assert.rejects(run(process.execPath, [cli, "check", "--", "--json-errors"]), (error) => {
    assert.match(error.stderr, /^project-role-match: /);
    return true;
  });
});

test("check without --json-errors keeps the human-readable error plus hint", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => { delete report.matches[0].pitch; });

  await assert.rejects(
    run(process.execPath, [cli, "check", "--root", root, "--input", manifest, "--quality", "strict"]),
    (error) => {
      assert.match(error.stderr, /^project-role-match: /m);
      assert.match(error.stderr, /常见报错对照/);
      return true;
    },
  );
});

test("gaps are grouped by whether the missing requirement is must-have", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    report.jd.items[0].level = "unverified";
    report.jd.items[0].evidenceRefs = [];
    report.jd.items[0].note = "源码未见对应实现";
  });

  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  const md = await readFile(written.path, "utf8");
  assert.match(md, /### 现在就该补（必备项还没有证据）/);
  assert.match(md, /### 有余力再补（加分项还没有证据）/);
  assert.match(md, /### 面试时说明即可（主动披露的边界）/);
  assert.match(md, /\*\*JD-01　/);

  const html = await readFile(written.htmlPath, "utf8");
  assert.match(html, /class="gap-must"/);
});

test("write --stage brief emits a one-page quick reference", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict", "--stage", "brief"])).stdout);
  assert.match(written.path, /-brief\.md$/);
  assert.match(written.htmlPath, /-brief\.html$/);

  const md = await readFile(written.path, "utf8");
  assert.match(md, /面试速查卡/);
  assert.match(md, /## 亮点（每个 30 秒）/);
  // 候场先确认项目身份，信息来自可选的 project。
  assert.match(md, /\*\*项目\*\*　预约样例 bookings（课程项目）　\*\*角色\*\*　后端开发（独立完成）　\*\*技术栈\*\*　Node\.js、Express、PostgreSQL/);
  // 主问题与完整版一致：问题、答案、不会时都进速查卡，追问仍只是问题清单。
  assert.match(md, /\*\*主问题\*\*[\s\S]*为什么不先查有没有预约，再决定要不要插入/);
  assert.equal(md.split("两个请求可能同时查不到记录").length - 1, 1);
  assert.match(md, /不会时：这份样例里我只读到建表定义/);
  assert.match(md, /\*\*可能被追问\*\*[\s\S]*分布式锁/);
  // 证据优先给实现层，而不是路由注册那一行。
  assert.match(md, /证据：bookings\.mjs:3（实现） · schema\.sql:5（实现）/);
  assert.match(md, /## 答不上来时/);
  // avoid 和 gaps 分开：一个「不要主动展开」，一个「被问到要如实说明」。
  assert.match(md, /## 不要主动展开\n\n- 尚未上线的支付模块/);
  assert.match(md, /## 被问到要如实说明\n\n- 样例只有路由挂载与数据库定义/);
  assert.doesNotMatch(md, /## 别说这些/);
  assert.match(md, /> 岗位基准不是真实 JD：由 AI 依据岗位名称生成/);
  assert.doesNotMatch(md, /#### 分时长讲稿/);
  assert.doesNotMatch(md, /## 岗位要求逐条对照/);

  const receipt = JSON.parse(await readFile(written.receiptPath, "utf8"));
  assert.equal(receipt.stage, "brief");

  const html = await readFile(written.htmlPath, "utf8");
  assert.match(html, /class="hl"/);
  const markdownEvidence = md.match(/^证据：(.+)$/m)?.[0];
  assert.equal(html.match(/<p class="src">([^<]+)<\/p>/)?.[1], markdownEvidence);
  assert.match(html, /<p class="pm-label">主问题<\/p>/);
  assert.match(html, /为什么不先查有没有预约，再决定要不要插入/);
  assert.match(html, /不会时：这份样例里我只读到建表定义/);
  assert.match(html, /<p class="pm-label">可能被追问<\/p>/);
  assert.match(html, /<h2>别主动展开<\/h2>[\s\S]*尚未上线的支付模块/);
  assert.match(html, /<h2>被问到要如实说明<\/h2>[\s\S]*样例只有路由挂载与数据库定义/);
  assert.match(html, /<p class="baseline-note">岗位基准不是真实 JD/);
  assert.match(html, /<p class="brief-meta"><span><b>项目<\/b>预约样例 bookings（课程项目）<\/span><span><b>角色<\/b>后端开发（独立完成）<\/span><span><b>技术栈<\/b>Node\.js、Express、PostgreSQL<\/span><\/p>/);
  assert.doesNotMatch(html, /求职交付物/);
});

test("write --stage brief still works from decision-only input", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    delete report.project;
    for (const match of report.matches) {
      delete match.scripts;
      delete match.scriptRefs;
      delete match.resumeBullets;
      delete match.followups;
    }
  });

  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict", "--stage", "brief"])).stdout);
  const md = await readFile(written.path, "utf8");
  assert.match(md, /面试速查卡/);
  assert.match(md, /## 亮点（每个 30 秒）/);
  // 没有讲稿和追问树时，主问题仍要留在速查卡里——那是临场最先被问的三道。
  assert.match(md, /\*\*主问题\*\*/);
  // 没填 project 时不硬凑项目信息。
  assert.doesNotMatch(md, /\*\*项目\*\*　/);
  assert.doesNotMatch(await readFile(written.htmlPath, "utf8"), /class="brief-meta"/);
  assert.doesNotMatch(md, /## 答不上来时/);
});

test("write --stage card emits a decision card without deliverables", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    for (const match of report.matches) {
      delete match.scripts;
      delete match.scriptRefs;
      delete match.resumeBullets;
      delete match.followups;
    }
  });

  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict", "--stage", "card"])).stdout);
  assert.match(written.path, /-card\.md$/);
  assert.match(written.htmlPath, /-card\.html$/);

  const receipt = JSON.parse(await readFile(written.receiptPath, "utf8"));
  assert.equal(receipt.stage, "card");
  assert.deepEqual(receipt.quality.gates.map(({ id }) => id), [
    "citations", "structure", "questions", "coverage", "jd-evidence",
  ]);

  const md = await readFile(written.path, "utf8");
  assert.match(md, /## 30 秒决策卡/);
  assert.doesNotMatch(md, /## 求职交付物/);
  assert.match(md, /防止重复预约/);
  // 决策卡不再顺带整份下钻，否则和 full 一样长。
  assert.doesNotMatch(md, /## 岗位要求下钻/);
  assert.doesNotMatch(md, /#### 面试讲法/);
  assert.match(md, /决策卡阶段只给结论与对照/);

  const html = await readFile(written.htmlPath, "utf8");
  assert.doesNotMatch(html, /求职交付物/);
  assert.doesNotMatch(html, /岗位要求下钻（证据分析）/);
  assert.match(html, /决策卡阶段只给结论与对照/);
});

test("write --stage card rejects schemaVersion 1 input", async (t) => {
  const folder = await workspace(t);
  await copyExample(folder);
  await assert.rejects(
    invoke("write", folder, input, cli, ["--stage", "card"]),
    /--stage card requires/,
  );
});

test("resume audit checks only copied bullets and distinguishes evidence gaps", async (t) => {
  const folder = await workspace(t);
  const change = (report, covered) => {
    report.jd.items[0].keywords = covered ? ["Node.js", "C++"] : ["JAVA", "Node.js", "C++"];
    report.jd.items[1].keywords = covered ? ["唯一约束"] : ["唯一约束", "Express"];
    report.jd.items[2].priority = "must";
    report.jd.items[2].keywords = ["并发压测"];
    const [first, second] = report.matches[0].resumeBullets;
    first.text = "（负责）JavaScript";
    second.text = "参与用 Ｎｏｄｅ．ｊｓ 和 C++ 测试唯一约束。" + "补".repeat(80);
    report.matches[0].resumeBullets.push({ ...first, text: "使用预约数据" });
  };
  const manifest = await draftV2(folder, (report) => change(report, false));
  const root = join(folder, "project");
  await copyV2Project(root);
  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "standard"])).stdout);
  const gate = written.quality.gates.find(({ id }) => id === "resume");
  assert.deepEqual(gate.mustKeywords, { covered: 3, total: 6, unconfigured: 0 });
  const notices = gate.issues.map(({ message }) => message).join("\n");
  for (const opening of ["负责", "参与", "使用"]) assert.ok(notices.includes(`以「${opening}」开头`));
  assert.match(notices, /建议 20–80 字/);
  const md = await readFile(written.path, "utf8");
  assert.match(md, /JAVA（未覆盖）/);
  assert.match(md, /Express（未覆盖）/);
  assert.match(md, /Node\.js（第 2 条）/);
  assert.match(md, /并发压测（未覆盖，待补项目证据）/);
  await assert.rejects(invoke("check", example, manifest, cli, ["--quality", "strict"]), /必备关键词「JAVA」未覆盖/);
  const evidenced = await draftV2(folder, (report) => change(report, true));
  const success = JSON.parse((await invoke("check", example, evidenced, cli, ["--quality", "strict"])).stdout);
  assert.match(success.quality.warnings.join("\n"), /并发压测.*补充项目证据/);
});

test("write --stage improve renders the checklist without interview input and verifies its receipt", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    delete report.decision;
    delete report.candidate;
    report.matches = report.matches.map(({ title, evidence }) => ({ title, evidence }));
    report.jd.items[2].level = "not-implemented";
    report.gaps[0].remediation.commands.push('node -e "console.log(<script>)"');
  });
  const flags = ["--quality", "strict", "--stage", "improve"];
  const written = JSON.parse((await invoke("write", root, manifest, cli, flags)).stdout);
  const markdown = await readFile(written.path, "utf8");
  const html = await readFile(written.htmlPath, "utf8");
  const receipt = JSON.parse(await readFile(written.receiptPath, "utf8"));
  assert.match(written.path, /-improve\.md$/);
  assert.equal(receipt.stage, "improve");
  assert.deepEqual(receipt.quality.gates.map(({ id }) => id), ["citations", "structure", "jd-evidence"]);
  assert.equal((await invoke("check", root, manifest, cli, [...flags, "--format", "markdown"])).stdout, markdown);
  assert.match(markdown, /### 必备要求[\s\S]*- \[ \] \*\*JD-02.*部分证实/);
  assert.match(markdown, /### 加分要求[\s\S]*- \[ \] \*\*JD-03.*明确未实现/);
  assert.match(markdown, /### 其他待核实事项[\s\S]*- \[ \] /);
  assert.equal([...html.matchAll(/<input type="checkbox">/g)].length, 3);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /console\.log\(<script>|简历项目经历|追问树|JD-01/);
  for (const label of ["修改文件", "改动与验证场景", "运行命令", "记录指标", "预计耗时", "完成标准"]) {
    assert.ok(markdown.includes(label));
    assert.ok(html.includes(label));
  }
  const verified = await run(process.execPath, [cli, "verify", "--root", root, "--receipt", written.receiptPath]);
  assert.equal(JSON.parse(verified.stdout).ok, true);
});

test("improve requires actionable remediation for every gap and handles a fully verified report", async (t) => {
  const folder = await workspace(t);
  const flags = ["--stage", "improve", "--json-errors"];
  for (const [change, field] of [
    [(report) => { delete report.jd.items[1].remediation; }, "jd.items[1].remediation"],
    [(report) => { report.gaps[0] = report.gaps[0].text; }, "gaps[0].remediation"],
    [(report) => { report.jd.items[2].remediation.commands = []; }, "jd.items[2].remediation.commands"],
    [(report) => { report.jd.items[2].remediation.files = ["../outside.mjs"]; }, "jd.items[2].remediation.files[0]"],
  ]) {
    const manifest = await draftV2(folder, change);
    await assert.rejects(invoke("check", example, manifest, cli, flags), (error) => {
      assert.equal(JSON.parse(error.stderr).field, field);
      return true;
    });
  }
  const clean = await draftV2(folder, (report) => {
    report.jd.items = report.jd.items.filter(({ level }) => level === "verified");
    report.gaps = [];
  });
  const result = await invoke("check", example, clean, cli, [...flags, "--format", "markdown"]);
  assert.match(result.stdout, /当前检查范围内没有待补强的缺口/);
});

test("schemaVersion 2 accepts an empty highlight list and skips the deliverables section", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    report.decision.highlights = [];
    for (const match of report.matches) {
      delete match.pitch;
      delete match.scripts;
      delete match.scriptRefs;
      delete match.resumeBullets;
      delete match.followups;
    }
  });

  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  assert.equal(written.ok, true);
  const gate = written.quality.gates.find(({ id }) => id === "deliverables");
  assert.deepEqual([gate.status, gate.checked, gate.total], ["pass", 0, 0]);

  const md = await readFile(written.path, "utf8");
  assert.match(md, /暂无证据充分的主打亮点/);
  assert.doesNotMatch(md, /## 求职交付物/);

  const html = await readFile(written.htmlPath, "utf8");
  assert.match(html, /暂无证据充分的主打亮点/);
  assert.doesNotMatch(html, /求职交付物/);
  assert.doesNotMatch(html, /highlight-list"><\/ul>/);
});

test("a full report without practice questions has no drill links or artifacts", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    report.decision.highlights = [];
    for (const topic of report.knowledgeMap) delete topic.questions;
  });
  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  assert.equal(written.drillPath, undefined);
  assert.equal(JSON.parse(await readFile(written.receiptPath, "utf8")).artifacts.drill, undefined);
  const html = await readFile(written.htmlPath, "utf8");
  assert.match(html, /id="knowledge"/);
  assert.doesNotMatch(html, /<a[^>]+data-drill-link/);
  const md = await readFile(written.path, "utf8");
  assert.doesNotMatch(md, /交互式练习页/);
});

test("HTML script break markers wrap source text and preserve inline formatting", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    const match = report.matches[0];
    match.scripts["1min"] = "**加粗正文**后讲 strong，再讲 title 和 `A & B`。";
    match.followups[0].trigger = "strong";
    match.followups[0].question = '包含 title 和 "引号" 的问题？';
    match.followups[1].trigger = "title";
    match.followups[2].trigger = "和 `A & B`";
    match.followups[3].trigger = "粗正";
  });
  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  const html = await readFile(written.htmlPath, "utf8");
  const script = html.match(/<details class="script-block">[\s\S]*?<\/details>/)?.[0];
  assert.ok(script);
  assert.deepEqual(
    [...script.matchAll(/<mark class="break-point" title="[^"]*">(.*?)<sup>(\d+)<\/sup><\/mark>/g)]
      .map(([, phrase, number]) => [phrase, number]),
    [["<strong>粗正</strong>", "4"], ["strong", "1"], ["title", "2"], ["和 <code>A &amp; B</code>", "3"]],
  );
  assert.match(script, /title="可能被追问：包含 title 和 &quot;引号&quot; 的问题？">strong/);
  assert.match(script, /<strong>加<\/strong><mark/);
  assert.match(script, /<\/mark><strong>文<\/strong>后讲/);
});

test("schemaVersion 2 produces the four-section interview pack", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict"])).stdout);
  assert.equal(written.ok, true);
  const md = await readFile(written.path, "utf8");
  assert.match(md, /面试作战包/);
  assert.match(md, /## 30 秒决策卡[\s\S]*## 岗位要求逐条对照[\s\S]*## 求职交付物[\s\S]*## 待核实事项/);
  assert.doesNotMatch(md, /## 知识点详解/);
  assert.match(md, /\| JD-01 \|.*已证实/);
  assert.match(md, /\| JD-02 \|.*部分证实/);
  assert.match(md, /\| JD-03 \|.*未证实/);
  assert.match(md, /这不是目标公司的真实 JD：当前基准由 AI 依据岗位名称生成/);
  // 决策卡置顶：岗位基准后置。
  assert.ok(md.indexOf("## 30 秒决策卡") < md.indexOf("## 岗位基准与检查范围"));
  assert.match(md, /\*\*目录\*\*　\[30 秒决策卡\]\(#30-秒决策卡\)/);
  // 简历项目经历：干净 bullet 一段可复制，来源与口径下沉到核查版。
  assert.match(md, /### 简历项目经历（可直接复制）\n\n~~~text\n项目：预约样例 bookings（课程项目）\n角色：后端开发（独立完成）\n时间：2026.03–2026.06\n技术栈：Node\.js、Express、PostgreSQL\n仓库：git@github\.com:example\/bookings\.git/);
  const resultLine = "量化结果：重复预约从 3 次/日降到 0";
  const metricLine = "量化来源（重复预约数）：3 次/日降到 0 ｜ 来源：自报 ｜ 口径：本地测试环境，改造前后各一周的人工统计";
  const quoteLine = "已确认原话：「那个唯一约束Migration是我自己写的」（对话）";
  assert.ok(md.includes(`  ${resultLine}\n  ${metricLine}\n  ${quoteLine}\n  依据：contrib-1、schema.sql:5\n  （用户确认；成果型）`));
  assert.equal([...md.matchAll(/量化来源（/g)].length, 1);
  assert.equal([...md.matchAll(/已确认原话/g)].length, 1);
  // 可复制区块只放干净 bullet，来源/口径/原话不混进来。
  const resumeBlock = md.split("### 简历项目经历（可直接复制）")[1]?.split("#### 核查版")[0] ?? "";
  assert.equal([...resumeBlock.matchAll(/^- 编写预约表唯一约束迁移脚本，将重复预约从 3 次\/日降到 0。$/gm)].length, 1);
  assert.doesNotMatch(resumeBlock, /量化来源|已确认原话|源码可证|用户确认/);
  assert.match(md.split("#### 核查版")[1] ?? "", /量化来源|已确认原话/);
  assert.match(md, /追问树[\s\S]*不会时/);
  assert.equal([...md.matchAll(/^依据：bookings\.mjs:2、bookings\.mjs:6、schema\.sql:5$/gm)].length, 3);
  // 面试讲法与主问题答案必须出现在报告里，而不是只躺在输入 JSON。
  assert.match(md, /#### 面试讲法[\s\S]*可以讲同一用户重试预约同一时段时/);
  assert.match(md, /#### 面试追问与答题要点[\s\S]*主问题通常是面试官最先问的/);
  for (const answer of [
    "两个请求可能同时查不到记录然后都发起写入。",
    "这里要在一条语句里返回预约 ID。",
    "在使用该建表定义的数据库上，同时提交多次相同用户和时段的请求",
  ]) {
    assert.equal(md.split(answer).length - 1, 1, `answer should render exactly once: ${answer}`);
  }
  // 主问题的 whenUnknown 与追问树、知识地图同口径显示「不会时怎么答」：3 道主问题 + 4 条追问 + 5 道八股。
  assert.equal([...md.matchAll(/不会时：/g)].length, 12);
  // 5 分钟讲稿按「开场/实现/取舍/边界/验证」分段，方便逐段练。
  assert.match(md, /\*\*5 分钟\*\*[\s\S]*\*\*开场\*\*[\s\S]*\*\*实现\*\*[\s\S]*\*\*取舍\*\*[\s\S]*\*\*边界\*\*[\s\S]*\*\*验证\*\*/);
  // gaps 只在待核实里出现，不再混进禁区。
  const avoidBlock = md.split("**不要主动展开（你声明不想讲的）**")[1]?.split("## 岗位基准")[0] ?? "";
  assert.doesNotMatch(avoidBlock, /样例只有路由挂载/);
  // 同一份证据被第二条要求引用时只做交叉引用，不再重复整段分析。
  const jd02 = md.split("### JD-02")[1]?.split("### JD-03")[0] ?? "";
  assert.match(jd02, /\*\*证据来源\*\*　详见 JD-01「防止重复预约」/);
  assert.match(jd02, /本条引用：schema\.sql:5、bookings\.mjs:6/);
  assert.doesNotMatch(jd02, /#### (项目做法|执行流程|设计取舍|适用边界|面试讲法|面试追问与答题要点)/);
  // 每条要求的证据块只列自己的 evidenceRefs，其余归到「该亮点的其他证据」。
  const jd01 = md.split("### JD-01")[1]?.split("### JD-02")[0] ?? "";
  const [ownBlock, otherBlock = ""] = jd01.split("**该亮点的其他证据**");
  assert.match(ownBlock, /- \[bookings\.mjs\]\(\.\.\/bookings\.mjs\)（第 2 行） · 入口/);
  assert.match(ownBlock, /- \[server\.mjs\]\(\.\.\/server\.mjs\)（第 8–9 行） · 接入/);
  assert.doesNotMatch(ownBlock, /schema\.sql/);
  assert.match(otherBlock, /- \[schema\.sql\]\(\.\.\/schema\.sql\)（第 5 行） · 实现/);
  const html = await readFile(written.htmlPath, "utf8");
  assert.match(html, /面试作战包/);
  assert.match(html, /30 秒决策卡/);
  assert.match(html, /岗位要求逐条对照/);
  assert.match(html, /status-verified/);
  assert.match(html, /status-partial/);
  assert.match(html, /<span class="layer">入口<\/span>/);
  assert.ok(html.includes([
    `${resultLine}</span>`,
    `<div class="provenance"><div>${metricLine}</div><div>${quoteLine}</div><div>依据：contrib-1、schema.sql:5</div></div>`,
    '<span class="bullet-meta">用户确认 · 成果型</span>',
  ].join("")));
  assert.equal([...html.matchAll(/class="provenance"/g)].length, 2);
  assert.match(html, /<section class="card resume" id="resume">/);
  assert.match(html, /data-copy="resume-plain"/);
  assert.match(html, /<pre id="resume-plain" class="resume-plain" hidden>项目：预约样例 bookings（课程项目）/);
  const copied = html.match(/<pre id="resume-plain" class="resume-plain" hidden>([\s\S]*?)<\/pre>/)?.[1];
  assert.equal(copied, resumeBlock.match(/~~~text\n([\s\S]*?)\n~~~/)?.[1]);
  assert.match(html, /<details class="audit"><summary>核查版：来源与口径（不要粘进简历）<\/summary>/);
  const scriptRefs = '<div class="script-refs">依据：<code>bookings.mjs:2</code>、<code>bookings.mjs:6</code>、<code>schema.sql:5</code></div>';
  assert.equal(html.split(`${scriptRefs}</details>`).length - 1, 3);
  assert.equal([...html.matchAll(/<h3>面试讲法<\/h3>/g)].length, 1);
  assert.equal([...html.matchAll(/<h3>面试追问与答题要点<\/h3>/g)].length, 1);
  // 主问题 3 道 + 知识地图 6 道，都用同一套折叠问答渲染。
  assert.equal([...html.matchAll(/<details class="qa">/g)].length, 9);
  assert.ok(html.includes('<a href="#jd-JD-01">JD-01</a>「防止重复预约」'));
  assert.equal([...html.matchAll(/不会时：这份样例里我只读到建表定义/g)].length, 1);
  assert.doesNotMatch(html, /https?:\/\//);
});

test("schemaVersion 2 writes evidence details for a non-highlight without deliverables", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const title = "预约写入证据补充";
  const manifest = await draftV2(folder, (report) => {
    const detail = { ...report.matches[0], title };
    for (const field of ["pitch", "scripts", "scriptRefs", "resumeBullets", "followups"]) delete detail[field];
    report.matches.push(detail);
  });
  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  assert.equal(written.ok, true);
  const md = await readFile(written.path, "utf8");
  assert.ok(md.includes(`**证据来源**　${title}`));
  assert.ok(!md.split("\n## 求职交付物\n")[1].includes(title));
  const html = await readFile(written.htmlPath, "utf8");
  assert.ok(html.includes(`<h3>证据来源：${title}</h3>`));
  assert.ok(!html.split('id="deliverables"')[1].includes(title));
});

test("schemaVersion 2 renders interview notes and main answers for a match no requirement cites", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const title = "建表约束与入口声明";
  const manifest = await draftV2(folder, (report) => {
    const detail = structuredClone(report.matches[0]);
    detail.title = title;
    detail.interview = "这段只讲建表约束本身，以及入口声明和它的对应关系。";
    detail.questions = [
      { question: "约束为什么写在建表语句里？", answer: "约束跟表定义一起创建，迁移时一并生效。" },
      { question: "入口为什么先注册路由？", answer: "入口先注册路由，处理器才可能收到请求。" },
      { question: "这张表还缺什么？", answer: "缺索引与时间戳字段，样例只保留了判重所需的列。" },
    ];
    detail.evidence = [
      { path: "schema.sql", startLine: 1, layer: "implementation", excerpt: "CREATE TABLE bookings (" },
      { path: "bookings.mjs", startLine: 1, layer: "entry", excerpt: "export function registerBookings(router, db) {" },
    ];
    for (const field of ["pitch", "scripts", "scriptRefs", "resumeBullets", "followups"]) delete detail[field];
    report.matches.push(detail);
  });
  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  assert.equal(written.ok, true);

  const md = await readFile(written.path, "utf8");
  const fallback = md.split("**其他匹配点（未被岗位要求直接引用）**")[1] ?? "";
  assert.match(fallback, new RegExp(`### ${title}`));
  assert.match(fallback, /约束为什么写在建表语句里/);
  assert.match(fallback, /这段只讲建表约束本身/);

  const html = await readFile(written.htmlPath, "utf8");
  const htmlFallback = html.split("其他匹配点（未被岗位要求直接引用）")[1] ?? "";
  assert.match(htmlFallback, /建表约束与入口声明/);
  assert.match(htmlFallback, /约束为什么写在建表语句里/);
});

test("schemaVersion 2 still writes clean bullets when project metadata is missing", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => { delete report.project; });
  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  assert.equal(written.ok, true);
  const md = await readFile(written.path, "utf8");
  assert.match(md, /### 简历项目经历（可直接复制）[\s\S]*未提供项目信息/);
  assert.match(md, /- 通过数据库组合唯一约束与冲突更新分支处理重复预约/);
  assert.doesNotMatch(md, /\*\*技术栈\*\*/);
  const html = await readFile(written.htmlPath, "utf8");
  assert.match(html, /未提供项目信息/);
  assert.doesNotMatch(html, /class="resume-meta"/);
});

test("schemaVersion 2 rejects a verified requirement backed only by its entry line", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    report.jd.items[0].evidenceRefs = ["bookings.mjs:2"];
  });
  await assert.rejects(
    invoke("check", root, manifest, cli, ["--quality", "strict", "--json-errors"]),
    (error) => {
      const payload = JSON.parse(error.stderr);
      assert.equal(payload.ok, false);
      assert.equal(payload.code, "V2_INPUT");
      assert.equal(payload.field, "jd.items[0].level");
      assert.match(payload.message, /no "implementation" layer citation/);
      return true;
    },
  );
});

test("check --format markdown prints the report body instead of JSON", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const { stdout } = await invoke("check", root, v2Input, cli, ["--quality", "strict", "--format", "markdown"]);
  assert.match(stdout, /^# Java 后端工程师 · 面试作战包/);
  assert.match(stdout, /## 30 秒决策卡/);
  assert.doesNotMatch(stdout, /"quality"/);

  await assert.rejects(
    invoke("check", root, v2Input, cli, ["--format", "yaml"]),
    /--format must be "json" or "markdown"/,
  );
  await assert.rejects(
    invoke("write", root, v2Input, cli, ["--format", "markdown"]),
    /--format markdown is only supported with check/,
  );
});

test("--include-excerpts embeds validated source lines", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);

  const plain = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict"])).stdout);
  const plainMd = await readFile(plain.path, "utf8");
  assert.doesNotMatch(plainMd, /#### 源码摘录/);
  assert.doesNotMatch(await readFile(plain.htmlPath, "utf8"), /class="excerpt"/);

  const withExcerpts = JSON.parse((await invoke("write", root, v2Input, cli, [
    "--quality", "strict", "--include-excerpts",
  ])).stdout);
  const md = await readFile(withExcerpts.path, "utf8");
  assert.match(md, /#### 源码摘录/);
  assert.match(md, /\*\*bookings\.mjs:2\*\* · 入口\n\n~~~js\n {2}router\.post\("\/bookings", async \(request, response\) => \{/);
  const html = await readFile(withExcerpts.htmlPath, "utf8");
  assert.match(html, /<details class="excerpt"><summary><code>bookings\.mjs:2<\/code>/);
  assert.match(html, /<pre><code> {2}router\.post\(&quot;\/bookings&quot;/);
});

test("v2 prohibits giving one verified citation conflicting layers or line ranges", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  for (const field of ["layer", "excerpt"]) {
    const manifest = await draftV2(folder, (report) => {
      const original = report.matches[0].evidence[1];
      const copy = { ...original };
      if (field === "layer") copy.layer = "runtime";
      else copy.excerpt = original.excerpt.split("\n")[0];
      report.matches[0].evidence.push(copy);
      report.jd.items[0].evidenceRefs = ["bookings.mjs:3"];
    });
    await assert.rejects(invoke("write", root, manifest, cli, ["--quality", "strict", "--stage", "card", "--json-errors"]), (error) => {
      const payload = JSON.parse(error.stderr);
      assert.equal(payload.code, "V2_INPUT");
      assert.equal(payload.field, `matches[0].evidence[5].${field}`);
      assert.ok(payload.message.includes(`matches[0].evidence[1].${field}`));
      return true;
    });
  }
  await assert.rejects(stat(join(root, ".project-role-match")), { code: "ENOENT" });
});

test("target JD gap notes are included in standard and strict receipt gate decisions", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    delete report.targets[0].items[1].note;
    delete report.targets[1].items[0].note;
  });
  const expected = [
    ["targets[0].items[1]", "unverified"],
    ["targets[1].items[0]", "not-implemented"],
  ];
  await assert.rejects(invoke("write", root, manifest, cli, ["--quality", "strict", "--stage", "card"]), (error) => {
    assert.match(error.stderr, /Quality gate failed \(strict\)/);
    for (const [field, level] of expected) {
      assert.ok(error.stderr.includes(field));
      assert.ok(error.stderr.includes(`(${level}) has neither a source reference nor a gap note`));
    }
    return true;
  });
  await assert.rejects(stat(join(root, ".project-role-match")), { code: "ENOENT" });

  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "standard", "--stage", "card"])).stdout);
  const receipt = JSON.parse(await readFile(written.receiptPath, "utf8"));
  const gate = receipt.quality.gates.find(({ id }) => id === "jd-evidence");
  assert.deepEqual(gate, written.quality.gates.find(({ id }) => id === "jd-evidence"));
  assert.deepEqual([gate.status, gate.checked, gate.total], ["warn", 5, 7]);
  assert.equal(gate.issues.length, 2);
  for (const [[field, level], issue] of expected.map((entry, i) => [entry, gate.issues[i]])) {
    assert.equal(issue.severity, "warning");
    assert.ok(issue.message.startsWith(field));
    assert.ok(issue.message.includes(`(${level})`));
  }
  assert.equal(JSON.parse((await verifyCommand(root, written.receiptPath)).stdout).ok, true);
});

test("apply is rejected when no headline highlight is backed by an evidenced must-have", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const title = "压测脚本";
  const manifest = await draftV2(folder, (report) => {
    const extra = structuredClone(report.matches[0]);
    extra.title = title;
    extra.pitch = "用并发脚本验证重复预约。";
    extra.evidence = [
      { path: "schema.sql", startLine: 1, layer: "implementation", excerpt: "CREATE TABLE bookings (" },
      { path: "bookings.mjs", startLine: 1, layer: "entry", excerpt: "export function registerBookings(router, db) {" },
    ];
    for (const field of ["scripts", "scriptRefs", "resumeBullets", "followups"]) delete extra[field];
    report.matches.push(extra);
    const plus = report.jd.items.find(({ id }) => id === "JD-03");
    plus.level = "partial";
    plus.evidenceRefs = ["schema.sql:1"];
    plus.note = "只读到建表定义，没有压测记录。";
    report.decision.highlights = [title];
  });

  await assert.rejects(
    invoke("check", root, manifest, cli, ["--quality", "strict", "--stage", "card", "--json-errors"]),
    (error) => {
      const payload = JSON.parse(error.stderr);
      assert.equal(payload.code, "V2_INPUT");
      assert.equal(payload.field, "decision.action.type");
      assert.match(payload.message, /none of decision\.highlights .* is backed by a verified or partial must-have/);
      return true;
    },
  );
});

test("schemaVersion 2 escapes pipes in the five-column Markdown JD table", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    report.jd.items[0].id = "JD|01";
    report.jd.items[0].text = "接口设计 | 请求处理";
  });
  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  const md = await readFile(written.path, "utf8");
  const row = md.split("\n").find((line) => line.startsWith(String.raw`| JD\|01 |`));
  assert.ok(row);
  assert.ok(row.includes(String.raw`接口设计 \| 请求处理`));
  assert.equal(row.slice(1, -1).split(/(?<!\\)\|/).length, 5);
});

test("schemaVersion 2 flattens bullet provenance and escapes it in HTML", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    report.candidate.metrics[0].measurement = '<script>alert("m")</script>\n\t次日复核';
    report.candidate.contribution[0].quote = "<img src=x onerror=1>\n  补充原话";
  });
  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  const html = await readFile(written.htmlPath, "utf8");
  assert.doesNotMatch(html, /<script>alert\("m"\)|<img src=x/);
  assert.match(html, /口径：&lt;script&gt;alert\(&quot;m&quot;\)&lt;\/script&gt; 次日复核/);
  assert.match(html, /已确认原话：「&lt;img src=x onerror=1&gt; 补充原话」（对话）/);

  const md = await readFile(written.path, "utf8");
  assert.match(md, /口径：.* 次日复核/);
  assert.match(md, /已确认原话：「.* 补充原话」（对话）/);
});

test("schemaVersion 2 uses contribution text when an uploaded document has no quote", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    const contribution = report.candidate.contribution[0];
    contribution.source = "uploaded-doc";
    delete contribution.quote;
    const metric = report.candidate.metrics[0];
    report.candidate.metrics.push({ ...metric, id: "metric-unused", label: "未引用指标" });
  });
  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  for (const path of [written.path, written.htmlPath]) {
    const content = await readFile(path, "utf8");
    assert.match(content, /已确认条目：我编写了预约表的唯一约束迁移脚本（上传文档）/);
    assert.doesNotMatch(content, /已确认原话|未引用指标/);
  }
});

test("schemaVersion 2 keeps version out of stdout and receipt", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const check = await invoke("check", root, v2Input, cli, ["--quality", "strict"]);
  assert.doesNotMatch(check.stdout, /schemaVersion/);
  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict"])).stdout);
  const receiptText = await readFile(written.receiptPath, "utf8");
  assert.doesNotMatch(receiptText, /schemaVersion/);
  const receipt = JSON.parse(receiptText);
  assert.deepEqual(receipt.quality.gates.map(({ id }) => id), [
    "citations", "structure", "questions", "coverage", "jd-evidence", "deliverables", "resume", "practice",
  ]);
  assert.deepEqual(
    receipt.quality.gates.slice(4).map(({ status, checked, total }) => [status, checked, total]),
    [["pass", 7, 7], ["pass", 1, 1], ["pass", 2, 2], ["pass", 3, 3]],
  );
});

test("schemaVersion 2 rejects highlights with fewer than two distinct citations", async (t) => {
  const folder = await workspace(t);
  const title = "接口入口与参数校验";
  const draftHighlight = (duplicateCitation = false) => draftV2(folder, (report) => {
    const original = report.matches[0];
    const evidence = original.evidence.slice(0, 1);
    if (duplicateCitation) evidence.push(evidence[0]);
    report.matches.push({ ...original, title, evidence });
    report.decision.highlights = [title];
  });

  const manifest = await draftHighlight();
  await assert.rejects(invoke("check", example, manifest, cli, ["--quality", "strict"]), (error) => {
    assert.ok(error.stderr.includes(title));
    assert.match(error.stderr, /at least 2 distinct/);
    return true;
  });

  const duplicate = await draftHighlight(true);
  const { stdout } = await invoke("check", example, duplicate, cli, ["--quality", "standard"]);
  const { quality } = JSON.parse(stdout);
  assert.equal(quality.ok, true);
  const gate = quality.gates.find(({ id }) => id === "deliverables");
  assert.deepEqual([gate.status, gate.checked, gate.total], ["warn", 0, 1]);
  assert.match(quality.warnings.join("\n"), /at least 2 distinct/);
});

test("schemaVersion 2 requires a gap note for unverified items without evidence", async (t) => {
  const folder = await workspace(t);
  const manifest = await draftV2(folder, (report) => {
    const item = report.jd.items.find(({ id }) => id === "JD-03");
    delete item.note;
  });
  await assert.rejects(invoke("check", example, manifest, cli, ["--quality", "strict"]), (error) => {
    assert.match(error.stderr, /JD-03 \(unverified\).*gap note/);
    return true;
  });

  const { stdout } = await invoke("check", example, manifest, cli, ["--quality", "standard"]);
  const { quality } = JSON.parse(stdout);
  assert.equal(quality.ok, true);
  assert.match(quality.warnings.join("\n"), /gap note/);
  const gate = quality.gates.find(({ id }) => id === "jd-evidence");
  assert.deepEqual([gate.status, gate.checked, gate.total], ["warn", 6, 7]);
});

test("schemaVersion 2 blocks missing bullets or followups under strict and warns under standard", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    report.matches[0].resumeBullets = [];
    report.matches[0].followups = [];
  });

  await assert.rejects(invoke("write", root, manifest, cli, ["--quality", "strict"]), (error) => {
    assert.match(error.stderr, /has no resume bullet/);
    assert.match(error.stderr, /has no followup tree/);
    return true;
  });

  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "standard"])).stdout);
  const { quality } = JSON.parse(await readFile(written.receiptPath, "utf8"));
  assert.equal(quality.ok, true);
  const warnings = quality.warnings.join("\n");
  assert.match(warnings, /resume bullet/);
  assert.match(warnings, /followup tree/);
  const gate = quality.gates.find(({ id }) => id === "deliverables");
  assert.deepEqual([gate.status, gate.checked, gate.total], ["warn", 1, 1]);
});

test("schemaVersion 2 validates fields before quality gates", async (t) => {
  const folder = await workspace(t);
  const manifest = await draftV2(folder, (report) => {
    delete report.decision;
    delete report.matches[0].category;
  });
  await assert.rejects(invoke("check", example, manifest, cli, ["--quality", "strict"]), (error) => {
    assert.match(error.stderr, /decision is required/);
    assert.doesNotMatch(error.stderr, /Quality gate failed/);
    return true;
  });
});

test("schemaVersion 2 rejects duplicate highlights", async (t) => {
  const folder = await workspace(t);
  const manifest = await draftV2(folder, (report) => {
    report.decision.highlights = ["防止重复预约", "防止重复预约"];
  });
  await assert.rejects(invoke("check", example, manifest), (error) => {
    assert.match(error.stderr, /decision\.highlights\[1\] duplicates/);
    return true;
  });
});

test("schemaVersion 2 rejects missing required fields before quality gates", async (t) => {
  const folder = await workspace(t);
  const manifest = await draftV2(folder, (report) => { delete report.decision; });
  await assert.rejects(
    invoke("check", example, manifest, cli, ["--quality", "strict"]),
    /schemaVersion 2 input error: decision is required/,
  );
  const badVersion = await draftV2(folder, (report) => { report.schemaVersion = "4"; });
  await assert.rejects(
    invoke("check", example, badVersion),
    /Unsupported schemaVersion/,
  );
});

test("schemaVersion 2 rejects result bullets without a metrics source", async (t) => {
  const folder = await workspace(t);
  const manifest = await draftV2(folder, (report) => {
    report.matches[0].resumeBullets[1].metricsRefs = [];
  });
  await assert.rejects(
    invoke("check", example, manifest),
    /metricsRefs is empty/,
  );
});

test("schemaVersion 2 refuses a hand-set status that disagrees with evidence level", async (t) => {
  const folder = await workspace(t);
  const manifest = await draftV2(folder, (report) => {
    report.jd.items[0].status = "未证实";
  });
  await assert.rejects(
    invoke("check", example, manifest),
    /status must not be hand-set/,
  );
});

test("schemaVersion 2 requires source evidence for verified and partial JD items", async (t) => {
  const folder = await workspace(t);
  for (const level of ["verified", "partial"]) {
    const manifest = await draftV2(folder, (report) => {
      report.jd.items[0].level = level;
      report.jd.items[0].evidenceRefs = [];
    });
    await assert.rejects(invoke("check", example, manifest), (error) => {
      assert.match(error.stderr, /schemaVersion 2 input error:/);
      assert.match(error.stderr, /source/i);
      assert.ok(error.stderr.includes(level));
      return true;
    });
  }
});

test("schemaVersion 2 rejects metrics in JD evidence references", async (t) => {
  const folder = await workspace(t);
  const manifest = await draftV2(folder, (report) => {
    report.jd.items[2].evidenceRefs = ["metric-1"];
  });
  await assert.rejects(invoke("check", example, manifest), (error) => {
    assert.match(error.stderr, /schemaVersion 2 input error:/);
    assert.match(error.stderr, /source/i);
    return true;
  });
});

test("schemaVersion 2 rejects unknown JD evidence references", async (t) => {
  const folder = await workspace(t);
  const manifest = await draftV2(folder, (report) => {
    report.jd.items[0].evidenceRefs = ["nope.mjs:1"];
  });
  await assert.rejects(invoke("check", example, manifest), (error) => {
    assert.match(error.stderr, /schemaVersion 2 input error:/);
    assert.match(error.stderr, /unknown/i);
    return true;
  });
});

test("schemaVersion 2 writes deliverables for match titles with surrounding spaces", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    report.matches[0].title = " 防止重复预约 ";
    report.decision.highlights = ["防止重复预约"];
  });
  const written = JSON.parse((await invoke("write", root, manifest, cli, ["--quality", "strict"])).stdout);
  for (const path of [written.path, written.htmlPath]) {
    const content = await readFile(path, "utf8");
    assert.match(content, /防止重复预约/);
    assert.doesNotMatch(content, /undefined/);
  }
});

test("a user-provided JD is labelled as such, not a generic baseline", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const manifest = await draftV2(folder, (report) => {
    report.jd.source = "user-provided";
    report.jd.label = "目标公司 JD";
  });
  const written = JSON.parse((await invoke("write", root, manifest)).stdout);
  const md = await readFile(written.path, "utf8");
  assert.doesNotMatch(md, /这不是目标公司的真实 JD/);
  assert.match(md, /\*\*岗位基准\*\*　目标公司 JD/);
  assert.doesNotMatch(md, /AI 依据岗位名称生成/);
});

test("schemaVersion 2 writes a drill page and verify checks it", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict"])).stdout);
  assert.match(written.drillPath, /\.drill\.html$/);
  assert.equal(written.drillItems, 13);

  const drill = await readFile(written.drillPath, "utf8");
  assert.match(drill, /面试练习 · Java 后端工程师/);
  assert.match(drill, /<div class="answer" hidden>/);
  assert.match(drill, /project-role-match-drill:v1/);
  assert.match(drill, /依据：<code>bookings\.mjs:2<\/code>、<code>bookings\.mjs:3<\/code>/);
  assert.doesNotMatch(drill, /\[object Object\]/);
  assert.match(drill, /class="group evidence-status">部分证实<\/span>/);
  assert.match(drill, /class="group evidence-status">通用八股 · 未证实<\/span>/);
  assert.doesNotMatch(drill, /https?:\/\//);

  const receipt = JSON.parse(await readFile(written.receiptPath, "utf8"));
  assert.match(receipt.artifacts.drill.path, /\.drill\.html$/);
  const verified = JSON.parse((await verifyCommand(root, written.receiptPath)).stdout);
  assert.equal(verified.artifacts.drill.status, "match");

  // 报告与 drill 互相能找到：markdown 给出文件名，html 带练习入口。
  const md = await readFile(written.path, "utf8");
  assert.match(md, /`\.drill\.html`/);
  const html = await readFile(written.htmlPath, "utf8");
  assert.equal([...html.matchAll(/<a class="(?:nav-drill|drill-link)" data-drill-link hidden>/g)].length, 2);
  assert.match(html, /id="role-fit"/);
  assert.match(html, /id="targets"/);
  assert.match(html, /id="portfolio"/);
  assert.match(html, /id="knowledge"/);
});

test("HTML drill links only resolve generated same-directory filenames", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  await invoke("write", root, v2Input);
  const written = JSON.parse((await invoke("write", root, v2Input)).stdout);
  const html = await readFile(written.htmlPath, "utf8");
  const script = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(([, body]) => body).find((body) => body.includes('"[data-drill-link]"'));
  assert.ok(script);
  const openAt = (pathname) => {
    const links = Array.from({ length: 2 }, () => ({
      hidden: true,
      setAttribute(name, value) { this[name] = value; },
    }));
    runInNewContext(script, { location: { pathname }, document: { querySelectorAll: () => links } });
    return links;
  };
  const actual = encodeURIComponent(basename(written.htmlPath));
  for (const link of openAt(`/reports/${actual}`)) {
    assert.equal(link.hidden, false);
    assert.equal(link.href, `./${encodeURIComponent(basename(written.drillPath))}`);
  }
  const truncated = `2026-12-03-${"甲".repeat(47)}--10`;
  assert.equal(openAt(`/reports/${encodeURIComponent(truncated)}.html`)[0].href,
    `./${encodeURIComponent(truncated)}.drill.html`);
  for (const name of ["generic.html", "2026-12-03-name%23part.html", "2026-12-03-name%3Fpart.html",
    "2026-12-03-name%2Ffile.html", "2026-12-03-name%5Cfile.html", "2026-12-03-%E0%A4%A.html"]) {
    for (const link of openAt(`/reports/${name}`)) {
      assert.equal(link.hidden, true);
      assert.equal(link.href, undefined);
    }
  }
});

test("write --stage card skips the drill page", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict", "--stage", "card"])).stdout);
  assert.equal(written.drillPath, undefined);
  const receipt = JSON.parse(await readFile(written.receiptPath, "utf8"));
  assert.equal(receipt.artifacts.drill, undefined);
});

test("compare reports what changed between two receipts", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict"])).stdout);
  const after = JSON.parse(await readFile(written.receiptPath, "utf8"));

  // 造一份「上次」回执：两条必备都没证实、没有亮点、证据更少。
  const before = structuredClone(after);
  before.generatedAt = "2026-11-20T09:00:00.000Z";
  before.highlights = [];
  before.summary.citations = 2;
  for (const item of before.jd.items) {
    if (item.priority === "must") item.level = "unverified";
  }
  const beforePath = join(folder, "before.receipt.json");
  await writeFile(beforePath, JSON.stringify(before), "utf8");

  const { stdout } = await run(process.execPath, [
    cli, "compare", "--root", root, "--before", beforePath, "--after", written.receiptPath,
  ]);
  const compared = JSON.parse(stdout);
  assert.equal(compared.ok, true);
  assert.match(compared.headline, /必备项有证据 0\/2 → 2\/2/);
  assert.equal(compared.upgraded, 2);
  assert.equal(compared.remaining, 1);

  const md = await readFile(compared.path, "utf8");
  assert.match(md, /# 两次报告对比 · Java 后端工程师/);
  assert.match(md, /\| JD-01 \| 具备接口设计与请求处理能力 \| 未证实 \| 已证实 \| ↑ 明显提升 \|/);
  assert.match(md, /新增亮点：防止重复预约/);
  assert.match(md, /加分项有证据：0\/1 → 0\/1/);
  assert.doesNotMatch(md, /2026-11-20/);
  const html = await readFile(compared.htmlPath, "utf8");
  assert.match(html, /data-kind="upgraded"/);
  assert.match(html, /<dt>加分项有证据<\/dt><dd>0\/1 → 0\/1<\/dd>/);
  assert.doesNotMatch(html, /2026-11-20/);
  assert.doesNotMatch(html, /https?:\/\//);
});

test("compare rejects a malformed citation count before publishing HTML", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict"])).stdout);
  const invalid = JSON.parse(await readFile(written.receiptPath, "utf8"));
  invalid.summary.citations = "<计数>";
  const invalidPath = join(folder, "invalid.receipt.json");
  await writeFile(invalidPath, JSON.stringify(invalid));
  const directory = join(root, ".project-role-match");
  const artifacts = await readdir(directory);
  await assert.rejects(run(process.execPath, [
    cli, "compare", "--root", root, "--before", invalidPath, "--after", written.receiptPath,
  ]), /before receipt summary\.citations must be a non-negative safe integer/);
  assert.deepEqual(await readdir(directory), artifacts);
});

test("compare --format markdown prints the comparison instead of writing files", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict"])).stdout);
  const entries = async () => (await readdir(root, { recursive: true })).sort();
  const before = await entries();
  const { stdout } = await run(process.execPath, [
    cli, "compare", "--root", root,
    "--before", written.receiptPath, "--after", written.receiptPath,
    "--format", "markdown",
  ]);
  assert.match(stdout, /# 两次报告对比/);
  assert.match(stdout, /必备项有证据/);
  assert.deepEqual(await entries(), before);
});

test("compare rejects receipts without per-item conclusions", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const legacy = join(folder, "legacy.receipt.json");
  await writeFile(legacy, JSON.stringify({ schema: "project-role-match.receipt/1", ok: true }), "utf8");
  await assert.rejects(
    run(process.execPath, [cli, "compare", "--root", root, "--before", legacy, "--after", legacy]),
    /carries no jd\.items/,
  );
});

test("write saves the original input JSON and verify checks it", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  // 把目标项目变成 git 仓库，确认回执会记下分析时的 HEAD。
  const git = (...args) => run("git", ["-C", root, ...args]);
  await git("init", "-q");
  await git("add", ".");
  await git("-c", "user.email=test@example.com", "-c", "user.name=test", "commit", "-q", "-m", "fixture");

  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict"])).stdout);
  assert.match(written.inputPath, /\.input\.json$/);

  const saved = JSON.parse(await readFile(written.inputPath, "utf8"));
  assert.equal(saved.schemaVersion, "2");
  assert.deepEqual(saved.jd.items[0].id, "JD-01");

  const receipt = JSON.parse(await readFile(written.receiptPath, "utf8"));
  assert.match(receipt.artifacts.input.path, /\.input\.json$/);
  assert.match(receipt.git.head, /^[0-9a-f]{7,}$/);
  assert.equal(receipt.git.dirty, 0);

  const verified = JSON.parse((await verifyCommand(root, written.receiptPath)).stdout);
  assert.equal(verified.artifacts.input.status, "match");

  // 输入被删掉后回执就对不上了：复盘时少了原始输入，无法复核当时的判断。
  await unlink(written.inputPath);
  await assert.rejects(verifyCommand(root, written.receiptPath), /input artifact does not exist/);
});

test("v1 reports stay at three artifacts and never save an input file", async (t) => {
  const folder = await workspace(t);
  await copyExample(folder);
  const written = JSON.parse((await invoke("write", folder)).stdout);
  assert.equal(written.inputPath, undefined);
  const receipt = JSON.parse(await readFile(written.receiptPath, "utf8"));
  assert.equal(receipt.artifacts.input, undefined);
  assert.equal((await readdir(join(folder, ".project-role-match"))).length, 3);
});

test("implicit and explicit v1 ignore v2-only citation and question fields", async (t) => {
  const folder = await workspace(t);
  await copyExample(folder);
  const baseline = JSON.parse((await invoke("write", folder, input, cli, ["--quality", "strict"])).stdout);
  for (const schemaVersion of [undefined, "1"]) {
    const manifest = await draft(folder, (data) => {
      data.schemaVersion = schemaVersion;
      data.matches[0].questions[0].whenUnknown = { unsupported: true };
      data.matches[0].evidence[0].layer = ["implementation"];
    });
    const result = JSON.parse((await invoke("write", folder, manifest, cli, ["--quality", "strict"])).stdout);
    assert.deepEqual(result.quality, baseline.quality);
    assert.deepEqual(await readFile(result.path), await readFile(baseline.path));
    assert.deepEqual(await readFile(result.htmlPath), await readFile(baseline.htmlPath));
    const reportReceipt = async (path) => {
      const { generatedAt, artifacts, ...receipt } = JSON.parse(await readFile(path, "utf8"));
      return { ...receipt, artifacts: Object.values(artifacts).map(({ sha256, bytes }) => ({ sha256, bytes })) };
    };
    assert.deepEqual(await reportReceipt(result.receiptPath), await reportReceipt(baseline.receiptPath));
  }
});

test("list reads every receipt in the report directory", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict"])).stdout);
  await invoke("write", root, v2Input, cli, ["--quality", "strict", "--stage", "card"]);

  const listed = JSON.parse((await run(process.execPath, [cli, "list", "--root", root])).stdout);
  assert.equal(listed.ok, true);
  assert.equal(listed.count, 2);
  assert.deepEqual(listed.reports.map(({ stage }) => stage).sort(), ["card", "full"]);
  const full = listed.reports.find(({ stage }) => stage === "full");
  assert.equal(full.role, "Java 后端工程师");
  assert.equal(full.project, "预约样例 bookings");
  assert.equal(full.must, "2/2");
  assert.equal(full.highlights, 1);
  assert.match(full.input, /\.input\.json$/);
  assert.match(full.drill, /\.drill\.html$/);
  assert.deepEqual(full.artifactStatus, { markdown: "present", drill: "present", input: "present" });
  const card = listed.reports.find(({ stage }) => stage === "card");
  assert.equal(card.drill, "");
  assert.equal(card.artifactStatus.drill, "not-generated");

  await unlink(written.path);
  await unlink(written.drillPath);
  const receipt = JSON.parse(await readFile(written.receiptPath, "utf8"));
  receipt.artifacts.input.path = "schema.sql";
  await writeFile(written.receiptPath, JSON.stringify(receipt));
  const updated = JSON.parse((await run(process.execPath, [cli, "list", "--root", root])).stdout);
  const missing = updated.reports.find(({ stage }) => stage === "full");
  assert.deepEqual(missing.artifactStatus, { markdown: "missing", drill: "missing", input: "invalid-path" });
  assert.deepEqual([missing.markdown, missing.drill, missing.input], ["", "", ""]);

  const markdown = (await run(process.execPath, [cli, "list", "--root", root, "--format", "markdown"])).stdout;
  assert.match(markdown, /\| 时间 \| 岗位 \| 项目 \| 阶段 \| 档次 \| 阅读站点 \| 必备 \| 加分 \| 亮点 \| 门禁 \|/);
  assert.match(markdown, /Java 后端工程师/);
  assert.match(markdown, /\| 已丢失 \| 已丢失 \| 路径无效 \|/);
  assert.match(markdown, /\| 存在 \| 未生成 \| 存在 \|/);
  assert.match(markdown, /列表只读回执/);
});

test("list handles an empty report directory", async (t) => {
  const folder = await workspace(t);
  const listed = JSON.parse((await run(process.execPath, [cli, "list", "--root", folder])).stdout);
  assert.equal(listed.count, 0);
  const markdown = (await run(process.execPath, [cli, "list", "--root", folder, "--format", "markdown"])).stdout;
  assert.match(markdown, /还没有回执/);
});

test("verify --fail-on-stale turns changed sources into a failing check", async (t) => {
  const folder = await workspace(t);
  const root = join(folder, "project");
  await copyV2Project(root);
  const written = JSON.parse((await invoke("write", root, v2Input, cli, ["--quality", "strict"])).stdout);

  // 先确认干净状态下退出码为 0。
  const clean = await run(process.execPath, [cli, "verify", "--root", root, "--receipt", written.receiptPath, "--check-sources", "--fail-on-stale"]);
  assert.equal(JSON.parse(clean.stdout).ok, true);
  assert.equal(JSON.parse(clean.stdout).sources.stale.length, 0);

  const schemaPath = join(root, "schema.sql");
  const original = await readFile(schemaPath, "utf8");
  await writeFile(schemaPath, original.replace("UNIQUE (user_id, slot_id)", "UNIQUE (user_id, slot_id, note)"), "utf8");

  // 只报告模式：仍然退出 0。
  const reported = await run(process.execPath, [cli, "verify", "--root", root, "--receipt", written.receiptPath, "--check-sources"]);
  assert.equal(JSON.parse(reported.stdout).ok, true);
  assert.equal(JSON.parse(reported.stdout).sources.ok, false);

  await assert.rejects(
    run(process.execPath, [cli, "verify", "--root", root, "--receipt", written.receiptPath, "--check-sources", "--fail-on-stale"]),
    (error) => {
      assert.equal(error.code, 1);
      const payload = JSON.parse(error.stdout);
      assert.equal(payload.ok, false);
      assert.deepEqual(payload.sources.stale.map(({ path }) => path), ["schema.sql"]);
      assert.match(error.stderr, /no longer match the working tree/);
      return true;
    },
  );
});

test("baseline prints a curated generic role profile", async (t) => {
  const folder = await workspace(t);
  const java = JSON.parse((await run(process.execPath, [cli, "baseline", "--role", "java-backend"], { cwd: folder })).stdout);
  assert.equal(java.id, "java-backend");
  assert.equal(java.source, "role-baseline");
  assert.equal(java.items.length >= 8 && java.items.length <= 12, true);
  assert.ok(java.items.filter((item) => item.priority === "must").length >= 4);
  assert.match(java.note, /不是任何公司的真实 JD/);
  // 别名也能命中，省得记 id。
  const alias = JSON.parse((await run(process.execPath, [cli, "baseline", "--role", "前端"], { cwd: folder })).stdout);
  assert.equal(alias.id, "frontend");

  const markdown = (await run(process.execPath, [cli, "baseline", "--role", "qa", "--format", "markdown"], { cwd: folder })).stdout;
  assert.match(markdown, /# 测试开发通用岗位画像/);
  assert.match(markdown, /\*\*必备（\d+）\*\*/);
  assert.match(markdown, /\*\*加分（\d+）\*\*/);

  const index = JSON.parse((await run(process.execPath, [cli, "baseline"], { cwd: folder })).stdout);
  assert.equal(index.roles.length, 5);

  await assert.rejects(
    run(process.execPath, [cli, "baseline", "--role", "不存在的岗位"], { cwd: folder }),
    /Unknown role baseline.*java-backend/,
  );
});
