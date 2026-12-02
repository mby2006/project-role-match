import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { goldenDir, goldenExamples, renderExampleWorkspace } from "../test/golden-helpers.mjs";

const {
  values: { "force-v1": forceV1, "dry-run": dryRun },
  positionals: [name],
} = parseArgs({
  allowPositionals: true,
  options: {
    "force-v1": { type: "boolean" },
    "dry-run": { type: "boolean" },
  },
});
const requested = name === undefined ? goldenExamples : goldenExamples.filter((example) => example.name === name);
if (!requested.length) {
  console.error(`Unknown golden example ${JSON.stringify(name)}. Available examples: ${goldenExamples.map((example) => example.name).join(", ")}.`);
  process.exit(1);
}

const selected = forceV1 ? requested : requested.filter((example) => !example.frozen);
const skippedNames = forceV1 ? "" : requested.filter((example) => example.frozen).map((example) => example.name).join(", ");
if (dryRun) {
  if (selected.length) console.log(`Would update: ${selected.map((example) => example.name).join(", ")}`);
  if (skippedNames) console.log(`Skipping frozen v1: ${skippedNames}`);
  process.exit(0);
}
if (!selected.length) {
  console.error(`Requested v1 golden examples are frozen: ${skippedNames}. Use --force-v1 only for an approved v1 change.`);
  process.exit(1);
}
if (skippedNames) {
  console.log(`Skipping frozen v1 golden: ${skippedNames} (use --force-v1 only for an approved v1 change).`);
}

await mkdir(goldenDir, { recursive: true });
for (const example of selected) {
  const rendered = await renderExampleWorkspace(example);
  try {
    await writeFile(join(goldenDir, `${example.name}.md`), rendered.markdown, "utf8");
    await writeFile(join(goldenDir, `${example.name}.html`), rendered.html, "utf8");
    await writeFile(
      join(goldenDir, `${example.name}.receipt.json`),
      `${JSON.stringify(rendered.receipt, null, 2)}\n`,
      "utf8",
    );
    console.log(`Updated ${example.name} golden files.`);
  } finally {
    await rendered.cleanup();
  }
}
