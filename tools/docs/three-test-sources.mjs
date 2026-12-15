import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import ts from "typescript";

const repo = fileURLToPath(new URL("../..", import.meta.url));
function git(...args) {
  return execFileSync("git", ["-C", repo, ...args], {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
  });
}
/** Resolve a local branch, tag or commit without changing the working tree. */
export function testRevision(ref) {
  return git(
    "rev-parse",
    "--verify",
    "--end-of-options",
    ref + "^{commit}",
  ).trim();
}

/** Load committed test sources matching an extended Git grep expression with lexical JS/TS bindings. */
export function revisionTestProgram(revision, importPattern) {
  // Read committed blobs so an untracked fixture or local edit cannot change a revision’s result.
  let matchingPaths;
  try {
    matchingPaths = git(
      "grep",
      "--name-only",
      "-z",
      "-E",
      "-e",
      importPattern,
      revision,
      "--",
      ":(glob)tests/**",
      ":(glob)packages/*/tests/**",
    );
  } catch (error) {
    if (error.status !== 1) throw error;
    matchingPaths = "";
  }
  const candidates = matchingPaths
    .split("\0")
    .filter(Boolean)
    .map((entry) => entry.slice(revision.length + 1))
    .filter((path) => /\.[cm]?[jt]sx?$/.test(path) && !path.endsWith(".d.ts"));
  const texts = new Map(
    candidates.map((path) => [path, git("show", revision + ":" + path)]),
  );
  const compilerOptions = {
    allowJs: true,
    noResolve: true,
    noLib: true,
    types: [],
  };
  const host = ts.createCompilerHost(compilerOptions);
  host.getSourceFile = (path, version) =>
    texts.has(path)
      ? ts.createSourceFile(path, texts.get(path), version, true)
      : undefined;
  return {
    candidates,
    tests: ts.createProgram(candidates, compilerOptions, host),
  };
}

/** Read the evidence table for the same committed tree as its fixtures. */
export function methodFixturesAt(revision) {
  const file = "tools/docs/r187-method-fixtures.json";
  if (!git("ls-tree", "--name-only", revision, "--", file).trim()) return {};
  return JSON.parse(git("show", revision + ":" + file));
}
