import { readFile, realpath, stat } from "node:fs/promises";
import { isAbsolute, join, relative, sep } from "node:path";

export const reportDirectory = ".project-role-match";
export const stagingPrefix = ".pending-";
const unreadableCodes = new Set(["EACCES", "EPERM", "ELOOP", "ENAMETOOLONG", "EIO", "EBUSY"]);

function pathSegments(path) {
  if (typeof path !== "string" || /[\\:\u0000-\u001F]/.test(path)) return null;
  const segments = path.split("/");
  return segments.every((segment) => segment && segment !== "." && segment !== ".." &&
    segment.toLowerCase() !== ".git") ? segments : null;
}

export function validSourcePath(path) {
  return pathSegments(path)?.every((segment) => segment.toLowerCase() !== reportDirectory) === true;
}

function validArtifactPath(path) {
  const segments = pathSegments(path);
  return Boolean(segments && segments.length > 1 && segments[0] === reportDirectory &&
    !segments[1].toLowerCase().startsWith(stagingPrefix));
}

function fileErrorStatus(error) {
  if (error.code === "ENOENT" || error.code === "ENOTDIR") return "missing";
  if (error.code === "EISDIR") return "not-file";
  if (unreadableCodes.has(error.code)) return "unreadable";
  throw error;
}

async function resolveFile(root, path, validPath) {
  if (!validPath(path)) return { status: "invalid-path" };
  try {
    const resolved = await realpath(join(root, path));
    const resolvedPath = relative(root, resolved);
    if (isAbsolute(resolvedPath) || !validPath(resolvedPath.split(sep).join("/"))) {
      return { status: "outside" };
    }
    if (!(await stat(resolved)).isFile()) return { status: "not-file" };
    return { status: "present", resolved };
  } catch (error) {
    return { status: fileErrorStatus(error) };
  }
}

export function resolveArtifactFile(root, path) {
  return resolveFile(root, path, validArtifactPath);
}

export function normalizeLines(text) {
  return text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
}

export async function readSourceLines(root, path) {
  const file = await resolveFile(root, path, validSourcePath);
  if (file.status !== "present") return file;
  try {
    return { lines: normalizeLines(await readFile(file.resolved, "utf8")).split("\n") };
  } catch (error) {
    return { status: fileErrorStatus(error) };
  }
}
