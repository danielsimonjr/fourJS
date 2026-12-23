import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { mappingEntry, parseYaml } from "./yaml.mjs";

test("workflow syntax reads as YAML 1.2 data", () => {
  assert.deepEqual(
    parseYaml(`on:
  push:
    branches: [main]
jobs:
  a:
    timeout-minutes: 15
    if: &when github.ref == 'refs/heads/main'
    steps:
      - name: "quoted: text" # comment
        run: |
          run: one
          run: two
        with: { node-version: "22.22", fetch: false, off: ~ }
      - if: *when
        run: >-
          folded
          text
`),
    {
      on: { push: { branches: ["main"] } },
      jobs: {
        a: {
          "timeout-minutes": 15,
          if: "github.ref == 'refs/heads/main'",
          steps: [
            {
              name: "quoted: text",
              run: "run: one\nrun: two\n",
              with: { "node-version": "22.22", fetch: false, off: null },
            },
            { if: "github.ref == 'refs/heads/main'", run: "folded text" },
          ],
        },
      },
    },
  );
});

test("a repeated key fails in every block mapping", () => {
  for (const [text, key] of [
    ["a: 1\nb: 2\na: 3\n", "a on line 3"],
    ["jobs:\n  a:\n    if: x\n    if: y\n", "if on line 4"],
    ["steps:\n- name: a\n  run: |\n    name: b\n  name: c\n", "name on line 5"],
    ["\"a b\": 1\n'a b': 2\n", "a b on line 2"],
  ])
    assert.throws(
      () => parseYaml(text),
      new RegExp(`Duplicate YAML key ${key}`),
    );
  // The same key in two items or two mappings is no conflict.
  assert.deepEqual(parseYaml("- a: 1\n- a: 2\n"), [{ a: 1 }, { a: 2 }]);
  assert.deepEqual(parseYaml("x:\n  a: 1\ny:\n  a: 2\n"), {
    x: { a: 1 },
    y: { a: 2 },
  });
});

test("malformed text fails", () => {
  assert.throws(() => parseYaml("a: [1"));
  assert.throws(() => parseYaml("a: b: c"));
});

test("every workflow in the repository parses", () => {
  const folder = new URL("../.github/workflows/", import.meta.url);
  for (const name of readdirSync(folder))
    assert.ok(parseYaml(readFileSync(new URL(name, folder), "utf8")).jobs);
});

test("mapping keys split as before and long lines take linear time", () => {
  // The expression this scanner replaced. It took quadratic time on a long line.
  const reference =
    /^(?:"((?:[^"\\]|\\.)*)"|'((?:[^']|'')*)'|([^\s"'#&*!|>%@`[\]{},].*?))\s*:(?:\s+(.*))?$/;
  const directory = new URL("../.github/", import.meta.url);
  const lines = readdirSync(directory, { recursive: true })
    .filter((file) => /\.ya?ml$/.test(file))
    .flatMap((file) =>
      readFileSync(new URL(file, directory), "utf8").split(/\r?\n/),
    )
    .map((line) => line.trimStart().replace(/^(?:-\s+)+/, ""));
  assert.ok(lines.length > 1000);
  lines.push(
    "a:",
    "a: ",
    "a:   b",
    "a  :b: c  ",
    "a:b",
    "a:b: c",
    ":: x",
    "a b : c: d",
    '"a: b"  : c',
    "'it''s': 1",
    '"open: 1',
    "# a: b",
    "- a: b",
    "{a: b}",
    "a",
    "",
    "url: http://example.com:80/x",
    "a:\tb",
  );
  for (const line of lines) {
    const match = reference.exec(line);
    const expected = match
      ? { key: match[1] ?? match[2] ?? match[3], value: match[4] }
      : null;
    assert.deepEqual(mappingEntry(line), expected, JSON.stringify(line));
  }
  const started = performance.now();
  for (const line of [
    "a" + ": ".repeat(200_000) + "\u2028",
    "a" + " ".repeat(400_000) + "x",
    "a" + ":x".repeat(200_000),
  ])
    assert.equal(mappingEntry(line), null);
  assert.ok(performance.now() - started < 2000);
});
