import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { parseYaml } from "../yaml.mjs";

/** Call one function of yaml.ts in Bun, which runs TypeScript directly. */
function call(name, value) {
  const file = fileURLToPath(new URL("yaml.ts", import.meta.url));
  const program = `const { ${name} } = await import(${JSON.stringify(file)});
    process.stdout.write(JSON.stringify(${name}(await Bun.stdin.json())))`;
  return JSON.parse(
    execFileSync("bun", ["-e", program], {
      input: JSON.stringify(value),
      encoding: "utf8",
      stdio: ["pipe", "pipe", "pipe"],
    }),
  );
}
const stringifyYaml = (value) => call("stringifyYaml", value);
const readPnpmPackages = (text) => call("readPnpmPackages", text);

test("block layout and quoting stay readable", () => {
  assert.equal(
    stringifyYaml({
      version: "0.0.0",
      date: "2026-12-23",
      total: 3,
      none: [],
      empty: {},
      files: [
        { file: "src/index.ts", from: "@four/core", text: 'a "b"' },
        ["* from ./a.js", ["x"]],
      ],
    }),
    `version: 0.0.0
date: "2026-12-23"
total: 3
none: []
empty: {}
files:
  - file: src/index.ts
    from: "@four/core"
    text: a "b"
  - - "* from ./a.js"
    - - x
`,
  );
});

test("text that could read as something else comes back as the same text", () => {
  const texts = [
    ..."~ null Null TRUE false yes No on OFF y N 1 -1 +1 01 0x1F 0o17 0b1 1_000 1e5 .5 1. . .inf -.INF .NaN 1:30 190:20:30".split(
      " ",
    ),
    ..."2020-01-01 2001-12-14T21:59:43Z - -a ? ?a : :a a: #a a#b << = ... --- 'a' \"a\" it's `a` @a %a &a *a !a | |- > [a] {a} , a,b \\n".split(
      " ",
    ),
    ...["", " ", " a", "a ", "- a", "? a", "a: b", "a :b", "a #b", "--- a"],
    ...["\t", "a\tb", "a\nb", "a\n", "\n\n  a\n b\n", "a\r\nb", "C:\\new"],
    ...["\0", "\x1b", "\x7f", "\x85", "\xa0", "\u2028", "\ufeffa", "\uffff"],
    ...["é", "日本", "😀", "x".repeat(400) + " y z".repeat(200)],
  ];
  const data = {
    list: texts,
    // Bun reads even a quoted << key as a merge, so it stays out of the keys.
    keys: Object.fromEntries(
      texts
        .filter((text) => text.length < 400 && text !== "<<")
        .map((k) => [k, k]),
    ),
    nested: texts.map((text) => [{ a: text, b: [[text]] }]),
    numbers: [0, -1, 1.5, 1e21, 1e-7, 5e-324, 123456789012345680000],
    others: [true, false, null, {}, [], [[]], [{}]],
  };
  const text = stringifyYaml(data);
  assert.deepEqual(parseYaml(text), data);
  // Long text stays on one line, so the layout depends on the structure alone.
  assert.ok(text.includes(`\n  - ${texts.at(-1)}\n`));
  assert.throws(() => stringifyYaml({ ["k".repeat(1025)]: 1 }), /1024/);
});

test("pnpm package lists read in block and flow form", () => {
  for (const [text, expected] of [
    [
      "packages:\n  - 'packages/*'\n  - \"apps/*\"\n  - tools\ncatalog:\n  - x\n",
    ],
    [
      "# c\nx:\n  packages:\n    - no\npackages: # c\n\n# c\n- packages/* # c\n- 'apps/*'\n- tools\n",
    ],
    ["packages:\r\n  - packages/*\r\n  - apps/*\r\n  - tools\r\ny: 1\r\n"],
    ["packages: [packages/*, 'apps/*', \"tools\"]\ny: 1\n"],
    ["packages: [\n  packages/*, # c\n  'apps/*',\n  tools,\n]\n"],
    [
      "packages:\n  - '!old/**'\n  - it''s\n  - 'it''s'\n  - a/{b,c}\n",
      ["!old/**", "it''s", "it's", "a/{b,c}"],
    ],
    ["packages: []\n", []],
    ["packages:\n", []],
    ["catalog:\n  a: 1\n", []],
  ])
    assert.deepEqual(
      readPnpmPackages(text),
      expected ?? ["packages/*", "apps/*", "tools"],
      text,
    );
});

test("an unsupported pnpm package list fails instead of losing packages", () => {
  for (const text of [
    "packages:\n  - *shared\n",
    "packages:\n  - a\n    b\n",
    "packages:\n  - 'a\n    b'\n",
    "packages:\n  - |\n    a\n",
    "packages:\n  - - a\n",
    "packages:\n  - a: b\n",
    "packages: [a\n",
    "packages: a\n",
  ])
    assert.throws(
      () => readPnpmPackages(text),
      /Cannot read the packages list/,
      text,
    );
});
