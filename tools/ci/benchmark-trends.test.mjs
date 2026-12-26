import assert from "node:assert/strict";
import test from "node:test";
import {
  mkdtempSync,
  rmSync,
  readFileSync,
  writeFileSync,
  mkdirSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { metrics, summary, history, load } from "./benchmark-trends.mjs";
function run(scenarios, host = "CPU") {
  return {
    host,
    identity: host,
    workloads: new Map([["scene", "v1"]]),
    values: metrics({
      benchmark: "scene",
      scenarios,
      wallSeconds: 123,
      warmup: { medianMs: 8 },
    }),
  };
}
test("matches named scenarios across reorder and omits ambiguous samples", () => {
  const current = run([
    { nodes: 2, medianMs: 1 },
    { nodes: 1, medianMs: 3 },
  ]);
  const previous = run([
    { nodes: 1, medianMs: 2 },
    { nodes: 2, medianMs: 0 },
  ]);
  const text = summary(current, previous);
  assert.equal(current.values.size, 2);
  assert.match(text, /nodes=1.*3 \| 2 \| 50\.00%/);
  assert.match(text, /nodes=2.*1 \| 0 \| —/);
  assert.equal(
    run([
      { nodes: 1, medianMs: 1 },
      { nodes: 1, medianMs: 2 },
    ]).values.size,
    0,
  );
});
test("reports standalone runs and suppresses cross-host deltas", () => {
  const runA = run([{ nodes: 1, medianMs: 1 }]);
  assert.match(summary(runA), /No previous/);
  assert.doesNotMatch(
    summary(runA, run([{ nodes: 1, medianMs: 2 }], "other host")),
    /50\.00%/,
  );
});

test("all historical workloads retain a metric and the counters have units", () => {
  const values = new Map();
  for (const file of [
    "asset-loading",
    "soft-body-step",
    "raster-upload",
    "shader-uniform-block",
    "text-shaping-init",
    "text-atlas",
    "path-planning",
    "math-ops",
    "scene-propagation",
    "physics-step",
    "animation-sampling",
    "particles-100k",
    "ui-layout",
    "text-layout",
    "geometry-updates",
    "render-batching",
    "view-culling",
    "skinning-resolve",
    "pick-latency",
    "fill-rings",
  ]) {
    const data = JSON.parse(
      readFileSync(
        new URL("../../benchmarks/results/" + file + ".json", import.meta.url),
      ),
    );
    const found = metrics({ ...data, benchmark: file });
    assert.ok(found.size, file);
    for (const entry of found) values.set(...entry);
  }
  const report = summary({ values, host: "test" });
  for (const expected of [
    /requestedPercent=5\).*regional.*bytes \| B ↓/,
    /payloadBytes \| B ↓/,
    /uploadedBytes \| B ↓/,
    /allocationsPerBatch \| objects\/batch ↓/,
    /drawCallsBatched \| calls ↓/,
    /bytesPerSecond \| B\/s ↑/,
    /eventsPerStep \| events\/step ·/,
  ])
    assert.match(report, expected);
});

test("unsupported tails and warmups are excluded, repeated labels are reported", () => {
  const warnings = [];
  const rows = metrics(
    {
      benchmark: "test",
      warmup: { samples: 1000, p99Ms: 9 },
      scenarios: [10, 20, 100].map((samples) => ({
        scenario: String(samples),
        samples,
        p95Ms: 2,
        p99Ms: 3,
      })),
      duplicate: [
        { nodes: 3, medianMs: 2 },
        { nodes: 3, medianMs: 3 },
      ],
    },
    warnings,
  );
  assert.deepEqual([...rows.values()], [2, 2, 3]);
  assert.match(warnings[0], /Ambiguous.*nodes=3/);
});

function temporary(t) {
  const dir = mkdtempSync(join(tmpdir(), "bench-trends-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}
function fixture(dir, env = {}, inputs = {}, record = "physics-step") {
  mkdirSync(dir, { recursive: true });
  const suite = {
    hostCpuModel: "CPU",
    hostCpuCount: 1,
    hostPlatform: "linux x64",
    runtime: "bun@1",
    flags: [],
    commit: "abc",
    buildHash: "build",
    lockHash: "lock",
    runId: "run",
    scriptsRequested: 1,
    scripts: [
      {
        record,
        status: "ok",
        workload: "source",
        wrote: {
          recordedAt: "2026-12-14T00:00:00Z",
          benchmark: record,
        },
      },
    ],
    ...env,
  };
  writeFileSync(join(dir, "suite.json"), JSON.stringify(suite));
  writeFileSync(
    join(dir, record + ".json"),
    JSON.stringify({
      benchmark: record,
      runId: suite.runId,
      recordedAt: "2026-12-14T00:00:00Z",
      workload: "source",
      measuredSteps: 100,
      solver: "rapier",
      scenarios: [{ bodies: 5, piled: { medianMsPerStep: 2 } }],
      ...inputs,
    }),
  );
  return dir;
}

test("compares code changes only with matching environments, inputs and validated results", (t) => {
  const dir = temporary(t);
  const current = load(fixture(dir));
  const compare = (env, inputs) =>
    summary(current, load(fixture(dir, env, inputs)));
  assert.match(compare({ commit: "def", buildHash: "next" }), /0\.00%/);
  for (const env of [
    { runtime: "node@24" },
    { flags: ["--jitless"] },
    { lockHash: "old" },
    { runId: undefined },
  ])
    assert.doesNotMatch(compare(env), /0\.00%/);
  for (const input of [
    { solver: "physjs" },
    { measuredSteps: 20 },
    { bytesPerLoad: 64 },
  ])
    assert.doesNotMatch(compare({}, input), /0\.00%/);
  for (const input of [
    { workload: "wrong" },
    { runId: "stale" },
    { recordedAt: "wrong" },
  ])
    assert.throws(() => compare({}, input), /Stale/);
  assert.throws(() => compare({ scriptsRequested: 2 }), /Incomplete/);
});

test("searches at most five pushes, skipping inaccessible and mismatched runs", (t) => {
  const dir = temporary(t);
  const current = load(fixture(dir));
  const attempted = [];
  function gh(...args) {
    if (args[1] === "list")
      return JSON.stringify(
        [6, 5, 4, 3, 2, 1].map((databaseId) => ({ databaseId })),
      );
    const id = args[2];
    attempted.push(id);
    if (id === "6") throw new Error("expired");
    fixture(args.at(-1), id === "4" ? {} : { runtime: "bun@0" });
  }
  const report = history(current, dir, gh);
  assert.deepEqual(attempted, ["6", "5", "4"]);
  assert.match(report, /Skipped run 6.*expired/);
  assert.match(report, /Skipped run 5.*runtime/);
  assert.match(report, /Baseline \[run 4\]/);
  attempted.length = 0;
  const unmatched = history({ ...current, identity: "other" }, dir, gh);
  assert.equal(attempted.length, 5);
  assert.match(unmatched, /No compatible baseline/);
});

test("atlas timings require matching font bytes and sample counts across runs", (t) => {
  const dir = temporary(t);
  const row = {
    scenario: "demo.ttf@32",
    glyphs: 128,
    pixelsPerEm: 32,
    fontHash: "original",
    build: { samples: 3, medianMs: 1 },
  };
  const other = { ...row, glyphs: 256 };
  const atlas = (rows) =>
    load(fixture(dir, {}, { scenarios: [], rows }, "text-atlas"));
  const current = atlas([row, other]);
  assert.match(summary(current, atlas([other, row])), /0\.00%/);
  for (const change of [
    { fontHash: "new" },
    { build: { samples: 5, medianMs: 1 } },
  ]) {
    assert.doesNotMatch(
      summary(current, atlas([{ ...row, ...change }, other])),
      /0\.00%/,
    );
  }
});
