import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./preview-merges.mjs", import.meta.url));

test("previews squash ancestry and preserves the checkout and index", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "fourjs-merge-preview-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const git = (...args) =>
    execFileSync("git", args, {
      cwd,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
    }).trim();
  const preview = (...args) =>
    spawnSync(process.execPath, [script, ...args], { cwd, encoding: "utf8" });
  function change(file, value) {
    writeFileSync(join(cwd, file), value);
    git("add", file);
    git("commit", "-m", value.trim());
    return git("rev-parse", "HEAD");
  }

  git("init", "--quiet");
  git("config", "user.name", "Merge preview test");
  git("config", "user.email", "test@example.invalid");
  git("config", "commit.gpgSign", "false");
  const base = change("shared", "base\n");
  const first = change("shared", "first feature\n");
  const dependent = change("shared", "dependent feature\n");
  git("checkout", "-q", "--detach", base);
  const independent = change("other", "independent feature\n");
  writeFileSync(join(cwd, "other"), "staged work\n");
  git("add", "other");
  writeFileSync(join(cwd, "shared"), "working copy\n");
  const before = [
    git("status", "--porcelain"),
    git("write-tree"),
    git("show-ref"),
  ];

  const ordered = preview(base, first, independent);
  assert.equal(ordered.status, 0, ordered.stderr);
  assert.match(ordered.stdout, /2 clean squash transitions/);
  const all = preview("--all-orders", base, first, independent);
  assert.equal(all.status, 0, all.stderr);
  assert.match(all.stdout, /4 clean squash transitions/);
  assert.equal(
    all.stdout.split("Final tree ")[1],
    ordered.stdout.split("Final tree ")[1],
  );

  // The dependent branch shares the original first commit, which is absent
  // from the ancestry of a squash onto base.
  const conflict = preview(base, first, dependent);
  assert.equal(conflict.status, 1, conflict.stdout);
  assert.match(conflict.stderr, /CONFLICT.*shared/);
  assert.equal(preview("--all-orders", base, first, first).status, 1);
  assert.deepEqual(
    [git("status", "--porcelain"), git("write-tree"), git("show-ref")],
    before,
  );
  assert.equal(
    git("worktree", "list", "--porcelain").split("worktree ").length,
    2,
  );
});
