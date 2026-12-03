import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import test from "node:test";
import {
  assertGolden,
  goldenDir,
  goldenExamples,
  normalizeReceipt,
  renderExampleWorkspace,
} from "./golden-helpers.mjs";

test("golden normalization preserves directories, date-like slugs and byte checks", () => {
  const artifact = {
    path: ".project-role-match/2026-06-15-dir/2026-06-16-role-2026-06-17-name-2.html",
    bytes: 17,
    sha256: "a".repeat(64),
  };
  const receipt = { tool: { version: "0.5.0" }, generatedAt: "2026-06-16T08:00:00.000Z", artifacts: { html: artifact } };
  const normalized = normalizeReceipt(receipt);
  assert.deepEqual(normalized, {
    tool: { version: "<version>" },
    generatedAt: "<generatedAt>",
    artifacts: { html: { ...artifact, path: ".project-role-match/2026-06-15-dir/<date>-role-2026-06-17-name-2.html" } },
  });
  assert.match(receipt.artifacts.html.path, /2026-06-16-role/);
  const wrongName = { ...artifact, path: ".project-role-match/role-2026-06-17-name.html" };
  assert.equal(normalizeReceipt({ ...receipt, artifacts: { html: wrongName } }).artifacts.html.path, wrongName.path);
});

test("golden normalization rejects missing or invalid version and timestamp metadata", () => {
  const receipt = { tool: { version: "0.5.0" }, generatedAt: "2026-02-03T04:05:06.000Z" };
  for (const tool of [undefined, {}, { version: "0.05.0" }, { version: 5 }, { version: "garbage" }]) {
    assert.throws(() => normalizeReceipt({ ...receipt, tool }), /receipt\.tool\.version/);
  }
  for (const generatedAt of [undefined, 0, "not a timestamp", "2026-02-03", "2026-02-30T04:05:06.000Z"]) {
    assert.throws(() => normalizeReceipt({ ...receipt, generatedAt }), /receipt\.generatedAt/);
  }
});

for (const example of goldenExamples) {
  test(`golden ${example.name} outputs stay stable`, async (t) => {
    const rendered = await renderExampleWorkspace(example);
    t.after(rendered.cleanup);

    assertGolden(
      rendered.markdown,
      await readFile(join(goldenDir, `${example.name}.md`), "utf8"),
      `${example.name} Markdown`,
    );
    assertGolden(
      rendered.html,
      await readFile(join(goldenDir, `${example.name}.html`), "utf8"),
      `${example.name} HTML`,
    );
    assert.deepEqual(
      rendered.receipt,
      JSON.parse(await readFile(join(goldenDir, `${example.name}.receipt.json`), "utf8")),
      `${example.name} receipt differs from golden. Run npm run test:update-golden to refresh.`,
    );
  });
}

test("v2 report HTML has the same bytes on different report dates", async (t) => {
  const example = goldenExamples.find(({ name }) => name === "booking-interviewpack");
  const renders = [];
  for (const date of ["2026-12-03T12:00:00Z", "2026-12-04T12:00:00Z"]) {
    const clock = `globalThis.Date = class extends Date {
      constructor(...args) { super(...(args.length ? args : [${JSON.stringify(date)}])); }
      static now() { return Date.parse(${JSON.stringify(date)}); }
    };`;
    const rendered = await renderExampleWorkspace(example, {
      nodeArgs: ["--import", `data:text/javascript,${encodeURIComponent(clock)}`],
    });
    t.after(rendered.cleanup);
    renders.push(rendered);
  }
  const [first, second] = renders;
  assert.notEqual(basename(first.written.htmlPath), basename(second.written.htmlPath));
  assert.notEqual(basename(first.written.drillPath), basename(second.written.drillPath));
  assertGolden(second.html, first.html, "v2 HTML across dates");
  assert.deepEqual(second.receipt, first.receipt);
});
