/** Generate the architecture reports and check the written guides without storing changing counts. */
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const folder = "docs/Architecture";
const reports = "docs/Architecture/repo-tools";

function cliPath() {
  if (process.env.REPO_TOOLS_CLI) return process.env.REPO_TOOLS_CLI;
  try {
    return fileURLToPath(
      import.meta.resolve("@danielsimonjr/repo-tools/dist/cli.js"),
    );
  } catch {
    return null;
  }
}

function runRepoTools(args) {
  const cli = cliPath();
  const result =
    cli && cli.endsWith(".js")
      ? spawnSync(process.execPath, [cli, ...args], { stdio: "inherit" })
      : cli
        ? spawnSync(cli, args, { stdio: "inherit" })
        : spawnSync("repo-tools", args, {
            stdio: "inherit",
            shell: process.platform === "win32",
          });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function run(command, args) {
  const result = spawnSync(command, args, {
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

function markdown() {
  return readdirSync(folder)
    .filter((name) => name.toLowerCase().endsWith(".md"))
    .sort();
}

function writtenGuides() {
  const saved = new Map();
  for (const name of markdown()) {
    const path = join(folder, name);
    const content = readFileSync(path);
    if (
      !content
        .toString("utf8")
        .split(/\r?\n/)
        .some((line) => line.trim() === "<!-- repo-map:no-verification -->")
    ) {
      saved.set(path, content);
    }
  }
  return saved;
}

const mode = process.argv[2];
if (mode === "map") {
  const saved = writtenGuides();
  let status = 0;
  try {
    status = runRepoTools(["map", ".", "--out=" + reports]);
    if (status === 0) status = run("bun", ["run", "graph"]);
    if (status === 0 && existsSync(reports))
      status = run("bunx", ["prettier", "--write", reports]);
  } finally {
    for (const [path, content] of saved) writeFileSync(path, content);
  }
  process.exitCode = status;
} else if (mode === "check") {
  const scratch = mkdtempSync(join(tmpdir(), "fourjs-architecture-"));
  const originals = new Map();
  try {
    for (const name of markdown()) {
      const text = readFileSync(join(folder, name), "utf8");
      if (
        !text
          .split(/\r?\n/)
          .some((line) => line.trim() === "<!-- repo-map:no-verification -->")
      ) {
        originals.set(name, text);
      }
    }
    const generated = new Map();
    const saved = writtenGuides();
    try {
      process.exitCode = runRepoTools(["map", ".", "--out=" + reports]);
      if (process.exitCode === 0)
        process.exitCode = run("bun", ["run", "graph"]);
      for (const name of originals.keys()) {
        generated.set(name, readFileSync(join(folder, name), "utf8"));
      }
    } finally {
      for (const [path, content] of saved) writeFileSync(path, content);
    }
    if (process.exitCode === 0) {
      for (const [name, original] of originals) {
        const before = original.split("\n");
        const after = (generated.get(name) ?? original).split("\n");
        const stats = JSON.parse(
          readFileSync(join(reports, "dependency-graph.json"), "utf8"),
        ).statistics;
        const checked = before.map((line) => {
          const match =
            /^\|\s*(\w+)\s*\|\s*generated\s*\|\s*([^|]+?)\s*\|(\r?)$/.exec(
              line,
            );
          if (!match) return line;
          const value = stats[match[1]];
          if (typeof value !== "number") {
            throw new Error("No generated value for claim " + match[1]);
          }
          return (
            "| " + match[1] + " | " + value + " | " + match[2] + " |" + match[3]
          );
        });
        writeFileSync(join(scratch, name), checked.join("\n"));
      }
      const out = relative(process.cwd(), scratch);
      process.exitCode = runRepoTools(["check", ".", "--docs=" + out]);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
} else {
  console.error("Usage: node scripts/architecture-docs.mjs <map|check>");
  process.exitCode = 1;
}
