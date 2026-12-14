// RFC 0011 W10.2. Run node benchmarks/soft-body-step.mjs after bun run build.
import assert from "node:assert/strict";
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
const context = { time: { fixedDeltaTime } };
const cloth = {
  kind: "cloth",
  rows: 25,
  columns: 40,
  width: 3.9,
  height: 2.4,
  pinned: [0, 39],
};
const samples = { warmupIterations: 30, measuredIterations: 120 };

function createSystem() {
  const system = new SoftBodySystem();
  const body = system.track(new SoftBody(cloth));
  assert.equal(body.particleCount, 1000);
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
const output = writeResult("soft-body-step", {
  _note: MEASUREMENT_NOTE,
  benchmark: "soft-body-step",
  recordedAt: new Date().toISOString(),
  ...hostRecord(),
  cloth,
  fixedDeltaTime,
  ...samples,
  warmup: summaryFields(summarize(warmup), "step"),
  measured: summaryFields(stats, "step"),
  checksum,
});
printReport([
  "SoftBodySystem.fixedUpdate, 1,000-particle cloth, default solver",
  ...summaryLines(stats, "step"),
  output,
]);
