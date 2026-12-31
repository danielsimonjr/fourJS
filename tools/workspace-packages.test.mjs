import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { readWorkspacePackages } from "./apply-publish-names.mjs";
import { buildablePackages } from "./lint.mjs";
import { workspacePackages } from "./workspace-packages.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "fourjs package runner "));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  function add(dir, manifest) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, "package.json"), JSON.stringify(manifest));
  }
  add(".", { workspaces: ["packages/*", "tools/docs"] });
  add("tools/docs", { name: "@tools/docs", private: true });
  for (const name of ["z", "c", "b", "a"]) {
    add("packages/" + name, {
      name: name === "z" ? "fourJS" : "@fourjs/" + name,
      scripts: { test: "node ../../probe.mjs" },
    });
  }
  mkdirSync(join(root, "packages/aa-scratch"));
  for (const name of ["a", "aa-scratch"])
    writeFileSync(join(root, "packages", name, "tsconfig.build.json"), "{}");
  writeFileSync(join(root, "packages/render-notes"), "");
  for (const file of ["workspace-packages.mjs", "run-in-packages.mjs"])
    copyFileSync(
      new URL("./" + file, import.meta.url),
      join(root, "tools", file),
    );
  const probe = join(root, "probe.mjs");
  writeFileSync(
    probe,
    `
    import { basename } from "node:path";
    console.log(JSON.stringify([basename(process.cwd()), ...process.argv.slice(2)]));
    process.exitCode = Number(process.argv[2]) || 0;
  `,
  );
  const run = (...args) =>
    spawnSync(
      process.execPath,
      [join(root, "tools/run-in-packages.mjs"), ...args],
      {
        encoding: "utf8",
      },
    );
  return { root, run, probe };
}

test("only library manifests enter package sweeps, while staging keeps explicit tools", (t) => {
  const { root } = fixture(t);
  const packages = workspacePackages(root);
  assert.deepEqual(
    packages.map((pkg) => pkg.name),
    ["a", "b", "c", "z"],
  );
  assert.equal(packages[3].manifest.name, "fourJS");
  assert.equal(packages[3].relDir, "packages/z");
  assert.equal(packages[3].dir, join(root, "packages/z"));
  assert.deepEqual(buildablePackages(join(root, "packages")), ["a"]);
  assert.deepEqual(
    readWorkspacePackages(root).map((pkg) => pkg.relDir),
    [...packages.map((pkg) => pkg.relDir), "tools/docs"],
  );
});

test("folder and workspace selections share the same shard membership and list mode never executes a command", (t) => {
  const { run, probe } = fixture(t);
  for (const [args, expected] of [
    [[], ["a", "b", "c", "z"]],
    [["--shard=1/2"], ["a", "c"]],
    [["--shard=2/2"], ["b", "z"]],
    [["--package=fourJS"], ["z"]],
    [["--package=b"], ["b"]],
    [["--shard=2/2", "--package=@fourjs/b"], ["b"]],
  ]) {
    const result = run(process.execPath, probe, ...args, "--list");
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(result.stdout.trim().split(/\r?\n/), expected);
  }
});

test("malformed runs and empty selections reject before starting any child", (t) => {
  const { run, probe } = fixture(t);
  for (const args of [
    ["--package="],
    ["--package=aa-scratch"],
    ["--package=@fourjs/missing"],
    ["--package=@tools/docs"],
    ["--package=b", "--package=c"],
    ["--shard=1/2", "--package=b"],
    ["--shard=5/5"],
    ["--shard=0/2"],
    ["--shard=2"],
    ["--shard=2/1"],
    ["--shard=1/2", "--shard=2/2"],
    ["--concurrency=0"],
    ["--script"],
    ["--script", "test"],
  ]) {
    const result = run(process.execPath, probe, ...args);
    assert.equal(result.status, 2, args.join(" "));
    assert.equal(result.stdout, "");
    assert.ok(result.stderr.length);
  }
});

test("a folder collision with another package name fails closed", (t) => {
  const { run, root } = fixture(t);
  writeFileSync(
    join(root, "packages/b/package.json"),
    JSON.stringify({ name: "a" }),
  );
  const result = run("--package=a", "--list");
  assert.equal(result.status, 2);
  assert.match(result.stderr, /Ambiguous package/);
});

test("command and script mode forward child flags only after the separator and propagate a nonzero exit", (t) => {
  const { run, probe } = fixture(t);
  const child = ["7", "--list", "--package=b", "--shard=3/3", "one value"];
  for (const invocation of [
    [process.execPath, probe],
    ["--script", "test"],
  ]) {
    const result = run(...invocation, "--package=@fourjs/a", "--", ...child);
    assert.equal(result.status, 7, result.stderr);
    assert.deepEqual(JSON.parse(result.stdout.trim().split("\n").at(-1)), [
      "a",
      ...child,
    ]);
  }
});

test("real test and coverage lists keep the two complementary CI partitions", () => {
  const root = fileURLToPath(new URL("../", import.meta.url));
  const all = workspacePackages(root).map(({ name }) => name);
  assert.ok(all.length > 1);
  for (const [script, index] of [
    ["test", 0],
    ["coverage", 1],
  ]) {
    const result = spawnSync(
      "bun",
      ["run", script, "--list", "--shard=" + (index + 1) + "/2"],
      { cwd: root, encoding: "utf8" },
    );
    assert.equal(result.status, 0, result.stderr);
    assert.deepEqual(
      result.stdout.trim().split(/\r?\n/),
      all.filter((_, i) => i % 2 === index),
    );
  }
});

test("self-hosted package tests limit workers and allow time for shared CPU load", (t) => {
  const { root, probe } = fixture(t);
  const bin = join(root, "bin");
  mkdirSync(bin);
  for (const command of ["vitest", "bun"]) {
    writeFileSync(
      join(bin, command),
      "#!" +
        process.execPath +
        "\n" +
        "console.log(JSON.stringify(process.argv.slice(2)));\n",
      { mode: 0o755 },
    );
  }
  writeFileSync(
    join(root, "packages/a/package.json"),
    JSON.stringify({
      name: "@fourjs/a",
      scripts: { test: "vitest run --passWithNoTests" },
    }),
  );
  const invoke = (environment, args, extra = {}) => {
    const env = {
      ...process.env,
      PATH: bin + delimiter + (process.env.PATH || ""),
      RUNNER_ENVIRONMENT: environment,
      VITEST_MAX_WORKERS: "",
      ...extra,
    };
    const result = spawnSync(
      process.execPath,
      [
        join(root, "tools/run-in-packages.mjs"),
        ...args.slice(0, args[0] === "--script" ? 2 : 1),
        "--package=a",
        ...args.slice(args[0] === "--script" ? 2 : 1),
      ],
      { encoding: "utf8", env },
    );
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout.trim().split("\n").at(-1));
  };
  const coverage = ["vitest", "run", "--coverage"];
  const plain = ["--script", "test"];
  for (const environment of ["", "github-hosted"]) {
    assert.deepEqual(invoke(environment, coverage), ["run", "--coverage"]);
    assert.deepEqual(invoke(environment, plain), ["run", "--silent", "test"]);
  }
  assert.deepEqual(invoke("self-hosted", coverage), [
    "run",
    "--coverage",
    "--maxWorkers=4",
  ]);
  assert.deepEqual(invoke("self-hosted", plain), [
    "run",
    "--silent",
    "test",
    "--maxWorkers=4",
    "--testTimeout=30000",
    "--hookTimeout=30000",
  ]);
  assert.deepEqual(
    invoke("self-hosted", [
      ...plain,
      "--",
      "--maxWorkers",
      "2",
      "--testTimeout=60000",
    ]),
    [
      "run",
      "--silent",
      "test",
      "--maxWorkers",
      "2",
      "--testTimeout=60000",
      "--hookTimeout=30000",
    ],
  );
  assert.deepEqual(
    invoke("self-hosted", coverage, { VITEST_MAX_WORKERS: "2" }),
    ["run", "--coverage"],
  );
  assert.deepEqual(invoke("self-hosted", [process.execPath, probe]), ["a"]);
});
