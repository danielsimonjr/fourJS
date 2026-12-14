// RFC 0011 W10.2. Run node benchmarks/soft-body-step.mjs after bun run build.
import assert from "node:assert/strict";
import { createTimeState } from "@fourjs/motion";
import { SoftBody, SoftBodySystem } from "@fourjs/physics-soft";
import {
  MEASUREMENT_NOTE,
  hostRecord,
  measure,
  summarize,
  summaryFields,
  summaryLines,
  printReport,
  writeResult,
} from "./harness.mjs";

const fixedDeltaTime = 1 / 60;
const context = { time: createTimeState({ fixedDeltaTime }) };
const samples = { warmupIterations: 30, measuredIterations: 120 };

function runCloth(rows, columns) {
  // Constant grid spacing and two pinned corners for every workload.
  const cloth = {
    kind: /** @type {const} */ ("cloth"),
    rows,
    columns,
    width: (columns - 1) / 10,
    height: (rows - 1) / 10,
    pinned: [0, columns - 1],
  };
  function createSystem() {
    const system = new SoftBodySystem();
    const body = system.track(new SoftBody(cloth));
    assert.equal(body.particleCount, rows * columns);
    return system;
  }
  const system = createSystem();
  const initial = system.checksum();
  const { warmup, measured } = measure(
    () => system.fixedUpdate(context),
    samples,
  );
  const checksum = system.checksum();
  assert.notEqual(checksum, initial);
  const repeat = createSystem();
  for (let i = 0; i < warmup.length + measured.length; ++i)
    repeat.fixedUpdate(context);
  assert.equal(checksum, repeat.checksum());
  const stats = summarize(measured);
  const scenario = `cloth-${rows}x${columns}`;
  printReport([scenario, ...summaryLines(stats, "step")]);
  return {
    scenario,
    cloth,
    warmup: summaryFields(summarize(warmup), "step"),
    measured: summaryFields(stats, "step"),
    checksum,
  };
}
const output = writeResult("soft-body-step", {
  _note: MEASUREMENT_NOTE,
  benchmark: "soft-body-step",
  recordedAt: new Date().toISOString(),
  ...hostRecord(),
  fixedDeltaTime,
  ...samples,
  ...runCloth(25, 40),
  scaling: [runCloth(10, 10), runCloth(50, 80)],
});
printReport([output]);
