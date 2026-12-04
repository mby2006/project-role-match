import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import test from "node:test";
import { promisify } from "node:util";

const run = promisify(execFile);
const versionPath = "project-role-match/bin/version.mjs";
const skillPath = "project-role-match/SKILL.md";
const changelogPath = "docs/CHANGELOG.md";

async function releaseFixture(t, { changelog = true, failTests = true } = {}) {
  const parent = await realpath(tmpdir());
  const root = await mkdtemp(join(parent, "project-role-match-release-"));
  t.after(async () => {
    const resolved = await realpath(root);
    assert.equal(dirname(resolved), parent);
    assert.ok(basename(resolved).startsWith("project-role-match-release-"));
    await rm(resolved, { recursive: true });
  });
  const originals = {
    "package.json": Buffer.from('{ "name": "release-fixture", "version": "1.2.3", "scripts": { "test": "node fixture-check.cjs" } }\r\n'),
    [versionPath]: Buffer.from('export const fallbackToolVersion = "1.2.3";\r\n'),
    [skillPath]: Buffer.from("---\r\nname: release-fixture\r\nversion: 1.2.3\r\n---\r\n"),
    ...(changelog ? {
      [changelogPath]: Buffer.concat([Buffer.from("# Changelog\r\n\r\n## [1.2.3]\r\n"), Buffer.from([0xff, 10])]),
    } : {}),
  };
  for (const [path, bytes] of Object.entries(originals)) {
    const target = join(root, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }
  await mkdir(join(root, "docs"), { recursive: true });
  await mkdir(join(root, "scripts"));
  const script = join(root, "scripts", "release-prepare.mjs");
  await cp(new URL("../scripts/release-prepare.mjs", import.meta.url), script);
  await writeFile(join(root, "fixture-check.cjs"), failTests ? 'console.error("fixture test failed"); process.exit(1);' : "");
  const git = (...args) => run("git", args, { cwd: root });
  await git("init", "-q");
  await git("add", ".");
  await git("-c", "user.email=test@example.invalid", "-c", "user.name=release fixture", "commit", "-qm", "fixture");

  const release = (fault = "") => {
    const preload = `import fs from 'node:fs/promises';
import { syncBuiltinESMExports } from 'node:module';
import { relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const releasePath = (url) => relative(process.cwd(), fileURLToPath(url)).split(sep).join('/');
${fault}
syncBuiltinESMExports();`;
    return run(process.execPath, ["--import", `data:text/javascript,${encodeURIComponent(preload)}`, script, "patch"], { cwd: root });
  };
  const changed = async () => {
    const paths = [];
    for (const [path, bytes] of Object.entries(originals)) {
      if (!(await readFile(join(root, path))).equals(bytes)) paths.push(path);
    }
    return paths;
  };
  return { root, release, changed };
}

test("release preparation updates the four planned files when tests succeed", async (t) => {
  const fixture = await releaseFixture(t, { failTests: false });
  const { stdout } = await fixture.release();
  assert.match(stdout, /Prepared v1\.2\.4/);
  assert.deepEqual(await fixture.changed(), ["package.json", versionPath, skillPath, changelogPath]);
  await assert.rejects(readFile(join(fixture.root, "CHANGELOG.md")), { code: "ENOENT" });
});

test("a failed test restores original bytes and removes a newly created changelog", async (t) => {
  const fixture = await releaseFixture(t, { changelog: false });
  await assert.rejects(fixture.release(), (error) => {
    assert.match(error.stderr, /fixture test failed/);
    assert.match(error.stderr, /Command failed: npm test/);
    assert.doesNotMatch(error.stderr, /Rollback failed/);
    return true;
  });
  assert.deepEqual(await fixture.changed(), []);
  for (const changelog of ["CHANGELOG.md", changelogPath]) {
    await assert.rejects(readFile(join(fixture.root, changelog)), { code: "ENOENT" });
  }
});

test("a partial write restores the attempted files and leaves later files untouched", async (t) => {
  const fixture = await releaseFixture(t);
  await assert.rejects(fixture.release(`
const write = fs.writeFile;
const touched = new Set();
fs.writeFile = async (url, data, ...args) => {
  const path = releasePath(url);
  if (Buffer.isBuffer(data)) {
    if (!touched.has(path)) throw new Error('unexpected recovery of an untouched file');
  } else {
    touched.add(path);
    if (path === ${JSON.stringify(versionPath)}) {
      await write(url, 'partial');
      throw new Error('injected partial write');
    }
  }
  return write(url, data, ...args);
};`), (error) => {
    assert.match(error.stderr, /injected partial write/);
    assert.doesNotMatch(error.stderr, /Rollback failed|unexpected recovery/);
    return true;
  });
  assert.deepEqual(await fixture.changed(), []);
});

for (const failures of [[changelogPath], [skillPath], [versionPath], ["package.json"], [changelogPath, "package.json"]]) {
  test(`release reports the original error and continues after a rollback failure in ${failures.join(" and ")}`, async (t) => {
    const fixture = await releaseFixture(t);
    await assert.rejects(fixture.release(`
const write = fs.writeFile;
fs.writeFile = async (url, data, ...args) => {
  const path = releasePath(url);
  if (Buffer.isBuffer(data) && ${JSON.stringify(failures)}.includes(path)) {
    throw new Error('injected restore failure for ' + path);
  }
  return write(url, data, ...args);
};`), (error) => {
      assert.match(error.stderr, /fixture test failed/);
      assert.match(error.stderr, /Command failed: npm test\r?\nRollback failed for:/);
      for (const path of failures) {
        assert.ok(error.stderr.includes(`${join(fixture.root, path)}: injected restore failure for ${path}`));
      }
      return true;
    });
    assert.deepEqual((await fixture.changed()).sort(), [...failures].sort());
  });
}
