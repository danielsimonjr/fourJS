/**
 * Tests for `tools/lint.mjs` (issue #1457).
 *
 * The lint wrapper exists because type-aware oxlint resolves workspace imports
 * through built declarations: an unbuilt checkout lints green-looking code as
 * thousands of `no-unsafe-*` errors. These tests pin the decision logic with a
 * throwaway package tree, so they run without building or linting anything.
 */

import assert from "node:assert/strict";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import test from "node:test";

import {
  bunSpawnOptions,
  declarationsBuilt,
  isLintEntry,
  lint,
  resolveRunner,
  unbuiltPackages,
} from "./lint.mjs";

/** Creates a fake repository with the named packages in the named state. */
function fakeRepo(packages) {
  const repositoryRoot = mkdtempSync(join(tmpdir(), "fourjs-lint-"));
  for (const [name, state] of Object.entries(packages)) {
    const dir = join(repositoryRoot, "packages", name);
    mkdirSync(join(dir, "src"), { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name }));
    if (state !== "no-build-config") {
      writeFileSync(join(dir, "tsconfig.build.json"), "{}");
    }
    if (state === "built") {
      mkdirSync(join(dir, "dist"), { recursive: true });
      writeFileSync(join(dir, "dist", "index.d.ts"), "export {};\n");
    }
  }
  return repositoryRoot;
}

/** A `runBun` double that records calls and replays scripted results. */
function recorder(results = []) {
  const calls = [];
  const run = (args) => {
    calls.push(args);
    const next = results.shift();
    return next ?? { status: 0 };
  };
  run.calls = calls;
  return run;
}

test("a fully built tree goes straight to oxlint", () => {
  const root = fakeRepo({ core: "built", scene: "built" });
  try {
    const run = recorder();
    assert.equal(lint({ repositoryRoot: root, runBun: run, log() {} }), 0);
    assert.deepEqual(run.calls, [["x", "oxlint", "--type-aware"]]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("an unbuilt tree builds first, then lints", () => {
  const root = fakeRepo({ core: "built", scene: "unbuilt" });
  try {
    const run = recorder();
    const logs = [];
    const status = lint({
      repositoryRoot: root,
      runBun: (args) => {
        // The build is what emits `dist/`; simulate it for the second check.
        if (args[0] === "run" && args[1] === "build") {
          mkdirSync(join(root, "packages", "scene", "dist"), {
            recursive: true,
          });
          writeFileSync(
            join(root, "packages", "scene", "dist", "index.d.ts"),
            "export {};\n",
          );
        }
        return run(args);
      },
      log: (message) => logs.push(message),
    });
    assert.equal(status, 0);
    assert.deepEqual(run.calls, [
      ["run", "build"],
      ["x", "oxlint", "--type-aware"],
    ]);
    assert.match(
      logs[0],
      /1 package declaration set\(s\) are missing \(scene\)/,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a failing build fails the lint and never reaches oxlint", () => {
  const root = fakeRepo({ core: "unbuilt" });
  try {
    const run = recorder([{ status: 3 }]);
    assert.equal(lint({ repositoryRoot: root, runBun: run, log() {} }), 3);
    assert.deepEqual(run.calls, [["run", "build"]]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a build that leaves a declaration missing is an error", () => {
  const root = fakeRepo({ core: "unbuilt" });
  try {
    const run = recorder([{ status: 0 }]);
    const errors = [];
    assert.equal(
      lint({
        repositoryRoot: root,
        runBun: run,
        log() {},
        logError: (message) => errors.push(message),
      }),
      1,
    );
    assert.match(errors[0], /core still have no declaration entry point/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("oxlint's exit status is the lint result", () => {
  const root = fakeRepo({ core: "built" });
  try {
    const run = recorder([{ status: 2 }]);
    assert.equal(lint({ repositoryRoot: root, runBun: run, log() {} }), 2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("extra arguments reach oxlint unchanged", () => {
  const root = fakeRepo({ core: "built" });
  try {
    const run = recorder();
    lint({
      repositoryRoot: root,
      runBun: run,
      log() {},
      extraArgs: ["packages/core/src/index.ts"],
    });
    assert.deepEqual(run.calls, [
      ["x", "oxlint", "--type-aware", "packages/core/src/index.ts"],
    ]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("a directory without a build config is not counted as unbuilt", () => {
  const root = fakeRepo({ core: "built", notes: "no-build-config" });
  try {
    assert.deepEqual(unbuiltPackages(join(root, "packages")), []);
    assert.equal(declarationsBuilt(join(root, "packages"), "core"), true);
    assert.equal(declarationsBuilt(join(root, "packages"), "notes"), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the stale build stamp is dropped only for unbuilt packages", () => {
  const root = fakeRepo({ core: "built", scene: "unbuilt" });
  try {
    const stamp = join(root, "packages", "scene", "tsconfig.build.tsbuildinfo");
    writeFileSync(stamp, "{}");
    const kept = join(root, "packages", "core", "tsconfig.build.tsbuildinfo");
    writeFileSync(kept, "{}");
    lint({ repositoryRoot: root, runBun: recorder([{ status: 3 }]), log() {} });
    assert.equal(existsSync(stamp), false);
    assert.equal(existsSync(kept), true);
    assert.equal(declarationsBuilt(join(root, "packages"), "scene"), false);
    assert.equal(
      unbuiltPackages(join(root, "packages")).includes("scene"),
      true,
    );
    assert.equal(
      unbuiltPackages(join(root, "packages")).includes("core"),
      false,
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("only index.d.ts present counts as built for the lint gate", () => {
  const root = fakeRepo({ core: "built" });
  try {
    assert.deepEqual(unbuiltPackages(join(root, "packages")), []);
    rmSync(join(root, "packages", "core", "dist"), { recursive: true });
    mkdirSync(join(root, "packages", "core", "dist"), { recursive: true });
    writeFileSync(
      join(root, "packages", "core", "dist", "index.d.ts"),
      "export {};\n",
    );
    assert.deepEqual(unbuiltPackages(join(root, "packages")), []);
    const run = recorder();
    assert.equal(lint({ repositoryRoot: root, runBun: run, log() {} }), 0);
    assert.deepEqual(run.calls, [["x", "oxlint", "--type-aware"]]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("resolveRunner prefers the current Bun binary", () => {
  const name = basename(resolveRunner())
    .replace(/\.exe$/i, "")
    .toLowerCase();
  assert.equal(name, "bun");
});

test("resolveRunner keeps a Windows bun.exe path and falls back for node.exe", () => {
  assert.equal(
    resolveRunner("C:\\\\Program Files\\\\bun\\\\bun.exe"),
    "C:\\\\Program Files\\\\bun\\\\bun.exe",
  );
  assert.equal(
    resolveRunner("C:\\\\Program Files\\\\nodejs\\\\node.exe"),
    "bun",
  );
  assert.equal(resolveRunner("/usr/bin/node"), "bun");
});

test("spawn options hide the Windows console and inherit stdio", () => {
  const options = bunSpawnOptions("/repo");
  assert.equal(options.cwd, "/repo");
  assert.equal(options.stdio, "inherit");
  assert.equal(options.windowsHide, true);
});

test("the entry-point guard compares file URLs so Windows paths still match", async () => {
  const { pathToFileURL } = await import("node:url");
  const windows = "C:\\\\Users\\\\dev\\\\fourJS\\\\tools\\\\lint.mjs";
  assert.equal(isLintEntry(windows, pathToFileURL(windows).href), true);
  assert.equal(isLintEntry(undefined, pathToFileURL(windows).href), false);
  assert.equal(
    isLintEntry("/other/lint.mjs", pathToFileURL(windows).href),
    false,
  );
});

test("a null child status is a failure, not success", () => {
  const root = fakeRepo({ core: "unbuilt" });
  try {
    const run = recorder([{ status: null }]);
    assert.equal(lint({ repositoryRoot: root, runBun: run, log() {} }), 1);
    assert.deepEqual(run.calls, [["run", "build"]]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("extra arguments reach oxlint and never the build", () => {
  const root = fakeRepo({ core: "unbuilt" });
  try {
    const run = recorder([{ status: 3 }]);
    lint({
      repositoryRoot: root,
      runBun: run,
      log() {},
      extraArgs: ["--deny-warnings"],
    });
    assert.deepEqual(run.calls, [["run", "build"]]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
