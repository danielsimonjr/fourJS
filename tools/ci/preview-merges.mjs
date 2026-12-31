import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

function git(...args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function commit(ref) {
  return git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}");
}

// git merge-tree --write-tree arrived in Git 2.38. Older Git, including the
// version shipped with Ubuntu 22.04, merges in a temporary detached worktree.
function supportsMergeTreeWrite() {
  const match = /(\d+)\.(\d+)/.exec(git("--version"));
  if (!match) throw new Error("Unable to determine the Git version.");
  const major = Number(match[1]);
  const minor = Number(match[2]);
  return major > 2 || (major === 2 && minor >= 38);
}

function createLegacyMerger() {
  const dir = mkdtempSync(join(tmpdir(), "fourjs-legacy-merge-"));
  const repository = join(dir, "repo");
  const hooks = join(dir, "hooks");
  let registered = false;

  const control = (args, cwd = process.cwd(), allowFailure = false) => {
    const env = { ...process.env };
    for (const key of [
      "GIT_DIR",
      "GIT_WORK_TREE",
      "GIT_INDEX_FILE",
      "GIT_COMMON_DIR",
      "GIT_PREFIX",
    ])
      delete env[key];
    const result = spawnSync(
      "git",
      [
        "-c",
        "core.hooksPath=" + hooks,
        "-c",
        "core.autocrlf=false",
        "-c",
        "commit.gpgSign=false",
        "-c",
        "user.name=Merge preview",
        "-c",
        "user.email=preview@example.invalid",
        "-c",
        "merge.autoStash=false",
        ...args,
      ],
      {
        cwd,
        env,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    if (result.error) throw result.error;
    if (result.status !== 0 && !allowFailure) {
      const error = new Error(
        (result.stderr || result.stdout || "git " + args[0] + " failed").trim(),
      );
      error.stdout = result.stdout;
      error.stderr = result.stderr;
      throw error;
    }
    return result;
  };
  mkdirSync(hooks);

  return {
    close() {
      try {
        if (registered)
          control(
            ["worktree", "remove", "--force", repository],
            process.cwd(),
            true,
          );
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    },
    merge(ours, theirs) {
      if (!registered) {
        registered = true;
        control(["worktree", "add", "--quiet", "--detach", repository, ours]);
      } else {
        control(["reset", "--quiet", "--hard", ours], repository);
        control(["clean", "-fdxq"], repository);
      }
      const merged = control(
        ["merge", "--no-ff", "--no-commit", "--no-edit", theirs],
        repository,
        true,
      );
      if (merged.status !== 0) {
        const error = new Error(
          (merged.stderr || merged.stdout || "Git merge failed.").trim(),
        );
        error.stdout = merged.stdout;
        error.stderr = merged.stderr;
        throw error;
      }
      return control(["write-tree"], repository).stdout.trim();
    },
  };
}

function preview(base, heads, allOrders, mergers) {
  const tip = commit(base);
  const candidates = heads.map((name) => ({ name, sha: commit(name) }));
  if (new Set(candidates.map(({ sha }) => sha)).size !== candidates.length)
    throw new Error("Each head must identify a different commit.");
  const initial = { tip, tree: git("rev-parse", tip + "^{tree}"), order: [] };
  const states = new Map([["", initial]]);
  let transitions = 0;
  let finalTree = initial.tree;
  for (const state of states.values()) {
    for (const [i, head] of candidates.entries()) {
      if (state.order.includes(i) || (!allOrders && i !== state.order.length))
        continue;
      const order = [...state.order, i];
      const names = order.map((index) => heads[index]).join(" → ");
      let tree;
      try {
        if (mergers.modern) {
          tree = git(
            "merge-tree",
            "--write-tree",
            "--name-only",
            state.tip,
            head.sha,
          ).split("\n")[0];
        } else {
          mergers.legacy ??= createLegacyMerger();
          tree = mergers.legacy.merge(state.tip, head.sha);
        }
      } catch (error) {
        const conflicts = error.stdout
          ?.split("\n")
          .filter((line) => line.startsWith("CONFLICT"));
        if (conflicts?.length)
          throw new Error(names + "\n" + conflicts.join("\n"));
        throw error;
      }
      transitions++;
      const key = [...order].sort((a, b) => a - b).join(",");
      const previous = states.get(key);
      if (previous && previous.tree !== tree) {
        const other = previous.order.map((index) => heads[index]).join(" → ");
        throw new Error(
          `Different trees for ${other} (${previous.tree}) and ${names} (${tree}).`,
        );
      }
      if (previous) continue;
      // Squashing retains only the previous base as a parent. This preserves
      // Git's real merge-base selection when later PRs share source commits.
      const nextTip = git(
        "-c",
        "commit.gpgSign=false",
        "-c",
        "user.name=Merge preview",
        "-c",
        "user.email=preview@example.invalid",
        "commit-tree",
        tree,
        "-p",
        state.tip,
        "-m",
        "Preview squash of " + head.sha,
      );
      states.set(key, { tip: nextTip, tree, order });
      if (order.length === heads.length) finalTree = tree;
    }
  }
  console.log(
    `Checked ${transitions} clean squash transitions. Final tree ${finalTree}.`,
  );
}

const args = process.argv.slice(2);
const allOrders = args[0] === "--all-orders";
if (allOrders) args.shift();
const [base, ...heads] = args;
const mergers = {};
try {
  if (!base || !heads.length || args.some((arg) => arg.startsWith("--")))
    throw new Error(
      "Usage: node tools/ci/preview-merges.mjs [--all-orders] <base> <head>...",
    );
  mergers.modern = supportsMergeTreeWrite();
  preview(base, heads, allOrders, mergers);
} catch (error) {
  console.error(error.stderr?.trim() || error.message);
  process.exitCode = 1;
} finally {
  mergers.legacy?.close();
}
