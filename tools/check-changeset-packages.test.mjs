import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(
  new URL("check-changeset-packages.mjs", import.meta.url),
);

/** Run the lint command against a minimal workspace. */
function checkChangeset(t, changeset) {
  const cwd = mkdtempSync(join(tmpdir(), "fourjs-changesets-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const files = {
    "package.json": JSON.stringify({
      workspaces: ["packages/*", "tools/docs"],
    }),
    "packages/fourjs/package.json": JSON.stringify({ name: "fourJS" }),
    "tools/docs/package.json": JSON.stringify({ name: "@fourjs-tools/docs" }),
    ".changeset/README.md": "Changeset instructions.",
    ".changeset/empty.md": "---\n---\n\nNo version bump.\n",
    ".changeset/compat.md": changeset,
  };
  for (const [name, contents] of Object.entries(files)) {
    const path = join(cwd, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, contents);
  }
  const result = spawnSync("bun", [script], { cwd, encoding: "utf8" });
  assert.ifError(result.error);
  return result;
}

test("changeset lint accepts exact workspace names and ignores summary text", (t) => {
  const result = checkChangeset(
    t,
    '---\r\n"fourJS": minor\r\n"@fourjs-tools/docs": patch\r\n---\r\n\r\nPublish as @danielsimonjr/fourjs.\r\n',
  );
  assert.equal(result.status, 0, result.stderr);
});

test("changeset lint reports unknown names and the offending file", (t) => {
  const result = checkChangeset(
    t,
    '---\n"@danielsimonjr/fourjs": minor\n"fourjs": patch\n---\n',
  );
  assert.equal(result.status, 1);
  assert.match(
    result.stderr,
    /\.changeset\/compat\.md.*@danielsimonjr\/fourjs/,
  );
  assert.match(result.stderr, /\.changeset\/compat\.md.*"fourjs"/);
});
