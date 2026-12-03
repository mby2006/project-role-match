import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

const baselines = JSON.parse(readFileSync(
  new URL("../project-role-match/references/role-baselines.json", import.meta.url),
  "utf8",
));

test("role baselines cover the five common directions", () => {
  assert.deepEqual(baselines.roles.map(({ id }) => id), [
    "java-backend", "frontend", "ai-app", "data-analysis", "qa",
  ]);
  assert.match(baselines.note, /不是任何公司的真实 JD/);
  assert.match(baselines.note, /AI/);
});

for (const role of baselines.roles) {
  test(`baseline ${role.id} stays within the promised shape`, () => {
    assert.equal(role.items.length >= 8 && role.items.length <= 12, true, `${role.id} has ${role.items.length} items`);
    assert.match(role.label, /AI 生成/);
    assert.ok(role.label.includes("非用户 JD"));
    assert.ok(Array.isArray(role.aliases) && role.aliases.length >= 2);
    assert.ok(role.aliases.every((alias) => typeof alias === "string" && alias.trim() === alias && alias.length));

    const must = role.items.filter((item) => item.priority === "must");
    const plus = role.items.filter((item) => item.priority === "plus");
    assert.ok(must.length >= 4, `${role.id} needs at least 4 must items`);
    assert.ok(plus.length >= 2, `${role.id} needs at least 2 plus items`);
    assert.equal(must.length + plus.length, role.items.length);

    const ids = new Set();
    for (const item of role.items) {
      assert.match(item.id, /^[A-Z]{2}-\d{2}$/);
      assert.equal(ids.has(item.id), false, `duplicate item id ${item.id}`);
      ids.add(item.id);
      assert.equal(typeof item.text, "string");
      assert.ok(item.text.length >= 8, `${item.id} text is too short`);
      assert.equal(/[\r\n]/.test(item.text), false, `${item.id} text must be one line`);
    }
  });
}

test("role ids and aliases are unique across the whole file", () => {
  const ids = new Set();
  const aliases = new Set();
  for (const role of baselines.roles) {
    assert.equal(ids.has(role.id), false, `duplicate role id ${role.id}`);
    ids.add(role.id);
    for (const alias of role.aliases) {
      const key = alias.normalize("NFKC").toLowerCase();
      assert.equal(aliases.has(key), false, `duplicate alias ${alias}`);
      aliases.add(key);
    }
  }
});
