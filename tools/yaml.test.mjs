import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import test from "node:test";
import { parseYaml } from "./yaml.mjs";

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
