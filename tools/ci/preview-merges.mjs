import { execFileSync } from "node:child_process";

function git(...args) {
  return execFileSync("git", args, {
    encoding: "utf8",
    stdio: ["ignore", "pipe", "pipe"],
  }).trim();
}

function commit(ref) {
  return git("rev-parse", "--verify", "--end-of-options", ref + "^{commit}");
}

function preview(base, heads, allOrders) {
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
        tree = git(
          "merge-tree",
          "--write-tree",
          "--name-only",
          state.tip,
          head.sha,
        ).split("\n")[0];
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
try {
  if (!base || !heads.length || args.some((arg) => arg.startsWith("--")))
    throw new Error(
      "Usage: node tools/ci/preview-merges.mjs [--all-orders] <base> <head>...",
    );
  preview(base, heads, allOrders);
} catch (error) {
  console.error(error.stderr?.trim() || error.message);
  process.exitCode = 1;
}
