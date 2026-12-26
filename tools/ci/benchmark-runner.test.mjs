import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import {
  cpSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { physicsOptions } from "../../benchmarks/lib/physics-options.mjs";
import { validate } from "../../benchmarks/lib/invocation.mjs";

const source = fileURLToPath(new URL("../../benchmarks/", import.meta.url));
function copy(t) {
  const root = mkdtempSync(join(tmpdir(), "runner-test-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "benchmarks");
  for (const f of ["lib", "harness.mjs", "run-all.mjs"])
    cpSync(join(source, f), join(dir, f), { recursive: true });
  const output = join(root, "measurements");
  function run(selection, env = {}, runner = dir, flags = []) {
    const child = spawnSync(
      process.execPath,
      [...flags, join(runner, "run-all.mjs"), ...selection],
      {
        cwd: root,
        encoding: "utf8",
        env: { ...process.env, FOURJS_BENCH_DIR: output, ...env },
        timeout: 30000,
      },
    );
    assert.ifError(child.error);
    return child;
  }
  return {
    dir,
    run,
    read: (name) =>
      JSON.parse(readFileSync(join(output, name + ".json"), "utf8")),
  };
}

const good = `
import {writeResult} from "./harness.mjs";
const emit = () => writeResult("asset-loading",{
  benchmark:"asset-loading",recordedAt:new Date().toISOString(),
  timing:{samples:10,medianMs:0}
});
emit();
`;

test("only fresh valid records are published and failures do not stop the suite", (t) => {
  const { dir, run, read } = copy(t);
  const file = join(dir, "asset-loading.mjs");
  writeFileSync(file, good);
  const success = run(["asset-loading"]);
  assert.equal(success.status, 0, success.stdout + success.stderr);
  const valid = read("asset-loading");
  const suite = read("suite");
  assert.equal(suite.scriptsRequested, 1);
  assert.equal(suite.runId, valid.runId);
  assert.equal(suite.scripts[0].workload, valid.workload);
  assert.match(suite.runtime, /^(bun|node)@/);
  writeFileSync(file, "// no output");
  writeFileSync(
    join(dir, "soft-body-step.mjs"),
    good.replaceAll("asset-loading", "soft-body-step"),
  );
  writeFileSync(
    join(dir, "path-planning.mjs"),
    good.replaceAll("asset-loading", "path-planning") + "emit();",
  );
  writeFileSync(
    join(dir, "math-ops.mjs"),
    `
    import {writeFileSync} from 'node:fs';
    writeFileSync(process.env.FOURJS_BENCH_DIR+'/math-ops.json', '{');
  `,
  );
  const partial = run([
    "asset-loading",
    "soft-body-step",
    "path-planning",
    "math-ops",
  ]);
  assert.equal(partial.status, 1);
  const failed = read("suite");
  assert.equal(failed.scriptsFailed, 3);
  assert.notEqual(failed.runId, valid.runId);
  assert.equal(failed.scripts[0].wrote, null);
  assert.equal(read("soft-body-step").runId, failed.runId);
  assert.deepEqual(read("asset-loading"), valid);
  assert.match(failed.scripts[3].failure, /SyntaxError/);
});

test(
  "suite flags describe the workload process",
  { skip: !!process.versions.bun },
  (t) => {
    const { dir, run, read } = copy(t);
    writeFileSync(
      join(dir, "asset-loading.mjs"),
      good.replace(
        "timing:",
        "forcedCollection: typeof globalThis.gc === 'function', flags: process.execArgv, timing:",
      ),
    );
    const child = run(["asset-loading"], {}, dir, [
      "--expose-gc",
      "--trace-warnings",
    ]);
    assert.equal(child.status, 0, child.stdout + child.stderr);
    const result = read("asset-loading");
    assert.equal(result.forcedCollection, true);
    assert.deepEqual(result.flags, ["--expose-gc"]);
    assert.deepEqual(read("suite").flags, result.flags);
  },
);

test("timed out children leave a useful manifest", (t) => {
  const { dir, run, read } = copy(t);
  writeFileSync(join(dir, "asset-loading.mjs"), "setInterval(()=>{},1000)");
  assert.equal(
    run(["asset-loading"], { FOURJS_BENCH_TIMEOUT_MS: "100" }).status,
    1,
  );
  assert.match(read("suite").scripts[0].failure, /Timed out/);
});

test("record checks reject invalid identities, timestamps, sample counts and measurements", () => {
  const expected = { record: "asset-loading", runId: "now", workload: "fixed" };
  const start = new Date().getTime();
  const data = {
    benchmark: expected.record,
    runId: "now",
    workload: "fixed",
    recordedAt: new Date().toISOString(),
    samples: 10,
    medianMs: 1,
  };
  validate(data, expected, start);
  for (const patch of [
    { benchmark: "other" },
    { workload: "different" },
    { runId: "old" },
    { recordedAt: "2020-01-01" },
    { samples: 0 },
    { samples: 1.5 },
    { medianMs: Infinity },
    { medianMs: null },
  ])
    assert.throws(() => validate({ ...data, ...patch }, expected, start));
  assert.throws(() => validate({ ...data, medianMs: NaN }, expected, start));
});

test("solver configuration is explicit and validates all counts", () => {
  for (const counts of [
    "",
    "0",
    "01",
    "1,1",
    "-1",
    "1.5",
    "2,",
    "Infinity",
    "9007199254740992",
  ])
    assert.throws(() =>
      physicsOptions(undefined, { PHYSICS_BODY_COUNTS: counts }),
    );
  assert.throws(() => physicsOptions("unknown"));
});

test("a shared output directory cannot mix solver identities or mislabel the baseline", (t) => {
  const { run, read } = copy(t);
  const keys = new Set();
  for (const [solver, name, dim] of [
    ["rapier", "physics-step", "3d"],
    ["physjs", "physics-step-physjs", "3d"],
    ["box2d", "physics-step-box2d", "2d"],
  ]) {
    const child = run(
      ["physics-step"],
      { PHYSICS_SOLVER: solver, PHYSICS_BODY_COUNTS: "2" },
      source,
    );
    assert.equal(child.status, 0, child.stdout + child.stderr);
    assert.match(child.stdout, /baseline unmeasured; sampled  2 active bodies/);
    const result = read(name);
    const suite = read("suite");
    assert.equal(suite.scripts[0].record, name);
    assert.equal(result.runId, suite.runId);
    assert.equal(result.dimension, dim);
    assert.equal(result.solverId, solver);
    assert.equal(result.baselineMeasured, false);
    assert.equal(result.scenarios[0].bodies, 2);
    for (const phase of Object.values(result.scenarios[0].piled.phases))
      assert.equal(phase.samples, result.scenarios[0].measuredSteps);
    keys.add(result.workload);
  }
  assert.equal(keys.size, 3);
});
