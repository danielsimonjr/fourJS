import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { navigationErrors } from "./check-navigation.mjs";

function fixture(t) {
  const temp = mkdtempSync(join(tmpdir(), "fourjs-navigation-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, "repo");
  function write(path, text = "") {
    const file = join(root, path);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, text);
  }
  write(
    "README.md",
    "[Guide](docs/guides/intro.md#more-1) [Site](https://example.org) [Tools](tools/)",
  );
  write(
    "CONTRIBUTING.md",
    "# Setup\n[Setup](#setup)\n\n~~~js\n[example](missing)\n~~~\n",
  );
  write("docs/README.md");
  write("tools/README.md");
  write("docs/guides/README.md", "[Start](intro.md)");
  write("docs/guides/intro.md", "# More\n## More\n");
  write(
    "docs/Architecture/OVERVIEW.md",
    "[API](../../packages/fourjs/README.md) [Source](../../packages/fourjs/src/index.ts) [Tests](../../packages/fourjs/tests/)",
  );
  write("packages/fourjs/README.md");
  write("packages/fourjs/src/index.ts");
  write("packages/fourjs/tests/smoke.test.ts");
  return {
    root,
    write,
    check: () => navigationErrors(root, [{ relDir: "packages/fourjs" }]),
  };
}

test("accept local files, directories, duplicate and same-page headings and ignore remote links", (t) => {
  const { check } = fixture(t);
  assert.deepEqual(check(), []);
});

test("require real links in the guide catalog and package map", (t) => {
  const { check, write } = fixture(t);
  write("docs/guides/README.md", "```md\n[Start](intro.md)\n```\n");
  write(
    "docs/Architecture/OVERVIEW.md",
    "<!-- [API](../../packages/fourjs/README.md) -->",
  );
  assert.deepEqual(check(), [
    "docs/guides/README.md: missing link to docs/guides/intro.md",
    "docs/Architecture/OVERVIEW.md: missing link to packages/fourjs/README.md",
    "docs/Architecture/OVERVIEW.md: missing link to packages/fourjs/src/index.ts",
    "docs/Architecture/OVERVIEW.md: missing link to packages/fourjs/tests",
  ]);
});

test("identify broken headings, missing files, malformed URLs and escaped paths on their source page", (t) => {
  const { root, check, write } = fixture(t);
  write("../outside.md");
  write("../external/outside.md");
  symlinkSync(join(root, "../external"), join(root, "external"), "junction");
  write(
    "docs/README.md",
    "[Missing](old.md) [Heading](#title) [Escape](../../outside.md) [Symlink](../external/outside.md) [Malformed](bad%zz)",
  );
  const errors = check();
  assert.equal(errors.length, 5);
  assert.ok(errors.every((e) => e.startsWith("docs/README.md: ")));
  assert.match(errors[0], /missing target old\.md/);
  assert.match(errors[1], /missing heading #title/);
  assert.match(errors[2], /outside repository/);
  assert.match(errors[3], /outside repository/);
  assert.match(errors[4], /bad%zz/);
});

test("ignore example links inside code spans and fences with longer closing runs", (t) => {
  const { check, write } = fixture(t);
  write(
    "docs/guides/README.md",
    [
      "Example: ``[Sample `label`](intro.md)``",
      "~~~md",
      "[Start](intro.md)",
      "~~~~",
      "[Real](missing.md)",
    ].join("\r\n"),
  );
  assert.deepEqual(check(), [
    "docs/guides/README.md: missing target missing.md",
    "docs/guides/README.md: missing link to docs/guides/intro.md",
  ]);
});

test("a code fence inside a longer fence cannot introduce headings", (t) => {
  const { check, write } = fixture(t);
  write(
    "docs/guides/intro.md",
    ["# More", "````md", "```md", "```", "## More", "`````"].join("\n"),
  );
  assert.deepEqual(check(), [
    "README.md: missing heading docs/guides/intro.md#more-1",
  ]);
});
