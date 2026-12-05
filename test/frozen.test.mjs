import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFile, cp, mkdtemp, readFile, realpath, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { goldenDir } from "./golden-helpers.mjs";

const run = promisify(execFile);
const cwd = fileURLToPath(new URL("../", import.meta.url));
const updateScript = "scripts/update-golden.mjs";
const manifest = JSON.parse(await readFile(new URL("frozen-v1.json", import.meta.url), "utf8"));
const v1Files = ["booking", "rag", "search"].flatMap((name) =>
  ["html", "md", "receipt.json"].map((extension) => `${name}.${extension}`),
);

async function hashFile(path) {
  return createHash("sha256").update(await readFile(path)).digest("hex");
}

async function checkFrozen(dir, manifest) {
  for (const [file, expected] of Object.entries(manifest)) {
    const actual = await hashFile(join(dir, file));
    assert.equal(actual, expected, `SHA-256 hash mismatch for ${file}. Expected ${expected}, got ${actual}.`);
  }
}

test("frozen v1 manifest covers exactly nine golden files and matches their bytes", async () => {
  assert.deepEqual(Object.keys(manifest).sort(), v1Files);
  await checkFrozen(goldenDir, manifest);
});

test("frozen v1 check detects a single byte appended to a golden file", async (t) => {
  const parent = await realpath(tmpdir());
  const folder = await mkdtemp(join(parent, "project-role-match-frozen-"));
  t.after(async () => {
    assert.equal(dirname(await realpath(folder)), parent);
    await rm(folder, { recursive: true });
  });
  const copy = join(folder, "golden");
  await cp(goldenDir, copy, { recursive: true });
  await appendFile(join(copy, "booking.md"), "\n");

  await assert.rejects(checkFrozen(copy, manifest), /hash mismatch for booking\.md/);
});

test("golden update rejects an explicit frozen example and preserves its bytes", async () => {
  const path = join(goldenDir, "booking.md");
  const before = await hashFile(path);

  await assert.rejects(run(process.execPath, [updateScript, "booking"], { cwd }), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /frozen/i);
    assert.match(error.stderr, /--force-v1/);
    return true;
  });

  assert.equal(await hashFile(path), before);
});

test("golden dry run lists only unfrozen examples and preserves the v2 receipt", async () => {
  const receipt = join(goldenDir, "booking-interviewpack.receipt.json");
  const before = await hashFile(receipt);
  const { mtimeMs } = await stat(receipt);

  const { stdout, stderr } = await run(process.execPath, [updateScript, "--dry-run"], { cwd });

  assert.deepEqual(stdout.trim().split(/\r?\n/), [
    "Would update: booking-interviewpack, booking-study",
    "Skipping frozen v1: booking, search, rag",
  ]);
  assert.equal(stderr, "");
  assert.equal(await hashFile(receipt), before);
  assert.equal((await stat(receipt)).mtimeMs, mtimeMs);
});

test("golden dry run can preview a named frozen example as skipped", async () => {
  const { stdout, stderr } = await run(process.execPath, [updateScript, "--dry-run", "booking"], { cwd });

  assert.equal(stdout.trim(), "Skipping frozen v1: booking");
  assert.equal(stderr, "");
});

test("golden update reports an unknown name with the available examples", async () => {
  await assert.rejects(run(process.execPath, [updateScript, "--dry-run", "unknown"], { cwd }), (error) => {
    assert.equal(error.code, 1);
    assert.match(error.stderr, /Unknown golden example "unknown"/);
    assert.match(error.stderr, /Available examples: booking, search, rag, booking-interviewpack, booking-study/);
    return true;
  });
});
