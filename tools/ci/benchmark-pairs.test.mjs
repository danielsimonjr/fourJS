import test from "node:test";
import assert from "node:assert/strict";
import { order, pairedReport } from "./benchmark-pairs.mjs";

function run(time, workload = "same") {
  return {
    identity: "host",
    workloads: new Map([["scene", workload]]),
    values: new Map([
      ["time", time],
      ["allocations", 0],
    ]),
  };
}
const pairs = [
  [10, 9],
  [30, 11],
  [20, 17],
].map(([a, b]) => ({ baseline: run(a), candidate: run(b) }));
test("alternating fresh pairs report within-pair deltas and spread", () => {
  assert.deepEqual(
    [0, 1, 2, 3].map((i) => order(i)[0]),
    ["baseline", "candidate", "baseline", "candidate"],
  );
  const { metrics } = pairedReport(pairs);
  assert.deepEqual(metrics[0].pairedDelta, { min: -19, median: -3, max: -1 });
  assert.equal(metrics[0].direction, "consistently lower");
  assert.equal(metrics[1].pairedPercent, null);
  assert.equal(metrics[1].direction, "mixed or tied");
});
test("reject insufficient or incompatible measurements and name omissions", () => {
  assert.throws(() => pairedReport(pairs.slice(1)), /three/);
  const missing = run(1);
  const more = [...pairs, { baseline: run(1), candidate: missing }];
  missing.values.delete("time");
  assert.deepEqual(pairedReport(more).omitted, ["time"]);
  missing.workloads.set("scene", "new");
  assert.throws(() => pairedReport(more), /workloads/);
});
