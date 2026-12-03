import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { basename, join } from "node:path";
import test from "node:test";
import {
  assertGolden,
  goldenDir,
  goldenExamples,
  renderExampleWorkspace,
} from "./golden-helpers.mjs";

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
