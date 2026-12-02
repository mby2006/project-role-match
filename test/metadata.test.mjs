import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { fallbackToolVersion } from "../project-role-match/bin/version.mjs";

const packageJson = JSON.parse(
  await readFile(new URL("../package.json", import.meta.url), "utf8"),
);

test("skill fallback version matches package.json", () => {
  assert.equal(fallbackToolVersion, packageJson.version);
});

test("package license matches the repository license", async () => {
  assert.equal(packageJson.license, "MIT");
  const license = await readFile(new URL("../LICENSE", import.meta.url), "utf8");
  assert.match(license, /^MIT License\n/);
  assert.match(license, /Copyright \(c\) 2026 mby/);
});

test("skill frontmatter version and license match package.json", async () => {
  const skill = await readFile(new URL("../project-role-match/SKILL.md", import.meta.url), "utf8");
  const frontmatter = skill.match(/^---\n([\s\S]*?)\n---/);
  assert.ok(frontmatter, "SKILL.md must start with a frontmatter block");

  const version = frontmatter[1].match(/^version: (.+)$/m);
  assert.ok(version, "SKILL.md frontmatter must declare version");
  assert.equal(version[1].trim(), packageJson.version);

  const license = frontmatter[1].match(/^license: (.+)$/m);
  assert.ok(license, "SKILL.md frontmatter must declare license");
  assert.equal(license[1].trim(), packageJson.license);
});
