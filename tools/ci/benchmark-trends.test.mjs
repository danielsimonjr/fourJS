import assert from "node:assert/strict";
import test from "node:test";
import { metrics, summary } from "./benchmark-trends.mjs";
function run(scenarios, host = "CPU") {
  return {
    host,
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
