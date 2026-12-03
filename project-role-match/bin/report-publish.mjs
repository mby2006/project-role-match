import { link, lstat, mkdir, rmdir, unlink, writeFile } from "node:fs/promises";
import { basename, join } from "node:path";
import { reportDirectory, stagingPrefix } from "./report-paths.mjs";

async function exists(path) {
  try {
    await lstat(path);
    return true;
  } catch (error) {
    if (error.code === "ENOENT") return false;
    throw error;
  }
}

async function removeFiles(paths) {
  const failures = [];
  for (const path of paths) {
    try {
      await unlink(path);
    } catch (error) {
      if (error.code !== "ENOENT") failures.push(`${path}: ${error.message}`);
    }
  }
  return failures;
}

function cleanupError(error, staging, failures) {
  const message = error?.message ?? "Artifacts were published, but staging cleanup failed.";
  return new Error([message, `Incomplete cleanup at ${staging}:`, ...failures].join("\n"), { cause: error });
}

// Object order is publication order. The report receipt is the last link and marks completion.
export async function publishArtifacts(root, base, extensions, makeContents) {
  const directory = join(root, reportDirectory);
  await mkdir(directory, { recursive: true });
  if (!(await lstat(directory)).isDirectory()) {
    throw new Error(`${reportDirectory} must be a regular directory in the project root.`);
  }

  for (let index = 1; ; index += 1) {
    const name = index === 1 ? base : `${base}-${index}`;
    const paths = Object.fromEntries(Object.entries(extensions).map(([kind, extension]) =>
      [kind, join(directory, `${name}${extension}`)],
    ));
    if ((await Promise.all(Object.values(paths).map(exists))).some(Boolean)) continue;

    // Reserve the name without exposing empty final files. A killed process leaves this directory behind.
    const staging = join(directory, `${stagingPrefix}${name}`);
    try {
      await mkdir(staging);
    } catch (error) {
      if (error.code === "EEXIST") continue;
      throw error;
    }

    const staged = [];
    const published = [];
    let failure;
    let collision = false;
    try {
      const contents = makeContents(paths);
      for (const [kind, path] of Object.entries(paths)) {
        const temporary = join(staging, basename(path));
        staged.push({ temporary, path });
        // writeFile opens exclusively and awaits close before the next step.
        await writeFile(temporary, contents[kind], { encoding: "utf8", flag: "wx" });
      }
      for (const { temporary, path } of staged) {
        try {
          await link(temporary, path);
        } catch (error) {
          collision = error.code === "EEXIST";
          throw error;
        }
        published.push(path);
      }
    } catch (error) {
      failure = error;
      const failures = await removeFiles(published.reverse());
      // Leave the staged copies available to identify links that could not be rolled back.
      if (failures.length) throw cleanupError(error, staging, failures);
    }

    const failures = await removeFiles(staged.map(({ temporary }) => temporary));
    if (!failures.length) {
      try {
        await rmdir(staging);
      } catch (error) {
        failures.push(`${staging}: ${error.message}`);
      }
    }
    if (failures.length) throw cleanupError(failure, staging, failures);
    if (collision) continue;
    if (failure) throw failure;
    return paths;
  }
}
